import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const FIREBASE_PROJECT_ID = 'neliplay';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';
const TMDB_IMG_PROFILE = 'https://image.tmdb.org/t/p/w185';

interface CatalogMediaRecord {
  id: string;
  tmdbId?: number;
  imdbId?: string;
  contentId: string;
  watchId: string;
  shareId: string;
  kind: 'movie' | 'series';
  title: string;
  year: number;
  country: string;
  genres: string[];
  language: string;
  swahiliNarrated?: boolean;
  rating: number;
  votes?: string;
  durationMinutes?: number;
  durationLabel?: string;
  ageRating?: string;
  image?: string;
  backdropImage?: string;
  artworkTheme?: Record<string, string>;
  featured?: boolean;
  popular?: boolean;
  topOfWeek?: boolean;
  isNew?: boolean;
  streamUrl?: string;
  streamDomainKey?: string;
  streamPath?: string;
  sourceProvider?: string;
  synopsisEn: string;
  synopsisSw?: string;
  castIds?: string[];
  subtitles?: { startSec: number; endSec: number; sw: string; en: string }[];
}

interface CatalogLiveRecord {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  name: string;
  country?: string;
  categoryEn: string;
  descriptionEn: string;
  previewImage: string;
  streamUrl?: string;
}

interface CatalogFilePayload {
  streamDomains?: Record<string, string>;
  cast?: Record<string, unknown>;
  media: CatalogMediaRecord[];
  liveChannels: CatalogLiveRecord[];
}

interface CustomMovieDraft {
  id: string;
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RUNTIME_CONFIG_PATH = path.resolve(DATA_DIR, 'runtime-catalog-config.json');

function loadRuntimeAdminStore(): RuntimeAdminStore {
  const defaults: RuntimeAdminStore = {
    rawMoviesUrl: process.env.RAW_MOVIES_JSON_URL?.trim() || '',
    streamDomains: {},
    customMovies: [],
  };
  try {
    if (fs.existsSync(RUNTIME_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(RUNTIME_CONFIG_PATH, 'utf-8')) as Partial<RuntimeAdminStore>;
      return {
        claimedAdminEmail: typeof parsed.claimedAdminEmail === 'string' ? parsed.claimedAdminEmail : undefined,
        rawMoviesUrl:
          typeof parsed.rawMoviesUrl === 'string' && parsed.rawMoviesUrl.trim()
            ? parsed.rawMoviesUrl.trim()
            : defaults.rawMoviesUrl,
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
  if (!resolvedUrl) return null;

  const genre =
    typeof entry.genre === 'string' && entry.genre.trim()
      ? entry.genre.trim()
      : Array.isArray(entry.genres) && typeof entry.genres[0] === 'string'
      ? entry.genres[0]
      : 'Drama';
  const country =
    typeof entry.country === 'string' && entry.country.trim() ? entry.country.trim() : 'USA';
  const year = typeof entry.year === 'number' && entry.year > 1900 ? entry.year : 2026;
  const swahiliNarrated = Boolean(entry.swahiliNarrated);
  const poster = sanitizeHttpUrl(
    typeof entry.posterImage === 'string'
      ? entry.posterImage
      : typeof entry.image === 'string'
      ? entry.image
      : undefined
  );
  const numCode = `${prefix}${200 + idx}`;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || numCode.toLowerCase();

  return {
    id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `${slug}-${idx}`,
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
    language:
      typeof entry.language === 'string' && entry.language.trim()
        ? entry.language.trim()
        : swahiliNarrated
        ? 'Swahili Narrated'
        : 'English',
    swahiliNarrated,
    rating: typeof entry.rating === 'number' ? entry.rating : 7.8,
    votes: typeof entry.votes === 'string' ? entry.votes : '8.2k',
    durationMinutes: typeof entry.durationMinutes === 'number' ? entry.durationMinutes : 112,
    durationLabel: typeof entry.durationLabel === 'string' ? entry.durationLabel : '1h 52m',
    ageRating: typeof entry.ageRating === 'string' ? entry.ageRating : '13+',
    image: poster,
    backdropImage: poster,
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
    streamUrl: resolvedUrl,
    streamDomainKey,
    streamPath,
    sourceProvider: streamDomainKey,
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

function loadCatalogData(): CatalogFilePayload {
  const base = loadBaseCatalogData();
  const runtime = loadRuntimeAdminStore();
  const mergedDomains: Record<string, string> = {
    ...(base.streamDomains || {}),
    ...(remoteSyncCache.streamDomains || {}),
    ...(runtime.streamDomains || {}),
  };

  const baseMedia = base.media.map((m) => ({
    ...m,
    streamUrl: resolveStreamWithDomains(m, mergedDomains),
  }));

  const customMedia = runtime.customMovies
    .map((cm, idx) =>
      normalizeCustomEntryToMedia(cm as unknown as Record<string, unknown>, idx, 'A', mergedDomains)
    )
    .filter((m): m is CatalogMediaRecord => Boolean(m));

  const remoteMedia = remoteSyncCache.movies.map((rm) => ({
    ...rm,
    streamUrl: resolveStreamWithDomains(rm, mergedDomains),
  }));

  const seenIds = new Set<string>();
  const combined: CatalogMediaRecord[] = [];
  for (const item of [...customMedia, ...remoteMedia, ...baseMedia]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    combined.push(item);
  }

  return {
    streamDomains: mergedDomains,
    cast: base.cast || {},
    media: combined,
    liveChannels: base.liveChannels,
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

function injectPageSeoIntoHtml(html: string, req: express.Request): string {
  const origin = getBaseUrl(req);
  const { media, liveChannels } = loadCatalogData();
  const reqPath = req.path;
  const lowerPath = reqPath.toLowerCase();

  let title = '';
  let desc = '';
  let imgUrl = `${origin}/assets/aistudio/238be2bf-f63f-41b4-a382-befa1d4309ba_1850ae2d.jpg`;
  let canonicalUrl = `${origin}${reqPath === '/' ? '/' : reqPath}`;
  let jsonLdPayload: Record<string, unknown> | null = null;

  // 1. Live TV Channel Watch Page (/live/:watchId)
  if (lowerPath.startsWith('/live/')) {
    const token = decodeURIComponent(lowerPath.slice('/live/'.length)).trim();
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

  // 5. Swahili Narrated Page (/swahili-narrated)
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

  // 6. Individual Movie / Series Watch Page (/watch/:id or ?watch= / ?id= / ?s=)
  if (!title) {
    const paramToken = lowerPath.startsWith('/watch/') ? lowerPath.slice('/watch/'.length) : '';
    const queryToken = String(req.query.watch || req.query.id || req.query.s || '');
    const token = (paramToken || queryToken).trim().toLowerCase();
    if (token) {
      const item = media.find(
        (m) =>
          m.id.toLowerCase() === token ||
          m.contentId.toLowerCase() === token ||
          m.watchId.toLowerCase() === token ||
          m.shareId.toLowerCase() === token
      );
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

  // Google Search Console verification file
  app.get('/google4d36dff7c2547ab2.html', (_req, res) => {
    res.type('text/html').send('google-site-verification: google4d36dff7c2547ab2.html');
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

  // 100% Automatic XML Sitemap read dynamically from catalog + synced movies.json
  app.get('/sitemap.xml', async (req, res) => {
    await syncRemoteMoviesJson(false);
    const origin = getBaseUrl(req);
    const { media, liveChannels } = loadCatalogData();
    const today = new Date().toISOString().slice(0, 10);

    const basePages = ['/', '/movies', '/series', '/live', '/swahili-narrated'];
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
    const { media, liveChannels, streamDomains } = loadCatalogData();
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
      if (req.headers.range) {
        forwardHeaders.Range = String(req.headers.range);
      }

      const controller = new AbortController();
      req.on('close', () => controller.abort());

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

  // --- Auto Language Detector (GeoIP Headers + Accept-Language) ---
  app.get('/api/geo-language', (req, res) => {
    const countryHeader = String(
      req.headers['x-appengine-country'] ||
        req.headers['cf-ipcountry'] ||
        req.headers['x-country-code'] ||
        req.headers['x-vercel-ip-country'] ||
        ''
    )
      .trim()
      .toUpperCase();

    const countryToLang: Record<string, string> = {
      IN: 'hi',
      TZ: 'sw',
      KE: 'sw',
      UG: 'sw',
      RW: 'sw',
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
    let detected = countryToLang[countryHeader];

    if (!detected) {
      const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
      const firstCode = acceptLang.split(',')[0]?.split('-')[0]?.trim();
      if (firstCode && supported.has(firstCode)) {
        detected = firstCode;
      }
    }

    res.json({
      language: detected || 'en',
      country: countryHeader || null,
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

  async function syncRemoteMoviesJson(force = false): Promise<void> {
    const runtime = loadRuntimeAdminStore();
    const targetUrl = runtime.rawMoviesUrl.trim();
    if (!targetUrl) {
      remoteSyncCache = {
        url: '',
        fetchedAt: Date.now(),
        streamDomains: {},
        movies: [],
        error: null,
      };
      return;
    }

    const cacheAgeMs = Date.now() - remoteSyncCache.fetchedAt;
    if (!force && remoteSyncCache.url === targetUrl && cacheAgeMs < 5 * 60 * 1000) {
      return;
    }

    const safeUrl = await validateRemoteJsonUrlSafe(targetUrl);
    if (!safeUrl) {
      remoteSyncCache = {
        ...remoteSyncCache,
        url: targetUrl,
        fetchedAt: Date.now(),
        error: 'Remote URL must be a valid public HTTPS endpoint',
      };
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const r = await fetch(safeUrl.href, {
        redirect: 'error',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!r.ok) {
        throw new Error(`Remote JSON returned HTTP ${r.status}`);
      }
      const rawText = await r.text();
      if (rawText.length > 2 * 1024 * 1024) {
        throw new Error('Remote movies.json exceeds 2MB size limit');
      }
      const parsed = JSON.parse(rawText) as
        | { streamDomains?: Record<string, string>; movies?: Record<string, unknown>[] }
        | Record<string, unknown>[];
      const remoteDomains =
        !Array.isArray(parsed) && parsed.streamDomains && typeof parsed.streamDomains === 'object'
          ? parsed.streamDomains
          : {};
      const rawEntries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.movies)
        ? parsed.movies
        : [];
      const baseDomains = {
        ...(loadBaseCatalogData().streamDomains || {}),
        ...remoteDomains,
        ...runtime.streamDomains,
      };
      const movies = rawEntries
        .slice(0, 500)
        .map((entry, idx) => normalizeCustomEntryToMedia(entry, idx, 'R', baseDomains))
        .filter((m): m is CatalogMediaRecord => Boolean(m));

      remoteSyncCache = {
        url: targetUrl,
        fetchedAt: Date.now(),
        streamDomains: remoteDomains,
        movies,
        error: null,
      };
    } catch (err) {
      remoteSyncCache = {
        ...remoteSyncCache,
        url: targetUrl,
        fetchedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Failed to sync remote movies.json',
      };
    }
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

  app.get('/api/catalog', async (_req, res) => {
    await syncRemoteMoviesJson(false);
    const data = loadCatalogData();
    res.json({
      streamDomains: data.streamDomains || {},
      cast: data.cast || {},
      media: data.media,
      liveChannels: data.liveChannels,
      syncedAt: remoteSyncCache.fetchedAt || Date.now(),
    });
  });

  app.get('/api/admin/config', async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Authentication required. Sign in with Google first.' });
      return;
    }
    const runtime = loadRuntimeAdminStore();
    const { authorized, adminEmail } = resolveAuthorizedAdminEmail(runtime, verified);
    if (!authorized) {
      res.status(403).json({
        error: `Admin access is restricted to ${adminEmail || 'the owner account'}.`,
      });
      return;
    }

    await syncRemoteMoviesJson(false);
    const base = loadBaseCatalogData();
    res.json({
      authorized: true,
      adminEmail,
      rawMoviesUrl: runtime.rawMoviesUrl,
      streamDomains: {
        ...(base.streamDomains || {}),
        ...(remoteSyncCache.streamDomains || {}),
        ...(runtime.streamDomains || {}),
      },
      customMovies: runtime.customMovies,
      lastRemoteSyncAt: remoteSyncCache.fetchedAt || null,
      remoteMovieCount: remoteSyncCache.movies.length,
      remoteSyncError: remoteSyncCache.error,
    });
  });

  app.post('/api/admin/config', async (req, res) => {
    const verified = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Authentication required. Sign in with Google first.' });
      return;
    }
    const runtime = loadRuntimeAdminStore();
    const { authorized, adminEmail } = resolveAuthorizedAdminEmail(runtime, verified);
    if (!authorized) {
      res.status(403).json({ error: 'Admin access denied' });
      return;
    }

    const body = req.body as {
      rawMoviesUrl?: string;
      streamDomains?: Record<string, string>;
      customMovies?: CustomMovieDraft[];
      forceSync?: boolean;
    };

    if (typeof body.rawMoviesUrl === 'string') {
      const trimmedUrl = body.rawMoviesUrl.trim();
      if (trimmedUrl) {
        const safe = await validateRemoteJsonUrlSafe(trimmedUrl);
        if (!safe) {
          res.status(400).json({ error: 'Remote movies.json URL must be a public HTTPS URL' });
          return;
        }
        runtime.rawMoviesUrl = safe.href;
      } else {
        runtime.rawMoviesUrl = '';
      }
    }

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
        .map((m) => ({
          id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `adm-${Date.now()}`,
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
          language: typeof m.language === 'string' ? m.language.trim() : 'English',
          swahiliNarrated: Boolean(m.swahiliNarrated),
          posterImage: sanitizeHttpUrl(m.posterImage),
        }))
        .filter((m) => Boolean(m.streamUrl));
    }

    saveRuntimeAdminStore(runtime);
    await syncRemoteMoviesJson(Boolean(body.forceSync || typeof body.rawMoviesUrl === 'string'));
    const base = loadBaseCatalogData();

    res.json({
      authorized: true,
      adminEmail,
      rawMoviesUrl: runtime.rawMoviesUrl,
      streamDomains: {
        ...(base.streamDomains || {}),
        ...(remoteSyncCache.streamDomains || {}),
        ...(runtime.streamDomains || {}),
      },
      customMovies: runtime.customMovies,
      lastRemoteSyncAt: remoteSyncCache.fetchedAt || null,
      remoteMovieCount: remoteSyncCache.movies.length,
      remoteSyncError: remoteSyncCache.error,
    });
  });

  app.get('/api/tmdb/status', (_req, res) => {
    res.json({ configured: Boolean(getTmdbAuth()) });
  });

  app.get('/api/tmdb/discover', async (_req, res) => {
    if (!getTmdbAuth()) {
      res.json({ configured: false, items: [] });
      return;
    }
    try {
      const [trendingData, moviesData, tvData] = await Promise.all([
        tmdbFetch('/trending/all/week?language=en-US') as Promise<{ results?: TmdbRawItem[] }>,
        tmdbFetch('/movie/popular?language=en-US&page=1') as Promise<{ results?: TmdbRawItem[] }>,
        tmdbFetch('/tv/popular?language=en-US&page=1') as Promise<{ results?: TmdbRawItem[] }>,
      ]);
      const combined = new Map<string, ReturnType<typeof formatTmdbSummary>>();
      (trendingData.results || [])
        .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
        .slice(0, 8)
        .forEach((raw, idx) => {
          const item = formatTmdbSummary(raw);
          combined.set(item.id, { ...item, featured: idx < 4 });
        });
      (moviesData.results || []).slice(0, 12).forEach((raw) => {
        const item = formatTmdbSummary(raw, 'movie');
        if (!combined.has(item.id)) combined.set(item.id, item);
      });
      (tvData.results || []).slice(0, 12).forEach((raw) => {
        const item = formatTmdbSummary(raw, 'series');
        if (!combined.has(item.id)) combined.set(item.id, item);
      });
      res.json({ configured: true, items: Array.from(combined.values()) });
    } catch (error) {
      res.status(502).json({
        configured: true,
        error: error instanceof Error ? error.message : 'Failed to fetch TMDB catalog',
        items: [],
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

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.includes('.')) {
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
    app.get('*', (req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res.status(200).set({ 'Content-Type': 'text/html' }).end(injectPageSeoIntoHtml(rawHtml, req));
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeliPlay server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
