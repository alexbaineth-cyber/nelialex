import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import type {
  AdminItemOverride,
  HongniuSyncState,
  ServerAdConfig,
  ServerContentType,
  ServerMediaRecord,
} from './server/shared-types.ts';
import {
  loadAdminOverrides,
  loadHongniuCatalogueStore,
  loadHongniuSyncState,
  loadTelemetryStore,
  loadTranslationCache,
  saveAdminOverrides,
  saveHongniuCatalogueStore,
  saveHongniuSyncState,
  saveTelemetryStore,
  saveTranslationCache,
} from './server/storage-store.ts';
import {
  computeTranslationSourceHash,
  containsChinese,
  getTranslationStatusSnapshot,
  runBackgroundTranslationPass,
} from './server/translation-service.ts';
import {
  initializeHongniuStartup,
  runDomainHealthChecks,
  syncHongniuPages,
} from './server/hongniu-service.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const FIREBASE_PROJECT_ID = 'neliplay';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';
const TMDB_IMG_PROFILE = 'https://image.tmdb.org/t/p/w185';

type AudioTrackRecord = {
  id: 'main' | 'sw';
  label: string;
  languageName: string;
  streamUrl: string;
  isSwahiliNarrated?: boolean;
};

type CatalogMediaRecord = ServerMediaRecord;

interface CatalogLiveRecord {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  name: string;
  country?: string;
  categorySw?: string;
  categoryEn: string;
  descriptionEn: string;
  previewImage: string;
  streamUrl?: string;
  streamTag?: string;
}

interface CatalogFilePayload {
  streamDomains?: Record<string, string>;
  cast?: Record<string, unknown>;
  media: CatalogMediaRecord[];
  liveChannels: CatalogLiveRecord[];
}

interface CustomMovieDraft {
  id: string;
  order?: number;
  number?: number;
  title: string;
  streamUrl: string;
  streamDomainKey?: string;
  streamPath?: string;
  tmdbUrl?: string;
  imdbUrl?: string;
  tmdbId?: number;
  imdbId?: string;
  genre: string;
  country: string;
  year: number;
  lang?: string;
  language?: string;
  swahiliNarrated?: boolean;
  posterImage?: string;
  synopsisEn?: string;
}

interface RuntimeAdminStore {
  claimedAdminEmail?: string;
  rawMoviesUrl: string;
  streamDomains: Record<string, string>;
  customMovies: CustomMovieDraft[];
}

// Legacy GitHub raw movie.json disconnected from active catalogue pipeline
const DATA_DIR = path.resolve(process.cwd(), 'data');
const RUNTIME_CONFIG_PATH = path.resolve(DATA_DIR, 'runtime-catalog-config.json');

function loadRuntimeAdminStore(): RuntimeAdminStore {
  const defaults: RuntimeAdminStore = {
    rawMoviesUrl: '',
    streamDomains: {},
    customMovies: [],
  };
  try {
    if (fs.existsSync(RUNTIME_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(RUNTIME_CONFIG_PATH, 'utf-8')) as Partial<RuntimeAdminStore>;
      return {
        claimedAdminEmail: typeof parsed.claimedAdminEmail === 'string' ? parsed.claimedAdminEmail : undefined,
        rawMoviesUrl: '',
        streamDomains:
          parsed.streamDomains && typeof parsed.streamDomains === 'object'
            ? parsed.streamDomains
            : {},
        customMovies: Array.isArray(parsed.customMovies) ? parsed.customMovies : [],
      };
    }
  } catch {
    // Use defaults
  }
  return defaults;
}

function saveRuntimeAdminStore(store: RuntimeAdminStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const resolved = path.resolve(RUNTIME_CONFIG_PATH);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid runtime config path');
  }
  fs.writeFileSync(resolved, JSON.stringify(store, null, 2), 'utf-8');
}

function loadBaseCatalogData(): CatalogFilePayload {
  const candidates = [
    path.resolve(__dirname, 'src/data/catalog-data.json'),
    path.resolve(process.cwd(), 'src/data/catalog-data.json'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw) as CatalogFilePayload;
        return {
          streamDomains: parsed.streamDomains || {},
          cast: parsed.cast || {},
          media: Array.isArray(parsed.media) ? parsed.media : [],
          liveChannels: Array.isArray(parsed.liveChannels) ? parsed.liveChannels : [],
        };
      } catch {
        // Fallback below
      }
    }
  }
  return { streamDomains: {}, cast: {}, media: [], liveChannels: [] };
}

function resolveStreamWithDomains(
  item: { streamUrl?: string; streamDomainKey?: string; streamPath?: string },
  domains: Record<string, string>
): string | undefined {
  if (item.streamDomainKey && item.streamPath) {
    const base = domains[item.streamDomainKey]?.trim().replace(/\/+$/, '');
    if (base) {
      const p = item.streamPath.startsWith('/') ? item.streamPath : `/${item.streamPath}`;
      return `${base}${p}`;
    }
  }
  return item.streamUrl;
}

let remoteSyncCache: {
  url: string;
  fetchedAt: number;
  streamDomains: Record<string, string>;
  movies: CatalogMediaRecord[];
  error: string | null;
} = {
  url: '',
  fetchedAt: 0,
  streamDomains: {},
  movies: [],
  error: null,
};

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Ignore malformed URL
  }
  return undefined;
}

const LANGUAGE_CODE_LABELS: Record<
  string,
  { language: string; swahiliNarrated: boolean }
> = {
  sw: { language: 'Swahili Narrated', swahiliNarrated: true },
  swahili: { language: 'Swahili Narrated', swahiliNarrated: true },
  'swahili narrated': { language: 'Swahili Narrated', swahiliNarrated: true },
  kiswahili: { language: 'Swahili Narrated', swahiliNarrated: true },
  en: { language: 'English', swahiliNarrated: false },
  eng: { language: 'English', swahiliNarrated: false },
  english: { language: 'English', swahiliNarrated: false },
  fr: { language: 'French', swahiliNarrated: false },
  french: { language: 'French', swahiliNarrated: false },
  es: { language: 'Spanish', swahiliNarrated: false },
  spanish: { language: 'Spanish', swahiliNarrated: false },
  pt: { language: 'Portuguese', swahiliNarrated: false },
  portuguese: { language: 'Portuguese', swahiliNarrated: false },
  ar: { language: 'Arabic', swahiliNarrated: false },
  arabic: { language: 'Arabic', swahiliNarrated: false },
  zh: { language: 'Chinese', swahiliNarrated: false },
  cn: { language: 'Chinese', swahiliNarrated: false },
  chinese: { language: 'Chinese', swahiliNarrated: false },
  hi: { language: 'Hindi', swahiliNarrated: false },
  in: { language: 'Hindi', swahiliNarrated: false },
  hindi: { language: 'Hindi', swahiliNarrated: false },
  ko: { language: 'Korean', swahiliNarrated: false },
  kr: { language: 'Korean', swahiliNarrated: false },
  korean: { language: 'Korean', swahiliNarrated: false },
  de: { language: 'German', swahiliNarrated: false },
  german: { language: 'German', swahiliNarrated: false },
};

function resolveLanguageSpec(entry: Record<string, unknown>): {
  language: string;
  swahiliNarrated: boolean;
} {
  const rawLangValue =
    (typeof entry.lang === 'string' && entry.lang.trim()) ||
    (typeof entry.language === 'string' && entry.language.trim()) ||
    (Array.isArray(entry.languages) && typeof entry.languages[0] === 'string'
      ? entry.languages[0].trim()
      : '') ||
    (typeof entry.languages === 'string' && entry.languages.trim()) ||
    '';

  const normalized = rawLangValue.toLowerCase();
  if (normalized && LANGUAGE_CODE_LABELS[normalized]) {
    const matched = LANGUAGE_CODE_LABELS[normalized];
    return {
      language: matched.language,
      swahiliNarrated: Boolean(entry.swahiliNarrated) || matched.swahiliNarrated,
    };
  }
  if (entry.swahiliNarrated) {
    return { language: 'Swahili Narrated', swahiliNarrated: true };
  }
  if (rawLangValue) {
    const capitalized =
      rawLangValue.length <= 3
        ? rawLangValue.toUpperCase()
        : rawLangValue.charAt(0).toUpperCase() + rawLangValue.slice(1);
    return { language: capitalized, swahiliNarrated: false };
  }
  return { language: 'English', swahiliNarrated: false };
}

function parseEntryOrder(entry: Record<string, unknown>): number | undefined {
  const candidate = entry.number ?? entry.order ?? entry.no ?? entry.rank;
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate;
  }
  if (typeof candidate === 'string' && /^\d+(\.\d+)?$/.test(candidate.trim())) {
    return Number(candidate.trim());
  }
  return undefined;
}

function normalizeCustomEntryToMedia(
  entry: Record<string, unknown>,
  idx: number,
  prefix: string,
  domains: Record<string, string>
): CatalogMediaRecord | null {
  const title = typeof entry.title === 'string' ? entry.title.trim() : '';
  if (!title) return null;

  const tmdbUrl = typeof entry.tmdbUrl === 'string' ? entry.tmdbUrl : '';
  const imdbUrl = typeof entry.imdbUrl === 'string' ? entry.imdbUrl : '';
  const tmdbMatch = tmdbUrl.match(/themoviedb\.org\/(movie|tv)\/(\d+)/i);
  const imdbMatch = imdbUrl.match(/(tt\d{5,})/i);

  const kind: 'movie' | 'series' =
    entry.kind === 'series' || tmdbMatch?.[1]?.toLowerCase() === 'tv' ? 'series' : 'movie';
  const tmdbId =
    typeof entry.tmdbId === 'number'
      ? entry.tmdbId
      : tmdbMatch
      ? Number(tmdbMatch[2])
      : undefined;
  const imdbId =
    typeof entry.imdbId === 'string'
      ? entry.imdbId
      : imdbMatch
      ? imdbMatch[1]
      : undefined;

  const streamDomainKey =
    typeof entry.streamDomainKey === 'string' && entry.streamDomainKey.trim()
      ? entry.streamDomainKey.trim()
      : typeof entry.domainKey === 'string' && entry.domainKey.trim()
      ? entry.domainKey.trim()
      : undefined;
  const streamPath =
    typeof entry.streamPath === 'string' && entry.streamPath.trim()
      ? entry.streamPath.trim()
      : undefined;
  const rawStreamUrl = sanitizeHttpUrl(typeof entry.streamUrl === 'string' ? entry.streamUrl : undefined);
  const resolvedUrl = resolveStreamWithDomains(
    { streamUrl: rawStreamUrl, streamDomainKey, streamPath },
    domains
  );

  // Support optional multi-language tracks array inside a single movie.json entry
  const rawTracks = Array.isArray(entry.tracks)
    ? (entry.tracks as Record<string, unknown>[])
    : Array.isArray(entry.audioTracks)
    ? (entry.audioTracks as Record<string, unknown>[])
    : [];

  const audioTracks: AudioTrackRecord[] = [];
  for (const tr of rawTracks) {
    if (!tr || typeof tr !== 'object') continue;
    const trDomainKey =
      typeof tr.streamDomainKey === 'string' && tr.streamDomainKey.trim()
        ? tr.streamDomainKey.trim()
        : streamDomainKey;
    const trPath = typeof tr.streamPath === 'string' ? tr.streamPath.trim() : undefined;
    const trRawUrl = sanitizeHttpUrl(typeof tr.streamUrl === 'string' ? tr.streamUrl : undefined);
    const trResolved = resolveStreamWithDomains(
      { streamUrl: trRawUrl, streamDomainKey: trDomainKey, streamPath: trPath },
      domains
    );
    if (!trResolved) continue;
    const langSpec = resolveLanguageSpec(tr);
    const trackId: 'main' | 'sw' = langSpec.swahiliNarrated || tr.id === 'sw' ? 'sw' : 'main';
    audioTracks.push({
      id: trackId,
      label:
        typeof tr.label === 'string' && tr.label.trim()
          ? tr.label.trim()
          : langSpec.swahiliNarrated
          ? 'Swahili Narrated'
          : `Main Language (${langSpec.language})`,
      languageName: langSpec.swahiliNarrated ? 'Swahili' : langSpec.language,
      streamUrl: trResolved,
      isSwahiliNarrated: langSpec.swahiliNarrated,
    });
  }

  const primaryPlayableUrl = resolvedUrl || audioTracks[0]?.streamUrl;
  if (!primaryPlayableUrl) return null;

  const genre =
    typeof entry.genre === 'string' && entry.genre.trim()
      ? entry.genre.trim()
      : Array.isArray(entry.genres) && typeof entry.genres[0] === 'string'
      ? entry.genres[0]
      : 'Drama';
  const country =
    typeof entry.country === 'string' && entry.country.trim() ? entry.country.trim() : 'USA';
  const year = typeof entry.year === 'number' && entry.year > 1900 ? entry.year : 2026;
  const order = parseEntryOrder(entry);
  const langSpec = resolveLanguageSpec(entry);
  const swahiliNarrated =
    langSpec.swahiliNarrated ||
    (audioTracks.length === 1 && Boolean(audioTracks[0]?.isSwahiliNarrated));

  const poster = sanitizeHttpUrl(
    typeof entry.posterImage === 'string'
      ? entry.posterImage
      : typeof entry.image === 'string'
      ? entry.image
      : typeof entry.poster === 'string'
      ? entry.poster
      : undefined
  );
  const backdrop = sanitizeHttpUrl(
    typeof entry.backdropImage === 'string' ? entry.backdropImage : undefined
  );

  const numCode = `${prefix}${200 + (order ?? idx)}`;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || numCode.toLowerCase();

  return {
    id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `${slug}-${order ?? idx}`,
    order,
    contentId:
      typeof entry.contentId === 'string' && entry.contentId.trim()
        ? entry.contentId.trim()
        : `NP${numCode}`,
    watchId:
      typeof entry.watchId === 'string' && entry.watchId.trim()
        ? entry.watchId.trim()
        : `W${numCode}`,
    shareId:
      typeof entry.shareId === 'string' && entry.shareId.trim()
        ? entry.shareId.trim()
        : `S${numCode}`,
    tmdbId,
    imdbId,
    kind,
    title,
    year,
    country,
    genres: [genre],
    language: langSpec.language,
    swahiliNarrated,
    rating: typeof entry.rating === 'number' ? entry.rating : 7.8,
    votes: typeof entry.votes === 'string' ? entry.votes : '8.2k',
    durationMinutes: typeof entry.durationMinutes === 'number' ? entry.durationMinutes : 112,
    durationLabel: typeof entry.durationLabel === 'string' ? entry.durationLabel : '1h 52m',
    ageRating: typeof entry.ageRating === 'string' ? entry.ageRating : '13+',
    image: poster,
    backdropImage: backdrop || poster,
    artworkTheme: {
      gradientFrom: '#1B1829',
      gradientVia: '#28233C',
      gradientTo: '#0A0A0C',
      accent: '#F41E83',
      motif: 'horizon',
    },
    isNew: year >= 2025,
    popular: Boolean(entry.popular),
    featured: Boolean(entry.featured),
    topOfWeek: Boolean(entry.topOfWeek),
    streamUrl: primaryPlayableUrl,
    streamDomainKey,
    streamPath,
    sourceProvider: streamDomainKey,
    audioTracks: audioTracks.length > 0 ? audioTracks : undefined,
    synopsisEn:
      typeof entry.synopsisEn === 'string' && entry.synopsisEn.trim()
        ? entry.synopsisEn.trim()
        : `${title} (${year}, ${country}) — Now streaming on NeliPlay.`,
    synopsisSw: `${title} — Tazama sasa kwenye NeliPlay.`,
    castIds: [],
    subtitles: [
      {
        startSec: 0,
        endSec: 9,
        sw: `${title} — Tazama sasa kwenye NeliPlay.`,
        en: `${title} — Now streaming on NeliPlay.`,
      },
    ],
  };
}

function sortByNumberedOrder(items: CatalogMediaRecord[]): CatalogMediaRecord[] {
  return items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const hasA = typeof a.item.order === 'number';
      const hasB = typeof b.item.order === 'number';
      if (hasA && hasB) return (a.item.order as number) - (b.item.order as number) || a.idx - b.idx;
      if (hasA) return -1;
      if (hasB) return 1;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

function applyAdminOverrideToItem(
  item: CatalogMediaRecord,
  override?: AdminItemOverride
): CatalogMediaRecord {
  if (!override) return item;
  const next: CatalogMediaRecord = {
    ...item,
    title: override.title?.trim() ? override.title.trim() : item.title,
    synopsisEn: override.synopsisEn?.trim() ? override.synopsisEn.trim() : item.synopsisEn,
    contentType: override.contentType || item.contentType,
    genres: override.genres?.length ? override.genres : item.genres,
    categoryLabel: override.categoryLabel ?? item.categoryLabel,
    tmdbId: typeof override.tmdbId === 'number' ? override.tmdbId : item.tmdbId,
    tmdbStatus: override.tmdbStatus || item.tmdbStatus,
    image: override.image?.trim() ? override.image.trim() : item.image,
    backdropImage: override.backdropImage?.trim() ? override.backdropImage.trim() : item.backdropImage,
    visibility: override.visibility || item.visibility,
    rightsVerified:
      typeof override.rightsVerified === 'boolean' ? override.rightsVerified : item.rightsVerified,
    rightsStatus: override.rightsStatus || item.rightsStatus,
    videoAspectRatio: override.videoAspectRatio || item.videoAspectRatio,
    adConfig: override.adConfig || item.adConfig,
  };
  if (override.title?.trim()) {
    next.translationStatus = 'translated';
    next.translationSource = 'manual';
  }
  return next;
}

function loadCatalogData(options: { includeHidden?: boolean } = {}): CatalogFilePayload {
  const base = loadBaseCatalogData();
  const runtime = loadRuntimeAdminStore();
  const overrides = loadAdminOverrides();
  const hongniuStore = loadHongniuCatalogueStore();

  const mergedDomains: Record<string, string> = {
    ...(base.streamDomains || {}),
    ...(runtime.streamDomains || {}),
  };

  // Protected embedded Swahili & base catalog: never alter IDs, URLs, watchIds, shareIds, or labels
  const baseMedia: CatalogMediaRecord[] = base.media.map((m) => {
    const protectedItem: CatalogMediaRecord = {
      ...m,
      contentType: m.contentType || (m.kind === 'series' ? 'series' : 'movie'),
      streamUrl: resolveStreamWithDomains(m, mergedDomains),
      sourceProvider: m.sourceProvider || (m.swahiliNarrated ? 'neliplay-swahili' : 'neliplay-core'),
      translationStatus: m.translationStatus || 'not_needed',
      rightsVerified: m.rightsVerified ?? true,
      rightsStatus: m.rightsStatus || 'verified',
      visibility: m.visibility || 'public',
      videoAspectRatio: m.videoAspectRatio || '16:9',
      adConfig: m.adConfig || {
        hasEmbeddedAd: false,
        adDurationSeconds: 0,
        skipWindowSeconds: 60,
        skipTargetSeconds: 0,
      },
    };
    return applyAdminOverrideToItem(protectedItem, overrides[m.id]);
  });

  const customMedia = sortByNumberedOrder(
    runtime.customMovies
      .map((cm, idx) =>
        normalizeCustomEntryToMedia(cm as unknown as Record<string, unknown>, idx, 'A', mergedDomains)
      )
      .filter((m): m is CatalogMediaRecord => Boolean(m))
      .map((m) =>
        applyAdminOverrideToItem(
          {
            ...m,
            contentType: m.contentType || (m.kind === 'series' ? 'series' : 'movie'),
            rightsVerified: true,
            rightsStatus: 'verified',
            visibility: 'public',
          },
          overrides[m.id]
        )
      )
  );

  const hongniuMedia = Object.values(hongniuStore)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || b.year - a.year)
    .map((hm) => applyAdminOverrideToItem(hm, overrides[hm.id]));

  const isSportsMedia = (m: CatalogMediaRecord) =>
    /\bsports?\b/i.test(String(m.categoryLabel || '')) ||
    (m.genres || []).some((g) => /\bsports?\b/i.test(g));

  const seenIds = new Set<string>();
  const combined: CatalogMediaRecord[] = [];
  for (const item of [...baseMedia, ...customMedia, ...hongniuMedia]) {
    if (seenIds.has(item.id)) continue;
    if (!options.includeHidden && item.visibility === 'hidden') continue;
    if (isSportsMedia(item)) continue;
    seenIds.add(item.id);
    combined.push(item);
  }

  const filteredLiveChannels = (base.liveChannels || []).filter((ch) => {
    const tag = String(ch.streamTag || '').toLowerCase();
    const catEn = String(ch.categoryEn || '').toLowerCase();
    const catSw = String(ch.categorySw || '').toLowerCase();
    const name = String(ch.name || '').toLowerCase();
    return (
      tag !== 'sports' &&
      !/\bsports?\b/i.test(catEn) &&
      !/\bmichezo\b/i.test(catSw) &&
      !/\bsports?\b/i.test(name)
    );
  });

  return {
    streamDomains: mergedDomains,
    cast: base.cast || {},
    media: combined,
    liveChannels: filteredLiveChannels,
  };
}

function countryDemonym(country: string): string {
  const map: Record<string, string> = {
    china: 'Chinese',
    'south korea': 'Korean',
    usa: 'American',
    india: 'Indian',
    tanzania: 'Tanzanian',
    nigeria: 'Nigerian',
    kenya: 'Kenyan',
    uk: 'British',
    japan: 'Japanese',
    poland: 'Polish',
    chile: 'Chilean',
    spain: 'Spanish',
    thailand: 'Thai',
    ireland: 'Irish',
    australia: 'Australian',
    kazakhstan: 'Kazakh',
    france: 'French',
    italy: 'Italian',
    'new zealand': 'New Zealand',
    finland: 'Finnish',
    colombia: 'Colombian',
    canada: 'Canadian',
    malaysia: 'Malaysian',
  };
  return map[country.trim().toLowerCase()] || country;
}

function slugify(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function getBaseUrl(req: express.Request): string {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = forwardedHost || String(req.headers.host || '').trim();
  if (rawHost && !rawHost.startsWith('localhost') && !rawHost.startsWith('127.0.0.1')) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || (rawHost.endsWith('.run.app') ? 'https' : req.protocol || 'https');
    return `${proto}://${rawHost}`;
  }
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/+$/, '');
  }
  return `http://${rawHost || `localhost:${PORT}`}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findMediaByDeepLinkToken(
  media: CatalogMediaRecord[],
  rawToken: string
): CatalogMediaRecord | undefined {
  let decoded = rawToken;
  try {
    decoded = decodeURIComponent(rawToken);
  } catch {
    // Keep raw token
  }
  const token = decoded.trim().toLowerCase();
  if (!token) return undefined;

  return media.find(
    (m) =>
      m.id.toLowerCase() === token ||
      m.contentId.toLowerCase() === token ||
      m.watchId.toLowerCase() === token ||
      m.shareId.toLowerCase() === token ||
      (m.sourceId
        ? m.sourceId.toLowerCase() === token || `hn-${m.sourceId.toLowerCase()}` === token
        : false) ||
      (m.imdbId ? m.imdbId.toLowerCase() === token : false) ||
      (m.tmdbId
        ? `tmdb-${m.tmdbId}` === token ||
          `tmdb-${m.kind}-${m.tmdbId}` === token ||
          String(m.tmdbId) === token
        : false) ||
      slugify(m.title) === token
  );
}

function extractRequestDeepLinkTokens(reqPath: string, query: express.Request['query']): string[] {
  let decodedPath = reqPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    // Keep raw path
  }
  const segments = decodedPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const first = (segments[0] || '').toLowerCase();
  const pathTokens: string[] = [];

  if (
    segments.length >= 2 &&
    [
      'watch',
      'movie',
      'movies',
      'series',
      'anime',
      'short-drama',
      'short-dramas',
      'title',
      'play',
      'v',
      'detail',
      'details',
      'share',
    ].includes(first)
  ) {
    // Support both /watch/:token and /watch/:type/:token
    if (segments.length >= 3) {
      pathTokens.push(segments[segments.length - 1]);
    }
    pathTokens.push(segments[1]);
  }

  const queryKeys = [
    'watch',
    'id',
    's',
    'v',
    'movie',
    'series',
    'anime',
    'contentId',
    'content_id',
    'sourceId',
    'source_id',
    'watchId',
    'watch_id',
    'shareId',
    'share_id',
    'tmdbId',
    'tmdb',
    'title',
  ];

  const queryTokens = queryKeys.map((k) => {
    const val = query[k];
    return typeof val === 'string' ? val : Array.isArray(val) && typeof val[0] === 'string' ? val[0] : '';
  });

  return [...pathTokens, ...queryTokens].map((t) => t.trim()).filter(Boolean);
}

function injectPageSeoIntoHtml(html: string, req: express.Request): string {
  const origin = getBaseUrl(req);
  const { media, liveChannels } = loadCatalogData();
  const reqPath = req.path.replace(/\/+$/, '') || '/';
  const lowerPath = reqPath.toLowerCase();

  let title = '';
  let desc = '';
  let imgUrl = `${origin}/assets/aistudio/238be2bf-f63f-41b4-a382-befa1d4309ba_1850ae2d.jpg`;
  let canonicalUrl = `${origin}${reqPath === '/' ? '/' : reqPath}`;
  let jsonLdPayload: Record<string, unknown> | null = null;

  // 1. Live TV Channel Watch Page (/live/:watchId)
  if (lowerPath.startsWith('/live/')) {
    const token = decodeURIComponent(lowerPath.slice('/live/'.length)).split('/')[0].trim();
    const ch = liveChannels.find(
      (c) =>
        c.id.toLowerCase() === token ||
        c.contentId.toLowerCase() === token ||
        c.watchId.toLowerCase() === token ||
        c.shareId.toLowerCase() === token
    );
    if (ch) {
      title = `Watch ${ch.name} Live | NeliPlay Live TV`;
      desc = `Stream ${ch.name} (${ch.categoryEn}) live in HD on NeliPlay. ${ch.descriptionEn}`;
      imgUrl = ch.previewImage.startsWith('http') ? ch.previewImage : `${origin}${ch.previewImage}`;
      canonicalUrl = `${origin}/live/${ch.watchId}`;
      jsonLdPayload = {
        '@context': 'https://schema.org',
        '@type': 'BroadcastService',
        identifier: ch.contentId,
        name: ch.name,
        description: desc,
        url: canonicalUrl,
      };
    }
  }

  // 2. Country Category SEO Page (/country/:slug)
  if (!title && lowerPath.startsWith('/country/')) {
    const slug = decodeURIComponent(lowerPath.slice('/country/'.length)).trim();
    const matched = media.filter((m) => slugify(m.country) === slug);
    const countryName = matched[0]?.country || slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const demonym = countryDemonym(countryName);
    title = `Watch All ${demonym} Movies & Series on NeliPlay`;
    desc = `Watch all ${demonym} movies, action dramas, and Swahili narrated ${demonym} films in HD on NeliPlay. Stream ${countryName} cinema online now.`;
    if (matched[0]?.image) {
      imgUrl = matched[0].image.startsWith('http') ? matched[0].image : `${origin}${matched[0].image}`;
    }
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }

  // 3. Genre Category SEO Page (/genre/:slug)
  if (!title && lowerPath.startsWith('/genre/')) {
    const slug = decodeURIComponent(lowerPath.slice('/genre/'.length)).trim();
    const genreName = slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    title = `Watch All ${genreName} Movies & Series on NeliPlay`;
    desc = `Stream the best ${genreName} movies and series in HD and Swahili narrated on NeliPlay.`;
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }

  // 4. Year SEO Page (/year/:year)
  if (!title && lowerPath.startsWith('/year/')) {
    const yearStr = decodeURIComponent(lowerPath.slice('/year/'.length)).trim();
    title = `Watch ${yearStr} Movies & Series on NeliPlay`;
    desc = `Stream top ${yearStr} releases, new movies, and series online in HD on NeliPlay.`;
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }

  // 5. Swahili Narrated, Anime, Short Dramas & Admin SEO
  if (!title && lowerPath === '/swahili-narrated') {
    title = 'Watch All Swahili Narrated Movies on NeliPlay';
    desc = 'Stream international movies translated and narrated in Swahili in HD on NeliPlay.';
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }
  if (!title && lowerPath === '/anime') {
    title = 'Watch Anime Series & Movies Online | NeliPlay';
    desc = 'Stream Chinese donghua, Japanese anime series, and animated films in HD on NeliPlay.';
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }
  if (!title && (lowerPath === '/short-dramas' || lowerPath === '/short_drama')) {
    title = 'Watch Short Dramas Online | NeliPlay';
    desc = 'Watch vertical 9:16 short dramas, serialized mini-episodes, and trending reels on NeliPlay.';
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }
  if (lowerPath === '/admin') {
    return html.replace(
      /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
      '<meta name="robots" content="noindex, nofollow" />'
    );
  }

  // 6. Individual Movie / Series Watch Page (/watch/:id, /movie/:id, ?watch= / ?id= / ?s= / ?movie= / ?v=)
  if (!title) {
    const tokens = extractRequestDeepLinkTokens(reqPath, req.query);
    let item: CatalogMediaRecord | undefined;
    for (const tok of tokens) {
      item = findMediaByDeepLinkToken(media, tok);
      if (item) break;
    }
    if (item) {
      const demonym = countryDemonym(item.country);
        title = `${item.title} | Watch it on NeliPlay — Stream It Now`;
        desc = `Watch ${item.title} (${item.year}, ${demonym}) in HD on NeliPlay. Stream ${item.title} now — ${item.synopsisEn}`;
        if (item.image) {
          imgUrl = item.image.startsWith('http') ? item.image : `${origin}${item.image}`;
        }
        canonicalUrl = `${origin}/watch/${item.watchId}`;
        jsonLdPayload = {
          '@context': 'https://schema.org',
          '@type': item.kind === 'series' ? 'TVSeries' : 'Movie',
          identifier: item.contentId,
          name: item.title,
          description: desc,
          image: imgUrl,
          datePublished: String(item.year),
          genre: item.genres,
          countryOfOrigin: { '@type': 'Country', name: item.country },
          url: canonicalUrl,
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: item.rating,
            bestRating: 10,
            ratingCount: 1200,
          },
          potentialAction: {
            '@type': 'WatchAction',
            target: canonicalUrl,
          },
        };
      }
  }

  if (!title) return html;

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtml(desc)}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtml(title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtml(desc)}" />`
    )
    .replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${escapeHtml(imgUrl)}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${escapeHtml(title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${escapeHtml(desc)}" />`
    )
    .replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${escapeHtml(imgUrl)}" />`
    );

  if (jsonLdPayload) {
    out = out.replace(
      /<script\s+type="application\/ld\+json"\s+id="neliplay-jsonld">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json" id="neliplay-jsonld">${JSON.stringify(jsonLdPayload)}</script>`
    );
  }

  return out;
}

const GENRE_ID_MAP: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Thriller',
  18: 'Drama',
  10749: 'Romance',
  53: 'Thriller',
  10759: 'Action',
  10765: 'Sci-Fi',
  9648: 'Thriller',
};

function getTmdbAuth(): { headers: Record<string, string>; querySuffix: string } | null {
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key || key === 'MY_TMDB_API_KEY') return null;

  if (key.length > 45 && key.includes('.')) {
    return {
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      querySuffix: '',
    };
  }
  return {
    headers: { Accept: 'application/json' },
    querySuffix: `api_key=${encodeURIComponent(key)}`,
  };
}

async function tmdbFetch(endpoint: string): Promise<unknown> {
  const auth = getTmdbAuth();
  if (!auth) {
    throw new Error('TMDB_API_KEY is not configured');
  }
  const separator = endpoint.includes('?') ? '&' : '?';
  const url = auth.querySuffix
    ? `${TMDB_BASE}${endpoint}${separator}${auth.querySuffix}`
    : `${TMDB_BASE}${endpoint}`;

  const response = await fetch(url, { headers: auth.headers });
  if (!response.ok) {
    throw new Error(`TMDB responded with ${response.status}`);
  }
  return response.json();
}

interface TmdbRawItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  genre_ids?: number[];
  original_language?: string;
  origin_country?: string[];
  adult?: boolean;
}

function mapGenres(ids: number[] = []): string[] {
  const mapped = ids
    .map((id) => GENRE_ID_MAP[id])
    .filter((g): g is string => Boolean(g));
  const unique = Array.from(new Set(mapped));
  return unique.length > 0 ? unique.slice(0, 2) : ['Drama'];
}

function formatTmdbSummary(raw: TmdbRawItem, forcedKind?: 'movie' | 'series') {
  const kind: 'movie' | 'series' =
    forcedKind || (raw.media_type === 'tv' || raw.first_air_date ? 'series' : 'movie');
  const title = raw.title || raw.name || 'Untitled';
  const dateStr = raw.release_date || raw.first_air_date || '2025-01-01';
  const year = Number(dateStr.slice(0, 4)) || 2025;
  const rating = Number((raw.vote_average || 7.5).toFixed(1));
  const votesNum = raw.vote_count || 0;
  const votes = votesNum >= 1000 ? `${(votesNum / 1000).toFixed(1)}k` : String(votesNum);

  return {
    id: `tmdb-${kind}-${raw.id}`,
    contentId: `TMDB-${raw.id}`,
    watchId: `W-${raw.id}`,
    shareId: `S-${raw.id}`,
    tmdbId: raw.id,
    kind,
    title,
    year,
    country: raw.origin_country?.[0] || 'USA',
    genres: mapGenres(raw.genre_ids),
    language: (raw.original_language || 'en').toUpperCase(),
    swahiliNarrated: raw.original_language === 'sw',
    rating,
    votes,
    durationMinutes: kind === 'movie' ? 110 : 45,
    durationLabel: kind === 'movie' ? '1h 50m' : 'Series',
    ageRating: raw.adult ? '18+' : '13+',
    synopsisSw: raw.overview || 'Maelezo ya filamu yanapatikana kupitia TMDB.',
    synopsisEn: raw.overview || 'Synopsis provided by TMDB.',
    image: raw.poster_path ? `${TMDB_IMG_POSTER}${raw.poster_path}` : undefined,
    backdropImage: raw.backdrop_path
      ? `${TMDB_IMG_BACKDROP}${raw.backdrop_path}`
      : raw.poster_path
      ? `${TMDB_IMG_BACKDROP}${raw.poster_path}`
      : undefined,
    artworkTheme: {
      gradientFrom: '#18181B',
      gradientVia: '#27272A',
      gradientTo: '#0A0A0C',
      accent: '#F41E83',
      motif: 'horizon' as const,
    },
    popular: true,
    featured: false,
    isNew: year >= 2025,
    cast: [],
    subtitles: [
      {
        startSec: 0,
        endSec: 10,
        sw: `${title} — Tazama sasa kwenye NeliPlay.`,
        en: `${title} — Now streaming on NeliPlay.`,
      },
    ],
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());

  // Android App Links & iOS Universal Links verification endpoints (YouTube-style app <-> web deep linking)
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const envPackage = process.env.ANDROID_APP_PACKAGE?.trim();
    const packageNames = Array.from(
      new Set([
        ...(envPackage ? [envPackage] : []),
        'com.nelitv.app',
        'com.neliplay.app',
        'com.aistudio.neliplay.qrzm',
        'com.voidtv.app',
        'swahili.neliplay.com',
      ])
    );
    const rawFingerprints = (process.env.ANDROID_SHA256_FINGERPRINT || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const fingerprints =
      rawFingerprints.length > 0
        ? rawFingerprints
        : ['REPLACE_WITH_YOUR_RELEASE_SHA256_CERT_FINGERPRINT'];
    res
      .status(200)
      .set({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
      .json(
        packageNames.map((packageName) => ({
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: packageName,
            sha256_cert_fingerprints: fingerprints,
          },
        }))
      );
  });

  app.get('/.well-known/apple-app-site-association', (_req, res) => {
    const teamId = process.env.APPLE_TEAM_ID?.trim() || 'TEAM_ID';
    const bundleId = process.env.APPLE_BUNDLE_ID?.trim() || 'com.neliplay.app';
    res
      .status(200)
      .set({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' })
      .json({
        applinks: {
          apps: [],
          details: [
            {
              appID: `${teamId}.${bundleId}`,
              paths: [
                '/watch/*',
                '/live/*',
                '/movie/*',
                '/series/*',
                '/anime/*',
                '/short-drama/*',
                '/movies',
                '/series',
                '/anime',
                '/short-dramas',
                '/search',
              ],
            },
          ],
        },
      });
  });

  // Google Search Console verification file (updated)
  app.get('/google478c9203cddf5f62.html', (_req, res) => {
    res.type('text/html').send('google-site-verification: google478c9203cddf5f62.html');
  });

  // Lightweight latency & throughput probe for Network Quality Indicator
  const PROBE_BUFFER = Buffer.alloc(16 * 1024, 0x4e);
  app.get('/api/network-probe', (_req, res) => {
    res
      .status(200)
      .set({
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Content-Length': String(PROBE_BUFFER.length),
      })
      .send(PROBE_BUFFER);
  });

  // Dynamic Robots.txt for search engines
  app.get('/robots.txt', (req, res) => {
    const origin = getBaseUrl(req);
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
      })
      .send(
        [
          'User-agent: *',
          'Disallow: /admin',
          'Disallow: /api/admin/',
          'Allow: /',
          'Allow: /movies',
          'Allow: /series',
          'Allow: /anime',
          'Allow: /short-dramas',
          'Allow: /live',
          'Allow: /watch/',
          'Allow: /live/',
          'Allow: /country/',
          'Allow: /genre/',
          'Allow: /year/',
          'Allow: /swahili-narrated',
          'Allow: /data.txt',
          '',
          `Sitemap: ${origin}/sitemap.xml`,
        ].join('\n')
      );
  });

  // 100% Automatic XML Sitemap read dynamically from catalog
  app.get('/sitemap.xml', async (req, res) => {
    const origin = getBaseUrl(req);
    const { media: allMedia, liveChannels } = loadCatalogData();
    const media = allMedia.slice(0, 1500);
    const today = new Date().toISOString().slice(0, 10);

    const basePages = ['/', '/movies', '/series', '/anime', '/short-dramas', '/live', '/swahili-narrated'];
    const countries = Array.from(new Set(media.map((m) => slugify(m.country)).filter(Boolean)));
    const genres = Array.from(new Set(media.flatMap((m) => m.genres.map((g) => slugify(g))).filter(Boolean)));
    const years = Array.from(new Set(media.map((m) => String(m.year))));

    const staticUrls = [
      ...basePages.map((p) => ({ loc: `${origin}${p}`, freq: 'daily', prio: p === '/' ? '1.0' : '0.9' })),
      ...countries.map((c) => ({ loc: `${origin}/country/${c}`, freq: 'daily', prio: '0.88' })),
      ...genres.map((g) => ({ loc: `${origin}/genre/${g}`, freq: 'daily', prio: '0.85' })),
      ...years.map((y) => ({ loc: `${origin}/year/${y}`, freq: 'weekly', prio: '0.8' })),
    ]
      .map(
        (u) => `  <url>
    <loc>${escapeXml(u.loc)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.prio}</priority>
  </url>`
      )
      .join('\n');

    const mediaUrls = media
      .map((item) => {
        const imgLoc = item.image
          ? item.image.startsWith('http')
            ? item.image
            : `${origin}${item.image}`
          : '';
        const imageBlock = imgLoc
          ? `\n    <image:image>\n      <image:loc>${escapeXml(imgLoc)}</image:loc>\n      <image:title>${escapeXml(item.title)} | Watch it on NeliPlay</image:title>\n    </image:image>`
          : '';
        return `  <url>
    <loc>${escapeXml(`${origin}/watch/${item.watchId}`)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>${imageBlock}
  </url>`;
      })
      .join('\n');

    const liveUrls = liveChannels
      .map(
        (ch) => `  <url>
    <loc>${escapeXml(`${origin}/live/${ch.watchId}`)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>0.82</priority>
  </url>`
      )
      .join('\n');

    res
      .status(200)
      .set({
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'X-Robots-Tag': 'all',
      })
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${staticUrls}
${mediaUrls}
${liveUrls}
</urlset>`
      );
  });

  // Dynamic structured data.txt catalog feed
  app.get('/data.txt', (req, res) => {
    const origin = getBaseUrl(req);
    const { media, liveChannels } = loadCatalogData();
    const lines = [
      '# NeliPlay — Movies, Series, Countries & Live TV Catalog',
      `# Base URL: ${origin}`,
      '# Format: [ContentID] Title (Year, Country) | Type | Genres | WatchID | ShareID | WatchURL',
      '',
      ...media.map(
        (item) =>
          `[${item.contentId}] ${item.title} (${item.year}, ${item.country}) | ${item.kind} | ${item.genres.join(', ')} | WatchID: ${item.watchId} | ShareID: ${item.shareId} | ${origin}/watch/${item.watchId}`
      ),
      '',
      '# Live TV Channels',
      ...liveChannels.map(
        (ch) =>
          `[${ch.contentId}] ${ch.name} (${ch.categoryEn}) | live | WatchID: ${ch.watchId} | ShareID: ${ch.shareId} | ${origin}/live/${ch.watchId}`
      ),
    ];
    res.status(200).type('text/plain; charset=utf-8').send(lines.join('\n'));
  });

  // --- Hardened Media & HLS Stream Proxy (bypasses CORS / Referer hotlink / http-to-https Mixed Content) ---
  function isPrivateIp(ip: string): boolean {
    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map(Number);
      const [a, b] = parts;
      if (a === 10 || a === 127 || a === 0) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a >= 224) return true;
      return false;
    }
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }

  const TRUSTED_MEDIA_HOST_SUFFIXES = [
    'b-cdn.net',
    'archive.org',
    'amagi.tv',
    'wurl.com',
    'cloudfront.net',
    'akamaized.net',
    'amazonaws.com',
    'streamlock.net',
    'cinerama.uz',
    'aynaott.com',
    'skygo.mn',
    'premiumfree.tv',
    'lamhas.net',
    'persiana.live',
    'edgenextcdn.net',
    'pbskids.org',
    'castr.net',
    'brightcove.com',
    'brightcove.net',
    'wowza.com',
    'srvif.com',
    'smartplaytv.in',
    'giatvcdn.com',
    'bozztv.com',
    'mangomolo.com',
    'warnermediacdn.com',
    'fastly.net',
    'edgesuite.net',
    'akamaistream.net',
    'akamaihd.net',
    'bfvvs.com',
    'ymuuy.com',
    'hongniuzy1.com',
    'hongniuzy.com',
    'hongniuzy2.com',
    'hongniuzy3.com',
    'hongniuzyimage.com',
    'dailymotion.com',
  ];

  function isAllowedStreamHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (!lower || lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
      return false;
    }
    if (TRUSTED_MEDIA_HOST_SUFFIXES.some((suf) => lower === suf || lower.endsWith(`.${suf}`))) {
      return true;
    }
    const { media, liveChannels, streamDomains } = loadCatalogData({ includeHidden: true });
    const knownHosts = new Set<string>();
    for (const domainBase of Object.values(streamDomains || {})) {
      if (domainBase) {
        try {
          knownHosts.add(new URL(domainBase).hostname.toLowerCase());
        } catch {
          // Ignore malformed domain base
        }
      }
    }
    for (const m of media) {
      if (m.streamUrl) {
        try {
          knownHosts.add(new URL(m.streamUrl).hostname.toLowerCase());
        } catch {
          // Ignore malformed URL
        }
      }
    }
    for (const ch of liveChannels) {
      if (ch.streamUrl) {
        try {
          knownHosts.add(new URL(ch.streamUrl).hostname.toLowerCase());
        } catch {
          // Ignore malformed URL
        }
      }
    }
    if (knownHosts.has(lower)) return true;
    return false;
  }

  async function validateStreamUrlSafe(raw: string): Promise<URL | null> {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const hostname = parsed.hostname.toLowerCase();
    if (net.isIP(hostname)) {
      if (isPrivateIp(hostname)) return null;
      if (!isAllowedStreamHost(hostname)) return null;
      return parsed;
    }
    if (!isAllowedStreamHost(hostname)) return null;
    try {
      const resolved = await dns.lookup(hostname);
      if (isPrivateIp(resolved.address)) return null;
    } catch {
      return null;
    }
    return parsed;
  }

  app.options('/api/stream-proxy', (_req, res) => {
    res
      .status(204)
      .set({
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, Content-Type',
      })
      .end();
  });

  app.get('/api/stream-proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing stream url' });
      return;
    }

    const safeUrl = await validateStreamUrlSafe(rawUrl);
    if (!safeUrl) {
      res.status(403).json({ error: 'Stream host not allowed' });
      return;
    }

    try {
      const forwardHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: '*/*',
      };
      if (safeUrl.hostname.toLowerCase().endsWith('.b-cdn.net')) {
        forwardHeaders.Referer = 'https://iframe.mediadelivery.net/';
        forwardHeaders.Origin = 'https://iframe.mediadelivery.net';
      }
      if (req.headers.range) {
        forwardHeaders.Range = String(req.headers.range);
      }

      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) controller.abort();
      });

      const upstream = await fetch(safeUrl.href, {
        headers: forwardHeaders,
        redirect: 'follow',
        signal: controller.signal,
      });

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isManifest =
        contentType.toLowerCase().includes('mpegurl') ||
        safeUrl.pathname.toLowerCase().includes('.m3u8');

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Cache-Control', isManifest ? 'no-cache' : 'public, max-age=300');

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream error ${upstream.status}`);
        return;
      }

      if (isManifest) {
        const text = await upstream.text();
        const base = upstream.url || safeUrl.href;
        const rewritten = text
          .split('\n')
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
                try {
                  const abs = new URL(uri, base).href;
                  return `URI="/api/stream-proxy?url=${encodeURIComponent(abs)}"`;
                } catch {
                  return `URI="${uri}"`;
                }
              });
            }
            try {
              const abs = new URL(trimmed, base).href;
              return `/api/stream-proxy?url=${encodeURIComponent(abs)}`;
            } catch {
              return line;
            }
          })
          .join('\n');

        res.status(200).setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8').send(rewritten);
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      nodeStream.pipe(res);
    } catch (error) {
      if (!res.headersSent) {
        res.status(502).json({
          error: error instanceof Error ? error.message : 'Stream proxy failure',
        });
      }
    }
  });

  // --- Auto Country & Language Detector (Proxy Headers + Real Public IP GeoIP Lookup + Accept-Language) ---
  const geoIpCache = new Map<string, { countryCode: string; expiresAt: number }>();

  const COUNTRY_NAMES: Record<string, string> = {
    TZ: 'Tanzania',
    KE: 'Kenya',
    UG: 'Uganda',
    RW: 'Rwanda',
    BI: 'Burundi',
    CD: 'DR Congo',
    IN: 'India',
    US: 'United States',
    GB: 'United Kingdom',
    CA: 'Canada',
    AU: 'Australia',
    NG: 'Nigeria',
    ZA: 'South Africa',
    GH: 'Ghana',
    SA: 'Saudi Arabia',
    AE: 'UAE',
    EG: 'Egypt',
    MA: 'Morocco',
    QA: 'Qatar',
    KW: 'Kuwait',
    OM: 'Oman',
    JO: 'Jordan',
    LB: 'Lebanon',
    IQ: 'Iraq',
    BH: 'Bahrain',
    DZ: 'Algeria',
    TN: 'Tunisia',
    FR: 'France',
    BE: 'Belgium',
    SN: 'Senegal',
    CI: 'Côte d’Ivoire',
    CM: 'Cameroon',
    ES: 'Spain',
    MX: 'Mexico',
    AR: 'Argentina',
    CO: 'Colombia',
    CL: 'Chile',
    PE: 'Peru',
    BR: 'Brazil',
    PT: 'Portugal',
    AO: 'Angola',
    MZ: 'Mozambique',
    CN: 'China',
    TW: 'Taiwan',
    HK: 'Hong Kong',
    SG: 'Singapore',
    KR: 'South Korea',
    JP: 'Japan',
    DE: 'Germany',
    AT: 'Austria',
    CH: 'Switzerland',
  };

  function extractPublicClientIp(req: express.Request): string | null {
    const rawCandidates = [
      req.headers['cf-connecting-ip'],
      req.headers['x-real-ip'],
      typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]
        : Array.isArray(req.headers['x-forwarded-for'])
        ? req.headers['x-forwarded-for'][0]?.split(',')[0]
        : undefined,
      req.socket?.remoteAddress,
    ];

    for (const cand of rawCandidates) {
      if (typeof cand !== 'string') continue;
      let ip = cand.trim();
      if (!ip) continue;
      if (ip.startsWith('::ffff:')) ip = ip.slice('::ffff:'.length);
      if (net.isIP(ip) && !isPrivateIp(ip)) {
        return ip;
      }
    }
    return null;
  }

  async function lookupCountryByIp(ip: string): Promise<string | null> {
    const cached = geoIpCache.get(ip);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.countryCode;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const r = await fetch(`https://api.country.is/${encodeURIComponent(ip)}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!r.ok) return null;
      const data = (await r.json()) as { country?: string };
      const code = typeof data.country === 'string' ? data.country.trim().toUpperCase() : '';
      if (/^[A-Z]{2}$/.test(code) && code !== 'ZZ' && code !== 'XX') {
        if (geoIpCache.size > 2000) geoIpCache.clear();
        geoIpCache.set(ip, { countryCode: code, expiresAt: Date.now() + 12 * 3600 * 1000 });
        return code;
      }
    } catch {
      // Ignore network/timeout fallback
    }
    return null;
  }

  app.get('/api/geo-language', async (req, res) => {
    const rawHeaderCountry = String(
      req.headers['cf-ipcountry'] ||
        req.headers['x-appengine-country'] ||
        req.headers['x-vercel-ip-country'] ||
        req.headers['x-country-code'] ||
        req.headers['x-geo-country'] ||
        req.headers['cloudfront-viewer-country'] ||
        ''
    )
      .trim()
      .toUpperCase();

    let countryCode =
      /^[A-Z]{2}$/.test(rawHeaderCountry) &&
      rawHeaderCountry !== 'ZZ' &&
      rawHeaderCountry !== 'XX' &&
      rawHeaderCountry !== 'T1'
        ? rawHeaderCountry
        : '';
    let source = countryCode ? 'proxy-header' : 'accept-language';

    if (!countryCode) {
      const clientIp = extractPublicClientIp(req);
      if (clientIp) {
        const geoCode = await lookupCountryByIp(clientIp);
        if (geoCode) {
          countryCode = geoCode;
          source = 'geoip';
        }
      }
    }

    const countryToLang: Record<string, string> = {
      IN: 'hi',
      TZ: 'sw',
      KE: 'sw',
      UG: 'sw',
      RW: 'sw',
      BI: 'sw',
      CD: 'sw',
      SA: 'ar',
      AE: 'ar',
      EG: 'ar',
      MA: 'ar',
      QA: 'ar',
      KW: 'ar',
      OM: 'ar',
      JO: 'ar',
      LB: 'ar',
      IQ: 'ar',
      BH: 'ar',
      DZ: 'ar',
      TN: 'ar',
      FR: 'fr',
      BE: 'fr',
      SN: 'fr',
      CI: 'fr',
      CM: 'fr',
      ES: 'es',
      MX: 'es',
      AR: 'es',
      CO: 'es',
      CL: 'es',
      PE: 'es',
      BR: 'pt',
      PT: 'pt',
      AO: 'pt',
      MZ: 'pt',
      CN: 'zh',
      TW: 'zh',
      HK: 'zh',
      SG: 'zh',
      KR: 'ko',
      DE: 'de',
      AT: 'de',
      CH: 'de',
    };

    const supported = new Set(['en', 'sw', 'fr', 'es', 'pt', 'ar', 'zh', 'hi', 'ko', 'de']);
    let detected = countryCode ? countryToLang[countryCode] : undefined;

    if (!detected && !countryCode) {
      const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
      const firstCode = acceptLang.split(',')[0]?.split('-')[0]?.trim();
      if (firstCode && supported.has(firstCode)) {
        detected = firstCode;
      }
    }

    let countryName: string | null = null;
    if (countryCode) {
      countryName = COUNTRY_NAMES[countryCode] || null;
      if (!countryName) {
        try {
          countryName =
            new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) || countryCode;
        } catch {
          countryName = countryCode;
        }
      }
    }

    res.json({
      language: detected || 'en',
      country: countryName || countryCode || null,
      countryCode: countryCode || null,
      source,
    });
  });

  // --- Auto-Captions Translation & Track Generation Server (10 International Languages) ---
  const captionCache = new Map<string, string>();
  const SUPPORTED_LANGS = new Set(['en', 'sw', 'fr', 'es', 'pt', 'ar', 'zh', 'hi', 'ko', 'de']);
  const TMDB_LOCALE_MAP: Record<string, string> = {
    en: 'en-US',
    sw: 'sw-TZ',
    fr: 'fr-FR',
    es: 'es-ES',
    pt: 'pt-BR',
    ar: 'ar-SA',
    zh: 'zh-CN',
    hi: 'hi-IN',
    ko: 'ko-KR',
    de: 'de-DE',
  };

  const LOCALIZED_BANNER: Record<string, { nowStreaming: string; genrePrefix: string; spokenHint: string }> = {
    en: { nowStreaming: 'Now streaming on NeliPlay', genrePrefix: 'Category', spokenHint: 'Auto Captions Active' },
    sw: { nowStreaming: 'Inaonyeshwa sasa kwenye NeliPlay', genrePrefix: 'Aina Kuu', spokenHint: 'Manukuu ya Kiotomatiki' },
    fr: { nowStreaming: 'Disponible maintenant sur NeliPlay', genrePrefix: 'Genre principal', spokenHint: 'Sous-titres automatiques' },
    es: { nowStreaming: 'Disponible ahora en NeliPlay', genrePrefix: 'Género principal', spokenHint: 'Subtítulos automáticos' },
    pt: { nowStreaming: 'Disponível agora no NeliPlay', genrePrefix: 'Gênero principal', spokenHint: 'Legendas automáticas' },
    ar: { nowStreaming: 'يُعرض الآن على NeliPlay', genrePrefix: 'التصنيف الرئيسي', spokenHint: 'ترجمة تلقائية مفعلة' },
    zh: { nowStreaming: '正在 NeliPlay 热播', genrePrefix: '主要类型', spokenHint: '自动字幕已开启' },
    hi: { nowStreaming: 'अब NeliPlay पर स्ट्रीम हो रहा है', genrePrefix: 'मुख्य शैली', spokenHint: 'ऑटो कैप्शन सक्रिय' },
    ko: { nowStreaming: '지금 NeliPlay에서 스트리밍 중', genrePrefix: '메인 장르', spokenHint: '자동 자막 활성화됨' },
    de: { nowStreaming: 'Jetzt auf NeliPlay streamen', genrePrefix: 'Hauptgenre', spokenHint: 'Automatische Untertitel aktiv' },
  };

  const PHRASE_FALLBACK: Record<string, Record<string, string>> = {
    hi: { hello: 'नमस्ते', welcome: 'स्वागत है', watch: 'देखें', yes: 'हाँ', no: 'नहीं', love: 'प्यार', run: 'भागो', stop: 'रुको', help: 'मदद' },
    ar: { hello: 'مرحباً', welcome: 'أهلاً بك', watch: 'شاهد', yes: 'نعم', no: 'لا', love: 'حب', run: 'اركض', stop: 'توقف', help: 'مساعدة' },
    sw: { hello: 'Habari', welcome: 'Karibu', watch: 'Tazama', yes: 'Ndiyo', no: 'Hapana', love: 'Upendo', run: 'Kimbia', stop: 'Simama', help: 'Msaada' },
    fr: { hello: 'Bonjour', welcome: 'Bienvenue', watch: 'Regarder', yes: 'Oui', no: 'Non', love: 'Amour', run: 'Cours', stop: 'Arrête', help: 'Aide' },
    es: { hello: 'Hola', welcome: 'Bienvenido', watch: 'Ver', yes: 'Sí', no: 'No', love: 'Amor', run: 'Corre', stop: 'Alto', help: 'Ayuda' },
    pt: { hello: 'Olá', welcome: 'Bem-vindo', watch: 'Assistir', yes: 'Sim', no: 'Não', love: 'Amor', run: 'Corre', stop: 'Pare', help: 'Ajuda' },
    zh: { hello: '你好', welcome: '欢迎', watch: '观看', yes: '是', no: '不', love: '爱', run: '快跑', stop: '停下', help: '救命' },
    ko: { hello: '안녕하세요', welcome: '환영합니다', watch: '시청', yes: '네', no: '아니요', love: '사랑', run: '달려', stop: '멈춰', help: '도와줘' },
    de: { hello: 'Hallo', welcome: 'Willkommen', watch: 'Ansehen', yes: 'Ja', no: 'Nein', love: 'Liebe', run: 'Lauf', stop: 'Stopp', help: 'Hilfe' },
  };

  async function translateTextServer(text: string, targetLang: string): Promise<string> {
    const clean = text.trim().slice(0, 800);
    if (!clean || !SUPPORTED_LANGS.has(targetLang) || targetLang === 'en') return clean;
    const cacheKey = `${targetLang}:${clean}`;
    const hit = captionCache.get(cacheKey);
    if (hit) return hit;

    // 1. Try public Google Translate endpoint if not rate-limited
    try {
      const endpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(clean)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const r = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timer);
      if (r.ok) {
        const data = (await r.json()) as unknown[];
        const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[]) : [];
        const translated = segments
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (translated && translated.toLowerCase() !== clean.toLowerCase()) {
          if (captionCache.size > 1500) captionCache.clear();
          captionCache.set(cacheKey, translated);
          return translated;
        }
      }
    } catch {
      // Fallback below
    }

    // 2. Try glossary + localized wrapper fallback so spoken phrases translate deterministically
    const dict = PHRASE_FALLBACK[targetLang];
    if (dict) {
      let replaced = clean;
      for (const [enWord, localWord] of Object.entries(dict)) {
        const re = new RegExp(`\\b${enWord}\\b`, 'gi');
        replaced = replaced.replace(re, localWord);
      }
      if (replaced !== clean) {
        return replaced;
      }
    }
    return clean;
  }

  app.post('/api/captions/translate', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const targetLang = typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim().toLowerCase() : 'en';
    if (!text) {
      res.status(400).json({ error: 'Text is required' });
      return;
    }
    const lang = SUPPORTED_LANGS.has(targetLang) ? targetLang : 'en';
    const translatedText = await translateTextServer(text, lang);
    res.json({ translatedText, targetLang: lang });
  });

  app.get('/api/captions/track/:id/:lang', async (req, res) => {
    const id = String(req.params.id || '').trim().toLowerCase();
    const lang = String(req.params.lang || 'en').trim().toLowerCase();
    const targetLang = SUPPORTED_LANGS.has(lang) ? lang : 'en';
    const { media } = loadCatalogData();
    const item = media.find(
      (m) =>
        m.id.toLowerCase() === id ||
        m.contentId.toLowerCase() === id ||
        m.watchId.toLowerCase() === id
    );
    if (!item) {
      res.status(404).json({ error: 'Title not found' });
      return;
    }

    const banner = LOCALIZED_BANNER[targetLang] || LOCALIZED_BANNER.en;
    let localizedBody = targetLang === 'sw' && item.synopsisSw ? item.synopsisSw : item.synopsisEn;

    // Fetch localized overview from TMDB if configured and non-English/Swahili target
    if (targetLang !== 'en' && item.tmdbId && getTmdbAuth()) {
      const tmdbCacheKey = `tmdb-overview:${item.kind}:${item.tmdbId}:${targetLang}`;
      const cachedOverview = captionCache.get(tmdbCacheKey);
      if (cachedOverview) {
        localizedBody = cachedOverview;
      } else {
        try {
          const tmdbKind = item.kind === 'series' ? 'tv' : 'movie';
          const locale = TMDB_LOCALE_MAP[targetLang] || 'en-US';
          const tmdbData = (await tmdbFetch(`/${tmdbKind}/${item.tmdbId}?language=${locale}`)) as {
            overview?: string;
          };
          if (tmdbData?.overview?.trim()) {
            localizedBody = tmdbData.overview.trim();
            captionCache.set(tmdbCacheKey, localizedBody);
          }
        } catch {
          // Keep existing body fallback
        }
      }
    }

    const sentences = localizedBody
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const translatedSentences =
      targetLang === 'en' || targetLang === 'sw' || localizedBody !== item.synopsisEn
        ? sentences
        : await Promise.all(sentences.map((line) => translateTextServer(line, targetLang)));

    const lines = [
      `${item.title} (${item.year}) — ${banner.nowStreaming}.`,
      ...(translatedSentences.length > 0 ? translatedSentences : [localizedBody]),
      `${banner.genrePrefix}: ${item.genres[0] || 'Cinema'} · ${item.country} (${banner.spokenHint})`,
    ];

    const cues = lines.map((line, idx) => ({
      startSec: idx * 7,
      endSec: idx * 7 + 6.5,
      text: line,
    }));

    res.json({ id: item.id, targetLang, cues });
  });

  // --- Firebase RS256 ID Token Verification & Remote GitHub Raw movies.json Sync ---
  let firebaseCertCache: { certs: Record<string, string>; expiresAt: number } = {
    certs: {},
    expiresAt: 0,
  };

  async function getFirebasePublicCerts(): Promise<Record<string, string>> {
    if (Date.now() < firebaseCertCache.expiresAt && Object.keys(firebaseCertCache.certs).length > 0) {
      return firebaseCertCache.certs;
    }
    const resp = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    );
    if (!resp.ok) throw new Error('Unable to load auth verification certificates');
    const certs = (await resp.json()) as Record<string, string>;
    firebaseCertCache = { certs, expiresAt: Date.now() + 3600 * 1000 };
    return certs;
  }

  async function verifyFirebaseBearerToken(
    authHeader?: string
  ): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
        alg?: string;
        kid?: string;
      };
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        aud?: string;
        iss?: string;
        sub?: string;
        exp?: number;
        email?: string;
        email_verified?: boolean;
      };

      if (header.alg !== 'RS256' || !header.kid) return null;
      const nowSec = Math.floor(Date.now() / 1000);
      if (!payload.exp || payload.exp <= nowSec) return null;
      if (payload.aud !== FIREBASE_PROJECT_ID) return null;
      if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
      if (!payload.sub || !payload.email) return null;

      const certs = await getFirebasePublicCerts();
      const certPem = certs[header.kid];
      if (!certPem) return null;

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${parts[0]}.${parts[1]}`);
      verifier.end();
      const valid = verifier.verify(certPem, Buffer.from(parts[2], 'base64url'));
      if (!valid) return null;

      return {
        uid: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: Boolean(payload.email_verified),
      };
    } catch {
      return null;
    }
  }

  async function validateRemoteJsonUrlSafe(raw: string): Promise<URL | null> {
    let parsed: URL;
    try {
      parsed = new URL(raw.trim());
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return null;
    }
    if (net.isIP(host)) return null;
    try {
      const resolved = await dns.lookup(host);
      if (isPrivateIp(resolved.address)) return null;
    } catch {
      return null;
    }
    return parsed;
  }

  const tmdbRemoteEnrichCache = new Map<
    string,
    { image?: string; backdropImage?: string; synopsisEn?: string; rating?: number; country?: string }
  >();

  async function enrichRemoteMoviesFromTmdb(movies: CatalogMediaRecord[]): Promise<void> {
    if (!getTmdbAuth()) return;
    const candidates = movies.filter((m) => m.tmdbId && (!m.image || !m.backdropImage)).slice(0, 25);
    await Promise.all(
      candidates.map(async (item) => {
        if (!item.tmdbId) return;
        const cacheKey = `${item.kind}:${item.tmdbId}`;
        const cached = tmdbRemoteEnrichCache.get(cacheKey);
        if (cached) {
          if (!item.image && cached.image) item.image = cached.image;
          if (!item.backdropImage && cached.backdropImage) item.backdropImage = cached.backdropImage;
          if (cached.synopsisEn && item.synopsisEn.includes('Now streaming on NeliPlay.')) {
            item.synopsisEn = cached.synopsisEn;
          }
          if (cached.rating) item.rating = cached.rating;
          return;
        }
        try {
          const endpointKind = item.kind === 'series' ? 'tv' : 'movie';
          const data = (await tmdbFetch(`/${endpointKind}/${item.tmdbId}?language=en-US`)) as {
            poster_path?: string | null;
            backdrop_path?: string | null;
            overview?: string;
            vote_average?: number;
          };
          const enriched = {
            image: data.poster_path ? `${TMDB_IMG_POSTER}${data.poster_path}` : undefined,
            backdropImage: data.backdrop_path
              ? `${TMDB_IMG_BACKDROP}${data.backdrop_path}`
              : data.poster_path
              ? `${TMDB_IMG_BACKDROP}${data.poster_path}`
              : undefined,
            synopsisEn: data.overview?.trim(),
            rating:
              typeof data.vote_average === 'number' && data.vote_average > 0
                ? Number(data.vote_average.toFixed(1))
                : undefined,
          };
          tmdbRemoteEnrichCache.set(cacheKey, enriched);
          if (!item.image && enriched.image) item.image = enriched.image;
          if (!item.backdropImage && enriched.backdropImage) item.backdropImage = enriched.backdropImage;
          if (enriched.synopsisEn && item.synopsisEn.includes('Now streaming on NeliPlay.')) {
            item.synopsisEn = enriched.synopsisEn;
          }
          if (enriched.rating) item.rating = enriched.rating;
        } catch {
          // Non-fatal enrichment error
        }
      })
    );
  }

  // Old raw GitHub movie.json sync is intentionally disconnected
  async function syncRemoteMoviesJson(_force = false): Promise<void> {
    remoteSyncCache = {
      url: '',
      fetchedAt: Date.now(),
      streamDomains: {},
      movies: [],
      error: null,
    };
  }

  function resolveAuthorizedAdminEmail(
    runtime: RuntimeAdminStore,
    verifiedUser: { email: string; emailVerified: boolean }
  ): { authorized: boolean; adminEmail: string } {
    const envAdmin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (envAdmin) {
      return { authorized: verifiedUser.email === envAdmin, adminEmail: envAdmin };
    }
    if (runtime.claimedAdminEmail) {
      return {
        authorized: verifiedUser.email === runtime.claimedAdminEmail.toLowerCase(),
        adminEmail: runtime.claimedAdminEmail,
      };
    }
    if (verifiedUser.emailVerified) {
      const updated: RuntimeAdminStore = {
        ...runtime,
        claimedAdminEmail: verifiedUser.email,
      };
      saveRuntimeAdminStore(updated);
      return { authorized: true, adminEmail: verifiedUser.email };
    }
    return { authorized: false, adminEmail: '' };
  }

  function computeCatalogCounts(media: CatalogMediaRecord[]) {
    let movies = 0;
    let series = 0;
    let anime = 0;
    let shortDramas = 0;
    let swahiliNarrated = 0;
    let totalEpisodes = 0;
    for (const m of media) {
      if (m.swahiliNarrated) swahiliNarrated += 1;
      const cType = m.contentType || (m.kind === 'series' ? 'series' : 'movie');
      if (cType === 'anime') anime += 1;
      else if (cType === 'short_drama') shortDramas += 1;
      else if (cType === 'series') series += 1;
      else movies += 1;
      totalEpisodes += m.episodes?.length || 0;
    }
    return {
      total: media.length,
      movies,
      series,
      anime,
      shortDramas,
      swahiliNarrated,
      totalEpisodes,
    };
  }

  // Homepage / lightweight initial catalog (never sends thousands of Hongniu rows at once)
  app.get('/api/catalog', (_req, res) => {
    const data = loadCatalogData();
    const counts = computeCatalogCounts(data.media);

    const protectedAndCustom = data.media.filter((m) => m.sourceProvider !== 'hongniu');
    const hongniuItems = data.media
      .filter((m) => m.sourceProvider === 'hongniu')
      .slice()
      .sort((a, b) => {
        const ta = a.translationStatus === 'translated' ? 1 : 0;
        const tb = b.translationStatus === 'translated' ? 1 : 0;
        if (ta !== tb) return tb - ta;
        const tmdbA = a.tmdbId ? 1 : 0;
        const tmdbB = b.tmdbId ? 1 : 0;
        if (tmdbA !== tmdbB) return tmdbB - tmdbA;
        if ((b.year || 0) !== (a.year || 0)) return (b.year || 0) - (a.year || 0);
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });

    // Curated balanced preview across movies, series, anime, and short dramas for fast initial paint
    const pickTop = (type: ServerContentType, cap: number) =>
      hongniuItems.filter((m) => m.contentType === type).slice(0, cap);

    const balancedPreview = [
      ...protectedAndCustom,
      ...pickTop('short_drama', 36),
      ...pickTop('anime', 36),
      ...pickTop('series', 36),
      ...pickTop('movie', 48),
    ];

    const seen = new Set<string>();
    const media = balancedPreview.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });

    res.json({
      streamDomains: data.streamDomains || {},
      cast: data.cast || {},
      media,
      liveChannels: data.liveChannels,
      counts,
      totalCatalogCount: data.media.length,
      syncedAt: loadHongniuSyncState().lastSyncedAt || Date.now(),
    });
  });

  // Backend paginated browse & search endpoint across full catalogue (base + custom + Hongniu)
  app.get('/api/catalog/browse', (req, res) => {
    const data = loadCatalogData();
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(60, Math.max(6, Number(req.query.limit || 24) || 24));
    const contentType = String(req.query.contentType || 'all').trim().toLowerCase();
    const genre = String(req.query.genre || 'All').trim();
    const country = String(req.query.country || 'All').trim();
    const year = String(req.query.year || 'All').trim();
    const audio = String(req.query.audio || 'all').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const categoryItems = data.media.filter((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      if (contentType === 'movie' && cType !== 'movie') return false;
      if (contentType === 'series' && cType !== 'series') return false;
      if (contentType === 'anime' && cType !== 'anime') return false;
      if (contentType === 'short_drama' && cType !== 'short_drama') return false;
      if (contentType === 'swahili' && !item.swahiliNarrated) return false;
      return true;
    });

    const countryCounts: Record<string, number> = {};
    const genreCounts: Record<string, number> = {};
    const yearCounts: Record<string, number> = {};
    for (const item of categoryItems) {
      if (item.country) {
        countryCounts[item.country] = (countryCounts[item.country] || 0) + 1;
      }
      const primaryGenre = item.genres[0];
      if (primaryGenre) {
        genreCounts[primaryGenre] = (genreCounts[primaryGenre] || 0) + 1;
      }
      if (item.year) {
        const y = String(item.year);
        yearCounts[y] = (yearCounts[y] || 0) + 1;
      }
    }

    const facets = {
      countries: [
        'All',
        ...Object.keys(countryCounts).sort(
          (a, b) => countryCounts[b] - countryCounts[a] || a.localeCompare(b)
        ),
      ],
      genres: [
        'All',
        ...Object.keys(genreCounts).sort(
          (a, b) => genreCounts[b] - genreCounts[a] || a.localeCompare(b)
        ),
      ],
      years: [
        'All',
        ...Object.keys(yearCounts).sort((a, b) => Number(b) - Number(a)),
      ],
    };

    const filtered = categoryItems.filter((item) => {
      if (genre !== 'All' && !item.genres.some((g) => g.toLowerCase() === genre.toLowerCase())) {
        return false;
      }
      if (country !== 'All' && item.country.toLowerCase() !== country.toLowerCase()) {
        return false;
      }
      if (year !== 'All' && String(item.year) !== year) {
        return false;
      }
      if (audio === 'swahili' && !item.swahiliNarrated) return false;
      if (audio === 'original' && item.swahiliNarrated) return false;

      if (q) {
        const matches =
          item.title.toLowerCase().includes(q) ||
          (item.originalTitle || '').toLowerCase().includes(q) ||
          item.contentId.toLowerCase().includes(q) ||
          item.watchId.toLowerCase().includes(q) ||
          item.country.toLowerCase().includes(q) ||
          item.genres.some((g) => g.toLowerCase().includes(q)) ||
          (item.synopsisEn || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const items = filtered.slice(start, start + limit);

    res.json({
      items,
      page: safePage,
      limit,
      total,
      totalPages,
      hasMore: safePage < totalPages,
      facets,
      counts: computeCatalogCounts(data.media),
    });
  });

  // Lookup full single item (including all episodes) by token for deep links & details
  app.get('/api/catalog/item/:token', (req, res) => {
    const rawToken = String(req.params.token || '').trim();
    if (!rawToken) {
      res.status(400).json({ error: 'Missing item token' });
      return;
    }
    const { media } = loadCatalogData();
    const found = findMediaByDeepLinkToken(media, rawToken);
    if (!found) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }
    res.json({ item: found });
  });

  // Shared Android App Compatible Unified API Schema (paginated)
  app.get('/api/v1/android/catalog', (req, res) => {
    const origin = getBaseUrl(req);
    const data = loadCatalogData();
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(100, Math.max(10, Number(req.query.limit || 40) || 40));
    const contentType = String(req.query.contentType || 'all').trim().toLowerCase();

    const filtered =
      contentType === 'all'
        ? data.media
        : data.media.filter((m) => (m.contentType || m.kind) === contentType);

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (Math.min(page, totalPages) - 1) * limit;
    const slice = filtered.slice(start, start + limit);

    res.json({
      schemaVersion: '1.0',
      platform: 'neliplay-shared',
      page: Math.min(page, totalPages),
      limit,
      total,
      totalPages,
      counts: computeCatalogCounts(data.media),
      items: slice.map((m) => ({
        id: m.id,
        contentId: m.contentId,
        sourceId: m.sourceId || null,
        watchId: m.watchId,
        shareId: m.shareId,
        watchUrl: `${origin}/watch/${m.watchId}?s=${m.shareId}`,
        shareUrl: `${origin}/watch/${m.watchId}?s=${m.shareId}`,
        tmdbId: m.tmdbId || null,
        contentType: m.contentType || m.kind,
        kind: m.kind,
        category: m.categoryLabel || m.genres[0] || 'Drama',
        genres: m.genres,
        title: m.title,
        originalTitle: m.originalTitle || null,
        synopsisEn: m.synopsisEn,
        originalSynopsis: m.originalSynopsis || null,
        poster: m.image || null,
        backdrop: m.backdropImage || m.image || null,
        year: m.year,
        country: m.country,
        language: m.language,
        swahiliNarrated: Boolean(m.swahiliNarrated),
        rating: m.rating,
        streamUrl: m.streamUrl || null,
        audioTracks: m.audioTracks || [],
        episodes: (m.episodes || []).map((ep) => ({
          id: ep.id,
          season: ep.season,
          seasonName: ep.seasonName || `Season ${ep.season}`,
          number: ep.number,
          titleEn: ep.titleEn,
          originalTitle: ep.originalTitle || null,
          streamUrl: ep.streamUrl || m.streamUrl || null,
          posterImage: ep.posterImage || m.image || null,
        })),
        videoAspectRatio: m.videoAspectRatio || '16:9',
        adConfig: m.adConfig || {
          hasEmbeddedAd: false,
          adDurationSeconds: 0,
          skipWindowSeconds: 60,
          skipTargetSeconds: 0,
        },
        translationStatus: m.translationStatus || 'not_needed',
        rightsVerified: Boolean(m.rightsVerified),
        rightsStatus: m.rightsStatus || 'provider_api',
        visibility: m.visibility || 'public',
        sourceProvider: m.sourceProvider || 'neliplay-core',
      })),
    });
  });

  // Genuine measured client telemetry (no fabricated numbers)
  app.post('/api/telemetry/event', (req, res) => {
    const body = req.body as {
      type?: 'play' | 'playback_error' | 'download_success' | 'download_error';
      mediaId?: string;
      detail?: string;
    };
    const allowed = new Set(['play', 'playback_error', 'download_success', 'download_error']);
    if (!body?.type || !allowed.has(body.type) || !body?.mediaId) {
      res.status(400).json({ error: 'Invalid telemetry event' });
      return;
    }
    const telemetry = loadTelemetryStore();
    if (body.type === 'play') {
      telemetry.totalPlays += 1;
      telemetry.viewCountsById[body.mediaId] = (telemetry.viewCountsById[body.mediaId] || 0) + 1;
    } else if (body.type === 'playback_error') {
      telemetry.playbackErrors += 1;
    } else if (body.type === 'download_error') {
      telemetry.downloadErrors += 1;
    }
    telemetry.recentEvents.unshift({
      type: body.type,
      mediaId: String(body.mediaId).slice(0, 80),
      detail: body.detail ? String(body.detail).slice(0, 200) : undefined,
      timestamp: Date.now(),
    });
    saveTelemetryStore(telemetry);
    res.json({ ok: true });
  });

  async function requireAdmin(req: express.Request, res: express.Response): Promise<{ adminEmail: string; runtime: RuntimeAdminStore } | null> {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Authentication required. Sign in with Google first.' });
      return null;
    }
    const runtime = loadRuntimeAdminStore();
    const { authorized, adminEmail } = resolveAuthorizedAdminEmail(runtime, verified);
    if (!authorized) {
      res.status(403).json({
        error: `Admin access is restricted to ${adminEmail || 'the owner account'}.`,
      });
      return null;
    }
    return { adminEmail, runtime };
  }

  app.get('/api/admin/config', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const base = loadBaseCatalogData();
    const syncState = loadHongniuSyncState();
    res.json({
      authorized: true,
      adminEmail: authCtx.adminEmail,
      rawMoviesUrl: '',
      legacyMovieJsonDisconnected: true,
      streamDomains: {
        ...(base.streamDomains || {}),
        ...(authCtx.runtime.streamDomains || {}),
      },
      customMovies: authCtx.runtime.customMovies,
      lastRemoteSyncAt: syncState.lastSyncedAt,
      remoteMovieCount: syncState.importedCount,
      remoteSyncError: syncState.lastError,
    });
  });

  app.post('/api/admin/config', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const runtime = authCtx.runtime;

    const body = req.body as {
      streamDomains?: Record<string, string>;
      customMovies?: CustomMovieDraft[];
    };

    if (body.streamDomains && typeof body.streamDomains === 'object') {
      const cleanedDomains: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.streamDomains)) {
        if (!/^[a-z0-9_-]{1,32}$/i.test(k)) continue;
        const safeDomain = sanitizeHttpUrl(String(v || ''));
        if (safeDomain) {
          cleanedDomains[k] = safeDomain.replace(/\/+$/, '');
        }
      }
      runtime.streamDomains = { ...runtime.streamDomains, ...cleanedDomains };
    }

    if (Array.isArray(body.customMovies)) {
      runtime.customMovies = body.customMovies
        .slice(0, 300)
        .filter((m) => m && typeof m.title === 'string' && typeof m.streamUrl === 'string')
        .map((m) => {
          const orderNum =
            typeof m.order === 'number'
              ? m.order
              : typeof m.number === 'number'
              ? m.number
              : undefined;
          const langSpec = resolveLanguageSpec(m as unknown as Record<string, unknown>);
          return {
            id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `adm-${Date.now()}`,
            order: orderNum,
            number: orderNum,
            title: m.title.trim().slice(0, 140),
            streamUrl: sanitizeHttpUrl(m.streamUrl) || '',
            streamDomainKey:
              typeof m.streamDomainKey === 'string' ? m.streamDomainKey.trim().slice(0, 32) : undefined,
            streamPath: typeof m.streamPath === 'string' ? m.streamPath.trim().slice(0, 300) : undefined,
            tmdbUrl: sanitizeHttpUrl(m.tmdbUrl),
            imdbUrl: sanitizeHttpUrl(m.imdbUrl),
            tmdbId: typeof m.tmdbId === 'number' ? m.tmdbId : undefined,
            imdbId: typeof m.imdbId === 'string' ? m.imdbId.trim().slice(0, 24) : undefined,
            genre: typeof m.genre === 'string' && m.genre.trim() ? m.genre.trim() : 'Drama',
            country: typeof m.country === 'string' && m.country.trim() ? m.country.trim() : 'USA',
            year: typeof m.year === 'number' ? m.year : 2026,
            lang: typeof m.lang === 'string' ? m.lang.trim().toLowerCase().slice(0, 16) : undefined,
            language: langSpec.language,
            swahiliNarrated: langSpec.swahiliNarrated,
            posterImage: sanitizeHttpUrl(m.posterImage),
          };
        })
        .filter((m) => Boolean(m.streamUrl));
    }

    runtime.rawMoviesUrl = '';
    saveRuntimeAdminStore(runtime);
    const base = loadBaseCatalogData();
    const syncState = loadHongniuSyncState();

    res.json({
      authorized: true,
      adminEmail: authCtx.adminEmail,
      rawMoviesUrl: '',
      legacyMovieJsonDisconnected: true,
      streamDomains: {
        ...(base.streamDomains || {}),
        ...(runtime.streamDomains || {}),
      },
      customMovies: runtime.customMovies,
      lastRemoteSyncAt: syncState.lastSyncedAt,
      remoteMovieCount: syncState.importedCount,
      remoteSyncError: syncState.lastError,
    });
  });

  // Comprehensive Admin Dashboard Diagnostics, Analytics, Catalogue Filter, Sync & Translation Controls
  app.get('/api/admin/dashboard', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;

    const allCatalog = loadCatalogData({ includeHidden: true });
    const counts = computeCatalogCounts(allCatalog.media);
    const syncState = loadHongniuSyncState();
    const translationStats = getTranslationStatusSnapshot();
    const telemetry = loadTelemetryStore();

    // Duplicate & incomplete metadata detection
    const seenTitleYear = new Map<string, string[]>();
    const duplicateIds: string[] = [];
    const incompleteIds: string[] = [];
    for (const m of allCatalog.media) {
      const key = `${m.title.trim().toLowerCase()}::${m.year}`;
      const list = seenTitleYear.get(key) || [];
      list.push(m.id);
      seenTitleYear.set(key, list);
      if (list.length > 1) duplicateIds.push(m.id);
      if (!m.image || !m.synopsisEn || !m.streamUrl || containsChinese(m.title)) {
        incompleteIds.push(m.id);
      }
    }

    // Optional filtered slice for admin table
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(50, Math.max(10, Number(req.query.limit || 25) || 25));
    const q = String(req.query.q || '').trim().toLowerCase();
    const filterType = String(req.query.contentType || 'all').trim().toLowerCase();
    const filterSource = String(req.query.source || 'all').trim().toLowerCase();
    const filterLang = String(req.query.lang || 'all').trim().toLowerCase();
    const filterDiagnostic = String(req.query.diagnostic || 'all').trim().toLowerCase();

    const dupSet = new Set(duplicateIds);
    const incSet = new Set(incompleteIds);

    const filtered = allCatalog.media.filter((m) => {
      const cType = m.contentType || m.kind;
      if (filterType !== 'all' && cType !== filterType) return false;
      if (filterSource === 'swahili' && !m.swahiliNarrated) return false;
      if (filterSource === 'hongniu' && m.sourceProvider !== 'hongniu') return false;
      if (filterSource === 'custom' && m.sourceProvider === 'hongniu') return false;
      if (filterLang === 'sw' && !m.swahiliNarrated) return false;
      if (filterLang === 'zh_untranslated' && !containsChinese(m.title)) return false;
      if (filterDiagnostic === 'duplicates' && !dupSet.has(m.id)) return false;
      if (filterDiagnostic === 'incomplete' && !incSet.has(m.id)) return false;
      if (filterDiagnostic === 'embedded_ad' && !m.adConfig?.hasEmbeddedAd) return false;
      if (q) {
        const hit =
          m.title.toLowerCase().includes(q) ||
          (m.originalTitle || '').toLowerCase().includes(q) ||
          m.contentId.toLowerCase().includes(q) ||
          m.watchId.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (Math.min(page, totalPages) - 1) * limit;

    res.json({
      authorized: true,
      adminEmail: authCtx.adminEmail,
      legacyMovieJsonDisconnected: true,
      tmdbConfigured: Boolean(getTmdbAuth()),
      counts,
      syncState,
      translationStats,
      telemetry,
      diagnostics: {
        duplicateCount: duplicateIds.length,
        incompleteCount: incompleteIds.length,
        embeddedAdCount: allCatalog.media.filter((m) => m.adConfig?.hasEmbeddedAd).length,
      },
      items: {
        list: filtered.slice(start, start + limit),
        page: Math.min(page, totalPages),
        limit,
        total,
        totalPages,
      },
    });
  });

  app.post('/api/admin/hongniu/health-check', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const syncState: HongniuSyncState = await runDomainHealthChecks();
    res.json({ ok: true, syncState });
  });

  app.post('/api/admin/hongniu/sync', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const body = req.body as {
      mode?: 'bootstrap' | 'incremental' | 'full' | 'retry_failed' | 'manual_page';
      startPage?: number;
      maxPages?: number;
      hours?: number;
      scheduledSyncEnabled?: boolean;
    };
    if (typeof body.scheduledSyncEnabled === 'boolean') {
      const current = loadHongniuSyncState();
      current.scheduledSyncEnabled = body.scheduledSyncEnabled;
      saveHongniuSyncState(current);
      if (!body.mode) {
        res.json({ ok: true, syncState: current });
        return;
      }
    }
    const mode = body.mode || 'incremental';
    const syncState = await syncHongniuPages({
      mode,
      startPage: body.startPage,
      maxPages: Math.min(50, Math.max(1, body.maxPages || 10)),
      hours: body.hours || 24,
      tmdbFetch: getTmdbAuth() ? tmdbFetch : null,
    });
    res.json({ ok: true, syncState });
  });

  app.post('/api/admin/translate/run', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const body = req.body as { limit?: number; retryFailed?: boolean };
    const result = await runBackgroundTranslationPass({
      limit: Math.min(100, Math.max(1, body.limit || 40)),
      retryFailed: Boolean(body.retryFailed),
      tmdbFetch: getTmdbAuth() ? tmdbFetch : null,
    });
    res.json({
      ok: true,
      result,
      translationStats: getTranslationStatusSnapshot(),
    });
  });

  app.post('/api/admin/item/override', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const body = req.body as {
      id?: string;
      title?: string;
      synopsisEn?: string;
      contentType?: ServerContentType;
      genres?: string[];
      tmdbId?: number | null;
      visibility?: 'public' | 'hidden';
      rightsVerified?: boolean;
      rightsStatus?: 'verified' | 'provider_api' | 'restricted';
      videoAspectRatio?: '16:9' | '9:16' | 'auto';
      adConfig?: Partial<ServerAdConfig>;
    };
    const id = String(body.id || '').trim();
    if (!id) {
      res.status(400).json({ error: 'Item id is required' });
      return;
    }

    const overrides = loadAdminOverrides();
    const existing = overrides[id] || { updatedAt: Date.now() };
    const nextOverride: AdminItemOverride = {
      ...existing,
      updatedAt: Date.now(),
    };

    if (typeof body.title === 'string' && body.title.trim()) {
      nextOverride.title = body.title.trim().slice(0, 180);
      const tCache = loadTranslationCache();
      const hnStore = loadHongniuCatalogueStore();
      const target = hnStore[id];
      if (target) {
        tCache[id] = {
          sourceHash: computeTranslationSourceHash(target),
          originalTitle: target.originalTitle || target.title,
          translatedTitle: nextOverride.title,
          originalSynopsis: target.originalSynopsis,
          translatedSynopsis: body.synopsisEn?.trim() || target.synopsisEn,
          provider: 'manual',
          updatedAt: Date.now(),
        };
        saveTranslationCache(tCache);
        target.title = nextOverride.title;
        if (body.synopsisEn?.trim()) target.synopsisEn = body.synopsisEn.trim();
        target.translationStatus = 'translated';
        target.translationSource = 'manual';
        saveHongniuCatalogueStore(hnStore);
      }
    }
    if (typeof body.synopsisEn === 'string' && body.synopsisEn.trim()) {
      nextOverride.synopsisEn = body.synopsisEn.trim().slice(0, 1200);
    }
    if (body.contentType) nextOverride.contentType = body.contentType;
    if (Array.isArray(body.genres) && body.genres.length > 0) {
      nextOverride.genres = body.genres.slice(0, 4);
    }
    if (typeof body.tmdbId === 'number' && body.tmdbId > 0) {
      nextOverride.tmdbId = body.tmdbId;
      nextOverride.tmdbStatus = 'manual';
    }
    if (body.visibility === 'public' || body.visibility === 'hidden') {
      nextOverride.visibility = body.visibility;
    }
    if (typeof body.rightsVerified === 'boolean') {
      nextOverride.rightsVerified = body.rightsVerified;
      nextOverride.rightsStatus = body.rightsVerified ? 'verified' : 'restricted';
    }
    if (body.rightsStatus) nextOverride.rightsStatus = body.rightsStatus;
    if (body.videoAspectRatio) nextOverride.videoAspectRatio = body.videoAspectRatio;
    if (body.adConfig && typeof body.adConfig === 'object') {
      const prevAd = existing.adConfig || {
        hasEmbeddedAd: false,
        adDurationSeconds: 330,
        skipWindowSeconds: 60,
        skipTargetSeconds: 330,
      };
      nextOverride.adConfig = {
        hasEmbeddedAd: Boolean(body.adConfig.hasEmbeddedAd),
        adDurationSeconds: Math.max(0, Number(body.adConfig.adDurationSeconds ?? prevAd.adDurationSeconds) || 0),
        skipWindowSeconds: Math.max(5, Number(body.adConfig.skipWindowSeconds ?? prevAd.skipWindowSeconds) || 60),
        skipTargetSeconds: Math.max(0, Number(body.adConfig.skipTargetSeconds ?? prevAd.skipTargetSeconds) || 0),
      };
    }

    overrides[id] = nextOverride;
    saveAdminOverrides(overrides);
    res.json({ ok: true, id, override: nextOverride });
  });

  app.get('/api/tmdb/status', (_req, res) => {
    res.json({ configured: Boolean(getTmdbAuth()) });
  });

  let tmdbDiscoverCache: {
    expiresAt: number;
    payload: {
      configured: boolean;
      items: ReturnType<typeof formatTmdbSummary>[];
      latestTmdbIds: number[];
      latestMovieTitles: string[];
    };
  } | null = null;

  app.get('/api/tmdb/discover', async (_req, res) => {
    if (!getTmdbAuth()) {
      res.json({ configured: false, items: [], latestTmdbIds: [], latestMovieTitles: [] });
      return;
    }
    if (tmdbDiscoverCache && Date.now() < tmdbDiscoverCache.expiresAt) {
      res.json(tmdbDiscoverCache.payload);
      return;
    }
    try {
      const [nowPlayingData, trendingMoviesData, popularMoviesData, trendingAllData] =
        await Promise.all([
          tmdbFetch('/movie/now_playing?language=en-US&page=1') as Promise<{ results?: TmdbRawItem[] }>,
          tmdbFetch('/trending/movie/day?language=en-US') as Promise<{ results?: TmdbRawItem[] }>,
          tmdbFetch('/movie/popular?language=en-US&page=1') as Promise<{ results?: TmdbRawItem[] }>,
          tmdbFetch('/trending/all/week?language=en-US') as Promise<{ results?: TmdbRawItem[] }>,
        ]);

      const combined = new Map<string, ReturnType<typeof formatTmdbSummary>>();
      const latestTmdbIdSet = new Set<number>();
      const latestTitleSet = new Set<string>();

      const pushMovie = (raw: TmdbRawItem, isHeroPriority = false) => {
        if (!raw || raw.adult) return;
        const item = formatTmdbSummary(raw, 'movie');
        latestTmdbIdSet.add(raw.id);
        if (item.title) latestTitleSet.add(item.title);
        if (!combined.has(item.id)) {
          combined.set(item.id, { ...item, featured: isHeroPriority, isNew: true });
        }
      };

      (nowPlayingData.results || []).slice(0, 14).forEach((raw, idx) => pushMovie(raw, idx < 6));
      (trendingMoviesData.results || []).slice(0, 14).forEach((raw, idx) => pushMovie(raw, idx < 4));
      (popularMoviesData.results || []).slice(0, 10).forEach((raw) => pushMovie(raw, false));
      (trendingAllData.results || [])
        .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
        .slice(0, 8)
        .forEach((raw) => {
          const item = formatTmdbSummary(raw);
          latestTmdbIdSet.add(raw.id);
          if (item.title) latestTitleSet.add(item.title);
          if (!combined.has(item.id)) combined.set(item.id, item);
        });

      const currentYear = new Date().getFullYear();
      const sortedItems = Array.from(combined.values()).sort((a, b) => {
        const aNew = a.year >= currentYear - 1 ? 1 : 0;
        const bNew = b.year >= currentYear - 1 ? 1 : 0;
        if (aNew !== bNew) return bNew - aNew;
        if (b.year !== a.year) return b.year - a.year;
        return b.rating - a.rating;
      });

      const payload = {
        configured: true,
        items: sortedItems,
        latestTmdbIds: Array.from(latestTmdbIdSet),
        latestMovieTitles: Array.from(latestTitleSet),
      };
      tmdbDiscoverCache = {
        expiresAt: Date.now() + 20 * 60 * 1000,
        payload,
      };
      res.json(payload);
    } catch (error) {
      res.status(502).json({
        configured: true,
        error: error instanceof Error ? error.message : 'Failed to fetch TMDB catalog',
        items: [],
        latestTmdbIds: [],
        latestMovieTitles: [],
      });
    }
  });

  app.get('/api/tmdb/search', async (req, res) => {
    if (!getTmdbAuth()) {
      res.json({ configured: false, items: [] });
      return;
    }
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ configured: true, items: [] });
      return;
    }
    try {
      const data = (await tmdbFetch(
        `/search/multi?query=${encodeURIComponent(q)}&include_adult=false&language=en-US&page=1`
      )) as { results?: TmdbRawItem[] };
      const items = (data.results || [])
        .filter((r) => (r.media_type === 'movie' || r.media_type === 'tv') && (r.poster_path || r.backdrop_path))
        .slice(0, 16)
        .map((r) => formatTmdbSummary(r));
      res.json({ configured: true, items });
    } catch (error) {
      res.status(502).json({
        configured: true,
        error: error instanceof Error ? error.message : 'Search failed',
        items: [],
      });
    }
  });

  app.get('/api/tmdb/details/:kind/:tmdbId', async (req, res) => {
    if (!getTmdbAuth()) {
      res.json({ configured: false });
      return;
    }
    const kind = req.params.kind === 'series' ? 'tv' : 'movie';
    const tmdbId = Number(req.params.tmdbId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      res.status(400).json({ error: 'Invalid TMDB ID' });
      return;
    }
    try {
      const details = (await tmdbFetch(
        `/${kind}/${tmdbId}?append_to_response=credits,similar&language=en-US`
      )) as {
        id: number;
        title?: string;
        name?: string;
        overview?: string;
        poster_path?: string | null;
        backdrop_path?: string | null;
        release_date?: string;
        first_air_date?: string;
        runtime?: number;
        episode_run_time?: number[];
        number_of_seasons?: number;
        number_of_episodes?: number;
        vote_average?: number;
        vote_count?: number;
        genres?: { id: number; name: string }[];
        production_countries?: { name: string }[];
        original_language?: string;
        credits?: {
          cast?: {
            id: number;
            name: string;
            character?: string;
            profile_path?: string | null;
          }[];
        };
        similar?: { results?: TmdbRawItem[] };
      };
      const cast = (details.credits?.cast || []).slice(0, 6).map((c) => ({
        id: `tmdb-cast-${c.id}`,
        name: c.name,
        roleSw: c.character || 'Mwigizaji',
        roleEn: c.character || 'Cast',
        profileImage: c.profile_path ? `${TMDB_IMG_PROFILE}${c.profile_path}` : undefined,
        palette: ['#27272A', '#18181B'] as [string, string],
      }));
      let episodes: {
        id: string;
        season: number;
        number: number;
        titleSw: string;
        titleEn: string;
        durationMinutes: number;
        synopsisSw: string;
        synopsisEn: string;
      }[] = [];
      if (kind === 'tv') {
        try {
          const season1 = (await tmdbFetch(`/tv/${tmdbId}/season/1?language=en-US`)) as {
            episodes?: {
              id: number;
              episode_number: number;
              name: string;
              overview?: string;
              runtime?: number;
            }[];
          };
          episodes = (season1.episodes || []).slice(0, 12).map((ep) => ({
            id: `tmdb-${tmdbId}-s1e${ep.episode_number}`,
            season: 1,
            number: ep.episode_number,
            titleSw: ep.name || `Kipindi ${ep.episode_number}`,
            titleEn: ep.name || `Episode ${ep.episode_number}`,
            durationMinutes: ep.runtime || details.episode_run_time?.[0] || 45,
            synopsisSw: ep.overview || 'Tazama kipindi hiki kwenye NeliPlay.',
            synopsisEn: ep.overview || 'Stream this episode on NeliPlay.',
          }));
        } catch {
          episodes = [];
        }
      }
      const runtimeMin =
        kind === 'movie' ? details.runtime || 110 : details.episode_run_time?.[0] || 45;
      const hours = Math.floor(runtimeMin / 60);
      const mins = runtimeMin % 60;
      const durationLabel =
        kind === 'movie'
          ? hours > 0
            ? `${hours}h ${mins}m`
            : `${mins}m`
          : `S${details.number_of_seasons || 1} · ${details.number_of_episodes || episodes.length || 10} Ep`;
      const similar = (details.similar?.results || [])
        .filter((s) => s.poster_path || s.backdrop_path)
        .slice(0, 4)
        .map((s) => formatTmdbSummary(s, kind === 'tv' ? 'series' : 'movie'));
      res.json({
        configured: true,
        item: {
          id: `tmdb-${kind === 'tv' ? 'series' : 'movie'}-${details.id}`,
          contentId: `TMDB-${details.id}`,
          watchId: `W-${details.id}`,
          shareId: `S-${details.id}`,
          tmdbId: details.id,
          kind: kind === 'tv' ? 'series' : 'movie',
          title: details.title || details.name || 'Untitled',
          year: Number((details.release_date || details.first_air_date || '2025').slice(0, 4)) || 2025,
          country: details.production_countries?.[0]?.name || 'USA',
          genres: (details.genres || []).map((g) => g.name).slice(0, 3),
          language: (details.original_language || 'en').toUpperCase(),
          swahiliNarrated: details.original_language === 'sw',
          rating: Number((details.vote_average || 7.5).toFixed(1)),
          votes:
            (details.vote_count || 0) >= 1000
              ? `${((details.vote_count || 0) / 1000).toFixed(1)}k`
              : String(details.vote_count || 0),
          durationMinutes: runtimeMin,
          durationLabel,
          ageRating: '13+',
          synopsisSw: details.overview || 'Maelezo yanapatikana kupitia TMDB.',
          synopsisEn: details.overview || 'Synopsis provided by TMDB.',
          image: details.poster_path ? `${TMDB_IMG_POSTER}${details.poster_path}` : undefined,
          backdropImage: details.backdrop_path
            ? `${TMDB_IMG_BACKDROP}${details.backdrop_path}`
            : details.poster_path
            ? `${TMDB_IMG_BACKDROP}${details.poster_path}`
            : undefined,
          artworkTheme: {
            gradientFrom: '#18181B',
            gradientVia: '#27272A',
            gradientTo: '#0A0A0C',
            accent: '#F41E83',
            motif: 'horizon',
          },
          cast,
          episodes: kind === 'tv' ? episodes : undefined,
          subtitles: [
            {
              startSec: 0,
              endSec: 12,
              sw: `${details.title || details.name} — NeliPlay Cinema.`,
              en: `${details.title || details.name} — NeliPlay Cinema.`,
            },
          ],
        },
        similar,
      });
    } catch (error) {
      res.status(502).json({
        configured: true,
        error: error instanceof Error ? error.message : 'Failed to fetch TMDB details',
      });
    }
  });

  // --- Cinematic Trailer Lookup via TMDB + Direct YouTube Search (cached 12h) ---
  interface TmdbVideoEntry {
    key?: string;
    site?: string;
    type?: string;
    official?: boolean;
    name?: string;
  }

  interface TrailerPayload {
    configured: boolean;
    available: boolean;
    youtubeKey: string | null;
    youtubeKeys: string[];
    videoName: string | null;
    videoType: string | null;
    source: 'tmdb' | 'youtube-direct' | 'none';
    tmdbId: number | null;
  }

  const tmdbTrailerCache = new Map<string, { expiresAt: number; payload: TrailerPayload }>();

  function rankYoutubeVideos(videos: TmdbVideoEntry[] = []): TmdbVideoEntry[] {
    const yt = videos.filter((v) => v.site === 'YouTube' && Boolean(v.key));
    const score = (v: TmdbVideoEntry) => {
      let s = 0;
      if (v.type === 'Trailer') s += 100;
      else if (v.type === 'Teaser') s += 70;
      else if (v.type === 'Clip') s += 40;
      else s += 10;
      if (v.official) s += 30;
      return s;
    };
    return yt.slice().sort((a, b) => score(b) - score(a));
  }

  async function searchYoutubeTrailerKeysDirect(title: string, year?: number): Promise<string[]> {
    const cleanTitle = title
      .replace(/\s*[\[(](?:swahili|hd|4k|dubbed|subbed|full\s*movie|\d{4})[\])]/gi, '')
      .replace(/[^\p{L}\p{N}\s:'-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanTitle) return [];

    const query = `${cleanTitle}${year && year > 1950 ? ` ${year}` : ''} official trailer`;
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(searchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!resp.ok) return [];
      const html = await resp.text();
      const ids: string[] = [];
      const seen = new Set<string>();
      const rendererRe = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/g;
      let match: RegExpExecArray | null;
      while ((match = rendererRe.exec(html)) !== null) {
        const vid = match[1];
        if (!seen.has(vid)) {
          seen.add(vid);
          ids.push(vid);
          if (ids.length >= 6) break;
        }
      }
      if (ids.length === 0) {
        const genericRe = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
        while ((match = genericRe.exec(html)) !== null) {
          const vid = match[1];
          if (!seen.has(vid)) {
            seen.add(vid);
            ids.push(vid);
            if (ids.length >= 6) break;
          }
        }
      }
      return ids;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  app.get('/api/tmdb/trailer', async (req, res) => {
    const configured = Boolean(getTmdbAuth());
    const kind = String(req.query.kind || 'movie').toLowerCase() === 'series' ? 'tv' : 'movie';
    const rawTmdbId = Number(req.query.tmdbId || 0);
    const title = String(req.query.title || '').trim();
    const year = Number(req.query.year || 0);
    const cacheKey = `${kind}:${rawTmdbId > 0 ? rawTmdbId : title.toLowerCase()}:${year || ''}`;

    const cached = tmdbTrailerCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      res.json(cached.payload);
      return;
    }

    let resolvedId = Number.isInteger(rawTmdbId) && rawTmdbId > 0 ? rawTmdbId : 0;
    let rankedTmdb: TmdbVideoEntry[] = [];

    if (configured) {
      try {
        if (resolvedId > 0) {
          const videoData = (await tmdbFetch(`/${kind}/${resolvedId}/videos?language=en-US`)) as {
            results?: TmdbVideoEntry[];
          };
          rankedTmdb = rankYoutubeVideos(videoData.results);
        }

        if (rankedTmdb.length === 0 && title) {
          const cleanTitle = title
            .replace(/\s*[\[(](?:swahili|hd|4k|dubbed|subbed|full\s*movie|\d{4})[\])]/gi, '')
            .trim();
          const searchYearParam =
            year > 1950 ? (kind === 'tv' ? `&first_air_date_year=${year}` : `&year=${year}`) : '';
          const searchData = (await tmdbFetch(
            `/search/${kind}?query=${encodeURIComponent(cleanTitle)}&include_adult=false&language=en-US&page=1${searchYearParam}`
          )) as { results?: TmdbRawItem[] };
          const candidate = searchData.results?.[0];
          if (candidate?.id) {
            resolvedId = candidate.id;
            const videoData = (await tmdbFetch(`/${kind}/${resolvedId}/videos?language=en-US`)) as {
              results?: TmdbVideoEntry[];
            };
            rankedTmdb = rankYoutubeVideos(videoData.results);
          }
        }
      } catch {
        // Fall through to direct YouTube search
      }
    }

    const tmdbKeys = rankedTmdb.map((v) => v.key).filter((k): k is string => Boolean(k));
    const directKeys =
      tmdbKeys.length < 2 && title ? await searchYoutubeTrailerKeysDirect(title, year) : [];

    const youtubeKeys = Array.from(new Set([...tmdbKeys, ...directKeys])).slice(0, 6);
    const best = rankedTmdb[0] || null;

    const payload: TrailerPayload = {
      configured,
      available: youtubeKeys.length > 0,
      youtubeKey: youtubeKeys[0] || null,
      youtubeKeys,
      videoName: best?.name || (youtubeKeys.length > 0 ? `${title} — Official Trailer` : null),
      videoType: best?.type || (youtubeKeys.length > 0 ? 'Trailer' : null),
      source: tmdbKeys.length > 0 ? 'tmdb' : youtubeKeys.length > 0 ? 'youtube-direct' : 'none',
      tmdbId: resolvedId > 0 ? resolvedId : null,
    };

    if (youtubeKeys.length > 0) {
      tmdbTrailerCache.set(cacheKey, {
        expiresAt: Date.now() + 12 * 60 * 60 * 1000,
        payload,
      });
    }
    res.json(payload);
  });

  // --- GitHub Latest Android Release Proxy (https://github.com/baynith1/Nelitv/releases) ---
  interface GitHubReleasePayload {
    tagName: string | null;
    name: string;
    publishedAt: string | null;
    releaseUrl: string;
    releasesPageUrl: string;
    apkDownloadUrl: string;
    apkName: string | null;
    apkSizeBytes: number | null;
    hasDirectApk: boolean;
  }

  interface GitHubReleaseApiEntry {
    tag_name?: string;
    name?: string;
    published_at?: string;
    html_url?: string;
    assets?: { name?: string; browser_download_url?: string; size?: number }[];
  }

  let githubReleaseCache: { expiresAt: number; payload: GitHubReleasePayload } | null = null;

  app.get('/api/app/latest-release', async (_req, res) => {
    const releasesPageUrl = 'https://github.com/baynith1/Nelitv/releases';
    const fallbackLatestUrl = 'https://github.com/baynith1/Nelitv/releases/latest';

    if (githubReleaseCache && Date.now() < githubReleaseCache.expiresAt) {
      res.json(githubReleaseCache.payload);
      return;
    }

    try {
      const ghHeaders = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'NeliPlay-Web/1.0',
      };
      let releaseRes = await fetch('https://api.github.com/repos/baynith1/Nelitv/releases/latest', {
        headers: ghHeaders,
      });
      let releaseObj: GitHubReleaseApiEntry | null = null;

      if (releaseRes.ok) {
        releaseObj = (await releaseRes.json()) as GitHubReleaseApiEntry;
      } else {
        releaseRes = await fetch('https://api.github.com/repos/baynith1/Nelitv/releases?per_page=3', {
          headers: ghHeaders,
        });
        if (releaseRes.ok) {
          const list = (await releaseRes.json()) as GitHubReleaseApiEntry[];
          releaseObj = Array.isArray(list) && list.length > 0 ? list[0] : null;
        }
      }

      const apkAsset = releaseObj?.assets?.find(
        (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk') && Boolean(a.browser_download_url)
      );

      const payload: GitHubReleasePayload = {
        tagName: releaseObj?.tag_name || null,
        name: releaseObj?.name || releaseObj?.tag_name || 'NeliPlay Android App',
        publishedAt: releaseObj?.published_at || null,
        releaseUrl: releaseObj?.html_url || fallbackLatestUrl,
        releasesPageUrl,
        apkDownloadUrl: apkAsset?.browser_download_url || releaseObj?.html_url || fallbackLatestUrl,
        apkName: apkAsset?.name || null,
        apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
        hasDirectApk: Boolean(apkAsset?.browser_download_url),
      };

      githubReleaseCache = {
        expiresAt: Date.now() + 15 * 60 * 1000,
        payload,
      };
      res.json(payload);
    } catch {
      res.json({
        tagName: null,
        name: 'NeliPlay Android App (Latest Release)',
        publishedAt: null,
        releaseUrl: fallbackLatestUrl,
        releasesPageUrl,
        apkDownloadUrl: fallbackLatestUrl,
        apkName: null,
        apkSizeBytes: null,
        hasDirectApk: false,
      } satisfies GitHubReleasePayload);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    // Clean up any previously installed Workbox dev-sw.js that cached raw index.html without Vite React preamble
    app.get('/dev-sw.js', (_req, res) => {
      res
        .status(200)
        .set({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
        .send(
          `self.addEventListener('install',()=>self.skipWaiting());` +
            `self.addEventListener('activate',(e)=>{e.waitUntil((async()=>{` +
            `const ks=await caches.keys();await Promise.all(ks.map((k)=>caches.delete(k)));` +
            `await self.registration.unregister();` +
            `const cs=await self.clients.matchAll({type:'window'});` +
            `for(const c of cs){c.navigate(c.url);}` +
            `})());});`
        );
    });

    app.get('/manifest.webmanifest', (_req, res) => {
      res.status(200).set({ 'Content-Type': 'application/manifest+json; charset=utf-8' }).json({
        id: '/',
        name: 'NeliPlay — Movies, Series & Live TV',
        short_name: 'NeliPlay',
        description:
          'Watch global movies, Swahili narrated cinema, series, and Live TV channels in HD on NeliPlay.',
        theme_color: '#0A0A0F',
        background_color: '#0A0A0F',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });

    app.get('*', async (req, res, next) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/@') ||
        req.path.startsWith('/src/') ||
        req.path.startsWith('/node_modules/') ||
        req.path.includes('.')
      ) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(injectPageSeoIntoHtml(transformed, req));
      } catch (e) {
        next(e);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', async (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(injectPageSeoIntoHtml(rawHtml, req));
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NeliPlay server listening on http://0.0.0.0:${PORT}`);
    initializeHongniuStartup(getTmdbAuth() ? tmdbFetch : null);
  });
}

startServer();
