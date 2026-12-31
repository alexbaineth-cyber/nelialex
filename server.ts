import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import zlib from 'zlib';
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
  cleanEpisodesAndSubtitlesForItem,
  computeTranslationSourceHash,
  containsChinese,
  getTranslationEpoch,
  getTranslationStatusSnapshot,
  onTranslationsUpdated,
  runBackgroundTranslationPass,
  translateBatchWithGemini,
  translateSearchQueryToChineseWithGemini,
} from './server/translation-service.ts';
import {
  evaluateContentClassification,
  fetchHongniuEndpointPage,
  initializeHongniuStartup,
  normalizeHongniuVod,
  runDomainHealthChecks,
  syncHongniuPages,
} from './server/hongniu-service.ts';
import { getExternalAnalyticsPayload } from './server/external-analytics.ts';
import {
  getWorkerCatalogRecords,
  refreshWorkerCatalog,
} from './server/worker-catalog-service.ts';
import {
  applyAutomaticAppOnlyPolicy,
  applyKnownIntroAdConfig,
  sanitizeAppOnlyForWeb,
} from './server/app-only-policy.ts';
import {
  createSponsorAd,
  deleteSponsorAd,
  getPublicSponsorPayload,
  loadSponsorAdsStore,
  recordSponsorAdEvent,
  updateAdSettings,
  updateSponsorAd,
} from './server/sponsor-ads-store.ts';
import {
  loadEmbedConfig,
  saveEmbedConfig,
  type EmbedRemoteConfig,
} from './server/embed-config-store.ts';
import {
  loadCelebrationsConfig,
  saveCelebrationsConfig,
} from './server/celebrations-store.ts';
import {
  buildChannelsM3uPlaylist,
  createManagedChannel,
  deleteManagedChannel,
  getManagedChannelByIdOrCode,
  getPublicManagedChannels,
  loadManagedChannels,
  loadManagedChannelsStore,
  updateManagedChannel,
} from './server/live-channels-store.ts';
import {
  getCrossLingualChineseTerms,
  matchesGenreFilter,
  normalizeSearchText,
  scoreMediaSearchMatch,
} from './src/lib/searchMatch.ts';
import {
  groupCatalogRecordsByIdentity,
  isOfficialTmdbPosterUrl,
  stripVersionTagsFromTitle,
  tmdbIsoToLanguageName,
} from './server/version-grouping.ts';
import {
  CONTENT_SIGNAL_POLICY,
  buildLlmsTxt,
  buildRobotsTxt,
  estimateMarkdownTokens,
  getCanonicalSiteUrl,
  prefersMarkdown,
  renderMarkdownForRequest,
} from './server/markdown-negotiation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const FIREBASE_APPLET_CONFIG = (() => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
    }
  } catch {
    // Use fallback defaults
  }
  return {};
})();
const FIREBASE_PROJECT_ID = FIREBASE_APPLET_CONFIG.projectId || 'neliplay';
const ACCEPTED_FIREBASE_PROJECT_IDS = new Set(
  [FIREBASE_PROJECT_ID, 'neliplay'].filter(Boolean)
);
const DEFAULT_ANDROID_PACKAGE = 'com.nelitv.app';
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
  currentShowEn?: string;
  nextShowEn?: string;
  descriptionEn: string;
  previewImage: string;
  streamUrl?: string;
  streamTag?: string;
}

interface CatalogCastRecord {
  id: string;
  name: string;
  roleSw?: string;
  roleEn?: string;
  profileImage?: string;
}

interface CatalogFilePayload {
  streamDomains?: Record<string, string>;
  cast?: Record<string, CatalogCastRecord>;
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
  adminPasswordHash?: string;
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
        adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : undefined,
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
    explicitContentReviewStatus:
      override.explicitContentReviewStatus || item.explicitContentReviewStatus,
    catalogueEligibility: override.catalogueEligibility || item.catalogueEligibility,
    reviewReason: override.reviewReason ?? item.reviewReason,
    videoAspectRatio: override.videoAspectRatio || item.videoAspectRatio,
    adConfig: override.adConfig || item.adConfig,
  };
  if (override.title?.trim()) {
    next.translationStatus = 'translated';
    next.translationSource = 'manual';
  }
  return next;
}

function isMediaEligibleForPublicCatalog(item: CatalogMediaRecord): boolean {
  if (item.visibility === 'hidden') return false;
  if (
    item.catalogueEligibility === 'excluded' ||
    item.catalogueEligibility === 'review_required'
  ) {
    return false;
  }
  if (
    item.explicitContentReviewStatus === 'rejected' ||
    item.explicitContentReviewStatus === 'manual_review'
  ) {
    return false;
  }
  return true;
}

function hasPlayableMediaSource(item: CatalogMediaRecord): boolean {
  if (item.appOnly) return true;
  if (typeof item.streamUrl === 'string' && item.streamUrl.trim().length > 0) return true;
  if (typeof item.bunnyVideoId === 'string' && item.bunnyVideoId.trim().length > 0) return true;
  if (
    Array.isArray(item.episodes) &&
    item.episodes.some((ep) => typeof ep.streamUrl === 'string' && ep.streamUrl.trim().length > 0)
  ) {
    return true;
  }
  if (
    Array.isArray(item.audioTracks) &&
    item.audioTracks.some((tr) => typeof tr.streamUrl === 'string' && tr.streamUrl.trim().length > 0)
  ) {
    return true;
  }
  if (
    Array.isArray(item.playbackVersions) &&
    item.playbackVersions.some((pv) => typeof pv.streamUrl === 'string' && pv.streamUrl.trim().length > 0)
  ) {
    return true;
  }
  return false;
}

const catalogDataMemo = new Map<string, { expiresAt: number; payload: CatalogFilePayload }>();

function invalidateCatalogDataCache(): void {
  catalogDataMemo.clear();
}

function loadCatalogData(options: { includeHidden?: boolean } = {}): CatalogFilePayload {
  const includeHidden = Boolean(options.includeHidden);
  const memoKey = includeHidden ? 'all' : 'public';
  const cached = catalogDataMemo.get(memoKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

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
    const cType = m.contentType || (m.kind === 'series' ? 'series' : 'movie');
    const protectedItem: CatalogMediaRecord = {
      ...m,
      contentType: cType,
      verifiedContentType: cType,
      explicitContentReviewStatus: m.explicitContentReviewStatus || 'approved',
      catalogueEligibility: m.catalogueEligibility || 'eligible',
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
      .map((m) => {
        const cType = m.contentType || (m.kind === 'series' ? 'series' : 'movie');
        return applyAdminOverrideToItem(
          {
            ...m,
            contentType: cType,
            verifiedContentType: cType,
            explicitContentReviewStatus: 'approved',
            catalogueEligibility: 'eligible',
            rightsVerified: true,
            rightsStatus: 'verified',
            visibility: 'public',
          },
          overrides[m.id]
        );
      })
  );

  const workerMedia = getWorkerCatalogRecords(invalidateCatalogDataCache).map((wm) =>
    applyAdminOverrideToItem(wm, overrides[wm.id])
  );

  const hongniuMedia = Object.values(hongniuStore)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || b.year - a.year)
    .map((hm) => applyAdminOverrideToItem(hm, overrides[hm.id]));

  const isSportsMedia = (m: CatalogMediaRecord) =>
    /\bsports?\b/i.test(String(m.categoryLabel || '')) ||
    (m.genres || []).some((g) => /\bsports?\b/i.test(g));

  const seenIds = new Set<string>();
  const combined: CatalogMediaRecord[] = [];
  for (const item of [...baseMedia, ...customMedia, ...workerMedia, ...hongniuMedia]) {
    if (seenIds.has(item.id)) continue;
    if (!includeHidden && !isMediaEligibleForPublicCatalog(item)) continue;
    if (!includeHidden && !hasPlayableMediaSource(item)) continue;
    if (isSportsMedia(item)) continue;
    seenIds.add(item.id);
    combined.push(item);
  }

  const groupedMedia = includeHidden ? combined : groupCatalogRecordsByIdentity(combined);
  const policyMedia = includeHidden ? groupedMedia : applyAutomaticAppOnlyPolicy(groupedMedia);
  const finalMedia = policyMedia.map(applyKnownIntroAdConfig);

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

  const payload: CatalogFilePayload = {
    streamDomains: mergedDomains,
    cast: base.cast || {},
    media: finalMedia,
    liveChannels: filteredLiveChannels,
  };

  catalogDataMemo.set(memoKey, {
    expiresAt: Date.now() + 3000,
    payload,
  });

  return payload;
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
  return String(str)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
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
      (m.alternativeIds ? m.alternativeIds.some((aid) => aid.toLowerCase() === token) : false) ||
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
  let imgUrl = `${origin}/assets/brand/logo-og.jpg`;
  let canonicalUrl = `${origin}${reqPath === '/' ? '/' : reqPath}`;
  let appDeepLinkUrl = '';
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
      appDeepLinkUrl = `neliplay://live/${encodeURIComponent(ch.watchId)}`;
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
  let oembedDiscoveryUrl = '';
  let embedPlayerUrl = '';
  let isEmbedPage = false;

  if (lowerPath === '/cast') {
    title = 'Cast & Actors Directory by Category | NeliPlay';
    desc =
      'Explore actors, voice cast, Asian & K-Drama stars, Hollywood leads, and directors featured across NeliPlay movies and series.';
    jsonLdPayload = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description: desc,
      url: canonicalUrl,
    };
  }

  // 5b. Embeddable Player SSR Metadata (/embed/:token and /embed/live/:token)
  if (!title && (lowerPath.startsWith('/embed/'))) {
    isEmbedPage = true;
    const isLiveEmbed = lowerPath.startsWith('/embed/live/');
    const embedToken = decodeURIComponent(
      lowerPath.slice(isLiveEmbed ? '/embed/live/'.length : '/embed/'.length)
    )
      .split('/')[0]
      .trim();

    if (isLiveEmbed) {
      const ch = liveChannels.find(
        (c) =>
          c.id.toLowerCase() === embedToken ||
          c.contentId.toLowerCase() === embedToken ||
          c.watchId.toLowerCase() === embedToken ||
          c.shareId.toLowerCase() === embedToken
      );
      if (ch) {
        title = `${ch.name} — Live Embed | NeliPlay`;
        desc = `Watch ${ch.name} (${ch.categoryEn}) live on NeliPlay. ${ch.descriptionEn}`;
        imgUrl = ch.previewImage.startsWith('http') ? ch.previewImage : `${origin}${ch.previewImage}`;
        canonicalUrl = `${origin}/live/${ch.watchId}`;
        embedPlayerUrl = `${origin}/embed/live/${ch.watchId}`;
        oembedDiscoveryUrl = `${origin}/api/oembed?url=${encodeURIComponent(canonicalUrl)}`;
        appDeepLinkUrl = `neliplay://live/${encodeURIComponent(ch.watchId)}`;
        jsonLdPayload = {
          '@context': 'https://schema.org',
          '@type': 'BroadcastService',
          identifier: ch.contentId,
          name: ch.name,
          description: desc,
          url: canonicalUrl,
          embedUrl: embedPlayerUrl,
          publisher: { '@type': 'Organization', name: 'NeliPlay', url: origin },
        };
      }
    } else {
      const item = findMediaByDeepLinkToken(media, embedToken);
      if (item) {
        const demonym = countryDemonym(item.country);
        title = `${item.title} (${item.year}) — NeliPlay Embedded Player`;
        desc = `${item.title} (${item.year}, ${demonym}, ${item.language}) — ${item.synopsisEn}`;
        // Honor user-chosen embed thumbnail ratio (?thumb=16x9 uses backdrop, ?thumb=9x16 uses portrait poster)
        const requestedThumb = String(req.query.thumb || '').toLowerCase();
        const preferBackdrop = requestedThumb === '16x9' || requestedThumb === '16:9';
        const socialArt = preferBackdrop
          ? item.backdropImage || item.image
          : item.image || item.backdropImage;
        if (socialArt) {
          imgUrl = socialArt.startsWith('http') ? socialArt : `${origin}${socialArt}`;
        }
        canonicalUrl = `${origin}/watch/${item.watchId}`;
        embedPlayerUrl = `${origin}/embed/${item.watchId}`;
        oembedDiscoveryUrl = `${origin}/api/oembed?url=${encodeURIComponent(canonicalUrl)}`;
        appDeepLinkUrl = `neliplay://watch/${encodeURIComponent(item.watchId)}`;
        jsonLdPayload = {
          '@context': 'https://schema.org',
          '@type': item.kind === 'series' ? 'TVSeries' : 'Movie',
          identifier: item.contentId,
          name: item.title,
          alternateName: item.originalTitle || undefined,
          description: item.synopsisEn,
          image: imgUrl,
          thumbnailUrl: item.image || imgUrl,
          datePublished: String(item.year),
          genre: item.genres,
          inLanguage: item.language,
          countryOfOrigin: { '@type': 'Country', name: item.country },
          url: canonicalUrl,
          embedUrl: embedPlayerUrl,
          publisher: { '@type': 'Organization', name: 'NeliPlay', url: origin },
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: item.rating,
            bestRating: 10,
            ratingCount: 1200,
          },
          associatedMedia: {
            '@type': 'VideoObject',
            name: item.title,
            description: item.synopsisEn,
            thumbnailUrl: imgUrl,
            embedUrl: embedPlayerUrl,
            uploadDate: String(item.year),
          },
        };
      }
    }
  }

  if (lowerPath === '/123/admin') {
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
      const socialArt = item.image || item.backdropImage;
      if (socialArt) {
        imgUrl = socialArt.startsWith('http') ? socialArt : `${origin}${socialArt}`;
      }
      canonicalUrl = `${origin}/watch/${item.watchId}`;
      embedPlayerUrl = `${origin}/embed/${item.watchId}`;
      oembedDiscoveryUrl = `${origin}/api/oembed?url=${encodeURIComponent(canonicalUrl)}`;
      appDeepLinkUrl = `neliplay://watch/${encodeURIComponent(item.watchId)}`;
      jsonLdPayload = {
        '@context': 'https://schema.org',
        '@type': item.kind === 'series' ? 'TVSeries' : 'Movie',
        identifier: item.contentId,
        name: item.title,
        description: desc,
        image: imgUrl,
        datePublished: String(item.year),
        genre: item.genres,
        inLanguage: item.language,
        countryOfOrigin: { '@type': 'Country', name: item.country },
        url: canonicalUrl,
        embedUrl: embedPlayerUrl,
        publisher: { '@type': 'Organization', name: 'NeliPlay', url: origin },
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

  const extraHeadTags: string[] = [];
  if (embedPlayerUrl) {
    extraHeadTags.push(
      `<meta property="og:video" content="${escapeHtml(embedPlayerUrl)}" />`,
      `<meta property="og:video:secure_url" content="${escapeHtml(embedPlayerUrl)}" />`,
      `<meta property="og:video:type" content="text/html" />`,
      `<meta property="og:video:width" content="1280" />`,
      `<meta property="og:video:height" content="720" />`
    );
    if (isEmbedPage) {
      extraHeadTags.push(
        `<meta name="twitter:card" content="player" />`,
        `<meta name="twitter:player" content="${escapeHtml(embedPlayerUrl)}" />`,
        `<meta name="twitter:player:width" content="1280" />`,
        `<meta name="twitter:player:height" content="720" />`
      );
    }
  }
  if (oembedDiscoveryUrl) {
    extraHeadTags.push(
      `<link rel="alternate" type="application/json+oembed" href="${escapeHtml(oembedDiscoveryUrl)}" title="${escapeHtml(title)}" />`
    );
  }
  if (appDeepLinkUrl) {
    const androidPkg = process.env.ANDROID_APP_PACKAGE?.trim() || 'com.neliplay.app';
    extraHeadTags.push(
      `<meta property="al:android:url" content="${escapeHtml(appDeepLinkUrl)}" />`,
      `<meta property="al:android:package" content="${escapeHtml(androidPkg)}" />`,
      `<meta property="al:android:app_name" content="NeliPlay" />`,
      `<meta property="al:ios:url" content="${escapeHtml(appDeepLinkUrl)}" />`,
      `<meta property="al:ios:app_name" content="NeliPlay" />`,
      `<meta property="al:web:url" content="${escapeHtml(canonicalUrl)}" />`
    );
  }
  if (extraHeadTags.length > 0) {
    out = out.replace('</head>', `    ${extraHeadTags.join('\n    ')}\n  </head>`);
  }

  if (jsonLdPayload) {
    out = out.replace(
      /<script\s+type="application\/ld\+json"\s+id="neliplay-jsonld">[\s\S]*?<\/script>/i,
      `<script type="application/ld+json" id="neliplay-jsonld">${JSON.stringify(jsonLdPayload)}</script>`
    );
  }

  // Keep canonical & og:url aligned with the resolved page URL
  if (/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
    );
  } else {
    out = out.replace('</head>', `    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />\n  </head>`);
  }
  if (/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i.test(out)) {
    out = out.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`
    );
  } else {
    out = out.replace('</head>', `    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />\n  </head>`);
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

  // Lightweight gzip compression for JSON API payloads >= 1 KB (cuts mobile bandwidth ~75-90%)
  app.use((req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (
      !accept.includes('gzip') ||
      req.path === '/api/catalog' ||
      req.path.startsWith('/api/stream-proxy') ||
      (req.path === '/api/search' && String(req.query.stream || '') === '1')
    ) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      try {
        const str = JSON.stringify(body);
        if (str.length < 1024) {
          return origJson(body);
        }
        const raw = Buffer.from(str, 'utf8');
        const gz = zlib.gzipSync(raw, { level: 4 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.send(gz);
      } catch {
        return origJson(body);
      }
    }) as typeof res.json;
    next();
  });

  // Allow third-party websites and platforms to embed /embed/* & consume /api/oembed
  app.use((req, res, next) => {
    if (
      req.path.startsWith('/embed/') ||
      req.path === '/embed' ||
      req.path === '/api/oembed' ||
      req.path.startsWith('/api/embed/')
    ) {
      res.removeHeader('X-Frame-Options');
      res.setHeader('Content-Security-Policy', 'frame-ancestors *');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    next();
  });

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
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const fingerprints =
      rawFingerprints.length > 0
        ? rawFingerprints
        : ['REPLACE_WITH_YOUR_RELEASE_SHA256_CERT_FINGERPRINT'];
    res
      .status(200)
      .set({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      })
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
      .set({
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
      })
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

  // Downloadable Blogger XML movie template (iQONE homepage + YouTube desktop watch page)
  app.get('/downloads/neliplay-iqone-yt-blogger-template.xml', (_req, res) => {
    const publicPath = path.resolve(
      __dirname,
      'public',
      'downloads',
      'neliplay-iqone-yt-blogger-template.xml'
    );
    const distPath = path.resolve(
      __dirname,
      'dist',
      'downloads',
      'neliplay-iqone-yt-blogger-template.xml'
    );
    const targetPath = fs.existsSync(publicPath) ? publicPath : distPath;
    if (!fs.existsSync(targetPath)) {
      res.status(404).type('text/plain').send('Template file not found.');
      return;
    }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="neliplay-iqone-yt-blogger-template.xml"'
    );
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(targetPath);
  });

  app.get('/api/health', (_req, res) => {
    const { media, liveChannels } = loadCatalogData();
    res.status(200).json({
      ok: true,
      status: 'healthy',
      catalogCount: media.length,
      liveChannelCount: liveChannels.length,
    });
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

  // Normalize accidental duplicate leading slashes on discovery endpoints (e.g. //sitemap.xml)
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const normalizedPath = req.path.replace(/^\/{2,}/, '/');
    if (
      normalizedPath !== req.path &&
      (normalizedPath === '/sitemap.xml' ||
        normalizedPath === '/robots.txt' ||
        normalizedPath === '/llms.txt' ||
        normalizedPath === '/data.txt')
    ) {
      res.redirect(301, normalizedPath);
      return;
    }
    next();
  });

  // Dynamic Robots.txt (RFC 9309 + AI Crawler Permissions + Content Signals)
  app.get('/robots.txt', (_req, res) => {
    const siteOrigin = getCanonicalSiteUrl();
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300, must-revalidate',
        'Content-Signal': CONTENT_SIGNAL_POLICY,
        'X-Robots-Tag': 'all',
      })
      .send(buildRobotsTxt(siteOrigin));
  });

  // AI/Agent Catalog Index (/llms.txt)
  app.get('/llms.txt', (_req, res) => {
    const siteOrigin = getCanonicalSiteUrl();
    const { cast, media, liveChannels } = loadCatalogData();
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300, must-revalidate',
        'Content-Signal': CONTENT_SIGNAL_POLICY,
        'X-Robots-Tag': 'all',
      })
      .send(buildLlmsTxt({ cast, media, liveChannels }, siteOrigin));
  });

  // Automatic XML Sitemap read dynamically from live public catalog (Sitemaps protocol 0.9)
  app.get('/sitemap.xml', async (_req, res) => {
    const origin = getCanonicalSiteUrl();
    const { media: allMedia, liveChannels } = loadCatalogData();
    const media = allMedia.filter((m) => m.visibility !== 'hidden').slice(0, 10000);
    const today = new Date().toISOString().slice(0, 10);
    const seenLocs = new Set<string>();

    const formatLastMod = (ts?: number): string => {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 946684800000) {
        const d = new Date(ts);
        if (!Number.isNaN(d.getTime()) && d.getTime() <= Date.now() + 86400000) {
          return d.toISOString().slice(0, 10);
        }
      }
      return today;
    };

    const urlEntries: string[] = [];
    const pushUrl = (opts: {
      loc: string;
      lastmod: string;
      changefreq: string;
      priority: string;
      imageLoc?: string;
      imageTitle?: string;
    }) => {
      if (!opts.loc || seenLocs.has(opts.loc)) return;
      seenLocs.add(opts.loc);
      const validImage =
        opts.imageLoc && /^https?:\/\//i.test(opts.imageLoc) ? opts.imageLoc : '';
      const imageBlock = validImage
        ? `\n    <image:image>\n      <image:loc>${escapeXml(validImage)}</image:loc>\n      <image:title>${escapeXml(opts.imageTitle || 'NeliPlay')}</image:title>\n    </image:image>`
        : '';
      urlEntries.push(
        `  <url>\n    <loc>${escapeXml(opts.loc)}</loc>\n    <lastmod>${opts.lastmod}</lastmod>\n    <changefreq>${opts.changefreq}</changefreq>\n    <priority>${opts.priority}</priority>${imageBlock}\n  </url>`
      );
    };

    const basePages = [
      '/',
      '/movies',
      '/series',
      '/anime',
      '/short-dramas',
      '/live',
      '/swahili-narrated',
      '/cast',
    ];
    for (const p of basePages) {
      pushUrl({
        loc: `${origin}${p}`,
        lastmod: today,
        changefreq: 'daily',
        priority: p === '/' ? '1.0' : '0.9',
      });
    }

    const countries = Array.from(new Set(media.map((m) => slugify(m.country)).filter(Boolean)));
    for (const c of countries) {
      pushUrl({
        loc: `${origin}/country/${c}`,
        lastmod: today,
        changefreq: 'daily',
        priority: '0.88',
      });
    }

    const genres = Array.from(
      new Set(media.flatMap((m) => m.genres.map((g) => slugify(g))).filter(Boolean))
    );
    for (const g of genres) {
      pushUrl({
        loc: `${origin}/genre/${g}`,
        lastmod: today,
        changefreq: 'daily',
        priority: '0.85',
      });
    }

    const years = Array.from(new Set(media.map((m) => String(m.year)).filter((y) => /^\d{4}$/.test(y))));
    for (const y of years) {
      pushUrl({
        loc: `${origin}/year/${y}`,
        lastmod: today,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }

    for (const item of media) {
      const imgLoc = item.image
        ? item.image.startsWith('http')
          ? item.image
          : `${origin}${item.image.startsWith('/') ? '' : '/'}${item.image}`
        : '';
      pushUrl({
        loc: `${origin}/watch/${encodeURIComponent(item.watchId)}`,
        lastmod: formatLastMod(item.updatedAt),
        changefreq: 'weekly',
        priority: '0.9',
        imageLoc: imgLoc,
        imageTitle: `${item.title} | Watch it on NeliPlay`,
      });
    }

    for (const ch of liveChannels) {
      pushUrl({
        loc: `${origin}/live/${encodeURIComponent(ch.watchId)}`,
        lastmod: today,
        changefreq: 'hourly',
        priority: '0.82',
      });
    }

    res
      .status(200)
      .set({
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-cache, must-revalidate',
        'Access-Control-Allow-Origin': '*',
        'Content-Signal': CONTENT_SIGNAL_POLICY,
        'X-Robots-Tag': 'all',
      })
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urlEntries.join('\n')}\n</urlset>\n`
      );
  });

  // Dynamic structured data.txt catalog feed
  app.get('/data.txt', (_req, res) => {
    const origin = getCanonicalSiteUrl();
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
    res
      .status(200)
      .set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Signal': CONTENT_SIGNAL_POLICY,
      })
      .send(lines.join('\n'));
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

  let knownStreamHostsCache: { expiresAt: number; hosts: Set<string> } | null = null;
  const streamDnsCache = new Map<string, { address: string; expiresAt: number }>();

  function addStreamUrlHost(hosts: Set<string>, rawUrl?: string): void {
    if (!rawUrl) return;
    try {
      hosts.add(new URL(rawUrl).hostname.toLowerCase());
    } catch {
      // Ignore malformed URL
    }
  }

  function isAllowedStreamHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (!lower || lower === 'localhost' || lower.endsWith('.local') || lower.endsWith('.internal')) {
      return false;
    }
    if (TRUSTED_MEDIA_HOST_SUFFIXES.some((suf) => lower === suf || lower.endsWith(`.${suf}`))) {
      return true;
    }
    if (!knownStreamHostsCache || knownStreamHostsCache.expiresAt <= Date.now()) {
      const { media, liveChannels, streamDomains } = loadCatalogData({ includeHidden: true });
      const knownHosts = new Set<string>();
      for (const domainBase of Object.values(streamDomains || {})) {
        addStreamUrlHost(knownHosts, domainBase);
      }
      for (const m of media) {
        addStreamUrlHost(knownHosts, m.streamUrl);
        m.episodes?.forEach((ep) => addStreamUrlHost(knownHosts, ep.streamUrl));
        m.audioTracks?.forEach((tr) => addStreamUrlHost(knownHosts, tr.streamUrl));
        m.playbackVersions?.forEach((pv) => addStreamUrlHost(knownHosts, pv.streamUrl));
      }
      for (const ch of liveChannels) {
        addStreamUrlHost(knownHosts, ch.streamUrl);
      }
      for (const mch of getPublicManagedChannels()) {
        addStreamUrlHost(knownHosts, mch.streamUrl);
      }
      knownStreamHostsCache = { expiresAt: Date.now() + 30_000, hosts: knownHosts };
    }
    return knownStreamHostsCache.hosts.has(lower);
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

    const cachedDns = streamDnsCache.get(hostname);
    if (cachedDns && cachedDns.expiresAt > Date.now()) {
      if (isPrivateIp(cachedDns.address)) return null;
      return parsed;
    }
    try {
      const resolved = await dns.lookup(hostname);
      if (isPrivateIp(resolved.address)) return null;
      if (streamDnsCache.size > 500) streamDnsCache.clear();
      streamDnsCache.set(hostname, { address: resolved.address, expiresAt: Date.now() + 60_000 });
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
        const useAbs = String(req.query.abs || '') === '1';
        const proxyPrefix = useAbs ? `${getBaseUrl(req)}/api/stream-proxy` : '/api/stream-proxy';
        const absSuffix = useAbs ? '&abs=1' : '';
        const rewritten = text
          .split('\n')
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
                try {
                  const abs = new URL(uri, base).href;
                  return `URI="${proxyPrefix}?url=${encodeURIComponent(abs)}${absSuffix}"`;
                } catch {
                  return `URI="${uri}"`;
                }
              });
            }
            try {
              const abs = new URL(trimmed, base).href;
              return `${proxyPrefix}?url=${encodeURIComponent(abs)}${absSuffix}`;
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

  const TIMEZONE_TO_COUNTRY_CODE: Record<string, string> = {
    dar_es_salaam: 'TZ',
    nairobi: 'KE',
    kampala: 'UG',
    kigali: 'RW',
    bujumbura: 'BI',
    lubumbashi: 'CD',
    kinshasa: 'CD',
    lusaka: 'ZM',
    harare: 'ZW',
    lilongwe: 'MW',
    maputo: 'MZ',
    luanda: 'AO',
    addis_ababa: 'ET',
    mogadishu: 'SO',
    lagos: 'NG',
    accra: 'GH',
    johannesburg: 'ZA',
    cairo: 'EG',
    casablanca: 'MA',
    dakar: 'SN',
    abidjan: 'CI',
    douala: 'CM',
    kolkata: 'IN',
    calcutta: 'IN',
    mumbai: 'IN',
    delhi: 'IN',
    riyadh: 'SA',
    dubai: 'AE',
    doha: 'QA',
    kuwait: 'KW',
    muscat: 'OM',
    baghdad: 'IQ',
    amman: 'JO',
    beirut: 'LB',
    shanghai: 'CN',
    urumqi: 'CN',
    beijing: 'CN',
    hong_kong: 'HK',
    taipei: 'TW',
    singapore: 'SG',
    seoul: 'KR',
    tokyo: 'JP',
    paris: 'FR',
    brussels: 'BE',
    madrid: 'ES',
    mexico_city: 'MX',
    buenos_aires: 'AR',
    bogota: 'CO',
    santiago: 'CL',
    lima: 'PE',
    sao_paulo: 'BR',
    fortaleza: 'BR',
    lisbon: 'PT',
    berlin: 'DE',
    vienna: 'AT',
    zurich: 'CH',
    london: 'GB',
    new_york: 'US',
    los_angeles: 'US',
    chicago: 'US',
    denver: 'US',
    phoenix: 'US',
    toronto: 'CA',
    sydney: 'AU',
    melbourne: 'AU',
  };

  function resolveCountryDisplayName(code: string): string {
    if (!code) return 'Unknown';
    if (COUNTRY_NAMES[code]) return COUNTRY_NAMES[code];
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
    } catch {
      return code;
    }
  }

  async function resolveTelemetryCountry(
    req: express.Request,
    timezoneHint?: string
  ): Promise<{ code: string; name: string }> {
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

    if (
      /^[A-Z]{2}$/.test(rawHeaderCountry) &&
      rawHeaderCountry !== 'ZZ' &&
      rawHeaderCountry !== 'XX' &&
      rawHeaderCountry !== 'T1'
    ) {
      return { code: rawHeaderCountry, name: resolveCountryDisplayName(rawHeaderCountry) };
    }

    const clientIp = extractPublicClientIp(req);
    if (clientIp) {
      const geoCode = await lookupCountryByIp(clientIp);
      if (geoCode) {
        return { code: geoCode, name: resolveCountryDisplayName(geoCode) };
      }
    }

    const cleanTz = typeof timezoneHint === 'string' ? timezoneHint.trim().toLowerCase() : '';
    if (cleanTz) {
      for (const [cityKey, cc] of Object.entries(TIMEZONE_TO_COUNTRY_CODE)) {
        if (cleanTz.includes(cityKey)) {
          return { code: cc, name: resolveCountryDisplayName(cc) };
        }
      }
    }

    const acceptLang = String(req.headers['accept-language'] || '').trim();
    const regionMatch = acceptLang.match(/^[a-z]{2}-([A-Z]{2})\b/i);
    if (regionMatch) {
      const cc = regionMatch[1].toUpperCase();
      if (/^[A-Z]{2}$/.test(cc) && cc !== 'ZZ' && cc !== 'XX') {
        return { code: cc, name: resolveCountryDisplayName(cc) };
      }
    }

    return { code: 'UNKNOWN', name: 'Other / Unknown' };
  }

  function classifyTelemetryClient(
    req: express.Request,
    appMode?: string,
    referrerHint?: string,
    pagePath?: string
  ): { deviceType: string; browserName: string; referrerSource: string } {
    const ua = String(req.headers['user-agent'] || '').toLowerCase();
    const cleanMode = String(appMode || '').toLowerCase();

    let deviceType = 'Desktop Browser';
    if (cleanMode === 'electron' || ua.includes('electron')) {
      deviceType = 'Desktop App';
    } else if (cleanMode === 'installed_app') {
      deviceType = /android|iphone|ipad|ipod|mobile/.test(ua)
        ? 'Installed Mobile App'
        : 'Installed PWA';
    } else if (/android/.test(ua)) {
      deviceType = /tablet|sm-t|nexus 7|nexus 10/.test(ua) ? 'Android Tablet' : 'Android Mobile';
    } else if (/iphone|ipad|ipod/.test(ua)) {
      deviceType = /ipad/.test(ua) ? 'iPad' : 'iPhone (iOS)';
    } else if (/smart-tv|smarttv|googletv|appletv|tizen|webos|bravia/.test(ua)) {
      deviceType = 'Smart TV';
    }

    let browserName = 'Other';
    if (ua.includes('neliplayapp') || ua.includes('nelitvapp') || cleanMode === 'installed_app') {
      browserName = 'NeliPlay App / PWA';
    } else if (ua.includes('whatsapp')) {
      browserName = 'WhatsApp In-App';
    } else if (ua.includes('fban') || ua.includes('fbav')) {
      browserName = 'Facebook In-App';
    } else if (ua.includes('instagram')) {
      browserName = 'Instagram In-App';
    } else if (ua.includes('samsungbrowser')) {
      browserName = 'Samsung Internet';
    } else if (ua.includes('edg/') || ua.includes('edga/') || ua.includes('edgios/')) {
      browserName = 'Microsoft Edge';
    } else if (ua.includes('opr/') || ua.includes('opera')) {
      browserName = 'Opera';
    } else if (ua.includes('firefox') || ua.includes('fxios')) {
      browserName = 'Firefox';
    } else if (ua.includes('chrome') || ua.includes('crios')) {
      browserName = 'Chrome';
    } else if (ua.includes('safari')) {
      browserName = 'Safari';
    }

    const ref = String(referrerHint || '').trim().toLowerCase();
    const cleanPath = String(pagePath || '').toLowerCase();
    const isEmbedClient = cleanMode === 'embed' || cleanPath.startsWith('/embed');
    let referrerSource = 'Direct';
    if (isEmbedClient) {
      if (ref && ref !== 'direct' && ref !== 'same-origin') {
        referrerSource = `Embed · ${ref.replace(/^www\./, '').slice(0, 40)}`;
      } else {
        referrerSource = 'Embedded Player';
      }
    } else if (ua.includes('whatsapp') || ref.includes('whatsapp') || ref.includes('wa.me')) {
      referrerSource = 'WhatsApp';
    } else if (cleanPath.includes('?s=') || cleanPath.includes('&s=')) {
      referrerSource = 'Shared Link (WhatsApp / Social)';
    } else if (ref.includes('google.')) {
      referrerSource = 'Google Search';
    } else if (ref.includes('bing.') || ref.includes('duckduckgo.') || ref.includes('yahoo.')) {
      referrerSource = 'Search Engine';
    } else if (ref.includes('facebook.') || ref.includes('fb.com') || ref.includes('m.facebook')) {
      referrerSource = 'Facebook';
    } else if (ref.includes('instagram.')) {
      referrerSource = 'Instagram';
    } else if (ref.includes('t.me') || ref.includes('telegram')) {
      referrerSource = 'Telegram';
    } else if (ref.includes('tiktok.')) {
      referrerSource = 'TikTok';
    } else if (ref.includes('youtube.') || ref.includes('youtu.be')) {
      referrerSource = 'YouTube';
    } else if (ref && ref !== 'direct' && ref !== 'same-origin') {
      referrerSource = 'External Referral';
    }

    return { deviceType, browserName, referrerSource };
  }

  function getUtcDateKey(ts = Date.now()): string {
    return new Date(ts).toISOString().slice(0, 10);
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

  // Server-side proxy for Adsterra VAST pre-roll (strictly disabled for Tanzania so direct ads stay exclusive)
  const ADSTERRA_VAST_ENDPOINT =
    'https://www.videosprofitnetwork.com/watch.xml?key=f20966c804af8dbd403cb04a34ba02e1';

  const extractVastCdataOrText = (raw: string): string =>
    raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();

  const isSafeExternalMediaUrl = (candidate: string): boolean => {
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '0.0.0.0' ||
        host === '169.254.169.254' ||
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  app.get('/api/vast-ad', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const store = loadSponsorAdsStore();
      const envList = String(process.env.ADSTERRA_VAST_URLS || '')
        .split(/[\n,;]+/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      const envSingle = (process.env.ADSTERRA_VAST_URL || '').trim().replace(/^["']|["']$/g, '');
      const tagPool = Array.from(
        new Set(
          [...envList, envSingle, ...store.backupVastUrls, ADSTERRA_VAST_ENDPOINT].filter((u) =>
            isSafeExternalMediaUrl(u)
          )
        )
      ).slice(0, 8);

      const resolveVastUrl = (raw: string, base: string): string => {
        const cleaned = extractVastCdataOrText(raw);
        if (!cleaned) return '';
        if (cleaned.startsWith('//')) return `https:${cleaned}`;
        try {
          return new URL(cleaned, base).toString();
        } catch {
          return cleaned;
        }
      };

      const fetchSingleVastTag = async (initialUrl: string) => {
        let targetUrl = initialUrl;
        const impressionUrls: string[] = [];
        const trackingEvents: Record<string, string[]> = {};
        const clickTrackingUrls: string[] = [];
        let collectedClickThrough: string | null = null;
        let xml = '';

        for (let hop = 0; hop < 3; hop += 1) {
          if (!isSafeExternalMediaUrl(targetUrl)) return null;
          const upstream = await fetch(targetUrl, {
            headers: {
              Accept: 'application/xml, text/xml, */*',
              'Accept-Language': String(req.headers['accept-language'] || 'en-US,en;q=0.9').slice(0, 120),
              Referer: String(req.headers.referer || 'https://neliplay.online/').slice(0, 240),
              'User-Agent': String(req.headers['user-agent'] || 'Mozilla/5.0').slice(0, 240),
            },
            signal: AbortSignal.timeout(4000),
          });
          if (!upstream.ok) return null;
          xml = await upstream.text();
          if (!xml || xml.length > 350_000) return null;

          const impMatches = xml.matchAll(/<Impression[^>]*>([\s\S]*?)<\/Impression>/gi);
          for (const m of impMatches) {
            const url = resolveVastUrl(m[1] || '', targetUrl);
            if (url && isSafeExternalMediaUrl(url) && impressionUrls.length < 10) {
              impressionUrls.push(url);
            }
          }

          const trkMatches = xml.matchAll(/<Tracking[^>]*event=["']([^"']+)["'][^>]*>([\s\S]*?)<\/Tracking>/gi);
          for (const m of trkMatches) {
            const ev = (m[1] || '').trim().toLowerCase();
            const url = resolveVastUrl(m[2] || '', targetUrl);
            if (ev && url && isSafeExternalMediaUrl(url)) {
              if (!trackingEvents[ev]) trackingEvents[ev] = [];
              if (trackingEvents[ev].length < 5) trackingEvents[ev].push(url);
            }
          }

          const clickTrackMatches = xml.matchAll(/<ClickTracking[^>]*>([\s\S]*?)<\/ClickTracking>/gi);
          for (const m of clickTrackMatches) {
            const url = resolveVastUrl(m[1] || '', targetUrl);
            if (url && isSafeExternalMediaUrl(url) && clickTrackingUrls.length < 5) {
              clickTrackingUrls.push(url);
            }
          }

          const hopClickMatch = xml.match(/<ClickThrough[^>]*>([\s\S]*?)<\/ClickThrough>/i);
          if (hopClickMatch) {
            const hopClick = resolveVastUrl(hopClickMatch[1] || '', targetUrl);
            if (hopClick && isSafeExternalMediaUrl(hopClick)) {
              collectedClickThrough = hopClick;
            }
          }

          const wrapperMatch = xml.match(/<VASTAdTagURI[^>]*>([\s\S]*?)<\/VASTAdTagURI>/i);
          if (wrapperMatch && hop < 2) {
            const nextUrl = resolveVastUrl(wrapperMatch[1] || '', targetUrl);
            if (nextUrl && isSafeExternalMediaUrl(nextUrl)) {
              targetUrl = nextUrl.replace(/^http:\/\//i, 'https://');
              continue;
            }
          }
          break;
        }

        const mediaMatches = Array.from(
          xml.matchAll(/<MediaFile([^>]*)>([\s\S]*?)<\/MediaFile>/gi)
        );
        const candidates: Array<{ url: string; score: number }> = [];
        for (const m of mediaMatches) {
          const attrs = m[1] || '';
          const candidate = resolveVastUrl(m[2] || '', targetUrl);
          if (!candidate || !isSafeExternalMediaUrl(candidate)) continue;
          const isMp4 = /video\/mp4/i.test(attrs) || /\.mp4(\?|$)/i.test(candidate);
          const isWebm = /video\/webm/i.test(attrs) || /\.webm(\?|$)/i.test(candidate);
          if (!isMp4 && !isWebm && !/video\//i.test(attrs)) continue;
          const bitrateMatch = attrs.match(/bitrate=["']?(\d+)/i);
          const bitrate = bitrateMatch ? Number(bitrateMatch[1]) : 900;
          const score = (isMp4 ? 1000 : isWebm ? 500 : 100) - Math.min(400, Math.abs(bitrate - 700) / 5);
          candidates.push({ url: candidate.replace(/^http:\/\//i, 'https://'), score });
        }
        candidates.sort((a, b) => b.score - a.score);
        const mediaUrl = candidates[0]?.url || '';
        if (!mediaUrl) return null;

        const clickMatch = xml.match(/<ClickThrough[^>]*>([\s\S]*?)<\/ClickThrough>/i);
        const rawClick = clickMatch ? resolveVastUrl(clickMatch[1] || '', targetUrl) : '';
        const clickThroughUrl =
          rawClick && isSafeExternalMediaUrl(rawClick) ? rawClick : collectedClickThrough;

        const skipAttr = xml.match(/<Linear[^>]*skipoffset=["']([^"']+)["']/i)?.[1];
        let skipAfterSeconds = store.settings.skipAfterSeconds || 5;
        if (skipAttr) {
          const hms = skipAttr.trim().match(/^(\d{2}):(\d{2}):(\d{2})/);
          if (hms) {
            skipAfterSeconds = Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
          } else {
            const parsed = Number(skipAttr.replace(/[^\d.]/g, ''));
            if (Number.isFinite(parsed) && parsed > 0) skipAfterSeconds = Math.round(parsed);
          }
        }
        skipAfterSeconds = Math.min(10, Math.max(3, skipAfterSeconds));

        return {
          mediaUrl,
          clickThroughUrl,
          impressionUrls,
          trackingEvents,
          clickTrackingUrls,
          skipAfterSeconds,
        };
      };

      for (const candidateTag of tagPool) {
        try {
          const ad = await fetchSingleVastTag(candidateTag);
          if (ad) {
            res.json({ ad, sourceTagCount: tagPool.length });
            return;
          }
        } catch {
          // Try next backup VAST tag in rotation
        }
      }

      res.json({ ad: null, reason: 'empty_xml', sourceTagCount: tagPool.length });
    } catch {
      res.json({ ad: null, reason: 'network_error' });
    }
  });

  // Public sponsor ads + backup VAST tag URLs + smart ad-break settings
  app.get('/api/sponsor-ads', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    res.json(getPublicSponsorPayload());
  });

  // Live remote embed player config (controls all already-embedded Blogger players in real time)
  app.get('/api/embed-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(loadEmbedConfig());
  });

  // Public global celebration & smart welcome configuration (cached briefly for speed & offline use)
  app.get('/api/celebrations', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(loadCelebrationsConfig());
  });

  // Public lightweight Live Channels API (for Web, Android APK, TV & Desktop — authorized streams only)
  app.get('/api/channels', (req, res) => {
    const category = String(req.query.category || '').trim();
    const q = String(req.query.q || '').trim();
    const store = loadManagedChannelsStore();
    const channels = getPublicManagedChannels({ category, q });
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    res.json({
      ok: true,
      count: channels.length,
      updatedAt: store.updatedAt,
      channels,
    });
  });

  app.get('/api/channels.m3u', (_req, res) => {
    const channels = getPublicManagedChannels();
    const m3u = buildChannelsM3uPlaylist(channels);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    res.setHeader('Content-Type', 'application/x-mpegurl; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="neliplay-channels.m3u"');
    res.send(m3u);
  });

  app.get('/api/channels/:idOrCode', (req, res) => {
    const token = String(req.params.idOrCode || '').trim();
    const channel = getManagedChannelByIdOrCode(token);
    if (!channel) {
      res.status(404).json({ ok: false, error: 'Channel not found' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=120, stale-while-revalidate=300');
    res.json({ ok: true, channel });
  });

  // Track real direct sponsor impressions & clicks
  app.post('/api/sponsor-ads/:id/event', (req, res) => {
    const id = String(req.params.id || '').trim();
    const typeRaw = String(req.body?.type || '').trim().toLowerCase();
    const eventType = typeRaw === 'click' ? 'click' : 'impression';
    const ok = id ? recordSponsorAdEvent(id, eventType) : false;
    res.status(ok ? 200 : 404).json({ ok });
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
      if (!payload.aud || !ACCEPTED_FIREBASE_PROJECT_IDS.has(payload.aud)) return null;
      if (payload.iss !== `https://securetoken.google.com/${payload.aud}`) return null;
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

  function cleanEnvSecret(raw: string | undefined, placeholders: string[] = []): string {
    let val = (raw || '').trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1).trim();
    }
    if (!val || placeholders.includes(val)) return '';
    return val;
  }

  const OWNER_ADMIN_EMAIL = (
    cleanEnvSecret(process.env.ADMIN_EMAIL, ['MY_ADMIN_EMAIL']) || 'alexbaineth@gmail.com'
  ).toLowerCase();
  const ADMIN_SESSION_SECRET =
    (process.env.ADMIN_SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
  const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
  const adminAuthFailures = new Map<string, { count: number; resetAt: number }>();

  function safeCompareStrings(a: string, b: string): boolean {
    const hashA = crypto.createHash('sha256').update(a).digest();
    const hashB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  }

  function hashPasswordScrypt(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${derived}`;
  }

  function verifyPasswordScrypt(password: string, storedHash: string): boolean {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, hexDigest] = parts;
    if (!salt || !hexDigest) return false;
    try {
      const expected = Buffer.from(hexDigest, 'hex');
      const actual = crypto.scryptSync(password, salt, expected.length);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  function resolveAdminExpectedEmail(runtime: RuntimeAdminStore): string {
    const envEmail = cleanEnvSecret(process.env.ADMIN_EMAIL, ['MY_ADMIN_EMAIL']).toLowerCase();
    if (envEmail) return envEmail;
    const claimed = (runtime.claimedAdminEmail || '').trim().toLowerCase();
    return claimed || OWNER_ADMIN_EMAIL;
  }

  function isAdminPasswordConfigured(runtime: RuntimeAdminStore): boolean {
    const envPassword = cleanEnvSecret(process.env.ADMIN_PASSWORD, ['MY_ADMIN_PASSWORD']);
    return Boolean(envPassword || runtime.adminPasswordHash);
  }

  function verifyAdminEmailAndPassword(
    runtime: RuntimeAdminStore,
    emailInput: string,
    passwordInput: string
  ): boolean {
    const normalizedEmail = emailInput.trim().toLowerCase();
    const expectedEmail = resolveAdminExpectedEmail(runtime);
    if (!safeCompareStrings(normalizedEmail, expectedEmail)) {
      return false;
    }
    const envPassword = cleanEnvSecret(process.env.ADMIN_PASSWORD, ['MY_ADMIN_PASSWORD']);
    if (envPassword) {
      return safeCompareStrings(passwordInput.trim(), envPassword);
    }
    if (runtime.adminPasswordHash) {
      return verifyPasswordScrypt(passwordInput, runtime.adminPasswordHash);
    }
    return false;
  }

  function issueAdminSessionToken(email: string): string {
    const payload = {
      sub: 'neliplay-admin',
      email: email.trim().toLowerCase(),
      iat: Date.now(),
      exp: Date.now() + ADMIN_SESSION_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', ADMIN_SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifyAdminSessionToken(
    authHeader?: string
  ): { email: string; exp: number } | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    if (!encoded || !providedSig) return null;

    const expectedSig = crypto
      .createHmac('sha256', ADMIN_SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    if (!safeCompareStrings(providedSig, expectedSig)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
        sub?: string;
        email?: string;
        exp?: number;
      };
      if (parsed.sub !== 'neliplay-admin' || !parsed.email || !parsed.exp) return null;
      if (Date.now() >= parsed.exp) return null;
      return { email: parsed.email.trim().toLowerCase(), exp: parsed.exp };
    } catch {
      return null;
    }
  }

  function checkAdminRateLimit(req: express.Request): boolean {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = adminAuthFailures.get(ip);
    if (!entry || now > entry.resetAt) return true;
    return entry.count < 10;
  }

  function recordAdminAuthFailure(req: express.Request): void {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = adminAuthFailures.get(ip);
    if (!entry || now > entry.resetAt) {
      adminAuthFailures.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    } else {
      entry.count += 1;
    }
  }

  function clearAdminAuthFailures(req: express.Request): void {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    adminAuthFailures.delete(ip);
  }

  function resolveAuthorizedAdminEmail(
    runtime: RuntimeAdminStore,
    verifiedUser: { email: string; emailVerified: boolean }
  ): { authorized: boolean; adminEmail: string } {
    const expectedEmail = resolveAdminExpectedEmail(runtime);
    const normalizedEmail = verifiedUser.email.trim().toLowerCase();
    const authorized = verifiedUser.emailVerified && safeCompareStrings(normalizedEmail, expectedEmail);
    return { authorized, adminEmail: expectedEmail };
  }

  async function isRequestSuperVip(req: express.Request): Promise<boolean> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const runtime = loadRuntimeAdminStore();
    const expectedEmail = resolveAdminExpectedEmail(runtime);
    const vipEmails = new Set<string>(
      ['alexbaineth@gmail.com', OWNER_ADMIN_EMAIL, expectedEmail].filter(Boolean)
    );

    const adminSession = verifyAdminSessionToken(authHeader);
    if (adminSession && vipEmails.has(adminSession.email)) {
      return true;
    }

    const fbUser = await verifyFirebaseBearerToken(authHeader);
    if (fbUser && fbUser.emailVerified && vipEmails.has(fbUser.email)) {
      return true;
    }
    return false;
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

  function toCatalogSummaryRecord(item: CatalogMediaRecord): CatalogMediaRecord {
    const safeItem = sanitizeAppOnlyForWeb(item);
    const epTotal = safeItem.episodes?.length || safeItem.totalEpisodes;
    // Strip heavy nested episode/version/alt arrays from list cards; MovieDetailsView hydrates full record via /api/catalog/item/:token
    const {
      playbackVersions: _pv,
      audioTracks: _at,
      alternativeTitles: _altT,
      alternativeIds: _altIds,
      ...light
    } = safeItem as CatalogMediaRecord & {
      alternativeTitles?: unknown;
      alternativeIds?: unknown;
    };
    return {
      ...light,
      totalEpisodes: epTotal,
      episodes:
        safeItem.episodes && safeItem.episodes.length > 0
          ? safeItem.episodes.slice(0, 1)
          : safeItem.episodes,
    };
  }

  let catalogResponseCache: {
    key: string;
    etag: string;
    rawJson: Buffer;
    gzipJson: Buffer;
  } | null = null;

  onTranslationsUpdated(() => {
    invalidateCatalogDataCache();
    catalogResponseCache = null;
  });

  let deferredCatalogSaveTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleHongniuStoreSave(store: Record<string, ServerMediaRecord>): void {
    if (deferredCatalogSaveTimer) return;
    deferredCatalogSaveTimer = setTimeout(() => {
      deferredCatalogSaveTimer = null;
      try {
        saveHongniuCatalogueStore(store);
      } catch {
        // Non-fatal background persistence error
      }
    }, 1500);
    deferredCatalogSaveTimer.unref?.();
  }

  async function autoTranslateVisibleSlice(
    items: CatalogMediaRecord[],
    maxItems = 12,
    timeoutMs = 2200
  ): Promise<void> {
    const needsTranslation = items
      .filter(
        (m) =>
          containsChinese(m.title) ||
          containsChinese(m.synopsisEn) ||
          (m.translationStatus === 'pending' && m.sourceProvider === 'hongniu')
      )
      .sort(
        (a, b) =>
          (a.contentType === 'short_drama' ? 0 : 1) - (b.contentType === 'short_drama' ? 0 : 1)
      )
      .slice(0, maxItems);

    if (needsTranslation.length === 0) return;

    const hnStore = loadHongniuCatalogueStore();
    const targetRecords: ServerMediaRecord[] = [];
    const targetToVisibleMap = new Map<string, CatalogMediaRecord[]>();

    for (const vis of needsTranslation) {
      const storeRec = hnStore[vis.id];
      const rec: ServerMediaRecord = storeRec
        ? storeRec
        : (vis as unknown as ServerMediaRecord);
      targetRecords.push(rec);
      const list = targetToVisibleMap.get(rec.id) || [];
      list.push(vis);
      targetToVisibleMap.set(rec.id, list);
    }

    const workPromise = translateBatchWithGemini(
      targetRecords,
      getTmdbAuth() ? tmdbFetch : null
    ).then((res) => {
      if (res.translated > 0) {
        let persistedAny = false;
        for (const rec of targetRecords) {
          if (hnStore[rec.id] || rec.sourceProvider === 'hongniu') {
            hnStore[rec.id] = rec;
            persistedAny = true;
          }
          const visibleRefs = targetToVisibleMap.get(rec.id) || [];
          for (const vis of visibleRefs) {
            vis.title = rec.title;
            vis.originalTitle = rec.originalTitle || vis.originalTitle;
            vis.alternativeTitles = rec.alternativeTitles || vis.alternativeTitles;
            vis.synopsisEn = rec.synopsisEn;
            vis.genres = rec.genres;
            vis.categoryLabel = rec.categoryLabel || vis.categoryLabel;
            vis.translationStatus = rec.translationStatus;
            vis.translationSource = rec.translationSource;
            cleanEpisodesAndSubtitlesForItem(vis as unknown as ServerMediaRecord);
          }
        }
        if (persistedAny) {
          scheduleHongniuStoreSave(hnStore);
          invalidateCatalogDataCache();
          catalogResponseCache = null;
        }
      }
    }).catch(() => {
      // Never crash search on background translation failure
    });

    if (timeoutMs <= 0) {
      void workPromise;
      return;
    }

    // Never block the user response beyond timeoutMs; unfinished work completes in background for next request
    await Promise.race([
      workPromise,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  // Initial lightweight catalog payload (fast cached/gzipped preview for large concurrent traffic; full episodes hydrate on demand)
  app.get('/api/catalog', (req, res) => {
    const data = loadCatalogData();
    const syncAt = loadHongniuSyncState().lastSyncedAt || 0;
    const cacheKey = `${data.media.length}:${syncAt}:${data.liveChannels.length}:t${getTranslationEpoch()}`;

    if (!catalogResponseCache || catalogResponseCache.key !== cacheKey) {
      const counts = computeCatalogCounts(data.media);

      const isBulkProvider = (m: CatalogMediaRecord) =>
        m.sourceProvider === 'hongniu' || m.sourceProvider === 'worker-catalog';
      const protectedAndCustom = data.media.filter((m) => !isBulkProvider(m));
      const bulkItems = data.media
        .filter(isBulkProvider)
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

      const pickTop = (type: ServerContentType, cap: number) =>
        bulkItems.filter((m) => m.contentType === type).slice(0, cap);

      const adultPreview = bulkItems
        .filter(
          (m) =>
            m.ageRating === '18+' ||
            (m.genres || []).some((g) => /^(adult theme|mature drama)/i.test(g))
        )
        .slice(0, 24);

      const newestArrivals = bulkItems
        .slice()
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, 40);

      const balancedPreview = [
        ...protectedAndCustom,
        ...newestArrivals,
        ...pickTop('short_drama', 48),
        ...pickTop('anime', 40),
        ...pickTop('series', 48),
        ...pickTop('movie', 64),
        ...adultPreview,
      ];

      const seen = new Set<string>();
      const media = balancedPreview
        .filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        })
        .map(toCatalogSummaryRecord);

      const jsonStr = JSON.stringify({
        streamDomains: data.streamDomains || {},
        cast: data.cast || {},
        media,
        liveChannels: data.liveChannels,
        counts,
        totalCatalogCount: data.media.length,
        syncedAt: syncAt || Date.now(),
      });
      const rawJson = Buffer.from(jsonStr, 'utf8');
      const gzipJson = zlib.gzipSync(rawJson, { level: 6 });
      const hash = crypto.createHash('sha1').update(cacheKey).digest('hex').slice(0, 12);
      catalogResponseCache = {
        key: cacheKey,
        etag: `W/"cat-${hash}"`,
        rawJson,
        gzipJson,
      };
    }

    res.set({
      'Cache-Control': 'public, max-age=120, stale-while-revalidate=600',
      ETag: catalogResponseCache.etag,
      Vary: 'Accept-Encoding',
      'Content-Type': 'application/json; charset=utf-8',
    });

    if (req.headers['if-none-match'] === catalogResponseCache.etag) {
      res.status(304).end();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (acceptEncoding.includes('gzip')) {
      res.set('Content-Encoding', 'gzip');
      res.status(200).send(catalogResponseCache.gzipJson);
      return;
    }

    res.status(200).send(catalogResponseCache.rawJson);
  });

  // Backend paginated browse & overlapping search endpoint across full catalogue
  app.get('/api/catalog/browse', async (req, res) => {
    const data = loadCatalogData();
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(200, Math.max(6, Number(req.query.limit || 36) || 36));
    const contentType = String(req.query.contentType || 'all').trim().toLowerCase();
    const genre = String(req.query.genre || 'All').trim();
    const country = String(req.query.country || 'All').trim();
    const year = String(req.query.year || 'All').trim();
    const audio = String(req.query.audio || 'all').trim().toLowerCase();
    const q = String(req.query.q || '').trim();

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
      for (const g of item.genres || []) {
        if (g) genreCounts[g] = (genreCounts[g] || 0) + 1;
      }
      if (
        item.ageRating === '18+' ||
        item.providerOriginalCategory === '伦理片' ||
        (item.genres || []).some((g) => /^(mature drama|adult theme)$/i.test(g))
      ) {
        genreCounts['Adult Theme (18+)'] = (genreCounts['Adult Theme (18+)'] || 0) + 1;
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

    const castDir = (data.cast || {}) as Record<string, { name?: string }>;

    const baseFiltered = categoryItems.filter((item) => {
      if (genre !== 'All' && !matchesGenreFilter(item, genre)) {
        return false;
      }
      if (country !== 'All' && item.country.toLowerCase() !== country.toLowerCase()) {
        return false;
      }
      if (year !== 'All' && String(item.year) !== year) {
        return false;
      }
      if (audio !== 'all') {
        const tracks = item.audioTracks || item.playbackVersions || [];
        const hasMainTrack =
          tracks.some((t) => !t.isSwahiliNarrated) || !item.swahiliNarrated;
        const hasSwTrack =
          Boolean(item.swahiliNarrated) ||
          tracks.some((t) => Boolean(t.isSwahiliNarrated));
        if (audio === 'swahili' && !hasSwTrack) return false;
        if (audio === 'original' && !hasMainTrack) return false;
        if (audio === 'dual' && !(hasMainTrack && hasSwTrack)) return false;
      }
      return true;
    });

    let ordered: CatalogMediaRecord[];
    if (q) {
      const staticChinese = getCrossLingualChineseTerms(q);
      const aiHints =
        q.length >= 2 && /[a-zA-Z]{2,}/.test(q) && !containsChinese(q)
          ? await Promise.race([
              translateSearchQueryToChineseWithGemini(q),
              new Promise<{ chineseKeywords: string[]; englishKeywords: string[] }>((resolve) =>
                setTimeout(() => resolve({ chineseKeywords: [], englishKeywords: [] }), 2200)
              ),
            ])
          : { chineseKeywords: [], englishKeywords: [] };

      const extraChinese = Array.from(new Set([...staticChinese, ...aiHints.chineseKeywords]));
      const extraEnglish = aiHints.englishKeywords;

      ordered = baseFiltered
        .map((item) => {
          const castObjs = (item.castIds || [])
            .map((cid) => castDir[cid]?.name)
            .filter((n): n is string => Boolean(n))
            .map((name) => ({ name }));
          let score = scoreMediaSearchMatch({ ...item, cast: castObjs }, q);
          if (score === 0 && (extraChinese.length > 0 || extraEnglish.length > 0)) {
            const haystack = `${item.title || ''} ${item.originalTitle || ''} ${(item.alternativeTitles || []).join(' ')} ${item.originalSynopsis || ''} ${item.synopsisEn || ''}`;
            const zhMatches = extraChinese.filter((kw) => haystack.includes(kw)).length;
            const enLower = haystack.toLowerCase();
            const enMatches = extraEnglish.filter((kw) => enLower.includes(kw)).length;
            if (zhMatches > 0 || enMatches > 0) {
              score = 120 + zhMatches * 65 + enMatches * 45;
            }
          }
          return { item, score };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || (b.item.year || 0) - (a.item.year || 0))
        .map((entry) => entry.item);
    } else if (contentType === 'short_drama') {
      // Show already-translated & newest short dramas first while auto-translating pending pages
      ordered = baseFiltered.slice().sort((a, b) => {
        const aTranslated = a.translationStatus === 'translated' && !containsChinese(a.title) ? 1 : 0;
        const bTranslated = b.translationStatus === 'translated' && !containsChinese(b.title) ? 1 : 0;
        if (aTranslated !== bTranslated) return bTranslated - aTranslated;
        return (b.year || 0) - (a.year || 0) || (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    } else {
      ordered = baseFiltered;
    }

    const total = ordered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const pageRecords = ordered.slice(start, start + limit);

    // Auto-translate any Chinese titles in the visible slice before returning
    await autoTranslateVisibleSlice(pageRecords, 20);
    const items = pageRecords.map(toCatalogSummaryRecord);

    res.set('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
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
  app.get('/api/catalog/item/:token', async (req, res) => {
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
    if (containsChinese(found.title) || containsChinese(found.synopsisEn)) {
      await autoTranslateVisibleSlice([found], 1);
    }
    cleanEpisodesAndSubtitlesForItem(found as unknown as ServerMediaRecord);
    const superVip = await isRequestSuperVip(req);
    if (superVip) {
      res.set('Cache-Control', 'no-store, private');
      res.json({ item: { ...found, appOnly: false } });
      return;
    }
    res.json({ item: sanitizeAppOnlyForWeb(found) });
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
  app.post('/api/telemetry/event', async (req, res) => {
    const body = req.body as {
      type?: 'play' | 'playback_error' | 'download_success' | 'download_error' | 'share';
      mediaId?: string;
      detail?: string;
      timezone?: string;
    };
    const allowed = new Set(['play', 'playback_error', 'download_success', 'download_error', 'share']);
    if (!body?.type || !allowed.has(body.type) || !body?.mediaId) {
      res.status(400).json({ error: 'Invalid telemetry event' });
      return;
    }

    const cleanMediaId = String(body.mediaId).trim().slice(0, 80);
    const cleanDetail = body.detail ? String(body.detail).trim().slice(0, 200) : undefined;
    const country = await resolveTelemetryCountry(req, body.timezone);
    const dayKey = getUtcDateKey();

    const telemetry = loadTelemetryStore();
    telemetry.dailyStats = telemetry.dailyStats || {};
    const dayBucket = telemetry.dailyStats[dayKey] || {
      date: dayKey,
      pageViews: 0,
      plays: 0,
      searches: 0,
      shares: 0,
    };

    if (body.type === 'play') {
      telemetry.totalPlays += 1;
      telemetry.viewCountsById[cleanMediaId] = (telemetry.viewCountsById[cleanMediaId] || 0) + 1;
      dayBucket.plays += 1;

      telemetry.visitorsByCountry = telemetry.visitorsByCountry || {};
      const cBucket = telemetry.visitorsByCountry[country.code] || {
        code: country.code,
        name: country.name,
        pageViews: 0,
        uniqueVisitors: 0,
        plays: 0,
      };
      cBucket.plays += 1;
      telemetry.visitorsByCountry[country.code] = cBucket;

      const { media } = loadCatalogData();
      const matched = media.find((m) => m.id === cleanMediaId);
      let catKey = 'movie';
      if (cleanMediaId.startsWith('live-')) {
        catKey = 'live';
      } else if (matched) {
        if (matched.swahiliNarrated) {
          catKey = 'swahili';
        } else {
          catKey = matched.contentType || (matched.kind === 'series' ? 'series' : 'movie');
        }
      }
      telemetry.playsByCategory = telemetry.playsByCategory || {};
      telemetry.playsByCategory[catKey] = (telemetry.playsByCategory[catKey] || 0) + 1;
    } else if (body.type === 'playback_error') {
      telemetry.playbackErrors += 1;
    } else if (body.type === 'download_error') {
      telemetry.downloadErrors += 1;
    } else if (body.type === 'download_success') {
      telemetry.totalDownloads = Number(telemetry.totalDownloads || 0) + 1;
      telemetry.downloadsById = telemetry.downloadsById || {};
      telemetry.downloadsById[cleanMediaId] = (telemetry.downloadsById[cleanMediaId] || 0) + 1;
    } else if (body.type === 'share') {
      telemetry.totalShares = Number(telemetry.totalShares || 0) + 1;
      telemetry.sharesById = telemetry.sharesById || {};
      telemetry.sharesById[cleanMediaId] = (telemetry.sharesById[cleanMediaId] || 0) + 1;
      dayBucket.shares += 1;
    }

    telemetry.dailyStats[dayKey] = dayBucket;
    telemetry.recentEvents.unshift({
      type: body.type,
      mediaId: cleanMediaId,
      detail: cleanDetail,
      countryCode: country.code !== 'UNKNOWN' ? country.code : undefined,
      timestamp: Date.now(),
    });
    saveTelemetryStore(telemetry);
    res.json({ ok: true });
  });

  // Track Tanzania-only sponsor ad taps (total taps + unique users + placement/banner breakdown)
  app.post('/api/telemetry/ad-tap', async (req, res) => {
    const body = req.body as {
      visitorId?: string;
      adId?: string;
      placement?: string;
      country?: string;
      timezone?: string;
    };
    const rawAdId = typeof body?.adId === 'string' ? body.adId.trim() : '';
    const rawPlacement = typeof body?.placement === 'string' ? body.placement.trim() : '';
    if (!rawAdId || !rawPlacement) {
      res.status(400).json({ error: 'adId and placement required' });
      return;
    }

    const cleanAdId = rawAdId.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) || 'classic-brand-tz';
    const cleanPlacement =
      rawPlacement.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) || 'unknown_placement';
    const rawVisitor = typeof body?.visitorId === 'string' ? body.visitorId.trim() : '';
    const cleanVisitor =
      rawVisitor.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
      `ip_${crypto.createHash('sha1').update(String(req.ip || 'anon')).digest('hex').slice(0, 16)}`;

    const country = await resolveTelemetryCountry(req, body?.timezone);
    const resolvedCountry =
      country.code !== 'UNKNOWN'
        ? country.code
        : typeof body?.country === 'string' && /^[A-Z]{2}$/i.test(body.country.trim())
        ? body.country.trim().toUpperCase()
        : 'TZ';

    const nowMs = Date.now();
    const dayKey = getUtcDateKey(nowMs);
    const telemetry = loadTelemetryStore();

    telemetry.totalTzAdTaps = Number(telemetry.totalTzAdTaps || 0) + 1;
    telemetry.tzAdTapsByPlacement = telemetry.tzAdTapsByPlacement || {};
    telemetry.tzAdTapsByPlacement[cleanPlacement] =
      (telemetry.tzAdTapsByPlacement[cleanPlacement] || 0) + 1;

    telemetry.tzAdTapsByAdId = telemetry.tzAdTapsByAdId || {};
    telemetry.tzAdTapsByAdId[cleanAdId] = (telemetry.tzAdTapsByAdId[cleanAdId] || 0) + 1;

    telemetry.tzAdUniqueUsers = telemetry.tzAdUniqueUsers || {};
    const prevUser = telemetry.tzAdUniqueUsers[cleanVisitor];
    const isNewTapper = !prevUser;
    const tappedTodayBefore = Boolean(prevUser && getUtcDateKey(prevUser.lastTapAt) === dayKey);
    telemetry.tzAdUniqueUsers[cleanVisitor] = {
      firstTapAt: prevUser?.firstTapAt || nowMs,
      lastTapAt: nowMs,
      taps: (prevUser?.taps || 0) + 1,
      lastPlacement: cleanPlacement,
    };
    telemetry.tzAdTotalUniqueUsersAllTime = Math.max(
      Number(telemetry.tzAdTotalUniqueUsersAllTime || 0) + (isNewTapper ? 1 : 0),
      Object.keys(telemetry.tzAdUniqueUsers).length
    );

    telemetry.tzAdDailyStats = telemetry.tzAdDailyStats || {};
    const adDay = telemetry.tzAdDailyStats[dayKey] || {
      date: dayKey,
      taps: 0,
      uniqueUsers: 0,
    };
    adDay.taps += 1;
    if (!tappedTodayBefore) {
      adDay.uniqueUsers += 1;
    }
    telemetry.tzAdDailyStats[dayKey] = adDay;

    telemetry.recentEvents.unshift({
      type: 'ad_tap',
      mediaId: cleanAdId,
      detail: `TZ Sponsor Tap (${cleanPlacement}) → WhatsApp`,
      countryCode: resolvedCountry,
      timestamp: nowMs,
    });

    saveTelemetryStore(telemetry);
    res.json({
      ok: true,
      totalTaps: telemetry.totalTzAdTaps,
      uniqueUsers: telemetry.tzAdTotalUniqueUsersAllTime,
    });
  });

  app.post('/api/telemetry/pageview', async (req, res) => {
    const body = req.body as {
      visitorId?: string;
      path?: string;
      referrer?: string;
      appMode?: string;
      packageName?: string;
      appVersion?: string;
      timezone?: string;
    };
    const rawVisitor = typeof body?.visitorId === 'string' ? body.visitorId.trim() : '';
    const rawPath = typeof body?.path === 'string' ? body.path.trim() : '/';
    if (!rawVisitor) {
      res.status(400).json({ error: 'visitorId required' });
      return;
    }
    const cleanVisitor = rawVisitor.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'anon';
    const cleanPath = (rawPath.startsWith('/') ? rawPath : `/${rawPath}`).slice(0, 140) || '/';

    const country = await resolveTelemetryCountry(req, body.timezone);
    const { deviceType, browserName, referrerSource } = classifyTelemetryClient(
      req,
      body.appMode,
      body.referrer,
      cleanPath
    );
    const dayKey = getUtcDateKey();
    const nowMs = Date.now();

    const telemetry = loadTelemetryStore();
    telemetry.totalPageViews = Number(telemetry.totalPageViews || 0) + 1;
    telemetry.pageViewsByPath = telemetry.pageViewsByPath || {};
    telemetry.pageViewsByPath[cleanPath] = (telemetry.pageViewsByPath[cleanPath] || 0) + 1;

    telemetry.recentVisitors = telemetry.recentVisitors || {};
    const isBrandNewOverall = !(cleanVisitor in telemetry.recentVisitors);
    telemetry.recentVisitors[cleanVisitor] = nowMs;
    telemetry.totalUniqueVisitorsAllTime = Math.max(
      Number(telemetry.totalUniqueVisitorsAllTime || 0) + (isBrandNewOverall ? 1 : 0),
      Object.keys(telemetry.recentVisitors).length
    );

    const ua = String(req.headers['user-agent'] || '').toLowerCase();
    const cleanPkg = String(body?.packageName || '').trim().slice(0, 120);
    const isNativeAndroidApp =
      Boolean(cleanPkg) ||
      body.appMode === 'android_app' ||
      ua.includes('com.nelitv.app') ||
      ua.includes('com.neliplay.app') ||
      ua.includes('nelitv') ||
      ua.includes('neliplayapp');

    if (isNativeAndroidApp) {
      const resolvedPkg = cleanPkg || (ua.includes('com.neliplay.app') ? 'com.neliplay.app' : DEFAULT_ANDROID_PACKAGE);
      telemetry.appVisitors = telemetry.appVisitors || {};
      const prevApp = telemetry.appVisitors[cleanVisitor];
      const isNewAppUser = !prevApp;
      telemetry.appVisitors[cleanVisitor] = {
        firstSeenAt: prevApp?.firstSeenAt || nowMs,
        lastSeenAt: nowMs,
        packageName: resolvedPkg,
        appVersion: body.appVersion ? String(body.appVersion).trim().slice(0, 40) : prevApp?.appVersion,
        countryCode: country.code !== 'UNKNOWN' ? country.code : prevApp?.countryCode,
        sessions: (prevApp?.sessions || 0) + 1,
      };
      telemetry.totalAppUsersAllTime = Math.max(
        Number(telemetry.totalAppUsersAllTime || 0) + (isNewAppUser ? 1 : 0),
        Object.keys(telemetry.appVisitors).length
      );
      telemetry.appSessionsTotal = Number(telemetry.appSessionsTotal || 0) + 1;
      telemetry.appDailyStats = telemetry.appDailyStats || {};
      const appDay = telemetry.appDailyStats[dayKey] || {
        date: dayKey,
        sessions: 0,
        newUsers: 0,
        plays: 0,
      };
      appDay.sessions += 1;
      if (isNewAppUser) appDay.newUsers += 1;
      telemetry.appDailyStats[dayKey] = appDay;
    }

    telemetry.visitorCountryMap = telemetry.visitorCountryMap || {};
    telemetry.visitorsByCountry = telemetry.visitorsByCountry || {};
    const prevCountry = telemetry.visitorCountryMap[cleanVisitor];
    const cEntry = telemetry.visitorsByCountry[country.code] || {
      code: country.code,
      name: country.name,
      pageViews: 0,
      uniqueVisitors: 0,
      plays: 0,
    };
    cEntry.pageViews += 1;
    if (!prevCountry) {
      cEntry.uniqueVisitors += 1;
      telemetry.visitorCountryMap[cleanVisitor] = country.code;
    }
    telemetry.visitorsByCountry[country.code] = cEntry;

    telemetry.devicesByType = telemetry.devicesByType || {};
    telemetry.devicesByType[deviceType] = (telemetry.devicesByType[deviceType] || 0) + 1;

    telemetry.browsersByName = telemetry.browsersByName || {};
    telemetry.browsersByName[browserName] = (telemetry.browsersByName[browserName] || 0) + 1;

    telemetry.referrersBySource = telemetry.referrersBySource || {};
    telemetry.referrersBySource[referrerSource] =
      (telemetry.referrersBySource[referrerSource] || 0) + 1;

    telemetry.dailyStats = telemetry.dailyStats || {};
    const dayBucket = telemetry.dailyStats[dayKey] || {
      date: dayKey,
      pageViews: 0,
      plays: 0,
      searches: 0,
      shares: 0,
    };
    dayBucket.pageViews += 1;
    telemetry.dailyStats[dayKey] = dayBucket;

    saveTelemetryStore(telemetry);
    res.json({ ok: true });
  });

  // Dedicated Android App Analytics Endpoint (com.nelitv.app)
  app.post('/api/v1/android/analytics/ping', async (req, res) => {
    const body = req.body as {
      packageName?: string;
      visitorId?: string;
      appVersion?: string;
      screen?: string;
      eventType?: 'open' | 'heartbeat' | 'play' | 'search' | 'share' | 'download_success' | 'playback_error';
      mediaId?: string;
      query?: string;
      resultCount?: number;
      detail?: string;
      timezone?: string;
    };

    const rawVisitor = typeof body?.visitorId === 'string' ? body.visitorId.trim() : '';
    if (!rawVisitor) {
      res.status(400).json({ error: 'visitorId required' });
      return;
    }

    const cleanVisitor = rawVisitor.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'android_anon';
    const cleanPkg =
      typeof body?.packageName === 'string' && body.packageName.trim()
        ? body.packageName.trim().slice(0, 120)
        : DEFAULT_ANDROID_PACKAGE;
    const cleanVersion =
      typeof body?.appVersion === 'string' && body.appVersion.trim()
        ? body.appVersion.trim().slice(0, 40)
        : undefined;
    const eventType = body?.eventType || 'open';
    const nowMs = Date.now();
    const dayKey = getUtcDateKey(nowMs);
    const country = await resolveTelemetryCountry(req, body?.timezone);

    const telemetry = loadTelemetryStore();

    // Update unified visitors + Android app visitors
    telemetry.recentVisitors = telemetry.recentVisitors || {};
    const isNewOverall = !(cleanVisitor in telemetry.recentVisitors);
    telemetry.recentVisitors[cleanVisitor] = nowMs;
    telemetry.totalUniqueVisitorsAllTime = Math.max(
      Number(telemetry.totalUniqueVisitorsAllTime || 0) + (isNewOverall ? 1 : 0),
      Object.keys(telemetry.recentVisitors).length
    );

    telemetry.appVisitors = telemetry.appVisitors || {};
    const prevApp = telemetry.appVisitors[cleanVisitor];
    const isNewAppUser = !prevApp;
    telemetry.appVisitors[cleanVisitor] = {
      firstSeenAt: prevApp?.firstSeenAt || nowMs,
      lastSeenAt: nowMs,
      packageName: cleanPkg,
      appVersion: cleanVersion || prevApp?.appVersion,
      countryCode: country.code !== 'UNKNOWN' ? country.code : prevApp?.countryCode,
      sessions: (prevApp?.sessions || 0) + (eventType === 'open' ? 1 : 0) || (prevApp?.sessions || 1),
    };
    telemetry.totalAppUsersAllTime = Math.max(
      Number(telemetry.totalAppUsersAllTime || 0) + (isNewAppUser ? 1 : 0),
      Object.keys(telemetry.appVisitors).length
    );
    if (eventType === 'open' || isNewAppUser) {
      telemetry.appSessionsTotal = Number(telemetry.appSessionsTotal || 0) + 1;
    }

    telemetry.appDailyStats = telemetry.appDailyStats || {};
    const appDay = telemetry.appDailyStats[dayKey] || {
      date: dayKey,
      sessions: 0,
      newUsers: 0,
      plays: 0,
    };
    if (eventType === 'open' || isNewAppUser) appDay.sessions += 1;
    if (isNewAppUser) appDay.newUsers += 1;

    telemetry.dailyStats = telemetry.dailyStats || {};
    const dayBucket = telemetry.dailyStats[dayKey] || {
      date: dayKey,
      pageViews: 0,
      plays: 0,
      searches: 0,
      shares: 0,
    };

    if (eventType === 'open') {
      telemetry.totalPageViews = Number(telemetry.totalPageViews || 0) + 1;
      dayBucket.pageViews += 1;
      const screenPath = body.screen ? String(body.screen).slice(0, 120) : '/app/home';
      telemetry.pageViewsByPath = telemetry.pageViewsByPath || {};
      telemetry.pageViewsByPath[screenPath] = (telemetry.pageViewsByPath[screenPath] || 0) + 1;

      telemetry.devicesByType = telemetry.devicesByType || {};
      const devLabel = `Android App (${cleanPkg})`;
      telemetry.devicesByType[devLabel] = (telemetry.devicesByType[devLabel] || 0) + 1;

      telemetry.browsersByName = telemetry.browsersByName || {};
      telemetry.browsersByName['NeliPlay / NeliTV APK'] =
        (telemetry.browsersByName['NeliPlay / NeliTV APK'] || 0) + 1;
    }

    telemetry.visitorCountryMap = telemetry.visitorCountryMap || {};
    telemetry.visitorsByCountry = telemetry.visitorsByCountry || {};
    const prevCountry = telemetry.visitorCountryMap[cleanVisitor];
    const cEntry = telemetry.visitorsByCountry[country.code] || {
      code: country.code,
      name: country.name,
      pageViews: 0,
      uniqueVisitors: 0,
      plays: 0,
    };
    if (eventType === 'open') cEntry.pageViews += 1;
    if (!prevCountry) {
      cEntry.uniqueVisitors += 1;
      telemetry.visitorCountryMap[cleanVisitor] = country.code;
    }

    if (eventType === 'play' && body.mediaId) {
      const cleanMediaId = String(body.mediaId).trim().slice(0, 80);
      telemetry.totalPlays += 1;
      telemetry.appPlaysTotal = Number(telemetry.appPlaysTotal || 0) + 1;
      telemetry.viewCountsById[cleanMediaId] = (telemetry.viewCountsById[cleanMediaId] || 0) + 1;
      dayBucket.plays += 1;
      appDay.plays += 1;
      cEntry.plays += 1;

      const { media } = loadCatalogData();
      const matched = media.find((m) => m.id === cleanMediaId);
      let catKey = 'movie';
      if (cleanMediaId.startsWith('live-')) {
        catKey = 'live';
      } else if (matched) {
        catKey = matched.swahiliNarrated
          ? 'swahili'
          : matched.contentType || (matched.kind === 'series' ? 'series' : 'movie');
      }
      telemetry.playsByCategory = telemetry.playsByCategory || {};
      telemetry.playsByCategory[catKey] = (telemetry.playsByCategory[catKey] || 0) + 1;

      telemetry.recentEvents.unshift({
        type: 'play',
        mediaId: cleanMediaId,
        detail: body.detail ? String(body.detail).slice(0, 180) : `${cleanPkg}: ${matched?.title || cleanMediaId}`,
        countryCode: country.code !== 'UNKNOWN' ? country.code : undefined,
        timestamp: nowMs,
      });
    } else if (eventType === 'search' && body.query) {
      const cleanQuery = String(body.query).trim().replace(/\s+/g, ' ').slice(0, 80);
      if (cleanQuery.length >= 2) {
        const normKey = cleanQuery.toLowerCase();
        const rCount = typeof body.resultCount === 'number' ? Math.max(0, Math.round(body.resultCount)) : 0;
        telemetry.totalSearches = Number(telemetry.totalSearches || 0) + 1;
        telemetry.searchQueries = telemetry.searchQueries || {};
        const prevQ = telemetry.searchQueries[normKey] || {
          query: cleanQuery,
          count: 0,
          zeroResults: 0,
          lastResultCount: rCount,
          lastSearchedAt: nowMs,
        };
        prevQ.count += 1;
        if (rCount === 0) prevQ.zeroResults += 1;
        prevQ.lastResultCount = rCount;
        prevQ.lastSearchedAt = nowMs;
        prevQ.query = cleanQuery;
        telemetry.searchQueries[normKey] = prevQ;
        dayBucket.searches += 1;
      }
    } else if (eventType === 'share' && body.mediaId) {
      const cleanMediaId = String(body.mediaId).trim().slice(0, 80);
      telemetry.totalShares = Number(telemetry.totalShares || 0) + 1;
      telemetry.sharesById = telemetry.sharesById || {};
      telemetry.sharesById[cleanMediaId] = (telemetry.sharesById[cleanMediaId] || 0) + 1;
      dayBucket.shares += 1;
    } else if (eventType === 'download_success' && body.mediaId) {
      const cleanMediaId = String(body.mediaId).trim().slice(0, 80);
      telemetry.totalDownloads = Number(telemetry.totalDownloads || 0) + 1;
      telemetry.downloadsById = telemetry.downloadsById || {};
      telemetry.downloadsById[cleanMediaId] = (telemetry.downloadsById[cleanMediaId] || 0) + 1;
    } else if (eventType === 'playback_error') {
      telemetry.playbackErrors += 1;
    }

    telemetry.visitorsByCountry[country.code] = cEntry;
    telemetry.dailyStats[dayKey] = dayBucket;
    telemetry.appDailyStats[dayKey] = appDay;

    saveTelemetryStore(telemetry);

    const appEntries = Object.values(telemetry.appVisitors || {});
    res.json({
      ok: true,
      packageName: cleanPkg,
      realUsersNow: appEntries.filter((v) => nowMs - v.lastSeenAt <= 15 * 60 * 1000).length,
      totalAppUsers: Number(telemetry.totalAppUsersAllTime || appEntries.length),
    });
  });

  app.post('/api/telemetry/search', async (req, res) => {
    const body = req.body as {
      query?: string;
      resultCount?: number;
      timezone?: string;
    };
    const rawQuery = typeof body?.query === 'string' ? body.query.trim() : '';
    const cleanQuery = rawQuery.replace(/\s+/g, ' ').slice(0, 80);
    if (cleanQuery.length < 2) {
      res.status(400).json({ error: 'Search query too short' });
      return;
    }

    const resultCount =
      typeof body?.resultCount === 'number' && Number.isFinite(body.resultCount)
        ? Math.max(0, Math.round(body.resultCount))
        : 0;
    const normalizedKey = cleanQuery.toLowerCase();
    const country = await resolveTelemetryCountry(req, body.timezone);
    const dayKey = getUtcDateKey();

    const telemetry = loadTelemetryStore();
    telemetry.totalSearches = Number(telemetry.totalSearches || 0) + 1;
    telemetry.searchQueries = telemetry.searchQueries || {};
    const existing = telemetry.searchQueries[normalizedKey] || {
      query: cleanQuery,
      count: 0,
      zeroResults: 0,
      lastResultCount: resultCount,
      lastSearchedAt: Date.now(),
    };
    existing.count += 1;
    if (resultCount === 0) existing.zeroResults += 1;
    existing.lastResultCount = resultCount;
    existing.lastSearchedAt = Date.now();
    existing.query = cleanQuery;
    telemetry.searchQueries[normalizedKey] = existing;

    telemetry.dailyStats = telemetry.dailyStats || {};
    const dayBucket = telemetry.dailyStats[dayKey] || {
      date: dayKey,
      pageViews: 0,
      plays: 0,
      searches: 0,
      shares: 0,
    };
    dayBucket.searches += 1;
    telemetry.dailyStats[dayKey] = dayBucket;

    telemetry.recentEvents.unshift({
      type: 'search',
      mediaId: normalizedKey,
      detail: `"${cleanQuery}" (${resultCount} results)`,
      countryCode: country.code !== 'UNKNOWN' ? country.code : undefined,
      timestamp: Date.now(),
    });

    saveTelemetryStore(telemetry);
    res.json({ ok: true });
  });

  app.get('/api/admin/auth/status', (req, res) => {
    const runtime = loadRuntimeAdminStore();
    const session = verifyAdminSessionToken(req.headers.authorization);
    const configured = isAdminPasswordConfigured(runtime);
    res.set('Cache-Control', 'no-store').json({
      passwordConfigured: configured,
      authenticated: Boolean(session),
      ...(session ? { adminEmail: session.email } : {}),
    });
  });

  app.post('/api/admin/auth/setup', (req, res) => {
    if (!checkAdminRateLimit(req)) {
      res.status(429).json({ error: 'Too many attempts. Please try again later.' });
      return;
    }
    const runtime = loadRuntimeAdminStore();
    if (isAdminPasswordConfigured(runtime)) {
      res.status(403).json({ error: 'Admin credentials are already configured.' });
      return;
    }
    const body = req.body as { email?: string; password?: string };
    const emailInput = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const passwordInput = typeof body?.password === 'string' ? body.password : '';
    const expectedEmail = resolveAdminExpectedEmail(runtime);

    if (!emailInput || !safeCompareStrings(emailInput, expectedEmail)) {
      recordAdminAuthFailure(req);
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (passwordInput.length < 6 || passwordInput.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }

    runtime.claimedAdminEmail = expectedEmail;
    runtime.adminPasswordHash = hashPasswordScrypt(passwordInput);
    saveRuntimeAdminStore(runtime);
    clearAdminAuthFailures(req);

    const token = issueAdminSessionToken(expectedEmail);
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      token,
      adminEmail: expectedEmail,
    });
  });

  app.post('/api/admin/auth/login', (req, res) => {
    if (!checkAdminRateLimit(req)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }
    const runtime = loadRuntimeAdminStore();
    if (!isAdminPasswordConfigured(runtime)) {
      res.status(428).json({
        error: 'Initial admin setup required.',
        needsSetup: true,
      });
      return;
    }

    const body = req.body as { email?: string; password?: string };
    const emailInput = typeof body?.email === 'string' ? body.email : '';
    const passwordInput = typeof body?.password === 'string' ? body.password : '';

    if (!emailInput || !passwordInput || !verifyAdminEmailAndPassword(runtime, emailInput, passwordInput)) {
      recordAdminAuthFailure(req);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    clearAdminAuthFailures(req);
    const verifiedEmail = resolveAdminExpectedEmail(runtime);
    const token = issueAdminSessionToken(verifiedEmail);
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      token,
      adminEmail: verifiedEmail,
    });
  });

  app.post('/api/admin/auth/firebase', async (req, res) => {
    if (!checkAdminRateLimit(req)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }
    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified) {
      recordAdminAuthFailure(req);
      res.status(401).json({ error: 'Valid Google sign-in token required.' });
      return;
    }
    const runtime = loadRuntimeAdminStore();
    const { authorized, adminEmail } = resolveAuthorizedAdminEmail(runtime, verified);
    if (!authorized) {
      recordAdminAuthFailure(req);
      res.status(403).json({
        error: `Signed in as ${verified.email}, which is not the configured administrator account.`,
      });
      return;
    }
    clearAdminAuthFailures(req);
    const token = issueAdminSessionToken(adminEmail);
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      token,
      adminEmail,
    });
  });

  async function requireAdmin(req: express.Request, res: express.Response): Promise<{ adminEmail: string; runtime: RuntimeAdminStore } | null> {
    const runtime = loadRuntimeAdminStore();
    const adminSession = verifyAdminSessionToken(req.headers.authorization);
    if (adminSession && safeCompareStrings(adminSession.email, resolveAdminExpectedEmail(runtime))) {
      return { adminEmail: adminSession.email, runtime };
    }

    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return null;
    }
    const { authorized, adminEmail } = resolveAuthorizedAdminEmail(runtime, verified);
    if (!authorized) {
      res.status(403).json({
        error: 'Access denied.',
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
    invalidateCatalogDataCache();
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

    // Duplicate, incomplete & content classification diagnostics
    const seenTitleYear = new Map<string, string[]>();
    const duplicateIds: string[] = [];
    const incompleteIds: string[] = [];
    const manualReviewIds: string[] = [];
    const excludedIds: string[] = [];
    for (const m of allCatalog.media) {
      const key = `${m.title.trim().toLowerCase()}::${m.year}`;
      const list = seenTitleYear.get(key) || [];
      list.push(m.id);
      seenTitleYear.set(key, list);
      if (list.length > 1) duplicateIds.push(m.id);
      if (!m.image || !m.synopsisEn || !m.streamUrl || containsChinese(m.title)) {
        incompleteIds.push(m.id);
      }
      if (m.explicitContentReviewStatus === 'manual_review' || m.catalogueEligibility === 'review_required') {
        manualReviewIds.push(m.id);
      }
      if (m.explicitContentReviewStatus === 'rejected' || m.catalogueEligibility === 'excluded') {
        excludedIds.push(m.id);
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
    const revSet = new Set(manualReviewIds);
    const excSet = new Set(excludedIds);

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
      if (filterDiagnostic === 'manual_review' && !revSet.has(m.id)) return false;
      if (filterDiagnostic === 'excluded' && !excSet.has(m.id)) return false;
      if (q) {
        const hit =
          m.title.toLowerCase().includes(q) ||
          (m.originalTitle || '').toLowerCase().includes(q) ||
          (m.alternativeTitles || []).some((alt) => alt.toLowerCase().includes(q)) ||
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

    const nowMs = Date.now();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const visitorTimestamps = Object.values(telemetry.recentVisitors || {});
    const activeVisitors15m = visitorTimestamps.filter((ts) => nowMs - ts <= 15 * 60 * 1000).length;
    const activeVisitors24h = visitorTimestamps.filter((ts) => nowMs - ts <= DAY_MS).length;
    const uniqueVisitors = Math.max(
      Number(telemetry.totalUniqueVisitorsAllTime || 0),
      visitorTimestamps.length
    );

    const allPlatformWindows = {
      realUsersNow: activeVisitors15m,
      past24Hours: activeVisitors24h,
      past7Days: visitorTimestamps.filter((ts) => nowMs - ts <= 7 * DAY_MS).length,
      past30Days: visitorTimestamps.filter((ts) => nowMs - ts <= 30 * DAY_MS).length,
      past3Months: visitorTimestamps.filter((ts) => nowMs - ts <= 90 * DAY_MS).length,
      past6Months: visitorTimestamps.filter((ts) => nowMs - ts <= 180 * DAY_MS).length,
      past1Year: visitorTimestamps.filter((ts) => nowMs - ts <= 365 * DAY_MS).length,
      totalUsers: uniqueVisitors,
    };

    const appVisitorEntries = Object.values(telemetry.appVisitors || {});
    const appVersionCounts = new Map<string, number>();
    const appCountryCounts = new Map<string, number>();
    for (const v of appVisitorEntries) {
      const ver = v.appVersion || '1.0.0';
      appVersionCounts.set(ver, (appVersionCounts.get(ver) || 0) + 1);
      if (v.countryCode) {
        appCountryCounts.set(v.countryCode, (appCountryCounts.get(v.countryCode) || 0) + 1);
      }
    }

    const appDailyTrend30d: { date: string; sessions: number; newUsers: number; plays: number }[] = [];
    for (let i = 29; i >= 0; i -= 1) {
      const dKey = getUtcDateKey(nowMs - i * DAY_MS);
      const ab = telemetry.appDailyStats?.[dKey];
      appDailyTrend30d.push({
        date: dKey,
        sessions: ab?.sessions || 0,
        newUsers: ab?.newUsers || 0,
        plays: ab?.plays || 0,
      });
    }

    const appAnalytics = {
      packageName: DEFAULT_ANDROID_PACKAGE,
      firebaseProjectId: FIREBASE_PROJECT_ID,
      firestoreDatabaseId: FIREBASE_APPLET_CONFIG.firestoreDatabaseId || '',
      gtmIds: ['GTM-PKLQLVZ5', 'GTM-TBQ73HDP'],
      gaMeasurementId: process.env.VITE_GA_MEASUREMENT_ID || 'G-TQ78YJDMHW',
      realUsersNow: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 15 * 60 * 1000).length,
      past24Hours: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= DAY_MS).length,
      past7Days: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 7 * DAY_MS).length,
      past30Days: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 30 * DAY_MS).length,
      past3Months: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 90 * DAY_MS).length,
      past6Months: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 180 * DAY_MS).length,
      past1Year: appVisitorEntries.filter((v) => nowMs - v.lastSeenAt <= 365 * DAY_MS).length,
      totalAppUsers: Math.max(
        Number(telemetry.totalAppUsersAllTime || 0),
        appVisitorEntries.length
      ),
      appSessionsTotal: Number(telemetry.appSessionsTotal || 0),
      appPlaysTotal: Number(telemetry.appPlaysTotal || 0),
      versions: Array.from(appVersionCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([version, users]) => ({ version, users })),
      topAppCountries: Array.from(appCountryCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([code, users]) => ({
          code,
          name: telemetry.visitorsByCountry?.[code]?.name || code,
          users,
        })),
      appDailyTrend30d,
      allPlatformWindows,
    };

    const topPages = Object.entries(telemetry.pageViewsByPath || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([pathName, views]) => ({ path: pathName, views }));

    const mediaById = new Map(allCatalog.media.map((m) => [m.id, m]));
    const channelById = new Map(allCatalog.liveChannels.map((c) => [c.id, c]));

    const mostWatched = Object.entries(telemetry.viewCountsById || {})
      .filter(([mediaId, plays]) => plays > 0 && !mediaId.startsWith('live-'))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([mediaId, plays]) => {
        const matched = mediaById.get(mediaId);
        return {
          mediaId,
          title: matched?.title || mediaId,
          kind: matched?.contentType || matched?.kind || 'movie',
          image: matched?.image || '',
          year: matched?.year || null,
          plays,
        };
      });

    const topLiveChannels = Object.entries(telemetry.viewCountsById || {})
      .filter(([mediaId, plays]) => plays > 0 && mediaId.startsWith('live-'))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([channelId, plays]) => {
        const ch = channelById.get(channelId);
        return {
          channelId,
          name: ch?.name || channelId,
          category: ch?.categoryEn || 'Live TV',
          plays,
        };
      });

    const mostShared = Object.entries(telemetry.sharesById || {})
      .filter(([, shares]) => shares > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([mediaId, shares]) => {
        const matched = mediaById.get(mediaId);
        const ch = channelById.get(mediaId);
        return {
          mediaId,
          title: matched?.title || ch?.name || mediaId,
          kind: matched?.contentType || matched?.kind || (ch ? 'live' : 'movie'),
          shares,
        };
      });

    const mostDownloaded = Object.entries(telemetry.downloadsById || {})
      .filter(([, downloads]) => downloads > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([mediaId, downloads]) => {
        const matched = mediaById.get(mediaId);
        return {
          mediaId,
          title: matched?.title || mediaId,
          kind: matched?.contentType || matched?.kind || 'movie',
          downloads,
        };
      });

    const countryList = Object.values(telemetry.visitorsByCountry || {});
    const totalCountryViews = Math.max(
      1,
      countryList.reduce((sum, c) => sum + Number(c.pageViews || 0), 0)
    );
    const topCountries = countryList
      .slice()
      .sort((a, b) => b.pageViews - a.pageViews || b.plays - a.plays)
      .slice(0, 20)
      .map((c) => ({
        ...c,
        sharePct: Math.round((c.pageViews / totalCountryViews) * 100),
      }));

    const searchEntries = Object.values(telemetry.searchQueries || {});
    const topSearches = searchEntries
      .slice()
      .sort((a, b) => b.count - a.count || b.lastSearchedAt - a.lastSearchedAt)
      .slice(0, 15);
    const zeroResultSearches = searchEntries
      .filter((s) => s.zeroResults > 0)
      .sort((a, b) => b.zeroResults - a.zeroResults || b.lastSearchedAt - a.lastSearchedAt)
      .slice(0, 12);

    const toBreakdown = (record: Record<string, number> | undefined) => {
      const entries = Object.entries(record || {}).filter(([, count]) => count > 0);
      const totalSum = Math.max(
        1,
        entries.reduce((acc, [, c]) => acc + c, 0)
      );
      return entries
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([name, count]) => ({
          name,
          count,
          pct: Math.round((count / totalSum) * 100),
        }));
    };

    const CATEGORY_LABELS: Record<string, string> = {
      movie: 'Movies',
      series: 'Series',
      short_drama: 'Short Dramas',
      anime: 'Anime',
      swahili: 'Swahili Narrated',
      live: 'Live TV',
    };
    const categoryPlaysTotal = Math.max(
      1,
      Object.values(telemetry.playsByCategory || {}).reduce((acc, c) => acc + c, 0)
    );
    const categoryBreakdown = Object.entries(telemetry.playsByCategory || {})
      .filter(([, plays]) => plays > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([category, plays]) => ({
        category,
        label: CATEGORY_LABELS[category] || category,
        plays,
        pct: Math.round((plays / categoryPlaysTotal) * 100),
      }));

    const dailyTrend: {
      date: string;
      pageViews: number;
      plays: number;
      searches: number;
      shares: number;
    }[] = [];
    for (let i = 13; i >= 0; i -= 1) {
      const dateStr = getUtcDateKey(nowMs - i * 24 * 60 * 60 * 1000);
      const bucket = telemetry.dailyStats?.[dateStr];
      dailyTrend.push({
        date: dateStr,
        pageViews: bucket?.pageViews || 0,
        plays: bucket?.plays || 0,
        searches: bucket?.searches || 0,
        shares: bucket?.shares || 0,
      });
    }

    const tzAdUserEntries = Object.values(telemetry.tzAdUniqueUsers || {});
    const tzAdDailyTrend14d: { date: string; taps: number; uniqueUsers: number }[] = [];
    for (let i = 13; i >= 0; i -= 1) {
      const dStr = getUtcDateKey(nowMs - i * DAY_MS);
      const b = telemetry.tzAdDailyStats?.[dStr];
      tzAdDailyTrend14d.push({
        date: dStr,
        taps: b?.taps || 0,
        uniqueUsers: b?.uniqueUsers || 0,
      });
    }
    const tzAdTaps24h = (telemetry.tzAdDailyStats?.[getUtcDateKey(nowMs)]?.taps) || 0;
    const tzAdTaps7d = tzAdDailyTrend14d.slice(-7).reduce((sum, d) => sum + d.taps, 0);
    let tzAdTaps30d = 0;
    for (let i = 29; i >= 0; i -= 1) {
      tzAdTaps30d += telemetry.tzAdDailyStats?.[getUtcDateKey(nowMs - i * DAY_MS)]?.taps || 0;
    }
    const tzAdStats = {
      totalTaps: Number(telemetry.totalTzAdTaps || 0),
      uniqueUsers: Math.max(
        Number(telemetry.tzAdTotalUniqueUsersAllTime || 0),
        tzAdUserEntries.length
      ),
      uniqueUsers24h: tzAdUserEntries.filter((u) => nowMs - u.lastTapAt <= DAY_MS).length,
      uniqueUsers7d: tzAdUserEntries.filter((u) => nowMs - u.lastTapAt <= 7 * DAY_MS).length,
      uniqueUsers30d: tzAdUserEntries.filter((u) => nowMs - u.lastTapAt <= 30 * DAY_MS).length,
      taps24h: tzAdTaps24h,
      taps7d: tzAdTaps7d,
      taps30d: tzAdTaps30d,
      byPlacement: toBreakdown(telemetry.tzAdTapsByPlacement),
      byAdId: toBreakdown(telemetry.tzAdTapsByAdId),
      dailyTrend14d: tzAdDailyTrend14d,
    };

    res.json({
      authorized: true,
      adminEmail: authCtx.adminEmail,
      legacyMovieJsonDisconnected: true,
      tmdbConfigured: Boolean(getTmdbAuth()),
      counts,
      syncState,
      translationStats,
      telemetry: {
        ...telemetry,
        gaMeasurementId: process.env.VITE_GA_MEASUREMENT_ID || 'G-TQ78YJDMHW',
        totalPageViews: Number(telemetry.totalPageViews || 0),
        totalSearches: Number(telemetry.totalSearches || 0),
        totalShares: Number(telemetry.totalShares || 0),
        totalDownloads: Number(telemetry.totalDownloads || 0),
        uniqueVisitors,
        activeVisitors15m,
        activeVisitors24h,
        appAnalytics,
        tzAdStats,
        topPages,
        mostWatched,
        topLiveChannels,
        mostShared,
        mostDownloaded,
        topCountries,
        topSearches,
        zeroResultSearches,
        devices: toBreakdown(telemetry.devicesByType),
        browsers: toBreakdown(telemetry.browsersByName),
        referrers: toBreakdown(telemetry.referrersBySource),
        categoryBreakdown,
        dailyTrend,
      },
      diagnostics: {
        duplicateCount: duplicateIds.length,
        incompleteCount: incompleteIds.length,
        embeddedAdCount: allCatalog.media.filter((m) => m.adConfig?.hasEmbeddedAd).length,
        manualReviewCount: manualReviewIds.length,
        excludedCount: excludedIds.length,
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

  app.get('/api/admin/external-analytics', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    try {
      const payload = await getExternalAnalyticsPayload({
        days: req.query.days,
        forceRefresh: String(req.query.refresh || '') === '1',
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Unable to fetch external analytics reports.' });
    }
  });

  // Admin Direct Sponsor Ads & Backup VAST Tag Rotation Manager
  app.get('/api/admin/sponsor-ads', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadSponsorAdsStore());
  });

  app.post('/api/admin/sponsor-ads', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const result = createSponsorAd((req.body || {}) as Record<string, unknown>);
    if ('error' in result) {
      res.status(400).json(result);
      return;
    }
    res.status(201).json({ ok: true, ad: result });
  });

  app.put('/api/admin/sponsor-ads/:id', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const result = updateSponsorAd(
      String(req.params.id || ''),
      (req.body || {}) as Record<string, unknown>
    );
    if ('error' in result) {
      res.status(result.status || 400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, ad: result });
  });

  app.delete('/api/admin/sponsor-ads/:id', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const ok = deleteSponsorAd(String(req.params.id || ''));
    if (!ok) {
      res.status(404).json({ error: 'Sponsor ad not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/admin/ad-settings', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const updated = updateAdSettings({
      backupVastUrls: req.body?.backupVastUrls,
      settings: req.body?.settings,
    });
    res.json({ ok: true, store: updated });
  });

  // Admin Live Remote Embed Player Control (updates all existing Blogger embeds immediately)
  app.get('/api/admin/embed-config', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadEmbedConfig());
  });

  app.put('/api/admin/embed-config', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const body = (req.body || {}) as Partial<EmbedRemoteConfig>;
    const updated = saveEmbedConfig(body);
    res.json({ ok: true, config: updated });
  });

  // Admin Global Celebrations & Smart Welcome Management
  app.get('/api/admin/celebrations', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(loadCelebrationsConfig());
  });

  app.put('/api/admin/celebrations', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    try {
      const updated = saveCelebrationsConfig(req.body || {});
      res.json({ ok: true, config: updated });
    } catch {
      res.status(400).json({ error: 'Invalid celebration configuration payload.' });
    }
  });

  // Admin Managed Live Channels Server CRUD (authorized HLS/DASH/MP4 streams, zero third-party DRM keys)
  app.get('/api/admin/channels', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    res.setHeader('Cache-Control', 'no-store');
    const store = loadManagedChannelsStore();
    res.json({
      ok: true,
      count: store.channels.length,
      updatedAt: store.updatedAt,
      channels: store.channels,
    });
  });

  app.post('/api/admin/channels', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const result = createManagedChannel(req.body || {});
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    knownStreamHostsCache = null;
    const all = loadManagedChannels();
    res.status(201).json({ ok: true, channel: result.channel, count: all.length });
  });

  app.put('/api/admin/channels/:id', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const id = String(req.params.id || '').trim();
    const result = updateManagedChannel(id, req.body || {});
    if (!result.ok) {
      res.status(result.notFound ? 404 : 400).json({ ok: false, error: result.error });
      return;
    }
    knownStreamHostsCache = null;
    res.json({ ok: true, channel: result.channel });
  });

  app.delete('/api/admin/channels/:id', async (req, res) => {
    const authCtx = await requireAdmin(req, res);
    if (!authCtx) return;
    const id = String(req.params.id || '').trim();
    const deleted = deleteManagedChannel(id);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'Channel not found.' });
      return;
    }
    knownStreamHostsCache = null;
    res.json({ ok: true, id });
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
      explicitContentReviewStatus?: 'approved' | 'manual_review' | 'rejected';
      catalogueEligibility?: 'eligible' | 'review_required' | 'excluded';
      reviewReason?: string;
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

    const hnStore = loadHongniuCatalogueStore();
    const hnTarget = hnStore[id];

    if (typeof body.title === 'string' && body.title.trim()) {
      nextOverride.title = body.title.trim().slice(0, 180);
      const tCache = loadTranslationCache();
      if (hnTarget) {
        tCache[id] = {
          sourceHash: computeTranslationSourceHash(hnTarget),
          originalTitle: hnTarget.originalTitle || hnTarget.title,
          translatedTitle: nextOverride.title,
          originalSynopsis: hnTarget.originalSynopsis,
          translatedSynopsis: body.synopsisEn?.trim() || hnTarget.synopsisEn,
          provider: 'manual',
          updatedAt: Date.now(),
        };
        saveTranslationCache(tCache);
        hnTarget.title = nextOverride.title;
        if (body.synopsisEn?.trim()) hnTarget.synopsisEn = body.synopsisEn.trim();
        hnTarget.translationStatus = 'translated';
        hnTarget.translationSource = 'manual';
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
    if (
      body.explicitContentReviewStatus === 'approved' ||
      body.explicitContentReviewStatus === 'manual_review' ||
      body.explicitContentReviewStatus === 'rejected'
    ) {
      nextOverride.explicitContentReviewStatus = body.explicitContentReviewStatus;
      nextOverride.catalogueEligibility =
        body.catalogueEligibility ||
        (body.explicitContentReviewStatus === 'approved'
          ? 'eligible'
          : body.explicitContentReviewStatus === 'manual_review'
          ? 'review_required'
          : 'excluded');
      nextOverride.reviewReason =
        body.reviewReason?.trim() ||
        `Manually marked ${body.explicitContentReviewStatus} by ${authCtx.adminEmail}`;
      if (hnTarget) {
        hnTarget.explicitContentReviewStatus = nextOverride.explicitContentReviewStatus;
        hnTarget.catalogueEligibility = nextOverride.catalogueEligibility;
        hnTarget.reviewReason = nextOverride.reviewReason;
      }
    }
    if (hnTarget) {
      saveHongniuCatalogueStore(hnStore);
    }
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
    invalidateCatalogDataCache();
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

  // --- Cast & Actors Directory by Category (TMDB + Catalog Cross-Matched) ---
  interface CastDirectoryEntry {
    id: string;
    tmdbPersonId?: number;
    name: string;
    roleEn: string;
    roleSw: string;
    knownForDepartment: string;
    profileImage?: string;
    popularity: number;
    categories: string[];
    knownTitles: string[];
    playableCount: number;
    playableWatchIds: string[];
  }

  interface TmdbPersonRow {
    id: number;
    name: string;
    known_for_department?: string;
    profile_path?: string | null;
    popularity?: number;
    known_for?: {
      id?: number;
      title?: string;
      name?: string;
      original_language?: string;
      genre_ids?: number[];
      media_type?: string;
    }[];
  }

  let castDirectoryCache: {
    expiresAt: number;
    catalogLength: number;
    entries: CastDirectoryEntry[];
  } | null = null;

  function classifyCastCategories(params: {
    department: string;
    isTrending?: boolean;
    knownFor?: TmdbPersonRow['known_for'];
    matchedItems: CatalogMediaRecord[];
  }): string[] {
    const cats = new Set<string>();
    if (params.isTrending) cats.add('trending');
    if (params.matchedItems.length > 0) cats.add('featured');
    if (params.department.toLowerCase().includes('direct')) cats.add('directors');

    const genreIds = new Set<number>();
    const langs = new Set<string>();
    for (const kf of params.knownFor || []) {
      (kf.genre_ids || []).forEach((g) => genreIds.add(g));
      if (kf.original_language) langs.add(kf.original_language.toLowerCase());
    }

    if (
      genreIds.has(28) ||
      genreIds.has(53) ||
      genreIds.has(80) ||
      genreIds.has(10752) ||
      genreIds.has(10759) ||
      params.matchedItems.some((m) =>
        m.genres.some((g) => /action|thriller|crime|war/i.test(g))
      )
    ) {
      cats.add('action');
    }

    if (
      langs.has('zh') ||
      langs.has('cn') ||
      langs.has('ko') ||
      langs.has('ja') ||
      langs.has('th') ||
      params.matchedItems.some((m) =>
        /china|hong kong|taiwan|south korea|japan|thailand/i.test(m.country)
      )
    ) {
      cats.add('asian');
    }

    if (
      genreIds.has(16) ||
      params.matchedItems.some((m) => m.contentType === 'anime' || m.genres.includes('Animation'))
    ) {
      cats.add('anime');
    }

    if (
      genreIds.has(18) ||
      genreIds.has(10749) ||
      genreIds.has(35) ||
      params.matchedItems.some((m) =>
        m.genres.some((g) => /drama|romance|comedy|mature/i.test(g))
      )
    ) {
      cats.add('drama_romance');
    }

    if (
      params.matchedItems.some(
        (m) =>
          m.swahiliNarrated ||
          /tanzania|kenya|nigeria|uganda/i.test(m.country)
      )
    ) {
      cats.add('swahili_africa');
    }

    if (cats.size === 0) cats.add('drama_romance');
    return Array.from(cats);
  }

  async function buildCastDirectory(): Promise<CastDirectoryEntry[]> {
    const { media, cast } = loadCatalogData();
    if (
      castDirectoryCache &&
      Date.now() < castDirectoryCache.expiresAt &&
      castDirectoryCache.catalogLength === media.length
    ) {
      return castDirectoryCache.entries;
    }

    const mediaByActorLower = new Map<string, CatalogMediaRecord[]>();
    const addActorTitle = (rawActor: string, item: CatalogMediaRecord) => {
      const key = rawActor.trim().toLowerCase();
      if (!key || key.length < 2) return;
      const arr = mediaByActorLower.get(key) || [];
      if (!arr.some((m) => m.id === item.id)) {
        arr.push(item);
        mediaByActorLower.set(key, arr);
      }
    };

    const castMap = cast || {};

    for (const item of media) {
      for (const name of item.actorNames || []) {
        addActorTitle(name, item);
      }
      for (const cid of item.castIds || []) {
        const cName = castMap[cid]?.name;
        if (cName) addActorTitle(cName, item);
      }
    }

    const byNameMap = new Map<string, CastDirectoryEntry>();

    // Seed from bundled cast directory first
    for (const member of Object.values(castMap)) {
      const matchedItems = mediaByActorLower.get(member.name.toLowerCase()) || [];
      byNameMap.set(member.name.toLowerCase(), {
        id: member.id,
        name: member.name,
        roleEn: member.roleEn || 'Actor',
        roleSw: member.roleSw || 'Mwigizaji',
        knownForDepartment: 'Acting',
        profileImage: member.profileImage,
        popularity: 50 + matchedItems.length * 10,
        categories: classifyCastCategories({
          department: 'Acting',
          matchedItems,
        }),
        knownTitles: matchedItems.slice(0, 3).map((m) => m.title),
        playableCount: matchedItems.length,
        playableWatchIds: matchedItems.slice(0, 6).map((m) => m.watchId),
      });
    }

    // Fetch live TMDB Trending + Popular people (cached 30 min)
    if (getTmdbAuth()) {
      try {
        const [trendingRes, pop1Res, pop2Res, pop3Res] = await Promise.allSettled([
          tmdbFetch('/trending/person/week?language=en-US'),
          tmdbFetch('/person/popular?language=en-US&page=1'),
          tmdbFetch('/person/popular?language=en-US&page=2'),
          tmdbFetch('/person/popular?language=en-US&page=3'),
        ]);

        const trendingIds = new Set<number>();
        const people: TmdbPersonRow[] = [];

        if (trendingRes.status === 'fulfilled') {
          const rows = ((trendingRes.value as { results?: TmdbPersonRow[] })?.results || []);
          for (const r of rows) {
            trendingIds.add(r.id);
            people.push(r);
          }
        }
        for (const resPage of [pop1Res, pop2Res, pop3Res]) {
          if (resPage.status === 'fulfilled') {
            const rows = ((resPage.value as { results?: TmdbPersonRow[] })?.results || []);
            people.push(...rows);
          }
        }

        const tmdbByIdMap = new Map<number, CatalogMediaRecord[]>();
        const tmdbTitleMap = new Map<string, CatalogMediaRecord[]>();
        for (const m of media) {
          if (m.tmdbId) {
            const list = tmdbByIdMap.get(m.tmdbId) || [];
            list.push(m);
            tmdbByIdMap.set(m.tmdbId, list);
          }
          const tKey = m.title.trim().toLowerCase();
          if (tKey) {
            const list = tmdbTitleMap.get(tKey) || [];
            list.push(m);
            tmdbTitleMap.set(tKey, list);
          }
        }

        for (const p of people) {
          if (!p?.id || !p?.name) continue;
          const key = p.name.trim().toLowerCase();
          const directMatches = mediaByActorLower.get(key) || [];
          const knownTitleMatches: CatalogMediaRecord[] = [];
          for (const kf of p.known_for || []) {
            if (kf.id && tmdbByIdMap.has(kf.id)) {
              knownTitleMatches.push(...(tmdbByIdMap.get(kf.id) || []));
            }
            const kTitle = (kf.title || kf.name || '').trim().toLowerCase();
            if (kTitle && tmdbTitleMap.has(kTitle)) {
              knownTitleMatches.push(...(tmdbTitleMap.get(kTitle) || []));
            }
          }
          const seenM = new Set<string>();
          const matchedItems = [...directMatches, ...knownTitleMatches].filter((m) => {
            if (seenM.has(m.id)) return false;
            seenM.add(m.id);
            return true;
          });

          const dept = p.known_for_department || 'Acting';
          const isTrend = trendingIds.has(p.id);
          const knownTitles = Array.from(
            new Set([
              ...matchedItems.map((m) => m.title),
              ...(p.known_for || []).map((k) => k.title || k.name || '').filter(Boolean),
            ])
          ).slice(0, 3);

          const existing = byNameMap.get(key);
          const mergedCats = classifyCastCategories({
            department: dept,
            isTrending: isTrend,
            knownFor: p.known_for,
            matchedItems,
          });

          byNameMap.set(key, {
            id: `tmdb-cast-${p.id}`,
            tmdbPersonId: p.id,
            name: p.name,
            roleEn: dept === 'Directing' ? 'Director' : 'Actor / Cast',
            roleSw: dept === 'Directing' ? 'Muongozaji' : 'Mwigizaji',
            knownForDepartment: dept,
            profileImage: p.profile_path
              ? `https://image.tmdb.org/t/p/w500${p.profile_path}`
              : existing?.profileImage,
            popularity: Number(p.popularity || 0) + matchedItems.length * 15,
            categories: Array.from(new Set([...(existing?.categories || []), ...mergedCats])),
            knownTitles: knownTitles.length > 0 ? knownTitles : existing?.knownTitles || [],
            playableCount: matchedItems.length,
            playableWatchIds: matchedItems.slice(0, 6).map((m) => m.watchId),
          });
        }
      } catch {
        // Keep local catalog actors if TMDB is unreachable
      }
    }

    // Also include top catalog actors from Hongniu/Swahili items (if not already present)
    const catalogActorRank = Array.from(mediaByActorLower.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 120);
    for (const [lowerName, matchedItems] of catalogActorRank) {
      if (byNameMap.has(lowerName)) continue;
      const sampleItem = matchedItems[0];
      const displayName =
        (sampleItem.actorNames || []).find((n) => n.toLowerCase() === lowerName) || lowerName;
      byNameMap.set(lowerName, {
        id: `cat-actor-${slugify(displayName) || lowerName}`,
        name: displayName,
        roleEn: 'Featured Cast',
        roleSw: 'Mwigizaji',
        knownForDepartment: 'Acting',
        popularity: matchedItems.length * 5,
        categories: classifyCastCategories({
          department: 'Acting',
          matchedItems,
        }),
        knownTitles: matchedItems.slice(0, 3).map((m) => m.title),
        playableCount: matchedItems.length,
        playableWatchIds: matchedItems.slice(0, 6).map((m) => m.watchId),
      });
    }

    const entries = Array.from(byNameMap.values()).sort(
      (a, b) =>
        (b.playableCount > 0 ? 1 : 0) - (a.playableCount > 0 ? 1 : 0) ||
        b.popularity - a.popularity
    );

    castDirectoryCache = {
      expiresAt: Date.now() + 30 * 60 * 1000,
      catalogLength: media.length,
      entries,
    };
    return entries;
  }

  app.get('/api/cast', async (req, res) => {
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(60, Math.max(12, Number(req.query.limit || 24) || 24));

    let allEntries = await buildCastDirectory();

    // If user types a query not found in cached popular list, query TMDB /search/person directly
    if (q.length >= 2 && getTmdbAuth()) {
      const localHits = allEntries.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.knownTitles.some((t) => t.toLowerCase().includes(q))
      );
      if (localHits.length < 4) {
        try {
          const searchRes = (await tmdbFetch(
            `/search/person?query=${encodeURIComponent(q)}&language=en-US&page=1`
          )) as { results?: TmdbPersonRow[] };
          const { media } = loadCatalogData();
          const extraEntries: CastDirectoryEntry[] = [];
          const existingIds = new Set(allEntries.map((e) => e.id));
          for (const p of (searchRes.results || []).slice(0, 12)) {
            if (!p?.id || !p?.name) continue;
            const id = `tmdb-cast-${p.id}`;
            if (existingIds.has(id)) continue;
            const lower = p.name.toLowerCase();
            const matchedItems = media.filter((m) =>
              (m.actorNames || []).some((a) => a.toLowerCase().includes(lower))
            );
            extraEntries.push({
              id,
              tmdbPersonId: p.id,
              name: p.name,
              roleEn: p.known_for_department === 'Directing' ? 'Director' : 'Actor / Cast',
              roleSw: p.known_for_department === 'Directing' ? 'Muongozaji' : 'Mwigizaji',
              knownForDepartment: p.known_for_department || 'Acting',
              profileImage: p.profile_path
                ? `https://image.tmdb.org/t/p/w500${p.profile_path}`
                : undefined,
              popularity: Number(p.popularity || 0),
              categories: classifyCastCategories({
                department: p.known_for_department || 'Acting',
                knownFor: p.known_for,
                matchedItems,
              }),
              knownTitles: (p.known_for || [])
                .map((k) => k.title || k.name || '')
                .filter(Boolean)
                .slice(0, 3),
              playableCount: matchedItems.length,
              playableWatchIds: matchedItems.slice(0, 6).map((m) => m.watchId),
            });
          }
          if (extraEntries.length > 0) {
            allEntries = [...allEntries, ...extraEntries];
          }
        } catch {
          // Keep local search matches
        }
      }
    }

    const categoryCounts: Record<string, number> = {
      all: allEntries.length,
      featured: 0,
      trending: 0,
      action: 0,
      asian: 0,
      drama_romance: 0,
      anime: 0,
      directors: 0,
      swahili_africa: 0,
    };
    for (const entry of allEntries) {
      for (const c of entry.categories) {
        categoryCounts[c] = (categoryCounts[c] || 0) + 1;
      }
    }

    const filtered = allEntries.filter((entry) => {
      if (category !== 'all' && !entry.categories.includes(category)) return false;
      if (q) {
        const hit =
          entry.name.toLowerCase().includes(q) ||
          entry.knownTitles.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;

    res.set('Cache-Control', 'public, max-age=120');
    res.json({
      items: filtered.slice(start, start + limit),
      page: safePage,
      limit,
      total,
      totalPages,
      hasMore: safePage < totalPages,
      categoryCounts,
    });
  });

  app.get('/api/cast/:actorId', async (req, res) => {
    const rawActorId = String(req.params.actorId || '').trim();
    const nameHint = String(req.query.name || '').trim();
    const { media } = loadCatalogData();

    let tmdbPersonId = 0;
    const idMatch = rawActorId.match(/^(?:tmdb-cast-)?(\d+)$/);
    if (idMatch) tmdbPersonId = Number(idMatch[1]);

    const directory = await buildCastDirectory();
    const dirMatch = directory.find(
      (e) =>
        e.id.toLowerCase() === rawActorId.toLowerCase() ||
        (nameHint && e.name.toLowerCase() === nameHint.toLowerCase())
    );
    if (!tmdbPersonId && dirMatch?.tmdbPersonId) {
      tmdbPersonId = dirMatch.tmdbPersonId;
    }

    let actorName = dirMatch?.name || nameHint || rawActorId.replace(/^cat-actor-/, '').replace(/-/g, ' ');
    let biography = '';
    let birthday: string | null = null;
    let placeOfBirth: string | null = null;
    let profileImage = dirMatch?.profileImage;
    let knownForDepartment = dirMatch?.knownForDepartment || 'Acting';
    const creditTmdbIds = new Set<number>();
    const creditTitlesLower = new Set<string>();
    const filmography: {
      tmdbId: number;
      title: string;
      year: number | null;
      character?: string;
      mediaType: 'movie' | 'series';
      poster?: string;
      rating?: number;
      watchId?: string;
    }[] = [];

    if (getTmdbAuth()) {
      try {
        if (!tmdbPersonId && actorName) {
          const searchRes = (await tmdbFetch(
            `/search/person?query=${encodeURIComponent(actorName)}&language=en-US&page=1`
          )) as { results?: TmdbPersonRow[] };
          if (searchRes.results?.[0]?.id) {
            tmdbPersonId = searchRes.results[0].id;
          }
        }

        if (tmdbPersonId > 0) {
          const details = (await tmdbFetch(
            `/person/${tmdbPersonId}?append_to_response=combined_credits&language=en-US`
          )) as {
            id: number;
            name?: string;
            biography?: string;
            birthday?: string | null;
            place_of_birth?: string | null;
            profile_path?: string | null;
            known_for_department?: string;
            combined_credits?: {
              cast?: {
                id: number;
                title?: string;
                name?: string;
                character?: string;
                release_date?: string;
                first_air_date?: string;
                media_type?: string;
                poster_path?: string | null;
                vote_average?: number;
                popularity?: number;
              }[];
            };
          };
          actorName = details.name || actorName;
          biography = (details.biography || '').trim();
          birthday = details.birthday || null;
          placeOfBirth = details.place_of_birth || null;
          if (details.profile_path) {
            profileImage = `https://image.tmdb.org/t/p/w500${details.profile_path}`;
          }
          knownForDepartment = details.known_for_department || knownForDepartment;

          const credits = (details.combined_credits?.cast || [])
            .filter((c) => (c.title || c.name) && (c.media_type === 'movie' || c.media_type === 'tv'))
            .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

          const seenCred = new Set<string>();
          for (const c of credits) {
            const cTitle = (c.title || c.name || '').trim();
            const mType = c.media_type === 'tv' ? 'series' : 'movie';
            const credKey = `${mType}:${c.id}`;
            if (seenCred.has(credKey)) continue;
            seenCred.add(credKey);
            creditTmdbIds.add(c.id);
            creditTitlesLower.add(cTitle.toLowerCase());
            if (filmography.length < 24) {
              const yrStr = (c.release_date || c.first_air_date || '').slice(0, 4);
              filmography.push({
                tmdbId: c.id,
                title: cTitle,
                year: yrStr ? Number(yrStr) : null,
                character: c.character || undefined,
                mediaType: mType,
                poster: c.poster_path ? `${TMDB_IMG_POSTER}${c.poster_path}` : undefined,
                rating:
                  typeof c.vote_average === 'number' && c.vote_average > 0
                    ? Number(c.vote_average.toFixed(1))
                    : undefined,
              });
            }
          }
        }
      } catch {
        // Fallback to catalog matches if TMDB person lookup fails
      }
    }

    const lowerActor = actorName.trim().toLowerCase();
    const matchedCatalog = media
      .filter((m) => {
        if (m.tmdbId && creditTmdbIds.has(m.tmdbId)) return true;
        if (creditTitlesLower.has(m.title.trim().toLowerCase())) return true;
        if ((m.actorNames || []).some((a) => a.toLowerCase() === lowerActor || a.toLowerCase().includes(lowerActor))) {
          return true;
        }
        return false;
      })
      .slice(0, 36);

    const watchByTmdb = new Map<number, string>();
    const watchByTitle = new Map<string, string>();
    for (const m of matchedCatalog) {
      if (m.tmdbId) watchByTmdb.set(m.tmdbId, m.watchId);
      watchByTitle.set(m.title.trim().toLowerCase(), m.watchId);
    }
    for (const f of filmography) {
      f.watchId = watchByTmdb.get(f.tmdbId) || watchByTitle.get(f.title.toLowerCase());
    }

    res.json({
      actor: {
        id: tmdbPersonId > 0 ? `tmdb-cast-${tmdbPersonId}` : rawActorId,
        tmdbPersonId: tmdbPersonId > 0 ? tmdbPersonId : undefined,
        name: actorName,
        roleEn: knownForDepartment === 'Directing' ? 'Director' : 'Actor / Cast',
        roleSw: knownForDepartment === 'Directing' ? 'Muongozaji' : 'Mwigizaji',
        knownForDepartment,
        profileImage,
        biography,
        birthday,
        placeOfBirth,
        categories:
          dirMatch?.categories ||
          classifyCastCategories({
            department: knownForDepartment,
            matchedItems: matchedCatalog,
          }),
      },
      playableTitles: matchedCatalog.map(toCatalogSummaryRecord),
      filmography,
    });
  });

  // --- Embeddable Player Metadata & oEmbed Discovery API ---
  const upscaleTmdbForEmbed = (raw?: string | null, size = 'w1280'): string | null => {
    const clean = String(raw || '').trim();
    if (!clean) return null;
    if (/image\.tmdb\.org\/t\/p\//i.test(clean)) {
      return clean.replace(/\/t\/p\/(w\d+|original)\//i, `/t/p/${size}/`);
    }
    return clean;
  };

  app.options('/api/embed/:token', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.options('/api/embed-lookup', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });

  app.get('/api/embed-lookup', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    const origin = getBaseUrl(req);
    const rawTitle = String(req.query.title || '').trim();
    const rawId = String(req.query.watchId || req.query.id || '').trim();
    const { media } = loadCatalogData();

    let found = rawId ? findMediaByDeepLinkToken(media, rawId) : undefined;
    if (!found && rawTitle) {
      const stripSeason = (s: string) =>
        s
          .toLowerCase()
          .replace(/\bseason\s*\d+(\s*-\s*\d+)?\b/gi, '')
          .replace(/\bs\d+\s*e?\d*\b/gi, '')
          .replace(/[^\p{L}\p{N}]+/gu, ' ')
          .trim();
      const targetExact = rawTitle.toLowerCase().trim();
      const targetClean = stripSeason(rawTitle);
      found =
        media.find((m) => (m.title || '').toLowerCase().trim() === targetExact) ||
        media.find((m) => (m.originalTitle || '').toLowerCase().trim() === targetExact) ||
        (targetClean
          ? media.find((m) => stripSeason(m.title || '') === targetClean) ||
            media.find((m) => stripSeason(m.originalTitle || '') === targetClean) ||
            media.find((m) => stripSeason(m.title || '').includes(targetClean) || (targetClean.length >= 4 && targetClean.includes(stripSeason(m.title || ''))))
          : undefined);
    }

    if (!found) {
      res.setHeader('Cache-Control', 'public, max-age=30');
      res.status(404).json({ error: 'Media item not found' });
      return;
    }

    const superVip = await isRequestSuperVip(req);
    const safeItem = superVip ? { ...found, appOnly: false } : sanitizeAppOnlyForWeb(found);
    const collectBestEpisodes = (item: typeof safeItem) => {
      const candidates: NonNullable<typeof item.episodes>[] = [];
      if (Array.isArray(item.playbackVersions)) {
        item.playbackVersions.forEach((v) => {
          if (Array.isArray(v?.episodes) && v.episodes.length) candidates.push(v.episodes);
        });
      }
      if (Array.isArray(item.audioTracks)) {
        item.audioTracks.forEach((t) => {
          if (Array.isArray(t?.episodes) && t.episodes.length) candidates.push(t.episodes);
        });
      }
      if (Array.isArray(item.episodes) && item.episodes.length) {
        candidates.push(item.episodes);
      }
      let best: NonNullable<typeof item.episodes> = [];
      candidates.forEach((list) => {
        if (list.length > best.length) best = list;
      });
      return best;
    };
    const bestEpisodes = collectBestEpisodes(safeItem);
    res.setHeader('Cache-Control', superVip ? 'no-store, private' : 'public, max-age=60');
    res.json({
      provider: 'NeliPlay',
      watchId: found.watchId,
      contentId: found.contentId,
      embedUrl: `${origin}/embed/${found.watchId}`,
      watchUrl: `${origin}/watch/${found.watchId}?s=${found.shareId}`,
      metadata: {
        title: found.title,
        year: found.year,
        rating: found.rating,
        genres: found.genres,
        poster: upscaleTmdbForEmbed(found.image || found.providerPoster, 'w500'),
        backdrop: upscaleTmdbForEmbed(found.backdropImage || found.image || found.providerPoster, 'w1280'),
        videoAspectRatio: found.videoAspectRatio || '16:9',
        totalEpisodes: Math.max(bestEpisodes.length, found.totalEpisodes || 1),
      },
      episodes: bestEpisodes.map((ep, idx) => ({
        id: ep.id || `s${ep.season || 1}e${ep.number || idx + 1}`,
        season: Number(ep.season || 1),
        num: Number(ep.number || idx + 1),
        title: (ep.titleEn || ep.titleSw || `Episode ${ep.number || idx + 1}`).trim(),
        duration: ep.durationMinutes > 0 ? `${ep.durationMinutes} min` : undefined,
        streamUrl: ep.streamUrl || `${origin}/embed/${found.watchId}?autoplay=1&ep=${encodeURIComponent(ep.id)}`,
        embedUrl: `${origin}/embed/${found.watchId}?autoplay=1&ep=${encodeURIComponent(ep.id)}`,
        poster: upscaleTmdbForEmbed(ep.posterImage || found.backdropImage || found.image, 'w780') || undefined,
      })),
    });
  });

  app.get('/api/embed/:token', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    const origin = getBaseUrl(req);
    const rawToken = String(req.params.token || '').trim();
    const isLive = String(req.query.type || '').toLowerCase() === 'live' || rawToken.toLowerCase().startsWith('live-');
    if (!rawToken) {
      res.status(400).json({ error: 'Missing embed token' });
      return;
    }
    const { media, liveChannels } = loadCatalogData();

    if (isLive) {
      const cleanTok = rawToken.toLowerCase();
      const ch = liveChannels.find(
        (c) =>
          c.id.toLowerCase() === cleanTok ||
          c.contentId.toLowerCase() === cleanTok ||
          c.watchId.toLowerCase() === cleanTok ||
          c.shareId.toLowerCase() === cleanTok
      );
      if (!ch) {
        res.status(404).json({ error: 'Live channel not found' });
        return;
      }
      const embedUrl = `${origin}/embed/live/${ch.watchId}`;
      const watchUrl = `${origin}/live/${ch.watchId}`;
      res.json({
        type: 'live',
        provider: 'NeliPlay',
        channel: ch,
        watchUrl,
        embedUrl,
        metadata: {
          contentId: ch.contentId,
          watchId: ch.watchId,
          shareId: ch.shareId,
          title: ch.name,
          category: ch.categoryEn,
          description: ch.descriptionEn,
          currentShow: ch.currentShowEn,
          nextShow: ch.nextShowEn,
          poster: ch.previewImage,
          source: 'NeliPlay Live TV',
        },
        iframeHtml: (() => {
          const thumb = ch.previewImage || `${origin}/pwa-512x512.png`;
          return `<div style="position:relative;display:block;width:100%;max-width:100%;min-width:0;margin:0 auto;padding:0;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;box-sizing:border-box;"><img src="${escapeHtml(thumb)}" alt="${escapeHtml(ch.name)}" style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:cover;display:block;" /><span aria-hidden="true" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(circle at center,rgba(0,0,0,0.18) 0%,rgba(0,0,0,0.52) 100%);pointer-events:none;"></span><span aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:9999px;background:rgba(244,30,131,0.94);box-shadow:0 12px 32px rgba(0,0,0,0.65),0 0 0 4px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;pointer-events:none;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" style="margin-left:3px;" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg></span><iframe src="${embedUrl}" title="${escapeHtml(ch.name)} — NeliPlay Live TV" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;width:100% !important;height:100% !important;max-width:100% !important;min-width:0;border:0;margin:0;padding:0;display:block;" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>`;
        })(),
      });
      return;
    }

    const found = findMediaByDeepLinkToken(media, rawToken);
    if (!found) {
      res.status(404).json({ error: 'Media item not found' });
      return;
    }

    const embedUrl = `${origin}/embed/${found.watchId}`;
    const watchUrl = `${origin}/watch/${found.watchId}?s=${found.shareId}`;
    const superVip = await isRequestSuperVip(req);
    res.set('Cache-Control', superVip ? 'no-store, private' : 'public, max-age=60');
    res.json({
      type: found.contentType || found.kind,
      provider: 'NeliPlay',
      item: superVip ? { ...found, appOnly: false } : sanitizeAppOnlyForWeb(found),
      watchUrl,
      embedUrl,
      metadata: {
        contentId: found.contentId,
        watchId: found.watchId,
        shareId: found.shareId,
        tmdbId: found.tmdbId || null,
        title: found.title,
        originalTitle: found.originalTitle || null,
        year: found.year,
        country: found.country,
        genres: found.genres,
        language: found.language,
        originalLanguage: found.originalLanguage || null,
        swahiliNarrated: Boolean(found.swahiliNarrated),
        rating: found.rating,
        votes: found.votes || '1.2k',
        ageRating: found.ageRating || '13+',
        durationLabel: found.durationLabel || '',
        synopsisEn: found.synopsisEn,
        synopsisSw: found.synopsisSw || found.synopsisEn,
        actorNames: found.actorNames || [],
        poster: upscaleTmdbForEmbed(found.image, 'w500'),
        backdrop: upscaleTmdbForEmbed(found.backdropImage || found.image, 'w1280'),
        videoAspectRatio: found.videoAspectRatio || '16:9',
        totalEpisodes: found.episodes?.length || found.totalEpisodes || 1,
        source: 'NeliPlay',
      },
      iframeHtml: (() => {
        const isVert = found.videoAspectRatio === '9:16' || found.contentType === 'short_drama';
        // Portrait movie poster (9:16 / 2:3) is always the video cover for Blogger & social embeds
        const thumb = found.image || found.backdropImage || `${origin}/pwa-512x512.png`;
        const posterFit = isVert ? 'cover' : 'contain';
        const wrapStyle = isVert
          ? 'position:relative;display:block;width:100%;max-width:420px;min-width:0;margin:0 auto;padding:0;padding-bottom:177.78%;height:0;overflow:hidden;background:#000;border-radius:10px;box-sizing:border-box;'
          : 'position:relative;display:block;width:100%;max-width:100%;min-width:0;margin:0 auto;padding:0;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;box-sizing:border-box;';
        return `<div style="${wrapStyle}"><img src="${escapeHtml(thumb)}" alt="${escapeHtml(found.title)}" style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:${posterFit};background:#000;display:block;margin:0 auto;" /><span aria-hidden="true" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(circle at center,rgba(0,0,0,0.18) 0%,rgba(0,0,0,0.52) 100%);pointer-events:none;"></span><span aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:9999px;background:rgba(244,30,131,0.94);box-shadow:0 12px 32px rgba(0,0,0,0.65),0 0 0 4px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;pointer-events:none;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" style="margin-left:3px;" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg></span><iframe src="${embedUrl}" title="${escapeHtml(found.title)} (${found.year}) — NeliPlay" data-neliplay-id="${escapeHtml(found.contentId)}" data-watch-id="${escapeHtml(found.watchId)}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;width:100% !important;height:100% !important;max-width:100% !important;min-width:0;border:0;margin:0;padding:0;display:block;" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>`;
      })(),
    });
  });

  app.get('/api/oembed', (req, res) => {
    const origin = getBaseUrl(req);
    const targetUrl = String(req.query.url || '').trim();
    const maxWidth = Math.min(1920, Math.max(320, Number(req.query.maxwidth || 1280) || 1280));
    const maxHeight = Math.min(1280, Math.max(240, Number(req.query.maxheight || 720) || 720));

    let pathname = '/';
    try {
      const parsed = new URL(targetUrl || `${origin}/`, origin);
      pathname = parsed.pathname;
    } catch {
      pathname = targetUrl;
    }

    const { media, liveChannels } = loadCatalogData();
    const parts = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const lastSeg = parts[parts.length - 1] || '';

    if (pathname.toLowerCase().includes('/live/')) {
      const ch = liveChannels.find(
        (c) =>
          c.id.toLowerCase() === lastSeg.toLowerCase() ||
          c.watchId.toLowerCase() === lastSeg.toLowerCase() ||
          c.contentId.toLowerCase() === lastSeg.toLowerCase()
      );
      if (ch) {
        const embedUrl = `${origin}/embed/live/${ch.watchId}`;
        res.json({
          version: '1.0',
          type: 'video',
          provider_name: 'NeliPlay',
          provider_url: origin,
          title: `${ch.name} — Live TV on NeliPlay`,
          author_name: 'NeliPlay Live TV',
          author_url: `${origin}/live/${ch.watchId}`,
          description: ch.descriptionEn,
          thumbnail_url: ch.previewImage,
          thumbnail_width: 1280,
          thumbnail_height: 720,
          width: maxWidth,
          height: maxHeight,
          content_id: ch.contentId,
          watch_id: ch.watchId,
          html: `<div style="position:relative;display:block;width:100%;max-width:${maxWidth}px;min-width:0;margin:0 auto;padding:0;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;box-sizing:border-box;"><img src="${escapeHtml(ch.previewImage || `${origin}/pwa-512x512.png`)}" alt="${escapeHtml(ch.name)}" style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:cover;display:block;" /><span aria-hidden="true" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(circle at center,rgba(0,0,0,0.18) 0%,rgba(0,0,0,0.52) 100%);pointer-events:none;"></span><span aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:9999px;background:rgba(244,30,131,0.94);box-shadow:0 12px 32px rgba(0,0,0,0.65),0 0 0 4px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;pointer-events:none;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" style="margin-left:3px;" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg></span><iframe src="${embedUrl}" title="${escapeHtml(ch.name)} — NeliPlay" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;width:100% !important;height:100% !important;max-width:100% !important;min-width:0;border:0;margin:0;padding:0;display:block;" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>`,
        });
        return;
      }
    }

    const item = findMediaByDeepLinkToken(media, lastSeg) || media[0];
    if (!item) {
      res.status(404).json({ error: 'Item not found for oEmbed' });
      return;
    }

    const isVertical = item.videoAspectRatio === '9:16' || item.contentType === 'short_drama';
    const w = isVertical ? Math.min(480, maxWidth) : maxWidth;
    const h = isVertical ? Math.min(854, maxHeight) : Math.round((w * 9) / 16);
    const embedUrl = `${origin}/embed/${item.watchId}`;
    const thumb = item.image || item.backdropImage || `${origin}/pwa-512x512.png`;
    const posterFit = isVertical ? 'cover' : 'contain';

    res.json({
      version: '1.0',
      type: 'video',
      provider_name: 'NeliPlay',
      provider_url: origin,
      title: `${item.title} (${item.year})`,
      author_name: item.swahiliNarrated ? 'NeliPlay · Swahili Narrated' : `NeliPlay · ${item.country}`,
      author_url: `${origin}/watch/${item.watchId}`,
      description: item.synopsisEn,
      thumbnail_url: thumb,
      thumbnail_width: 500,
      thumbnail_height: 750,
      width: w,
      height: h,
      content_id: item.contentId,
      watch_id: item.watchId,
      share_id: item.shareId,
      tmdb_id: item.tmdbId || null,
      year: item.year,
      country: item.country,
      genres: item.genres,
      language: item.language,
      rating: item.rating,
      html: `<div style="position:relative;display:block;width:100%;max-width:${w}px;min-width:0;margin:0 auto;padding:0;${isVertical ? 'padding-bottom:177.78%;' : 'padding-bottom:56.25%;'}height:0;overflow:hidden;background:#000;border-radius:10px;box-sizing:border-box;"><img src="${escapeHtml(thumb)}" alt="${escapeHtml(item.title)}" style="position:absolute;top:0;left:0;right:0;bottom:0;width:100%;height:100%;object-fit:${posterFit};background:#000;display:block;margin:0 auto;" /><span aria-hidden="true" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(circle at center,rgba(0,0,0,0.18) 0%,rgba(0,0,0,0.52) 100%);pointer-events:none;"></span><span aria-hidden="true" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:9999px;background:rgba(244,30,131,0.94);box-shadow:0 12px 32px rgba(0,0,0,0.65),0 0 0 4px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;pointer-events:none;"><svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" style="margin-left:3px;" aria-hidden="true"><polygon points="6,4 20,12 6,20"></polygon></svg></span><iframe src="${embedUrl}" title="${escapeHtml(item.title)} (${item.year}) — NeliPlay" data-neliplay-id="${escapeHtml(item.contentId)}" data-watch-id="${escapeHtml(item.watchId)}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;width:100% !important;height:100% !important;max-width:100% !important;min-width:0;border:0;margin:0;padding:0;display:block;" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>`,
    });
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

  // --- PART 1: Fast High-Scale Multi-Provider Search (/api/search) ---
  interface CachedSearchResponse {
    expiresAt: number;
    staleUntil: number;
    items: CatalogMediaRecord[];
    providers: Record<
      string,
      { status: 'ok' | 'empty' | 'timeout' | 'error' | 'unconfigured'; count: number; latencyMs: number; message?: string }
    >;
  }

  const MAX_SEARCH_CACHE_ENTRIES = 2000;
  const MAX_CONCURRENT_UPSTREAM_SEARCHES = 25;
  const SEARCH_CDN_CACHE_HEADER = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

  const unifiedSearchCache = new Map<string, CachedSearchResponse>();
  const searchInFlight = new Map<string, Promise<CachedSearchResponse>>();
  let activeUpstreamSearches = 0;
  let tmdbCircuitOpenUntil = 0;
  let hongniuCircuitOpenUntil = 0;

  function setSearchCacheLru(key: string, entry: CachedSearchResponse): void {
    if (unifiedSearchCache.has(key)) unifiedSearchCache.delete(key);
    while (unifiedSearchCache.size >= MAX_SEARCH_CACHE_ENTRIES) {
      const oldestKey = unifiedSearchCache.keys().next().value;
      if (oldestKey === undefined) break;
      unifiedSearchCache.delete(oldestKey);
    }
    unifiedSearchCache.set(key, entry);
  }

  function getSearchCacheLru(key: string): CachedSearchResponse | undefined {
    const entry = unifiedSearchCache.get(key);
    if (!entry) return undefined;
    // Refresh recency position
    unifiedSearchCache.delete(key);
    unifiedSearchCache.set(key, entry);
    return entry;
  }

  onTranslationsUpdated(() => {
    // Soft-expire instead of wiping cache so traffic bursts stay protected via stale-while-revalidate
    const now = Date.now();
    for (const entry of unifiedSearchCache.values()) {
      if (entry.expiresAt > now) entry.expiresAt = now;
    }
  });

  function runLocalCatalogSearch(
    q: string,
    contentType: string,
    genre: string,
    chineseHints: string[] = [],
    englishHints: string[] = []
  ): { items: CatalogMediaRecord[]; hintIds: Set<string> } {
    const data = loadCatalogData();
    const castDir = (data.cast || {}) as Record<string, { name?: string }>;
    const scoped = data.media.filter((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      if (contentType === 'movie' && cType !== 'movie') return false;
      if (contentType === 'series' && cType !== 'series') return false;
      if (contentType === 'anime' && cType !== 'anime') return false;
      if (contentType === 'short_drama' && cType !== 'short_drama') return false;
      if (contentType === 'swahili' && !item.swahiliNarrated) return false;
      if (genre !== 'All' && !matchesGenreFilter(item, genre)) return false;
      return true;
    });

    if (!q) return { items: scoped.slice(0, 120), hintIds: new Set<string>() };

    const hintIds = new Set<string>();
    const cleanZhHints = chineseHints.filter((t) => t.trim().length >= 1);
    const cleanEnHints = englishHints.filter((t) => t.trim().length >= 2).map((t) => t.toLowerCase());

    const scored = scoped
      .map((item) => {
        const castObjs = (item.castIds || [])
          .map((cid) => castDir[cid]?.name)
          .filter((n): n is string => Boolean(n))
          .map((name) => ({ name }));
        let score = scoreMediaSearchMatch({ ...item, cast: castObjs }, q);

        if (cleanZhHints.length > 0 || cleanEnHints.length > 0) {
          const rawHaystack = `${item.title || ''} ${item.originalTitle || ''} ${(item.alternativeTitles || []).join(' ')} ${item.originalSynopsis || ''} ${item.synopsisEn || ''}`;
          const zhHits = cleanZhHints.filter((term) => rawHaystack.includes(term)).length;
          const lowerHaystack = rawHaystack.toLowerCase();
          const enHits = cleanEnHints.filter((term) => lowerHaystack.includes(term)).length;
          if (zhHits > 0 || enHits > 0) {
            hintIds.add(item.id);
            const boostScore = 110 + zhHits * 75 + enHits * 50;
            score = Math.max(score, boostScore);
          }
        }
        return { item, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || (b.item.year || 0) - (a.item.year || 0));

    return {
      items: scored.map((entry) => entry.item),
      hintIds,
    };
  }

  async function queryTmdbSearchProvider(
    q: string,
    contentType: string,
    signal: AbortSignal
  ): Promise<{
    items: CatalogMediaRecord[];
    chineseHints: string[];
    status: 'ok' | 'empty' | 'timeout' | 'error' | 'unconfigured';
    message?: string;
  }> {
    const auth = getTmdbAuth();
    if (!auth) {
      return { items: [], chineseHints: [], status: 'unconfigured', message: 'TMDB key not configured' };
    }
    if (Date.now() < tmdbCircuitOpenUntil) {
      return { items: [], chineseHints: [], status: 'timeout', message: 'TMDB cooling down (rate limit protection)' };
    }
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 3200);

    try {
      const fetchTmdb = async (endpoint: string) => {
        const sep = endpoint.includes('?') ? '&' : '?';
        const url = auth.querySuffix
          ? `${TMDB_BASE}${endpoint}${sep}${auth.querySuffix}`
          : `${TMDB_BASE}${endpoint}`;
        const r = await fetch(url, { headers: auth.headers, signal: controller.signal });
        if (r.status === 429 || r.status >= 500) {
          tmdbCircuitOpenUntil = Date.now() + 30 * 1000;
        }
        if (!r.ok) throw new Error(`TMDB HTTP ${r.status}`);
        return r.json();
      };

      // Fetch English & Chinese localized TMDB search in parallel so partial English terms (e.g. "spi" -> "蜘蛛侠") discover Hongniu streams too!
      const [enData, zhData] = await Promise.all([
        fetchTmdb(`/search/multi?query=${encodeURIComponent(q)}&include_adult=false&language=en-US&page=1`) as Promise<{
          results?: (TmdbRawItem & { original_title?: string; original_name?: string })[];
        }>,
        fetchTmdb(`/search/multi?query=${encodeURIComponent(q)}&include_adult=false&language=zh-CN&page=1`).catch(
          () => ({ results: [] })
        ) as Promise<{
          results?: (TmdbRawItem & { original_title?: string; original_name?: string })[];
        }>,
      ]);

      const chineseHints = new Set<string>();
      for (const r of zhData.results || []) {
        const t = (r.title || r.name || '').trim();
        if (t && containsChinese(t)) {
          // Extract concise core Chinese title (before colon/subtitle) for Hongniu wd= lookup
          chineseHints.add(t.split(/[:：]/)[0].trim());
        }
      }

      const formatted = (enData.results || [])
        .filter((r) => !r.adult && (r.media_type === 'movie' || r.media_type === 'tv') && (r.poster_path || r.backdrop_path))
        .slice(0, 18)
        .map((r) => {
          const summary = formatTmdbSummary(r);
          const zhMatch = (zhData.results || []).find((z) => z.id === r.id);
          const altTitles = Array.from(
            new Set(
              [r.original_title, r.original_name, zhMatch?.title, zhMatch?.name]
                .filter((s): s is string => Boolean(s && s.trim()))
                .map((s) => s.trim())
            )
          );
          const origLangName = tmdbIsoToLanguageName(r.original_language) || summary.language;
          const rec: CatalogMediaRecord = {
            ...summary,
            contentType: summary.kind === 'series' ? 'series' : 'movie',
            originalTitle: zhMatch?.title || zhMatch?.name || r.original_title || r.original_name,
            alternativeTitles: altTitles.length > 0 ? altTitles : undefined,
            originalLanguage: origLangName,
            language: origLangName,
            genres: summary.genres,
            sourceProvider: 'tmdb',
            synopsisEn: summary.synopsisEn,
            explicitContentReviewStatus: 'approved',
            catalogueEligibility: 'eligible',
          };
          return rec;
        })
        .filter((item) => {
          if (contentType === 'movie' && item.kind !== 'movie') return false;
          if (contentType === 'series' && item.kind !== 'series') return false;
          if (contentType === 'short_drama' || contentType === 'swahili') return false;
          return true;
        });

      return {
        items: formatted,
        chineseHints: Array.from(chineseHints).slice(0, 4),
        status: formatted.length > 0 ? 'ok' : 'empty',
      };
    } catch (err) {
      const isAbort = (err as Error)?.name === 'AbortError' || controller.signal.aborted;
      return {
        items: [],
        chineseHints: [],
        status: isAbort ? 'timeout' : 'error',
        message: isAbort ? 'TMDB search timed out' : err instanceof Error ? err.message : 'TMDB search failed',
      };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  async function queryHongniuLiveSearchProvider(
    terms: string[],
    contentType: string,
    genre: string,
    signal: AbortSignal,
    timeoutMs = 3000
  ): Promise<{
    items: CatalogMediaRecord[];
    status: 'ok' | 'empty' | 'timeout' | 'error';
    message?: string;
  }> {
    const cleanTerms = Array.from(new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))).slice(0, 4);
    if (cleanTerms.length === 0) return { items: [], status: 'empty' };
    if (Date.now() < hongniuCircuitOpenUntil) {
      return { items: [], status: 'timeout', message: 'Provider cooling down (rate limit protection)' };
    }

    const st = loadHongniuSyncState();
    const endpoint = st.activeEndpoint || 'https://www.hongniuzy2.com/api.php/provide/vod/from/hnm3u8/at/josn/';
    const store = loadHongniuCatalogueStore();
    const overrides = loadAdminOverrides();

    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resultsById = new Map<string, CatalogMediaRecord>();
      let addedToStore = 0;

      await Promise.all(
        cleanTerms.map(async (wd) => {
          const url = new URL(endpoint);
          url.searchParams.set('ac', 'detail');
          url.searchParams.set('wd', wd);
          const res = await fetch(url.href, {
            signal: controller.signal,
            headers: { 'User-Agent': 'NeliPlaySearch/2.0', Accept: 'application/json, */*' },
          });
          if (res.status === 429 || res.status >= 500) {
            hongniuCircuitOpenUntil = Date.now() + 30 * 1000;
          }
          if (!res.ok) throw new Error(`Hongniu HTTP ${res.status}`);
          const data = (await res.json()) as { list?: Parameters<typeof normalizeHongniuVod>[0][] };
          for (const raw of Array.isArray(data.list) ? data.list : []) {
            const norm = normalizeHongniuVod(raw);
            if (!norm) continue;
            const merged = applyAdminOverrideToItem(norm, overrides[norm.id]);
            if (!isMediaEligibleForPublicCatalog(merged)) continue;
            if (!hasPlayableMediaSource(merged)) continue;
            if (!store[norm.id]) {
              store[norm.id] = norm;
              addedToStore += 1;
            }
            const cType = merged.contentType || (merged.kind === 'series' ? 'series' : 'movie');
            if (contentType === 'movie' && cType !== 'movie') continue;
            if (contentType === 'series' && cType !== 'series') continue;
            if (contentType === 'anime' && cType !== 'anime') continue;
            if (contentType === 'short_drama' && cType !== 'short_drama') continue;
            if (contentType === 'swahili' && !merged.swahiliNarrated) continue;
            if (genre !== 'All' && !matchesGenreFilter(merged, genre)) continue;
            resultsById.set(merged.id, merged);
          }
        })
      );

      if (addedToStore > 0) {
        scheduleHongniuStoreSave(store);
        invalidateCatalogDataCache();
      }
      const items = Array.from(resultsById.values());
      return { items, status: items.length > 0 ? 'ok' : 'empty' };
    } catch (err) {
      const isAbort = (err as Error)?.name === 'AbortError' || controller.signal.aborted;
      return {
        items: [],
        status: isAbort ? 'timeout' : 'error',
        message: isAbort ? 'Provider search timed out' : err instanceof Error ? err.message : 'Provider error',
      };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  function compactIdentityKey(text: string): string {
    return stripVersionTagsFromTitle(text)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '');
  }

  function findMatchingTmdbCandidate(
    item: CatalogMediaRecord,
    tmdbCandidates: CatalogMediaRecord[]
  ): CatalogMediaRecord | undefined {
    if (tmdbCandidates.length === 0) return undefined;
    if (item.tmdbId) {
      const exactId = tmdbCandidates.find((c) => c.tmdbId === item.tmdbId);
      if (exactId) return exactId;
    }

    const itemCores = [item.title, item.originalTitle, ...(item.alternativeTitles || [])]
      .filter((s): s is string => Boolean(s && s.trim()))
      .map(compactIdentityKey)
      .filter((k) => k.length >= 2);
    if (itemCores.length === 0) return undefined;

    for (const c of tmdbCandidates) {
      if (c.kind !== item.kind) continue;
      if (Math.abs((c.year || 2025) - (item.year || 2025)) > 2) continue;

      const candCores = [c.title, c.originalTitle, ...(c.alternativeTitles || [])]
        .filter((s): s is string => Boolean(s && s.trim()))
        .map(compactIdentityKey)
        .filter((k) => k.length >= 2);

      const matched = itemCores.some((ik) =>
        candCores.some(
          (ck) =>
            ik === ck ||
            (Math.min(ik.length, ck.length) >= 4 && (ik.includes(ck) || ck.includes(ik)))
        )
      );
      if (matched) return c;
    }
    return undefined;
  }

  function enrichPlayableItemsWithTmdb(
    items: CatalogMediaRecord[],
    tmdbCandidates: CatalogMediaRecord[]
  ): CatalogMediaRecord[] {
    if (tmdbCandidates.length === 0) return items;
    return items.map((item) => {
      const tmdb = findMatchingTmdbCandidate(item, tmdbCandidates);
      if (!tmdb) return item;

      const altTitles = Array.from(
        new Set([
          item.title,
          item.originalTitle || '',
          ...(item.alternativeTitles || []),
          tmdb.title,
          tmdb.originalTitle || '',
          ...(tmdb.alternativeTitles || []),
        ].filter(Boolean))
      ).slice(0, 10);

      const cleanOriginal = item.originalTitle || item.title;
      const officialImage = isOfficialTmdbPosterUrl(tmdb.image) ? tmdb.image : item.image;
      const officialBackdrop = isOfficialTmdbPosterUrl(tmdb.backdropImage)
        ? tmdb.backdropImage
        : item.backdropImage || officialImage;

      return {
        ...item,
        tmdbId: item.tmdbId || tmdb.tmdbId,
        tmdbStatus: 'matched',
        title: containsChinese(item.title) || tmdb.title ? tmdb.title : item.title,
        originalTitle: cleanOriginal,
        alternativeTitles: altTitles,
        originalLanguage: item.originalLanguage || tmdb.originalLanguage,
        image: officialImage,
        providerPoster:
          officialImage !== item.image && item.image ? item.image : item.providerPoster,
        backdropImage: officialBackdrop,
        synopsisEn:
          item.synopsisEn.includes('Streaming on NeliPlay') && tmdb.synopsisEn
            ? tmdb.synopsisEn
            : item.synopsisEn,
        genres: item.genres.length > 0 ? item.genres : tmdb.genres,
        rating: item.rating || tmdb.rating,
      };
    });
  }

  function mergeAndRankSearchResults(
    q: string,
    playableLists: CatalogMediaRecord[][],
    tmdbCandidates: CatalogMediaRecord[] = [],
    hintMatchedIds: Set<string> = new Set()
  ): CatalogMediaRecord[] {
    const rawPlayable: CatalogMediaRecord[] = [];
    const seenIds = new Set<string>();

    for (const list of playableLists) {
      for (const item of list) {
        if (!hasPlayableMediaSource(item)) continue;
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        rawPlayable.push(item);
      }
    }

    if (rawPlayable.length === 0) return [];

    // Enrich playable provider entries with official TMDB posters, titles & TMDB IDs BEFORE grouping
    const enriched = enrichPlayableItemsWithTmdb(rawPlayable, tmdbCandidates);

    // Group different language versions / sources representing the same movie into ONE canonical item
    const canonicalGrouped = groupCatalogRecordsByIdentity(enriched).filter(hasPlayableMediaSource);

    if (!q) return canonicalGrouped;

    return canonicalGrouped
      .map((item) => {
        const directScore = scoreMediaSearchMatch(item, q);
        const viaHint =
          hintMatchedIds.has(item.id) ||
          (item.alternativeIds || []).some((aid) => hintMatchedIds.has(aid));
        const effectiveScore =
          directScore > 0 ? directScore : viaHint ? 45 : 0;

        return {
          item,
          score:
            effectiveScore > 0
              ? effectiveScore +
                (hasPlayableMediaSource(item) ? 65 : 0) +
                (item.tmdbId ? 20 : 0) +
                ((item.playbackVersions?.length || 1) > 1 ? 15 : 0) +
                (item.swahiliNarrated ? 12 : 0)
              : 0,
        };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || (b.item.year || 0) - (a.item.year || 0))
      .map((entry) => entry.item);
  }

  async function executeCoalescedSearch(
    cacheKey: string,
    q: string,
    contentType: string,
    genre: string,
    page: number,
    limit: number,
    signal: AbortSignal,
    onPartial?: (event: Record<string, unknown>) => void
  ): Promise<CachedSearchResponse> {
    // 1. Instant local+full-Hongniu index scan (including static cross-lingual Chinese trope matching)
    const localStart = Date.now();
    const staticChinese = q.length >= 2 ? getCrossLingualChineseTerms(q) : [];
    const initialLocal = runLocalCatalogSearch(q, contentType, genre, staticChinese);
    let localHits = initialLocal.items;
    const providerStatuses: CachedSearchResponse['providers'] = {
      catalog: {
        status: localHits.length > 0 ? 'ok' : 'empty',
        count: localHits.length,
        latencyMs: Date.now() - localStart,
      },
    };
    const hintMatchedIds = new Set<string>(initialLocal.hintIds);

    if (onPartial && !signal.aborted && localHits.length > 0) {
      onPartial({
        type: 'provider',
        provider: 'catalog',
        status: providerStatuses.catalog.status,
        items: localHits.slice(0, limit),
        totalSoFar: localHits.length,
        latencyMs: providerStatuses.catalog.latencyMs,
      });
    }

    // 2. Upstream fan-out with concurrency cap so 1M+ spikes degrade gracefully to local index instead of failing
    let tmdbHits: CatalogMediaRecord[] = [];
    let hongniuLiveHits: CatalogMediaRecord[] = [];
    const canHitUpstream =
      q.length >= 2 && !signal.aborted && activeUpstreamSearches < MAX_CONCURRENT_UPSTREAM_SEARCHES;

    if (canHitUpstream) {
      activeUpstreamSearches += 1;
      try {
        const tmdbStart = Date.now();
        const hnStart = Date.now();

        const aiQueryPromise =
          /[a-zA-Z]{2,}/.test(q) && !containsChinese(q)
            ? Promise.race([
                translateSearchQueryToChineseWithGemini(q),
                new Promise<{ chineseKeywords: string[]; englishKeywords: string[] }>((resolve) =>
                  setTimeout(() => resolve({ chineseKeywords: [], englishKeywords: [] }), 1800)
                ),
              ])
            : Promise.resolve({ chineseKeywords: [], englishKeywords: [] });

        const tmdbPromise = queryTmdbSearchProvider(q, contentType, signal).then((r) => {
          providerStatuses.tmdb = {
            status: r.status,
            count: r.items.length,
            latencyMs: Date.now() - tmdbStart,
            message: r.message,
          };
          tmdbHits = r.items;
          if (onPartial && !signal.aborted && tmdbHits.length > 0) {
            onPartial({
              type: 'provider',
              provider: 'tmdb',
              status: r.status,
              message: r.message,
              items: mergeAndRankSearchResults(q, [localHits, hongniuLiveHits], tmdbHits, hintMatchedIds).slice(0, limit),
              latencyMs: providerStatuses.tmdb.latencyMs,
            });
          }
          return r;
        });

        const hongniuDirectPromise = queryHongniuLiveSearchProvider(
          [q, ...staticChinese],
          contentType,
          genre,
          signal
        );

        const [tmdbOutcome, hnDirectOutcome, aiQueryOutcome] = await Promise.all([
          tmdbPromise,
          hongniuDirectPromise,
          aiQueryPromise,
        ]);

        hongniuLiveHits = hnDirectOutcome.items;
        if (staticChinese.length > 0) {
          hnDirectOutcome.items.forEach((it) => hintMatchedIds.add(it.id));
        }

        if (aiQueryOutcome.chineseKeywords.length > 0 || aiQueryOutcome.englishKeywords.length > 0) {
          const expandedLocal = runLocalCatalogSearch(
            q,
            contentType,
            genre,
            Array.from(new Set([...staticChinese, ...aiQueryOutcome.chineseKeywords])),
            aiQueryOutcome.englishKeywords
          );
          localHits = expandedLocal.items;
          expandedLocal.hintIds.forEach((id) => hintMatchedIds.add(id));
          providerStatuses.catalog = {
            status: localHits.length > 0 ? 'ok' : 'empty',
            count: localHits.length,
            latencyMs: Date.now() - localStart,
          };
        }

        const extraChinese = Array.from(
          new Set([...tmdbOutcome.chineseHints, ...aiQueryOutcome.chineseKeywords])
        ).filter((h) => !staticChinese.includes(h));

        let hnExtraStatus = hnDirectOutcome.status;
        let hnExtraMsg = hnDirectOutcome.message;
        if (extraChinese.length > 0 && !signal.aborted) {
          const extraRes = await queryHongniuLiveSearchProvider(
            extraChinese,
            contentType,
            genre,
            signal,
            2200
          );
          extraRes.items.forEach((it) => hintMatchedIds.add(it.id));
          hongniuLiveHits = [...hongniuLiveHits, ...extraRes.items];
          if (extraRes.items.length > 0) hnExtraStatus = 'ok';
          else if (hnExtraStatus === 'empty') {
            hnExtraStatus = extraRes.status;
            hnExtraMsg = extraRes.message;
          }
        }

        providerStatuses.hongniu = {
          status: hongniuLiveHits.length > 0 ? 'ok' : hnExtraStatus,
          count: hongniuLiveHits.length,
          latencyMs: Date.now() - hnStart,
          message: hnExtraMsg,
        };
      } finally {
        activeUpstreamSearches = Math.max(0, activeUpstreamSearches - 1);
      }
    } else if (q.length >= 2 && activeUpstreamSearches >= MAX_CONCURRENT_UPSTREAM_SEARCHES) {
      providerStatuses.tmdb = { status: 'timeout', count: 0, latencyMs: 0, message: 'High traffic — served fast local index' };
      providerStatuses.hongniu = { status: 'timeout', count: 0, latencyMs: 0, message: 'High traffic — served fast local index' };
    }

    let mergedAll = mergeAndRankSearchResults(
      q,
      [localHits, hongniuLiveHits],
      tmdbHits,
      hintMatchedIds
    );

    const start = (page - 1) * limit;
    let paged = mergedAll.slice(start, start + limit);

    const hasChineseInPage = paged.some((m) => containsChinese(m.title) || containsChinese(m.synopsisEn));
    if (hasChineseInPage && activeUpstreamSearches < MAX_CONCURRENT_UPSTREAM_SEARCHES) {
      await autoTranslateVisibleSlice(paged, 10, 1600);
      mergedAll = mergeAndRankSearchResults(
        q,
        [localHits, hongniuLiveHits],
        tmdbHits,
        hintMatchedIds
      );
      paged = mergedAll.slice(start, start + limit);
      if (paged.some((m) => containsChinese(m.title))) {
        void autoTranslateVisibleSlice(paged, 20, 0);
      }
    }

    const stillChinese = paged.some((m) => containsChinese(m.title));
    const ttlMs = mergedAll.length > 0 ? (stillChinese ? 45 * 1000 : 5 * 60 * 1000) : 20 * 1000;
    const entry: CachedSearchResponse = {
      expiresAt: Date.now() + ttlMs,
      staleUntil: Date.now() + ttlMs + 10 * 60 * 1000,
      items: mergedAll,
      providers: providerStatuses,
    };
    setSearchCacheLru(cacheKey, entry);
    return entry;
  }

  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const contentType = String(req.query.contentType || 'all').trim().toLowerCase();
    const genre = String(req.query.genre || 'All').trim();
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const limit = Math.min(80, Math.max(6, Number(req.query.limit || 30) || 30));
    const streamMode = String(req.query.stream || '') === '1';

    if (q.length > 0 && q.length < 2) {
      res.status(400).json({ error: 'Enter at least 2 characters to search', items: [], total: 0 });
      return;
    }

    const cacheKey = `${q.toLowerCase()}::${contentType}::${genre.toLowerCase()}`;
    const now = Date.now();
    const cached = getSearchCacheLru(cacheKey);
    const start = (page - 1) * limit;

    const sendSearchResult = (entry: CachedSearchResponse, isCached: boolean, isStale = false) => {
      const sliced = entry.items.slice(start, start + limit);
      if (streamMode) {
        if (!res.headersSent) {
          res.writeHead(200, {
            'Content-Type': 'application/x-ndjson; charset=utf-8',
            'Cache-Control': 'no-cache',
          });
        }
        res.write(
          `${JSON.stringify({
            type: 'done',
            cached: isCached,
            stale: isStale || undefined,
            items: sliced,
            total: entry.items.length,
            page,
            limit,
            hasMore: start + limit < entry.items.length,
            providers: entry.providers,
          })}\n`
        );
        res.end();
        return;
      }
      res.setHeader('Cache-Control', SEARCH_CDN_CACHE_HEADER);
      res.json({
        cached: isCached,
        stale: isStale || undefined,
        items: sliced,
        total: entry.items.length,
        page,
        limit,
        hasMore: start + limit < entry.items.length,
        providers: entry.providers,
      });
    };

    // Fast path: fresh LRU cache hit
    if (cached && cached.expiresAt > now) {
      sendSearchResult(cached, true);
      return;
    }

    // Stale-While-Revalidate: serve instant cached result immediately & refresh quietly in background
    if (cached && cached.staleUntil > now) {
      sendSearchResult(cached, true, true);
      if (!searchInFlight.has(cacheKey)) {
        const bgAbort = new AbortController();
        const bgPromise = executeCoalescedSearch(cacheKey, q, contentType, genre, 1, 30, bgAbort.signal)
          .finally(() => {
            searchInFlight.delete(cacheKey);
          });
        searchInFlight.set(cacheKey, bgPromise);
      }
      return;
    }

    const reqAbort = new AbortController();
    req.on('close', () => {
      if (!res.writableFinished) reqAbort.abort();
    });

    // In-flight coalescing (non-streaming JSON callers — e.g. Android APK — share 1 upstream call per query!)
    if (!streamMode) {
      let flight = searchInFlight.get(cacheKey);
      if (!flight) {
        const sharedAbort = new AbortController();
        flight = executeCoalescedSearch(cacheKey, q, contentType, genre, page, limit, sharedAbort.signal)
          .finally(() => {
            searchInFlight.delete(cacheKey);
          });
        searchInFlight.set(cacheKey, flight);
      }
      const entry = await flight;
      if (reqAbort.signal.aborted) return;
      sendSearchResult(entry, false);
      return;
    }

    // Streaming NDJSON mode for interactive web search UI
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache',
    });

    const entry = await executeCoalescedSearch(
      cacheKey,
      q,
      contentType,
      genre,
      page,
      limit,
      reqAbort.signal,
      (evt) => {
        if (!reqAbort.signal.aborted) {
          res.write(`${JSON.stringify(evt)}\n`);
        }
      }
    );
    if (reqAbort.signal.aborted) return;
    sendSearchResult(entry, false);
  });

  // --- PART 3: Modular Server-Side Ollama AI Adapter & Grounded NeliPlay Movie Assistant ---
  function getOllamaConfig(): { baseUrl: string; configuredModel: string } {
    const rawUrl = process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434';
    const cleanUrl = rawUrl.replace(/\/+$/, '');
    const model = process.env.OLLAMA_MODEL?.trim() || 'qwen2.5:1.5b';
    return { baseUrl: cleanUrl, configuredModel: model };
  }

  async function probeOllamaStatus(): Promise<{
    connected: boolean;
    model: string | null;
    availableModels: string[];
    reason: string;
  }> {
    const { baseUrl, configuredModel } = getOllamaConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    try {
      const resp = await fetch(`${baseUrl}/api/tags`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        return {
          connected: false,
          model: null,
          availableModels: [],
          reason: `Ollama responded with HTTP ${resp.status}`,
        };
      }
      const data = (await resp.json()) as { models?: { name?: string }[] };
      const models = (data.models || [])
        .map((m) => String(m.name || '').trim())
        .filter(Boolean);
      const selectedModel = models.includes(configuredModel)
        ? configuredModel
        : models[0] || configuredModel;
      return {
        connected: true,
        model: selectedModel,
        availableModels: models,
        reason:
          models.length > 0
            ? `Connected to Ollama (${selectedModel})`
            : 'Ollama daemon is running, waiting for a pulled model',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection refused';
      return {
        connected: false,
        model: null,
        availableModels: [],
        reason: msg.includes('abort')
          ? 'Ollama service did not respond within timeout'
          : 'Local Ollama runtime is not running on this host (container environment has 4GB RAM, 2 CPU, no GPU). Configure OLLAMA_BASE_URL to connect an external/desktop Ollama server.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  app.get('/api/ai/status', async (_req, res) => {
    const status = await probeOllamaStatus();
    res.json(status);
  });

  function findGroundedCatalogForAssistant(message: string): CatalogMediaRecord[] {
    const { media } = loadCatalogData();
    const lower = message.toLowerCase();

    // Detect explicit language/category intents
    const wantsSwahili = /\b(swahili|kiswahili|tafsiri|dj)\b/i.test(lower);
    const wantsChinese = /\b(chinese|china|mandarin|cantonese|kichina|china)\b/i.test(lower);
    const wantsShortDrama = /\b(short\s*drama|fupi|vertical|9:16|reel)\b/i.test(lower);
    const wantsAnime = /\b(anime|donghua|cartoon|katuni)\b/i.test(lower);
    const wantsSeries = /\b(series|tamthilia|episodes?|season)\b/i.test(lower);
    const wantsNew = /\b(new|latest|2026|2025|mpya|hivi karibuni)\b/i.test(lower);

    // Strip common conversational & already-parsed intent words to isolate topic/title/genre keywords
    const stopWords = new Set([
      'recommend', 'recommendations', 'show', 'me', 'some', 'find', 'search', 'looking', 'for',
      'any', 'movies', 'movie', 'films', 'film', 'available', 'watch', 'on', 'neliplay', 'versions',
      'do', 'you', 'have', 'which', 'what', 'are', 'the', 'best', 'top', 'in', 'with', 'please',
      'nataka', 'filamu', 'za', 'naomba', 'tafuta', 'mpya', 'zenye', 'kuhusu', 'zipi', 'zipo',
      'hapa', 'kwenye', 'nipe', 'pata', 'language', 'speaking',
      'chinese', 'china', 'mandarin', 'cantonese', 'kichina',
      'swahili', 'kiswahili', 'tafsiri',
      'short', 'drama', 'dramas', 'anime', 'series', 'new', 'latest', '2026', '2025',
    ]);
    const extractedWords = normalizeSearchText(message)
      .split(' ')
      .filter((w) => w.length >= 2 && !stopWords.has(w));
    const searchQuery = extractedWords.join(' ').trim();

    let candidates = media.filter((item) => {
      if (wantsSwahili && !item.swahiliNarrated) return false;
      if (wantsChinese) {
        const isZh =
          item.country === 'China' ||
          item.country === 'Hong Kong' ||
          item.country === 'Taiwan' ||
          item.language === 'Mandarin' ||
          item.language === 'Cantonese' ||
          /[\u4e00-\u9fff]/.test(item.originalTitle || '');
        if (!isZh) return false;
      }
      if (wantsShortDrama && item.contentType !== 'short_drama') return false;
      if (wantsAnime && item.contentType !== 'anime') return false;
      if (wantsSeries && item.kind !== 'series') return false;
      return true;
    });

    if (candidates.length === 0) candidates = media;

    if (searchQuery) {
      const scored = candidates
        .map((item) => ({ item, score: scoreMediaSearchMatch(item, searchQuery) }))
        .filter((e) => e.score > 0)
        .sort((a, b) => b.score - a.score || (b.item.year || 0) - (a.item.year || 0));
      if (scored.length > 0) {
        return scored.slice(0, 8).map((e) => e.item);
      }
    }

    return candidates
      .slice()
      .sort((a, b) => {
        if (wantsNew && b.year !== a.year) return b.year - a.year;
        const aFeat = a.featured || a.popular ? 1 : 0;
        const bFeat = b.featured || b.popular ? 1 : 0;
        if (aFeat !== bFeat) return bFeat - aFeat;
        return (b.rating || 0) - (a.rating || 0);
      })
      .slice(0, 8);
  }

  app.post('/api/ai/chat', async (req, res) => {
    const body = req.body as {
      message?: string;
      language?: string;
      history?: { role?: string; content?: string }[];
    };
    const userMessage = String(body?.message || '').trim().slice(0, 600);
    if (!userMessage) {
      res.status(400).json({ error: 'Message is required' });
      return;
    }

    const isSwahili =
      body?.language === 'sw' ||
      /\b(nipe|tafuta|filamu|tamthilia|habari|samahani|mpya|kiswahili|zipi|za)\b/i.test(userMessage);

    // Always ground recommendations strictly from verified NeliPlay catalogue records
    const matched = findGroundedCatalogForAssistant(userMessage);
    const cards = matched.slice(0, 6).map((item) => {
      const tracks = item.audioTracks || item.playbackVersions || [];
      const hasSwTrack = Boolean(item.swahiliNarrated) || tracks.some((t) => Boolean(t.isSwahiliNarrated));
      const hasMainTrack = tracks.some((t) => !t.isSwahiliNarrated);
      return {
        id: item.id,
        contentId: item.contentId,
        watchId: item.watchId,
        shareId: item.shareId,
        title: item.title,
        originalTitle: item.originalTitle || null,
        year: item.year,
        country: item.country,
        language: item.swahiliNarrated ? 'Swahili Narrated' : item.language,
        swahiliNarrated: Boolean(item.swahiliNarrated),
        isDualAudio: Boolean(item.isDualAudio || (hasSwTrack && hasMainTrack)),
        contentType: item.contentType || item.kind,
        genres: item.genres.slice(0, 3),
        episodesCount: item.episodes?.length || null,
        image: item.image || item.backdropImage || null,
        rating: item.rating,
      };
    });

    const ollamaStatus = await probeOllamaStatus();

    if (!ollamaStatus.connected || !ollamaStatus.model) {
      const honestReply =
        cards.length > 0
          ? isSwahili
            ? `Huduma ya Ollama AI haipo hewani kwenye seva hii kwa sasa (${ollamaStatus.reason}). Hata hivyo, nimekupatia majina ${cards.length} halisi kutoka kwenye orodha ya NeliPlay hapa chini:`
            : `Ollama AI is currently offline on this host (${ollamaStatus.reason}). Here are ${cards.length} verified matching titles directly from NeliPlay's catalogue index:`
          : isSwahili
          ? `Huduma ya Ollama AI haipo hewani kwenye seva hii kwa sasa (${ollamaStatus.reason}), na hakuna kichwa kilicholingana moja kwa moja kwenye orodha ya NeliPlay.`
          : `Ollama AI is currently offline on this host (${ollamaStatus.reason}), and no matching titles were found in NeliPlay's catalogue for "${userMessage}".`;

      res.json({
        ok: true,
        ollamaConnected: false,
        model: null,
        offlineNotice: ollamaStatus.reason,
        reply: honestReply,
        recommendations: cards,
      });
      return;
    }

    // Ollama is live -> send strictly grounded catalog context
    const { baseUrl } = getOllamaConfig();
    const systemPrompt = [
      'You are NeliPlay AI, the helpful movie discovery assistant for the NeliPlay streaming platform.',
      isSwahili
        ? 'Reply naturally in Swahili (concise, warm, accurate).'
        : 'Reply concisely and helpfully in English (or match the user language).',
      'STRICT GROUNDING RULES:',
      '- Recommend ONLY titles present in the JSON CATALOGUE CONTEXT below.',
      '- NEVER invent movies, actors, episodes, release years, or external URLs not listed below.',
      '- Mention title, year, language/Swahili narration if present, and why it fits their request.',
      '- If the catalogue context is empty, honestly say no exact match is currently in the NeliPlay catalog and suggest checking Search.',
      '',
      `CATALOGUE CONTEXT (${cards.length} verified NeliPlay records):`,
      JSON.stringify(
        cards.map((c) => ({
          title: c.title,
          originalTitle: c.originalTitle,
          year: c.year,
          type: c.contentType,
          genres: c.genres,
          language: c.language,
          country: c.country,
          episodes: c.episodesCount,
        }))
      ),
    ].join('\n');

    const safeHistory = Array.isArray(body?.history)
      ? body.history
          .slice(-4)
          .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .map((h) => ({
            role: h.role as 'user' | 'assistant',
            content: String(h.content).slice(0, 400),
          }))
      : [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const chatRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: ollamaStatus.model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            ...safeHistory,
            { role: 'user', content: userMessage },
          ],
          options: { temperature: 0.3, num_predict: 260 },
        }),
      });
      if (!chatRes.ok) {
        throw new Error(`Ollama returned HTTP ${chatRes.status}`);
      }
      const chatData = (await chatRes.json()) as { message?: { content?: string } };
      const replyText = (chatData.message?.content || '').trim();
      if (!replyText) throw new Error('Empty response from Ollama');

      res.json({
        ok: true,
        ollamaConnected: true,
        model: ollamaStatus.model,
        reply: replyText,
        recommendations: cards,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Ollama inference failed';
      res.json({
        ok: true,
        ollamaConnected: false,
        model: null,
        offlineNotice: reason,
        reply:
          cards.length > 0
            ? isSwahili
              ? `Ollama AI imeshindwa kujibu kwa wakati (${reason}). Hapa chini ni majina ${cards.length} kutoka NeliPlay:`
              : `Ollama AI could not respond (${reason}). Here are ${cards.length} matching titles from NeliPlay's catalogue:`
            : isSwahili
            ? `Ollama AI haipatikani (${reason}).`
            : `Ollama AI is unavailable (${reason}).`,
        recommendations: cards,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  const trySendMarkdownResponse = (req: express.Request, res: express.Response): boolean => {
    if (!prefersMarkdown(req.headers.accept)) return false;
    const { cast, media, liveChannels } = loadCatalogData();
    const siteOrigin = getCanonicalSiteUrl();
    const rendered = renderMarkdownForRequest(
      req.path,
      req.query as Record<string, unknown>,
      { cast, media, liveChannels },
      siteOrigin,
      {
        extractTokens: () => extractRequestDeepLinkTokens(req.path, req.query),
        findMediaByTokens: (tokens) => {
          for (const tok of tokens) {
            const match = findMediaByDeepLinkToken(media, tok);
            if (match) return match;
          }
          return undefined;
        },
        matchesGenre: (item, genreSlug) => matchesGenreFilter(item, genreSlug),
      }
    );
    if (!rendered) return false;
    const tokens = estimateMarkdownTokens(rendered.markdown);
    res
      .status(rendered.status)
      .set({
        'Content-Type': 'text/markdown; charset=utf-8',
        Vary: 'Accept',
        'X-Markdown-Tokens': String(tokens),
        'Content-Signal': CONTENT_SIGNAL_POLICY,
        'X-Robots-Tag': 'all',
        'Cache-Control': 'public, max-age=120, must-revalidate',
      })
      .send(rendered.markdown);
    return true;
  };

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
        handle_links: 'preferred',
        launch_handler: {
          client_mode: ['focus-existing', 'auto'],
        },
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

    const NO_CACHE_HTML_HEADERS = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
      Vary: 'Accept',
      'Content-Signal': CONTENT_SIGNAL_POLICY,
    };

    app.get('/version.json', (_req, res) => {
      res
        .status(200)
        .set({
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
        })
        .json({ buildId: `dev-${process.pid}`, builtAt: new Date().toISOString() });
    });

    app.get('/ads.js', (_req, res) => {
      const adsPath = path.resolve(__dirname, 'public', 'ads.js');
      const body = fs.existsSync(adsPath)
        ? fs.readFileSync(adsPath, 'utf-8')
        : 'window.__neliplayAdBaitLoaded = true;\n';
      res
        .status(200)
        .set({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          Expires: '0',
        })
        .send(body);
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
      if (trySendMarkdownResponse(req, res)) {
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        let transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        if (!transformed.includes('manifest.webmanifest')) {
          transformed = transformed.replace(
            '</head>',
            '  <link rel="manifest" href="/manifest.webmanifest" />\n  </head>'
          );
        }
        res
          .status(200)
          .set(NO_CACHE_HTML_HEADERS)
          .end(injectPageSeoIntoHtml(transformed, req));
      } catch (e) {
        next(e);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const NO_CACHE_STATIC_RE =
      /(?:^|\/)(?:index\.html|sw\.js|registerSW\.js|workbox-[^/]+\.js|version\.json|ads\.js|manifest\.webmanifest)$/i;
    const HASHED_ASSET_RE = /\/assets\/[^/]+-[a-zA-Z0-9_-]{6,}\.(?:js|css|woff2?|png|jpe?g|webp|svg)$/i;

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (NO_CACHE_STATIC_RE.test(normalized)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (HASHED_ASSET_RE.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
          }
        },
      })
    );
    app.get('*', async (req, res) => {
      if (trySendMarkdownResponse(req, res)) {
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            Pragma: 'no-cache',
            Expires: '0',
            Vary: 'Accept',
            'Content-Signal': CONTENT_SIGNAL_POLICY,
          })
          .end(injectPageSeoIntoHtml(rawHtml, req));
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NeliPlay server listening on http://0.0.0.0:${PORT}`);
    initializeHongniuStartup(getTmdbAuth() ? tmdbFetch : null);
    void refreshWorkerCatalog(invalidateCatalogDataCache);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
