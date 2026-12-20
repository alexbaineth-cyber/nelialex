import type {
  ServerContentType,
  ServerEpisodeRecord,
  ServerMediaRecord,
} from './shared-types.ts';
import { containsChinese } from './translation-service.ts';

export const DEFAULT_WORKER_CATALOG_URL =
  'https://neliplay-catalog.aibaynith.workers.dev/catalog.json';

const WORKER_CACHE_TTL_MS = 5 * 60 * 1000;
const TMDB_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TMDB_IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const TMDB_IMG_BACKDROP = 'https://image.tmdb.org/t/p/w1280';

interface WorkerCatalogItem {
  id: string;
  title?: string;
  originalTitle?: string;
  altTitle?: string;
  type?: 'movie' | 'series' | string;
  contentTypeTag?: string;
  posterUrl?: string;
  backdropUrl?: string;
  streamUrl?: string;
  streamFormat?: string;
  genre?: string;
  subGenres?: string[];
  duration?: string;
  rating?: string | number;
  production?: string;
  countries?: string[];
  synopsis?: string;
  releaseYear?: string | number;
  releaseDate?: string;
  originalLanguage?: string;
  narrated?: boolean;
  narrationLanguage?: string;
  isComingSoon?: boolean;
  isKids?: boolean;
  isAdult?: boolean;
  seasons?: number;
  episodes?: number;
  tmdbId?: number;
  providerId?: string;
  providerName?: string;
}

interface WorkerEpisode {
  id: string;
  sid: string;
  sn?: number;
  en?: number;
  t?: string;
  ov?: string;
  img?: string;
  u?: string;
  f?: string;
  rt?: number;
  ad?: string;
  nar?: boolean;
  nl?: string;
}

interface WorkerCatalogResponse {
  version?: number;
  generatedAt?: string;
  activeEndpoint?: string;
  totalItems?: number;
  totalEpisodes?: number;
  items?: WorkerCatalogItem[];
  episodes?: WorkerEpisode[];
}

interface CachedTmdbTranslation {
  title?: string;
  overviewEn?: string;
  overviewSw?: string;
  posterUrl?: string;
  backdropUrl?: string;
  genres?: string[];
  rating?: number;
  runtimeMinutes?: number;
  tmdbId?: number;
  cachedAt: number;
}

let cachedRecords: ServerMediaRecord[] = [];
let cachedAt = 0;
let cachedEtag = '';
let inFlightSync: Promise<ServerMediaRecord[]> | null = null;
let backgroundTmdbRunning = false;
const tmdbTranslationMemo = new Map<string, CachedTmdbTranslation>();

function isSafeHttpUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getWorkerCatalogUrl(): string {
  const envUrl = (process.env.WORKER_CATALOG_URL || '').trim();
  if (envUrl && isSafeHttpUrl(envUrl)) {
    return envUrl;
  }
  return DEFAULT_WORKER_CATALOG_URL;
}

function getTmdbKey(): string {
  return (process.env.TMDB_API_KEY || '').trim();
}

function normalizeCountryLabel(raw: string | undefined): string {
  const clean = (raw || '').trim();
  if (!clean) return 'International';
  const map: Record<string, string> = {
    中国大陆: 'China',
    中国香港: 'Hong Kong',
    中国台湾: 'Taiwan',
    韩国: 'South Korea',
    日本: 'Japan',
    美国: 'United States',
    英国: 'United Kingdom',
    泰国: 'Thailand',
    印度: 'India',
    US: 'United States',
    GB: 'United Kingdom',
    UK: 'United Kingdom',
    KR: 'South Korea',
    JP: 'Japan',
    CN: 'China',
    HK: 'Hong Kong',
    TW: 'Taiwan',
    TH: 'Thailand',
    IN: 'India',
    FR: 'France',
    DE: 'Germany',
    ES: 'Spain',
    TZ: 'Tanzania',
    KE: 'Kenya',
    NG: 'Nigeria',
    AE: 'United Arab Emirates',
  };
  if (map[clean]) return map[clean];
  if (clean.length === 2 && /^[A-Z]{2}$/.test(clean)) {
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(clean) || clean;
    } catch {
      return clean;
    }
  }
  return clean;
}

function normalizeContentType(item: WorkerCatalogItem): ServerContentType {
  const tag = String(item.contentTypeTag || item.type || '').toLowerCase();
  if (tag === 'anime' || tag === 'animation') return 'anime';
  if (tag === 'short_drama' || tag === 'short-drama' || tag === 'short') return 'short_drama';
  if (tag === 'series' || tag === 'tv') return 'series';
  return 'movie';
}

function makeShortWatchToken(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `CW${clean.slice(-8) || '001'}`;
}

function isAppOnlyTitle(item: {
  id?: string;
  title?: string;
  originalTitle?: string;
  tmdbId?: number;
}): boolean {
  if (String(item.id || '').toLowerCase() === 'hn-152730') return false;
  const hay = `${item.id || ''} ${item.title || ''} ${item.originalTitle || ''}`.toLowerCase();
  if (/spider[\s:._-]*man[\s:._-]*brand[\s:._-]*new[\s:._-]*day/.test(hay)) return false;
  if (item.tmdbId === 1003596) return true;
  return /avengers[\s:._-]*dooms?\s*day/.test(hay);
}

function applyTmdbMemoToRecord(record: ServerMediaRecord): ServerMediaRecord {
  const memoKey = record.tmdbId
    ? `${record.kind}:${record.tmdbId}`
    : `${record.kind}:title:${(record.originalTitle || record.title).toLowerCase()}`;
  const tmdb = tmdbTranslationMemo.get(memoKey);
  if (!tmdb) return record;

  const hasEnglishTitle = Boolean(tmdb.title && !containsChinese(tmdb.title));
  const hasEnglishSynopsis = Boolean(tmdb.overviewEn && !containsChinese(tmdb.overviewEn));

  return {
    ...record,
    tmdbId: tmdb.tmdbId || record.tmdbId,
    title: hasEnglishTitle && containsChinese(record.title) ? tmdb.title! : record.title,
    synopsisEn:
      hasEnglishSynopsis && (!record.synopsisEn || containsChinese(record.synopsisEn))
        ? tmdb.overviewEn!
        : record.synopsisEn,
    synopsisSw: tmdb.overviewSw || record.synopsisSw,
    image:
      tmdb.posterUrl && (!record.image || record.image.includes('hongniuzyimage.com'))
        ? tmdb.posterUrl
        : record.image,
    backdropImage:
      tmdb.backdropUrl &&
      (!record.backdropImage || record.backdropImage.includes('hongniuzyimage.com'))
        ? tmdb.backdropUrl
        : record.backdropImage,
    genres: tmdb.genres && tmdb.genres.length > 0 ? tmdb.genres : record.genres,
    rating: tmdb.rating && tmdb.rating > 0 ? tmdb.rating : record.rating,
    durationMinutes: tmdb.runtimeMinutes || record.durationMinutes,
    translationStatus:
      hasEnglishTitle || hasEnglishSynopsis ? 'translated' : record.translationStatus,
    translationSource:
      hasEnglishTitle || hasEnglishSynopsis ? 'tmdb' : record.translationSource,
    tmdbStatus: tmdb.tmdbId ? 'matched' : record.tmdbStatus,
  };
}

function mapWorkerItemToRecord(
  item: WorkerCatalogItem,
  episodesBySeriesId: Map<string, WorkerEpisode[]>
): ServerMediaRecord | null {
  const id = String(item.id || '').trim();
  if (!id) return null;

  const streamUrl = isSafeHttpUrl(item.streamUrl) ? item.streamUrl.trim() : '';
  const rawEps = episodesBySeriesId.get(id) || [];
  const episodes: ServerEpisodeRecord[] = rawEps
    .filter((ep) => isSafeHttpUrl(ep.u))
    .sort((a, b) => (a.sn || 1) - (b.sn || 1) || (a.en || 1) - (b.en || 1))
    .map((ep, idx) => {
      const epNum = ep.en || idx + 1;
      const seasonNum = ep.sn || 1;
      const cleanTitle =
        ep.t && !containsChinese(ep.t) ? ep.t : `Episode ${epNum}`;
      const cleanSynopsis =
        ep.ov && !containsChinese(ep.ov) ? ep.ov : '';
      return {
        id: ep.id || `${id}_s${seasonNum}_e${epNum}`,
        season: seasonNum,
        number: epNum,
        title: cleanTitle,
        titleEn: cleanTitle,
        titleSw: `Kipindi cha ${epNum}`,
        synopsisEn: cleanSynopsis,
        synopsisSw: cleanSynopsis,
        durationMinutes: ep.rt || 45,
        streamUrl: ep.u!.trim(),
      };
    });

  const lockedAppOnly = isAppOnlyTitle(item);
  if (!lockedAppOnly && !streamUrl && episodes.length === 0) return null;

  const contentType = normalizeContentType(item);
  const kind: 'movie' | 'series' =
    item.type === 'series' || contentType === 'series' || contentType === 'anime' || episodes.length > 0
      ? 'series'
      : 'movie';

  const yearNum = Number(item.releaseYear || String(item.releaseDate || '').slice(0, 4)) || 2026;
  const ratingNum = Number(item.rating);
  const validRating =
    Number.isFinite(ratingNum) && ratingNum > 0 ? Number(ratingNum.toFixed(1)) : 7.4;

  const genres = Array.from(
    new Set(
      [...(Array.isArray(item.subGenres) ? item.subGenres : []), item.genre || '']
        .map((g) => String(g).trim())
        .filter((g) => g && !containsChinese(g))
    )
  );

  const countryRaw =
    (Array.isArray(item.countries) && item.countries[0]) || item.production || 'International';
  const country = normalizeCountryLabel(countryRaw);
  const title = String(item.title || item.originalTitle || id).trim();
  const originalTitle = String(item.originalTitle || title).trim();
  const synopsisRaw = String(item.synopsis || '').trim();
  const swahiliNarrated = Boolean(item.narrated && /sw/i.test(String(item.narrationLanguage || '')));
  const watchId = makeShortWatchToken(id);

  const baseRecord: ServerMediaRecord = {
    id,
    tmdbId: typeof item.tmdbId === 'number' && item.tmdbId > 0 ? item.tmdbId : undefined,
    contentId: id.toUpperCase().slice(0, 24),
    watchId,
    shareId: `S${watchId.slice(2)}`,
    kind,
    contentType,
    title,
    originalTitle,
    alternativeTitles: item.altTitle
      ? item.altTitle
          .split('/')
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined,
    year: yearNum,
    country,
    genres: genres.length > 0 ? genres : [contentType === 'anime' ? 'Animation' : 'Drama'],
    language: swahiliNarrated ? 'Swahili Narrated' : String(item.originalLanguage || 'en').toUpperCase(),
    originalLanguage: String(item.originalLanguage || 'zh'),
    swahiliNarrated,
    rating: validRating,
    durationMinutes: kind === 'movie' ? 110 : 45,
    durationLabel:
      typeof item.duration === 'string' && !containsChinese(item.duration)
        ? item.duration
        : kind === 'movie'
        ? '1h 50m'
        : episodes.length > 0
        ? `${episodes.length} eps`
        : undefined,
    ageRating: item.isAdult ? '18+' : item.isKids ? 'G' : '13+',
    image: isSafeHttpUrl(item.posterUrl) ? item.posterUrl : undefined,
    backdropImage: isSafeHttpUrl(item.backdropUrl) ? item.backdropUrl : undefined,
    streamUrl: lockedAppOnly ? undefined : streamUrl || episodes[0]?.streamUrl,
    sourceProvider: 'worker-catalog',
    episodes: lockedAppOnly ? undefined : episodes.length > 0 ? episodes : undefined,
    totalEpisodes: item.episodes || episodes.length || undefined,
    synopsisEn: synopsisRaw || `${title} — streaming on NeliPlay.`,
    synopsisSw: swahiliNarrated ? synopsisRaw : undefined,
    originalSynopsis: synopsisRaw || undefined,
    translationStatus:
      containsChinese(title) || containsChinese(synopsisRaw) ? 'pending' : 'translated',
    translationSource:
      containsChinese(title) || containsChinese(synopsisRaw) ? 'none' : 'tmdb',
    tmdbStatus: item.tmdbId ? 'matched' : 'unmatched',
    visibility: 'public',
    explicitContentReviewStatus: item.isAdult ? 'manual_review' : 'approved',
    catalogueEligibility: item.isAdult ? 'review_required' : 'eligible',
    appOnly: lockedAppOnly || undefined,
    isNew: yearNum >= 2025,
    popular: Boolean(item.tmdbId && !item.isAdult),
    updatedAt: Date.now(),
  };

  return applyTmdbMemoToRecord(baseRecord);
}

async function fetchTmdbTranslationForRecord(
  record: ServerMediaRecord,
  apiKey: string
): Promise<void> {
  const memoKey = record.tmdbId
    ? `${record.kind}:${record.tmdbId}`
    : `${record.kind}:title:${(record.originalTitle || record.title).toLowerCase()}`;
  const existing = tmdbTranslationMemo.get(memoKey);
  if (existing && Date.now() - existing.cachedAt < TMDB_CACHE_TTL_MS) {
    return;
  }

  const isBearer = apiKey.split('.').length === 3 && apiKey.length > 100;
  const authHeaders: Record<string, string> = isBearer
    ? { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' }
    : { Accept: 'application/json' };
  const addKey = (url: string) =>
    isBearer ? url : `${url}${url.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(apiKey)}`;

  try {
    let tmdbId = record.tmdbId;
    const tmdbType = record.kind === 'series' ? 'tv' : 'movie';

    if (!tmdbId) {
      const query = record.originalTitle || record.title;
      const searchUrl = addKey(
        `https://api.themoviedb.org/3/search/${tmdbType}?query=${encodeURIComponent(
          query
        )}&language=en-US&page=1`
      );
      const searchRes = await fetch(searchUrl, {
        headers: authHeaders,
        signal: AbortSignal.timeout(8000),
      });
      if (!searchRes.ok) return;
      const searchJson = (await searchRes.json()) as {
        results?: Array<{ id?: number }>;
      };
      tmdbId = searchJson.results?.[0]?.id;
    }

    if (!tmdbId) return;

    const [enRes, swRes] = await Promise.all([
      fetch(addKey(`https://api.themoviedb.org/3/${tmdbType}/${tmdbId}?language=en-US`), {
        headers: authHeaders,
        signal: AbortSignal.timeout(8000),
      }),
      fetch(addKey(`https://api.themoviedb.org/3/${tmdbType}/${tmdbId}?language=sw-TZ`), {
        headers: authHeaders,
        signal: AbortSignal.timeout(8000),
      }),
    ]);

    if (!enRes.ok) return;
    const enData = (await enRes.json()) as {
      title?: string;
      name?: string;
      overview?: string;
      poster_path?: string;
      backdrop_path?: string;
      vote_average?: number;
      runtime?: number;
      genres?: Array<{ name?: string }>;
    };

    const swData = swRes.ok
      ? ((await swRes.json()) as { overview?: string })
      : {};

    tmdbTranslationMemo.set(memoKey, {
      tmdbId,
      title: String(enData.title || enData.name || '').trim() || undefined,
      overviewEn: String(enData.overview || '').trim() || undefined,
      overviewSw: String(swData.overview || '').trim() || undefined,
      posterUrl: enData.poster_path ? `${TMDB_IMG_POSTER}${enData.poster_path}` : undefined,
      backdropUrl: enData.backdrop_path
        ? `${TMDB_IMG_BACKDROP}${enData.backdrop_path}`
        : undefined,
      genres: (enData.genres || [])
        .map((g) => String(g.name || '').trim())
        .filter(Boolean)
        .slice(0, 4),
      rating:
        typeof enData.vote_average === 'number' && enData.vote_average > 0
          ? Number(enData.vote_average.toFixed(1))
          : undefined,
      runtimeMinutes:
        typeof enData.runtime === 'number' && enData.runtime > 0
          ? enData.runtime
          : undefined,
      cachedAt: Date.now(),
    });
  } catch {
    // Non-fatal: keep worker record metadata
  }
}

async function runBackgroundTmdbEnrichment(
  records: ServerMediaRecord[],
  onUpdated: () => void
): Promise<void> {
  if (backgroundTmdbRunning) return;
  const apiKey = getTmdbKey();
  if (!apiKey) return;

  const needsTmdb = records.filter(
    (r) =>
      r.explicitContentReviewStatus !== 'manual_review' &&
      (containsChinese(r.title) || containsChinese(r.synopsisEn) || !r.synopsisEn)
  );
  if (needsTmdb.length === 0) return;

  backgroundTmdbRunning = true;
  try {
    let updatedAny = false;
    const batchSize = 4;
    for (let i = 0; i < needsTmdb.length && i < 120; i += batchSize) {
      const batch = needsTmdb.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (rec) => {
          const beforeSize = tmdbTranslationMemo.size;
          await fetchTmdbTranslationForRecord(rec, apiKey);
          if (tmdbTranslationMemo.size > beforeSize) {
            updatedAny = true;
          }
        })
      );
      await new Promise((r) => setTimeout(r, 120));
    }

    if (updatedAny) {
      cachedRecords = cachedRecords.map(applyTmdbMemoToRecord);
      onUpdated();
    }
  } finally {
    backgroundTmdbRunning = false;
  }
}

export async function refreshWorkerCatalog(
  onUpdated: () => void
): Promise<ServerMediaRecord[]> {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const url = getWorkerCatalogUrl();
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (cachedEtag && cachedRecords.length > 0) {
        headers['If-None-Match'] = cachedEtag;
      }

      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });

      if (res.status === 304 && cachedRecords.length > 0) {
        cachedAt = Date.now();
        return cachedRecords;
      }

      if (!res.ok) {
        return cachedRecords;
      }

      const data = (await res.json()) as WorkerCatalogResponse;
      const items = Array.isArray(data.items) ? data.items : [];
      const episodes = Array.isArray(data.episodes) ? data.episodes : [];

      const episodesBySeriesId = new Map<string, WorkerEpisode[]>();
      for (const ep of episodes) {
        if (!ep || !ep.sid) continue;
        const list = episodesBySeriesId.get(ep.sid) || [];
        list.push(ep);
        episodesBySeriesId.set(ep.sid, list);
      }

      const mapped: ServerMediaRecord[] = [];
      for (const item of items) {
        const record = mapWorkerItemToRecord(item, episodesBySeriesId);
        if (record) mapped.push(record);
      }

      if (mapped.length > 0) {
        cachedRecords = mapped;
        cachedAt = Date.now();
        cachedEtag = res.headers.get('etag') || '';
        onUpdated();
        void runBackgroundTmdbEnrichment(mapped, onUpdated);
      }

      return cachedRecords;
    } catch {
      return cachedRecords;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

export function getWorkerCatalogRecords(onUpdated: () => void): ServerMediaRecord[] {
  const isStale = Date.now() - cachedAt > WORKER_CACHE_TTL_MS;
  if (isStale && !inFlightSync) {
    void refreshWorkerCatalog(onUpdated);
  }
  return cachedRecords;
}
