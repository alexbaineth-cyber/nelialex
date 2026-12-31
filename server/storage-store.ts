import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type {
  AdminItemOverride,
  HongniuDomainConfig,
  HongniuSyncState,
  MeasuredTelemetryStore,
  ServerMediaRecord,
  TranslationCacheEntry,
} from './shared-types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function safeDataPath(filename: string): string {
  ensureDataDir();
  const target = path.resolve(DATA_DIR, filename);
  if (!target.startsWith(DATA_DIR + path.sep)) {
    throw new Error(`Unsafe data path: ${filename}`);
  }
  return target;
}

function readJsonSafe<T>(filename: string, fallback: T): T {
  try {
    const file = safeDataPath(filename);
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf-8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonSafe<T>(filename: string, value: T): void {
  const file = safeDataPath(filename);
  const tmpFile = `${file}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(value, null, 2), 'utf-8');
  fs.renameSync(tmpFile, file);
}

export const DEFAULT_HONGNIU_DOMAINS: HongniuDomainConfig[] = [
  {
    host: 'www.hongniuzy2.com',
    label: 'Primary JSON (hnm3u8)',
    apiPath: '/api.php/provide/vod/from/hnm3u8/at/josn/',
    format: 'json',
    role: 'primary',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy3.com',
    label: 'Backup JSON (hnm3u8)',
    apiPath: '/api.php/provide/vod/from/hnm3u8/at/josn/',
    format: 'json',
    role: 'backup',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy2.com',
    label: 'Primary Full JSON (all sources)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'backup',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy2.com',
    label: 'Primary XML Feed',
    apiPath: '/api.php/provide/vod/at/xml/',
    format: 'xml',
    role: 'candidate',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy2.com',
    label: 'Primary XML (hnyun)',
    apiPath: '/api.php/provide/vod/from/hnyun/at/xml/',
    format: 'xml',
    role: 'candidate',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuziyuan.net',
    label: 'Candidate Domain (hongniuziyuan.net)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'candidate',
    verified: false,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy.net',
    label: 'Candidate Domain (hongniuzy.net)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'candidate',
    verified: false,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuziyuan.com',
    label: 'Candidate Domain (hongniuziyuan.com)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'candidate',
    verified: false,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'www.hongniuzy.com',
    label: 'Candidate Domain (hongniuzy.com)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'candidate',
    verified: false,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
  {
    host: 'hongniuzy.com',
    label: 'Hongniuzy Category 0CCCCS (Type 21 · All Pages)',
    apiPath: '/index.php/vod/type/id/0CCCCS.html?ac=detail',
    format: 'json',
    role: 'backup',
    verified: true,
    lastCheckedAt: null,
    lastStatus: 'healthy',
  },
  {
    host: 'www.hongniuzy.tv',
    label: 'Candidate Domain (hongniuzy.tv)',
    apiPath: '/api.php/provide/vod/at/josn/',
    format: 'json',
    role: 'candidate',
    verified: false,
    lastCheckedAt: null,
    lastStatus: 'untested',
  },
];

export function createDefaultSyncState(): HongniuSyncState {
  return {
    activeEndpoint: 'https://www.hongniuzy2.com/api.php/provide/vod/from/hnm3u8/at/josn/',
    primaryHost: 'www.hongniuzy2.com',
    backupHost: 'www.hongniuzy3.com',
    failoverActive: false,
    failoverReason: null,
    lastFailoverAt: null,
    totalRemoteRecords: 0,
    totalRemotePages: 0,
    lastProcessedPage: 0,
    importedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    failedPages: [],
    isSyncing: false,
    activeSyncMode: null,
    scheduledSyncEnabled: true,
    continuousSyncEnabled: true,
    categoryCursors: {},
    lastSyncedAt: null,
    lastHealthCheckAt: null,
    lastError: null,
    domains: DEFAULT_HONGNIU_DOMAINS,
    logs: [],
  };
}

let cachedHongniuStore: Record<string, ServerMediaRecord> | null = null;
let hongniuFlushTimer: ReturnType<typeof setTimeout> | null = null;

const HONGNIU_GZ_FILE = 'hongniu-catalogue.json.gz';
const HONGNIU_LEGACY_FILE = 'hongniu-catalogue.json';

function flushHongniuStoreNow(): void {
  if (!cachedHongniuStore) return;
  try {
    const file = safeDataPath(HONGNIU_GZ_FILE);
    const tmpFile = `${file}.tmp`;
    const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(cachedHongniuStore), 'utf-8'), { level: 6 });
    fs.writeFileSync(tmpFile, compressed);
    fs.renameSync(tmpFile, file);
    const legacy = safeDataPath(HONGNIU_LEGACY_FILE);
    if (fs.existsSync(legacy)) {
      fs.unlinkSync(legacy);
    }
  } catch {
    // Non-fatal disk write error
  }
}

export function loadHongniuCatalogueStore(): Record<string, ServerMediaRecord> {
  if (cachedHongniuStore) return cachedHongniuStore;
  let raw: Record<string, ServerMediaRecord> | ServerMediaRecord[] = {};
  try {
    const gzFile = safeDataPath(HONGNIU_GZ_FILE);
    if (fs.existsSync(gzFile)) {
      const buf = fs.readFileSync(gzFile);
      const jsonText = zlib.gunzipSync(buf).toString('utf-8');
      if (jsonText.trim()) raw = JSON.parse(jsonText);
    } else {
      raw = readJsonSafe<Record<string, ServerMediaRecord> | ServerMediaRecord[]>(
        HONGNIU_LEGACY_FILE,
        {}
      );
    }
  } catch {
    raw = readJsonSafe<Record<string, ServerMediaRecord> | ServerMediaRecord[]>(
      HONGNIU_LEGACY_FILE,
      {}
    );
  }
  if (Array.isArray(raw)) {
    const map: Record<string, ServerMediaRecord> = {};
    for (const item of raw) {
      if (item && item.id) map[item.id] = item;
    }
    cachedHongniuStore = map;
    return cachedHongniuStore;
  }
  cachedHongniuStore = raw && typeof raw === 'object' ? raw : {};
  return cachedHongniuStore;
}

export function saveHongniuCatalogueStore(
  map: Record<string, ServerMediaRecord>,
  immediate = false
): void {
  cachedHongniuStore = map;
  if (immediate) {
    if (hongniuFlushTimer) {
      clearTimeout(hongniuFlushTimer);
      hongniuFlushTimer = null;
    }
    flushHongniuStoreNow();
    return;
  }
  if (!hongniuFlushTimer) {
    hongniuFlushTimer = setTimeout(() => {
      hongniuFlushTimer = null;
      flushHongniuStoreNow();
    }, 3500);
  }
}

let cachedSyncState: HongniuSyncState | null = null;

export function loadHongniuSyncState(): HongniuSyncState {
  if (cachedSyncState) return cachedSyncState;
  const saved = readJsonSafe<Partial<HongniuSyncState>>('hongniu-sync-state.json', {});
  const defaults = createDefaultSyncState();
  cachedSyncState = {
    ...defaults,
    ...saved,
    isSyncing: false, // Always clear stale running lock on startup
    continuousSyncEnabled: saved.continuousSyncEnabled ?? true,
    categoryCursors:
      saved.categoryCursors && typeof saved.categoryCursors === 'object'
        ? saved.categoryCursors
        : {},
    domains: Array.isArray(saved.domains) && saved.domains.length > 0 ? saved.domains : defaults.domains,
    logs: Array.isArray(saved.logs) ? saved.logs.slice(0, 60) : [],
    failedPages: Array.isArray(saved.failedPages) ? saved.failedPages : [],
  };
  return cachedSyncState;
}

let syncStateFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function saveHongniuSyncState(state: HongniuSyncState, immediate = false): void {
  cachedSyncState = {
    ...state,
    logs: (state.logs || []).slice(0, 60),
  };
  if (immediate) {
    if (syncStateFlushTimer) {
      clearTimeout(syncStateFlushTimer);
      syncStateFlushTimer = null;
    }
    writeJsonSafe('hongniu-sync-state.json', cachedSyncState);
    return;
  }
  if (!syncStateFlushTimer) {
    syncStateFlushTimer = setTimeout(() => {
      syncStateFlushTimer = null;
      if (cachedSyncState) {
        writeJsonSafe('hongniu-sync-state.json', cachedSyncState);
      }
    }, 4000);
  }
}

let cachedTranslationCache: Record<string, TranslationCacheEntry> | null = null;
let translationFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function loadTranslationCache(): Record<string, TranslationCacheEntry> {
  if (cachedTranslationCache) return cachedTranslationCache;
  cachedTranslationCache = readJsonSafe<Record<string, TranslationCacheEntry>>(
    'translation-cache.json',
    {}
  );
  return cachedTranslationCache;
}

export function saveTranslationCache(
  cache: Record<string, TranslationCacheEntry>,
  immediate = false
): void {
  cachedTranslationCache = cache;
  if (immediate) {
    if (translationFlushTimer) {
      clearTimeout(translationFlushTimer);
      translationFlushTimer = null;
    }
    writeJsonSafe('translation-cache.json', cache);
    return;
  }
  if (!translationFlushTimer) {
    translationFlushTimer = setTimeout(() => {
      translationFlushTimer = null;
      if (cachedTranslationCache) {
        writeJsonSafe('translation-cache.json', cachedTranslationCache);
      }
    }, 3000);
  }
}

export interface TmdbCacheRecord {
  tmdbId: number | null;
  mediaType?: 'movie' | 'tv';
  title?: string;
  originalTitle?: string;
  originalLanguage?: string;
  overview?: string;
  poster?: string;
  backdrop?: string;
  rating?: number;
  votes?: string;
  genres?: string[];
  runtime?: number;
  country?: string;
  year?: number;
  castIds?: string[];
  querySignature?: string;
  matchedAt: number;
  status: 'matched' | 'unmatched';
}

let cachedTmdbCache: Record<string, TmdbCacheRecord> | null = null;
let tmdbFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function loadTmdbCache(): Record<string, TmdbCacheRecord> {
  if (cachedTmdbCache) return cachedTmdbCache;
  cachedTmdbCache = readJsonSafe<Record<string, TmdbCacheRecord>>('tmdb-cache.json', {});
  return cachedTmdbCache;
}

export function saveTmdbCache(cache: Record<string, TmdbCacheRecord>, immediate = false): void {
  cachedTmdbCache = cache;
  if (immediate) {
    if (tmdbFlushTimer) {
      clearTimeout(tmdbFlushTimer);
      tmdbFlushTimer = null;
    }
    writeJsonSafe('tmdb-cache.json', cache);
    return;
  }
  if (!tmdbFlushTimer) {
    tmdbFlushTimer = setTimeout(() => {
      tmdbFlushTimer = null;
      if (cachedTmdbCache) {
        writeJsonSafe('tmdb-cache.json', cachedTmdbCache);
      }
    }, 3000);
  }
}

export function loadAdminOverrides(): Record<string, AdminItemOverride> {
  return readJsonSafe<Record<string, AdminItemOverride>>('admin-overrides.json', {});
}

export function saveAdminOverrides(overrides: Record<string, AdminItemOverride>): void {
  writeJsonSafe('admin-overrides.json', overrides);
}

export function loadTelemetryStore(): MeasuredTelemetryStore {
  const defaults: MeasuredTelemetryStore = {
    playbackErrors: 0,
    downloadErrors: 0,
    totalPlays: 0,
    totalSearches: 0,
    totalShares: 0,
    totalDownloads: 0,
    totalTzAdTaps: 0,
    tzAdTotalUniqueUsersAllTime: 0,
    tzAdTapsByPlacement: {},
    tzAdTapsByAdId: {},
    tzAdUniqueUsers: {},
    tzAdDailyStats: {},
    viewCountsById: {},
    sharesById: {},
    downloadsById: {},
    playsByCategory: {},
    totalPageViews: 0,
    pageViewsByPath: {},
    recentVisitors: {},
    totalUniqueVisitorsAllTime: 0,
    appVisitors: {},
    totalAppUsersAllTime: 0,
    appSessionsTotal: 0,
    appPlaysTotal: 0,
    appDailyStats: {},
    visitorCountryMap: {},
    visitorsByCountry: {},
    searchQueries: {},
    devicesByType: {},
    browsersByName: {},
    referrersBySource: {},
    dailyStats: {},
    recentEvents: [],
  };
  const saved = readJsonSafe<Partial<MeasuredTelemetryStore>>('telemetry.json', defaults);
  const recentVisitors =
    saved.recentVisitors && typeof saved.recentVisitors === 'object'
      ? saved.recentVisitors
      : {};
  const appVisitors =
    saved.appVisitors && typeof saved.appVisitors === 'object' ? saved.appVisitors : {};
  const tzAdUniqueUsers =
    saved.tzAdUniqueUsers && typeof saved.tzAdUniqueUsers === 'object' ? saved.tzAdUniqueUsers : {};

  return {
    playbackErrors: Number(saved.playbackErrors || 0),
    downloadErrors: Number(saved.downloadErrors || 0),
    totalPlays: Number(saved.totalPlays || 0),
    totalSearches: Number(saved.totalSearches || 0),
    totalShares: Number(saved.totalShares || 0),
    totalDownloads: Number(saved.totalDownloads || 0),
    totalTzAdTaps: Number(saved.totalTzAdTaps || 0),
    tzAdTotalUniqueUsersAllTime: Math.max(
      Number(saved.tzAdTotalUniqueUsersAllTime || 0),
      Object.keys(tzAdUniqueUsers).length
    ),
    tzAdTapsByPlacement:
      saved.tzAdTapsByPlacement && typeof saved.tzAdTapsByPlacement === 'object'
        ? saved.tzAdTapsByPlacement
        : {},
    tzAdTapsByAdId:
      saved.tzAdTapsByAdId && typeof saved.tzAdTapsByAdId === 'object'
        ? saved.tzAdTapsByAdId
        : {},
    tzAdUniqueUsers,
    tzAdDailyStats:
      saved.tzAdDailyStats && typeof saved.tzAdDailyStats === 'object'
        ? saved.tzAdDailyStats
        : {},
    viewCountsById:
      saved.viewCountsById && typeof saved.viewCountsById === 'object'
        ? saved.viewCountsById
        : {},
    sharesById:
      saved.sharesById && typeof saved.sharesById === 'object' ? saved.sharesById : {},
    downloadsById:
      saved.downloadsById && typeof saved.downloadsById === 'object' ? saved.downloadsById : {},
    playsByCategory:
      saved.playsByCategory && typeof saved.playsByCategory === 'object'
        ? saved.playsByCategory
        : {},
    totalPageViews: Number(saved.totalPageViews || 0),
    pageViewsByPath:
      saved.pageViewsByPath && typeof saved.pageViewsByPath === 'object'
        ? saved.pageViewsByPath
        : {},
    recentVisitors,
    totalUniqueVisitorsAllTime: Math.max(
      Number(saved.totalUniqueVisitorsAllTime || 0),
      Object.keys(recentVisitors).length
    ),
    appVisitors,
    totalAppUsersAllTime: Math.max(
      Number(saved.totalAppUsersAllTime || 0),
      Object.keys(appVisitors).length
    ),
    appSessionsTotal: Number(saved.appSessionsTotal || 0),
    appPlaysTotal: Number(saved.appPlaysTotal || 0),
    appDailyStats:
      saved.appDailyStats && typeof saved.appDailyStats === 'object' ? saved.appDailyStats : {},
    visitorCountryMap:
      saved.visitorCountryMap && typeof saved.visitorCountryMap === 'object'
        ? saved.visitorCountryMap
        : {},
    visitorsByCountry:
      saved.visitorsByCountry && typeof saved.visitorsByCountry === 'object'
        ? saved.visitorsByCountry
        : {},
    searchQueries:
      saved.searchQueries && typeof saved.searchQueries === 'object' ? saved.searchQueries : {},
    devicesByType:
      saved.devicesByType && typeof saved.devicesByType === 'object' ? saved.devicesByType : {},
    browsersByName:
      saved.browsersByName && typeof saved.browsersByName === 'object' ? saved.browsersByName : {},
    referrersBySource:
      saved.referrersBySource && typeof saved.referrersBySource === 'object'
        ? saved.referrersBySource
        : {},
    dailyStats:
      saved.dailyStats && typeof saved.dailyStats === 'object' ? saved.dailyStats : {},
    recentEvents: Array.isArray(saved.recentEvents) ? saved.recentEvents.slice(0, 120) : [],
  };
}

export function saveTelemetryStore(store: MeasuredTelemetryStore): void {
  const visitorEntries = Object.entries(store.recentVisitors || {});
  const trimmedVisitors =
    visitorEntries.length > 25000
      ? Object.fromEntries(visitorEntries.sort((a, b) => b[1] - a[1]).slice(0, 25000))
      : store.recentVisitors || {};

  const appVisitorEntries = Object.entries(store.appVisitors || {});
  const trimmedAppVisitors =
    appVisitorEntries.length > 50000
      ? Object.fromEntries(
          appVisitorEntries
            .sort((a, b) => b[1].lastSeenAt - a[1].lastSeenAt)
            .slice(0, 50000)
        )
      : store.appVisitors || {};

  const tzAdUserEntries = Object.entries(store.tzAdUniqueUsers || {});
  const trimmedTzAdUsers =
    tzAdUserEntries.length > 50000
      ? Object.fromEntries(
          tzAdUserEntries
            .sort((a, b) => b[1].lastTapAt - a[1].lastTapAt)
            .slice(0, 50000)
        )
      : store.tzAdUniqueUsers || {};

  const keptVisitorIds = new Set([
    ...Object.keys(trimmedVisitors),
    ...Object.keys(trimmedAppVisitors),
  ]);
  const trimmedCountryMap = Object.fromEntries(
    Object.entries(store.visitorCountryMap || {})
      .filter(([vid]) => keptVisitorIds.has(vid))
      .slice(0, 50000)
  );

  const searchEntries = Object.entries(store.searchQueries || {});
  const trimmedSearches =
    searchEntries.length > 500
      ? Object.fromEntries(
          searchEntries
            .sort((a, b) => b[1].count - a[1].count || b[1].lastSearchedAt - a[1].lastSearchedAt)
            .slice(0, 500)
        )
      : store.searchQueries || {};

  const dailyEntries = Object.entries(store.dailyStats || {});
  const trimmedDaily =
    dailyEntries.length > 370
      ? Object.fromEntries(dailyEntries.sort((a, b) => a[0].localeCompare(b[0])).slice(-370))
      : store.dailyStats || {};

  const appDailyEntries = Object.entries(store.appDailyStats || {});
  const trimmedAppDaily =
    appDailyEntries.length > 370
      ? Object.fromEntries(appDailyEntries.sort((a, b) => a[0].localeCompare(b[0])).slice(-370))
      : store.appDailyStats || {};

  const tzAdDailyEntries = Object.entries(store.tzAdDailyStats || {});
  const trimmedTzAdDaily =
    tzAdDailyEntries.length > 370
      ? Object.fromEntries(tzAdDailyEntries.sort((a, b) => a[0].localeCompare(b[0])).slice(-370))
      : store.tzAdDailyStats || {};

  writeJsonSafe('telemetry.json', {
    ...store,
    recentVisitors: trimmedVisitors,
    appVisitors: trimmedAppVisitors,
    tzAdUniqueUsers: trimmedTzAdUsers,
    visitorCountryMap: trimmedCountryMap,
    searchQueries: trimmedSearches,
    dailyStats: trimmedDaily,
    appDailyStats: trimmedAppDaily,
    tzAdDailyStats: trimmedTzAdDaily,
    recentEvents: store.recentEvents.slice(0, 120),
  });
}


