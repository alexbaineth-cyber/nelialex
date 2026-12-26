import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  CAST_DIRECTORY,
  COUNTRY_OPTIONS,
  GENRE_OPTIONS,
  INITIAL_WATCH_PROGRESS,
  LIVE_CHANNELS,
  MEDIA_CATALOG,
  YEAR_OPTIONS,
  hydrateMediaList,
  resolveAudioOptionsForItem,
} from './data/catalog';
import { INTERNATIONAL_LANGUAGES, UI_COPY } from './data/translations';
import { isTanzaniaCountry } from './data/tanzaniaAds';
import { RegionProvider } from './lib/regionContext';
import { isAppOnlyItem } from './lib/appOnly';
import { AdsterraSocialBarLoader } from './components/AdsterraAds';
import { AdBlockGate } from './components/AdBlockGate';
import {
  getStoredAdminSessionToken,
  getSuperVipAuthToken,
  isSuperVipUser,
  subscribeVipSessionChange,
} from './lib/superVip';
import {
  AudioTrackOption,
  CastMember,
  CatalogFilterState,
  Episode,
  LanguageCode,
  LiveChannel,
  MediaItem,
  PageView,
  UserPreferences,
  WatchProgressEntry,
} from './types/media';
import {
  auth,
  loadUserCloudData,
  resolveGoogleRedirectResult,
  saveUserCloudData,
  signInWithGoogleOnly,
  signOutUser,
} from './lib/firebase';
import { slugifyCategory, updateDocumentSeo } from './lib/seo';
import {
  trackContentDetailsView,
  trackLiveChannelWatch,
  trackPageView,
  trackShareTelemetry,
} from './lib/analytics';
import { TmdbDiscoverySignal, getRecommendedMovies } from './lib/recommendations';
import {
  DownloadTask,
  OfflineMediaRecord,
  cancelDownloadTask,
  clearFinishedDownloadTasks,
  downloadMediaForOffline,
  enqueueBatchEpisodeDownloads,
  loadOfflineRecords,
  pauseDownloadTask,
  removeOfflineMedia,
  resumeDownloadTask,
  retryDownloadTask,
  subscribeDownloadQueue,
  triggerDeviceFileSave,
} from './lib/offlineDownloads';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { Header } from './components/Header';
import { HomeView } from './components/HomeView';
import { AudioChoiceModal } from './components/AudioChoiceModal';
import { RecommendationPopup } from './components/RecommendationPopup';
import { OfflineIndicator } from './components/PWAInstallButton';
import { OfflineContainersView } from './components/OfflineContainersView';
import { SplashScreen } from './components/SplashScreen';
import { AgeVerificationModal } from './components/AgeVerificationModal';
import { DesktopUpdateBanner } from './components/DesktopUpdateBanner';
import { CelebrationProvider, useCelebration } from './lib/celebrationContext';
import {
  CelebrationAtmosphere,
  CelebrationBanner,
  SimulationBanner,
} from './components/CelebrationAtmosphere';
import { CelebrationPopup } from './components/CelebrationPopup';
import {
  ADULT_THEME_LABEL,
  isAdultGenreLabel,
  isAdultThemeItem,
  loadAgeVerificationState,
  useAgeVerification,
} from './lib/ageVerification';
import { MobileAppLanding } from './components/MobileAppLanding';
import { isInstalledAppContext } from './lib/deepLink';

const CelebrationGuardedRecommendation: React.FC<
  React.ComponentProps<typeof RecommendationPopup>
> = (props) => {
  const { activePopup } = useCelebration();
  if (activePopup) return null;
  return <RecommendationPopup {...props} />;
};

const CatalogView = lazy(() =>
  import('./components/CatalogView').then((m) => ({ default: m.CatalogView }))
);
const SearchView = lazy(() =>
  import('./components/SearchView').then((m) => ({ default: m.SearchView }))
);
const LiveTVView = lazy(() =>
  import('./components/LiveTVView').then((m) => ({ default: m.LiveTVView }))
);
const SavedView = lazy(() =>
  import('./components/SavedView').then((m) => ({ default: m.SavedView }))
);
const MovieDetailsView = lazy(() =>
  import('./components/MovieDetailsView').then((m) => ({ default: m.MovieDetailsView }))
);
const VideoPlayerModal = lazy(() =>
  import('./components/VideoPlayerModal').then((m) => ({ default: m.VideoPlayerModal }))
);
const AdminPanelView = lazy(() =>
  import('./components/AdminPanelView').then((m) => ({ default: m.AdminPanelView }))
);
const AppDownloadModal = lazy(() =>
  import('./components/AppDownloadModal').then((m) => ({ default: m.AppDownloadModal }))
);
const ShareTitleModal = lazy(() =>
  import('./components/ShareTitleModal').then((m) => ({ default: m.ShareTitleModal }))
);
const FloatingNeliAI = lazy(() =>
  import('./components/FloatingNeliAI').then((m) => ({ default: m.FloatingNeliAI }))
);
const CastDirectoryView = lazy(() =>
  import('./components/CastDirectoryView').then((m) => ({ default: m.CastDirectoryView }))
);
const EmbedPlayerView = lazy(() =>
  import('./components/EmbedPlayerView').then((m) => ({ default: m.EmbedPlayerView }))
);

const STORAGE_KEYS = {
  saved: 'neliplay_saved_ids_v2',
  downloaded: 'neliplay_downloaded_ids_v2',
  progress: 'neliplay_watch_progress_v2',
  language: 'neliplay_language_v3',
  langManual: 'neliplay_lang_manual_v2',
  preferences: 'neliplay_preferences',
  recDismissed: 'neliplay_rec_dismissed',
};

const SUPPORTED_LANG_CODES: LanguageCode[] = [
  'en',
  'sw',
  'fr',
  'es',
  'pt',
  'ar',
  'zh',
  'hi',
  'ko',
  'de',
];

interface DetectedRegionInfo {
  countryCode: string | null;
  countryName: string | null;
  language: LanguageCode | null;
}

const TIMEZONE_REGION_MAP: Record<
  string,
  { code: string; name: string; lang: LanguageCode }
> = {
  dar_es_salaam: { code: 'TZ', name: 'Tanzania', lang: 'sw' },
  nairobi: { code: 'KE', name: 'Kenya', lang: 'sw' },
  kampala: { code: 'UG', name: 'Uganda', lang: 'sw' },
  kigali: { code: 'RW', name: 'Rwanda', lang: 'sw' },
  bujumbura: { code: 'BI', name: 'Burundi', lang: 'sw' },
  lubumbashi: { code: 'CD', name: 'DR Congo', lang: 'sw' },
  kinshasa: { code: 'CD', name: 'DR Congo', lang: 'fr' },
  kolkata: { code: 'IN', name: 'India', lang: 'hi' },
  calcutta: { code: 'IN', name: 'India', lang: 'hi' },
  riyadh: { code: 'SA', name: 'Saudi Arabia', lang: 'ar' },
  dubai: { code: 'AE', name: 'UAE', lang: 'ar' },
  cairo: { code: 'EG', name: 'Egypt', lang: 'ar' },
  baghdad: { code: 'IQ', name: 'Iraq', lang: 'ar' },
  doha: { code: 'QA', name: 'Qatar', lang: 'ar' },
  kuwait: { code: 'KW', name: 'Kuwait', lang: 'ar' },
  muscat: { code: 'OM', name: 'Oman', lang: 'ar' },
  casablanca: { code: 'MA', name: 'Morocco', lang: 'ar' },
  shanghai: { code: 'CN', name: 'China', lang: 'zh' },
  urumqi: { code: 'CN', name: 'China', lang: 'zh' },
  hong_kong: { code: 'HK', name: 'Hong Kong', lang: 'zh' },
  taipei: { code: 'TW', name: 'Taiwan', lang: 'zh' },
  singapore: { code: 'SG', name: 'Singapore', lang: 'zh' },
  seoul: { code: 'KR', name: 'South Korea', lang: 'ko' },
  sao_paulo: { code: 'BR', name: 'Brazil', lang: 'pt' },
  fortaleza: { code: 'BR', name: 'Brazil', lang: 'pt' },
  lisbon: { code: 'PT', name: 'Portugal', lang: 'pt' },
  luanda: { code: 'AO', name: 'Angola', lang: 'pt' },
  maputo: { code: 'MZ', name: 'Mozambique', lang: 'pt' },
  paris: { code: 'FR', name: 'France', lang: 'fr' },
  brussels: { code: 'BE', name: 'Belgium', lang: 'fr' },
  dakar: { code: 'SN', name: 'Senegal', lang: 'fr' },
  abidjan: { code: 'CI', name: 'Côte d’Ivoire', lang: 'fr' },
  madrid: { code: 'ES', name: 'Spain', lang: 'es' },
  mexico_city: { code: 'MX', name: 'Mexico', lang: 'es' },
  buenos_aires: { code: 'AR', name: 'Argentina', lang: 'es' },
  bogota: { code: 'CO', name: 'Colombia', lang: 'es' },
  santiago: { code: 'CL', name: 'Chile', lang: 'es' },
  lima: { code: 'PE', name: 'Peru', lang: 'es' },
  berlin: { code: 'DE', name: 'Germany', lang: 'de' },
  vienna: { code: 'AT', name: 'Austria', lang: 'de' },
  zurich: { code: 'CH', name: 'Switzerland', lang: 'de' },
  london: { code: 'GB', name: 'United Kingdom', lang: 'en' },
  lagos: { code: 'NG', name: 'Nigeria', lang: 'en' },
  johannesburg: { code: 'ZA', name: 'South Africa', lang: 'en' },
  accra: { code: 'GH', name: 'Ghana', lang: 'en' },
  new_york: { code: 'US', name: 'United States', lang: 'en' },
  los_angeles: { code: 'US', name: 'United States', lang: 'en' },
  chicago: { code: 'US', name: 'United States', lang: 'en' },
  denver: { code: 'US', name: 'United States', lang: 'en' },
  toronto: { code: 'CA', name: 'Canada', lang: 'en' },
  sydney: { code: 'AU', name: 'Australia', lang: 'en' },
};

function detectClientRegion(): DetectedRegionInfo {
  try {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
    for (const [cityKey, info] of Object.entries(TIMEZONE_REGION_MAP)) {
      if (tz.includes(cityKey)) {
        return {
          countryCode: info.code,
          countryName: info.name,
          language: info.lang,
        };
      }
    }

    const langs = [...(navigator.languages || []), navigator.language].filter(Boolean);
    for (const raw of langs) {
      const lower = raw.toLowerCase();
      if (lower.endsWith('-tz')) return { countryCode: 'TZ', countryName: 'Tanzania', language: 'sw' };
      if (lower.endsWith('-ke')) return { countryCode: 'KE', countryName: 'Kenya', language: 'sw' };
      if (lower.endsWith('-ug')) return { countryCode: 'UG', countryName: 'Uganda', language: 'sw' };
      if (lower.endsWith('-in')) return { countryCode: 'IN', countryName: 'India', language: 'hi' };
      if (lower.endsWith('-sa')) return { countryCode: 'SA', countryName: 'Saudi Arabia', language: 'ar' };
      if (lower.endsWith('-ae')) return { countryCode: 'AE', countryName: 'UAE', language: 'ar' };
      if (lower.endsWith('-eg')) return { countryCode: 'EG', countryName: 'Egypt', language: 'ar' };
      if (lower.endsWith('-cn')) return { countryCode: 'CN', countryName: 'China', language: 'zh' };
      if (lower.endsWith('-kr')) return { countryCode: 'KR', countryName: 'South Korea', language: 'ko' };
      if (lower.endsWith('-br')) return { countryCode: 'BR', countryName: 'Brazil', language: 'pt' };
      if (lower.endsWith('-pt')) return { countryCode: 'PT', countryName: 'Portugal', language: 'pt' };
      if (lower.endsWith('-fr')) return { countryCode: 'FR', countryName: 'France', language: 'fr' };
      if (lower.endsWith('-es')) return { countryCode: 'ES', countryName: 'Spain', language: 'es' };
      if (lower.endsWith('-mx')) return { countryCode: 'MX', countryName: 'Mexico', language: 'es' };
      if (lower.endsWith('-de')) return { countryCode: 'DE', countryName: 'Germany', language: 'de' };

      const base = lower.split('-')[0] as LanguageCode;
      if (SUPPORTED_LANG_CODES.includes(base) && base !== 'en') {
        return { countryCode: null, countryName: null, language: base };
      }
    }
  } catch {
    // Ignore client detection error
  }
  return { countryCode: null, countryName: null, language: null };
}

const DEFAULT_FILTERS: CatalogFilterState = {
  country: 'All',
  genre: 'All',
  year: 'All',
  audio: 'all',
};

const DEFAULT_PREFERENCES: UserPreferences = {
  defaultQuality: 'Auto',
  defaultSubtitle: 'off',
  autoplayNext: true,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function matchMediaByToken(catalog: MediaItem[], token: string): MediaItem | undefined {
  if (!token) return undefined;
  const clean = token.trim().toLowerCase();
  return catalog.find(
    (m) =>
      m.id.toLowerCase() === clean ||
      m.contentId.toLowerCase() === clean ||
      m.watchId.toLowerCase() === clean ||
      m.shareId.toLowerCase() === clean ||
      (m.sourceId
        ? m.sourceId.toLowerCase() === clean || `hn-${m.sourceId.toLowerCase()}` === clean
        : false) ||
      (m.imdbId ? m.imdbId.toLowerCase() === clean : false) ||
      (m.tmdbId
        ? `tmdb-${m.tmdbId}` === clean ||
          `tmdb-${m.kind}-${m.tmdbId}` === clean ||
          String(m.tmdbId) === clean
        : false) ||
      slugifyCategory(m.title) === clean
  );
}

function matchChannelByToken(liveChannels: LiveChannel[], token: string): LiveChannel | undefined {
  if (!token) return undefined;
  const clean = token.trim().toLowerCase();
  return liveChannels.find(
    (ch) =>
      ch.id.toLowerCase() === clean ||
      ch.contentId.toLowerCase() === clean ||
      ch.watchId.toLowerCase() === clean ||
      ch.shareId.toLowerCase() === clean
  );
}

function extractDeepLinkTokens(pathname: string, search: string, hash: string): string[] {
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    // Keep raw pathname
  }

  const segments = decodedPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const firstSeg = (segments[0] || '').toLowerCase();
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
    ].includes(firstSeg)
  ) {
    if (segments.length >= 3) {
      pathTokens.push(segments[segments.length - 1]);
    }
    pathTokens.push(segments[1]);
  }

  const params = new URLSearchParams(search);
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
  const queryTokens = queryKeys.map((key) => params.get(key) || '');

  const cleanHash = hash.replace(/^#/, '').trim();
  const hashTokens: string[] = [];
  if (cleanHash) {
    if (cleanHash.startsWith('/')) {
      const hashParts = cleanHash.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      if (hashParts.length >= 2) {
        hashTokens.push(hashParts[hashParts.length - 1], hashParts[1]);
      } else if (hashParts[0]) {
        hashTokens.push(hashParts[0]);
      }
    } else if (cleanHash.includes('=')) {
      const hashParams = new URLSearchParams(cleanHash);
      for (const key of ['watch', 'id', 's', 'v', 'movie']) {
        const val = hashParams.get(key);
        if (val) hashTokens.push(val);
      }
    } else {
      hashTokens.push(cleanHash);
    }
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...pathTokens, ...queryTokens, ...hashTokens]) {
    let val = raw.trim();
    try {
      val = decodeURIComponent(val).trim();
    } catch {
      // Keep trimmed value
    }
    const lower = val.toLowerCase();
    if (!lower || seen.has(lower)) continue;
    seen.add(lower);
    out.push(lower);
  }
  return out;
}

function resolveInitialRoute(
  catalog: MediaItem[],
  liveChannels: LiveChannel[]
): {
  page: PageView;
  item: MediaItem | null;
  liveChannel: LiveChannel | null;
  filters: CatalogFilterState;
  hasWatchToken: boolean;
  candidateTokens: string[];
} {
  let decodedPath = window.location.pathname;
  try {
    decodedPath = decodeURIComponent(window.location.pathname);
  } catch {
    // Keep raw pathname
  }
  const path = decodedPath.replace(/\/+$/, '').toLowerCase() || '/';

  // 0. Embeddable External Video Player (/embed/:watchId or /embed/live/:watchId)
  if (path === '/embed' || path.startsWith('/embed/')) {
    return {
      page: 'embed',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS },
      hasWatchToken: false,
      candidateTokens: [],
    };
  }

  // 1. Live TV Watch Page (/live/:watchId or /live/:contentId)
  if (path.startsWith('/live/')) {
    const token = path.slice('/live/'.length).split('/')[0].trim();
    const channelMatch = matchChannelByToken(liveChannels, token);
    return {
      page: 'live',
      item: null,
      liveChannel: channelMatch || null,
      filters: { ...DEFAULT_FILTERS },
      hasWatchToken: Boolean(token),
      candidateTokens: token ? [token] : [],
    };
  }

  // 2. Movie / Series Watch Page (/watch/:token, /movie/:token, ?watch=, ?id=, ?s=, ?v=, ?movie=, #hash)
  const candidateTokens = extractDeepLinkTokens(
    window.location.pathname,
    window.location.search,
    window.location.hash
  );

  for (const token of candidateTokens) {
    const match = matchMediaByToken(catalog, token);
    if (match) {
      return {
        page: 'home',
        item: match,
        liveChannel: null,
        filters: { ...DEFAULT_FILTERS },
        hasWatchToken: true,
        candidateTokens,
      };
    }
    const chMatch = matchChannelByToken(liveChannels, token);
    if (chMatch) {
      return {
        page: 'live',
        item: null,
        liveChannel: chMatch,
        filters: { ...DEFAULT_FILTERS },
        hasWatchToken: true,
        candidateTokens,
      };
    }
  }

  const hasWatchToken = candidateTokens.length > 0;

  // 3. SEO Category Routes (/country/:slug, /genre/:slug, /year/:year, /swahili-narrated)
  if (path.startsWith('/country/')) {
    const slug = path.slice('/country/'.length).trim().toLowerCase();
    const matchedCountry =
      COUNTRY_OPTIONS.find((c) => slugifyCategory(c) === slug) || 'All';
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, country: matchedCountry },
      hasWatchToken,
      candidateTokens,
    };
  }

  if (path.startsWith('/genre/')) {
    const slug = path.slice('/genre/'.length).trim().toLowerCase();
    const matchedGenre =
      slug === slugifyCategory(ADULT_THEME_LABEL)
        ? ADULT_THEME_LABEL
        : GENRE_OPTIONS.find((g) => slugifyCategory(g) === slug) || 'All';
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, genre: matchedGenre },
      hasWatchToken,
      candidateTokens,
    };
  }

  if (path.startsWith('/year/')) {
    const yr = path.slice('/year/'.length).trim();
    const matchedYear = YEAR_OPTIONS.includes(yr) ? yr : 'All';
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, year: matchedYear },
      hasWatchToken,
      candidateTokens,
    };
  }

  if (path === '/swahili-narrated') {
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, audio: 'swahili' },
      hasWatchToken,
      candidateTokens,
    };
  }

  if (path === '/123/admin') {
    return { page: 'admin', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/my-list' || path === '/saved') {
    return { page: 'saved', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/movies') {
    return { page: 'movies', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/series') {
    return { page: 'series', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/anime') {
    return { page: 'anime', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/short-dramas' || path === '/short_drama') {
    return { page: 'short_drama', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/cast' || path.startsWith('/cast/')) {
    return { page: 'cast', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken: false, candidateTokens: [] };
  }
  if (path === '/live') {
    return { page: 'live', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }
  if (path === '/search') {
    return { page: 'search', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
  }

  return { page: 'home', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS }, hasWatchToken, candidateTokens };
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [showSplash, setShowSplash] = useState(true);
  const [catalog, setCatalog] = useState<MediaItem[]>(MEDIA_CATALOG);
  const initialRoute = useMemo(
    () => resolveInitialRoute(MEDIA_CATALOG, LIVE_CHANNELS),
    []
  );
  const [resolvingDeepLink, setResolvingDeepLink] = useState(
    () => initialRoute.hasWatchToken && !initialRoute.item && !initialRoute.liveChannel
  );
  const userNavigatedRef = useRef(false);
  const deepLinkResolvedRef = useRef(Boolean(initialRoute.item || initialRoute.liveChannel));

  const [activePage, setActivePage] = useState<PageView>(initialRoute.page);
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilterState>(initialRoute.filters);
  const [activeWatchChannel, setActiveWatchChannel] = useState<LiveChannel | null>(
    initialRoute.liveChannel
  );
  const [managedLiveChannels, setManagedLiveChannels] = useState<LiveChannel[]>([]);
  const allLiveChannels = useMemo(() => {
    if (managedLiveChannels.length === 0) return LIVE_CHANNELS;
    const seen = new Set(managedLiveChannels.map((c) => c.id));
    return [...managedLiveChannels, ...LIVE_CHANNELS.filter((c) => !seen.has(c.id))];
  }, [managedLiveChannels]);
  const [user, setUser] = useState<User | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [language, setLanguage] = useState<LanguageCode>(() => {
    try {
      window.localStorage.removeItem('neliplay_language_v2');
      window.localStorage.removeItem('neliplay_lang_manual_v1');
      if (window.localStorage.getItem(STORAGE_KEYS.langManual) === '1') {
        const saved = readJson<LanguageCode>(STORAGE_KEYS.language, 'en');
        return UI_COPY[saved] ? saved : 'en';
      }
    } catch {
      // Ignore storage error
    }
    return 'en';
  });
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    readJson<string[]>(STORAGE_KEYS.saved, [])
  );
  const [downloadedIds, setDownloadedIds] = useState<string[]>(() =>
    readJson<string[]>(STORAGE_KEYS.downloaded, [])
  );
  const [offlineRecords, setOfflineRecords] = useState<OfflineMediaRecord[]>(() =>
    loadOfflineRecords()
  );
  const [downloadTasks, setDownloadTasks] = useState<DownloadTask[]>([]);
  const [downloadProgressMap, setDownloadProgressMap] = useState<Record<string, number>>({});
  const [watchProgress, setWatchProgress] = useState<WatchProgressEntry[]>(() =>
    readJson<WatchProgressEntry[]>(STORAGE_KEYS.progress, INITIAL_WATCH_PROGRESS)
  );
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    readJson<UserPreferences>(STORAGE_KEYS.preferences, DEFAULT_PREFERENCES)
  );

  const [detailsItem, setDetailsItem] = useState<MediaItem | null>(initialRoute.item);
  const [pendingAudioChoice, setPendingAudioChoice] = useState<{
    item: MediaItem;
    episodeId?: string;
    initialTimeSec: number;
    options: AudioTrackOption[];
  } | null>(null);
  const [playerState, setPlayerState] = useState<{
    item: MediaItem;
    episodeId?: string;
    initialTimeSec: number;
    selectedAudioTrack: AudioTrackOption;
    availableAudioTracks: AudioTrackOption[];
  } | null>(null);
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const [detectedRegion, setDetectedRegion] = useState<DetectedRegionInfo>(() => detectClientRegion());
  const [regionResolved, setRegionResolved] = useState<boolean>(false);
  const [tmdbSignal, setTmdbSignal] = useState<TmdbDiscoverySignal | undefined>(undefined);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showRecommendation, setShowRecommendation] = useState(false);
  const [showAppDownload, setShowAppDownload] = useState(false);
  const [appOnlyModalItem, setAppOnlyModalItem] = useState<MediaItem | null>(null);
  const [shareModalState, setShareModalState] = useState<{
    item: MediaItem;
    initialTab?: 'share' | 'embed';
  } | null>(null);
  const [castTargetActor, setCastTargetActor] = useState<{
    name?: string;
    id?: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const personName = params.get('person') || undefined;
    const personId = params.get('personId') || undefined;
    if (!personName && !personId) return null;
    return { name: personName, id: personId };
  });
  const [allowMobileWeb, setAllowMobileWeb] = useState(false);
  const [isInstalledApp, setIsInstalledApp] = useState(() => isInstalledAppContext());
  const { verified: isAgeVerified } = useAgeVerification();
  const [ageGatePrompt, setAgeGatePrompt] = useState<{
    titleContext?: string;
    onVerified: () => void;
    onCancel?: () => void;
  } | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );

  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mql.matches);
    mql.addEventListener('change', onChange);

    const standaloneMql = window.matchMedia('(display-mode: standalone)');
    const syncAppContext = () => setIsInstalledApp(isInstalledAppContext());
    syncAppContext();
    standaloneMql.addEventListener('change', syncAppContext);
    window.addEventListener('appinstalled', syncAppContext);

    return () => {
      mql.removeEventListener('change', onChange);
      standaloneMql.removeEventListener('change', syncAppContext);
      window.removeEventListener('appinstalled', syncAppContext);
    };
  }, []);

  useEffect(() => {
    return subscribeDownloadQueue((tasks, records) => {
      setDownloadTasks(tasks);
      setOfflineRecords(records);
      setDownloadedIds(Array.from(new Set(records.map((r) => r.item.id))));
    });
  }, []);

  const refreshLiveCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/catalog');
      if (!res.ok) return;
      const payload = (await res.json()) as {
        streamDomains?: Record<string, string>;
        cast?: Record<string, CastMember>;
        media?: unknown[];
      };
      if (Array.isArray(payload.media) && payload.media.length > 0) {
        const nextCatalog = hydrateMediaList(
          payload.media as Parameters<typeof hydrateMediaList>[0],
          payload.cast || CAST_DIRECTORY,
          payload.streamDomains
        );
        setCatalog(nextCatalog);
        setDetailsItem((prev) => {
          if (!prev) return prev;
          const nextMatch = nextCatalog.find((m) => m.id === prev.id);
          if (!nextMatch) return prev;
          return (prev.episodes?.length || 0) > (nextMatch.episodes?.length || 0)
            ? { ...nextMatch, episodes: prev.episodes }
            : nextMatch;
        });

        // Re-resolve /watch/:id, /movie/:id & shared app links cleanly, falling back to /api/catalog/item/:token for full Hongniu catalogue
        if (!userNavigatedRef.current && !deepLinkResolvedRef.current) {
          const rerouted = resolveInitialRoute(nextCatalog, LIVE_CHANNELS);
          if (rerouted.item) {
            deepLinkResolvedRef.current = true;
            setDetailsItem(rerouted.item);
            setActivePage(rerouted.page);
          } else if (rerouted.liveChannel) {
            deepLinkResolvedRef.current = true;
            setActiveWatchChannel(rerouted.liveChannel);
            setActivePage('live');
          } else if (rerouted.hasWatchToken && rerouted.candidateTokens.length > 0) {
            for (const fallbackToken of rerouted.candidateTokens) {
              try {
                const singleRes = await fetch(`/api/catalog/item/${encodeURIComponent(fallbackToken)}`);
                if (!singleRes.ok) continue;
                const singleData = (await singleRes.json()) as { item?: Parameters<typeof hydrateMediaList>[0][0] };
                if (singleData.item) {
                  const [hydratedSingle] = hydrateMediaList(
                    [singleData.item],
                    payload.cast || CAST_DIRECTORY,
                    payload.streamDomains
                  );
                  if (hydratedSingle) {
                    deepLinkResolvedRef.current = true;
                    setDetailsItem(hydratedSingle);
                    setActivePage('home');
                    break;
                  }
                }
              } catch {
                // Try next token candidate
              }
            }
          }
        }
      }
    } catch {
      // Keep bundled catalog resilient if offline
    } finally {
      setResolvingDeepLink(false);
    }
  }, []);

  useEffect(() => {
    refreshLiveCatalog();
    const refreshTimer = window.setInterval(() => {
      if (navigator.onLine) {
        refreshLiveCatalog();
      }
    }, 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [refreshLiveCatalog]);

  // Fetch live TMDB latest / now-playing movies signal to keep slider & recommended fresh
  useEffect(() => {
    let cancelled = false;
    fetch('/api/tmdb/discover')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            configured?: boolean;
            latestTmdbIds?: number[];
            latestMovieTitles?: string[];
            items?: {
              tmdbId?: number;
              title?: string;
              image?: string;
              backdropImage?: string;
              rating?: number;
              year?: number;
              isNew?: boolean;
            }[];
          } | null
        ) => {
          if (cancelled || !data || !data.configured) return;
          const overrides: NonNullable<TmdbDiscoverySignal['mediaOverridesByTmdbId']> = {};
          for (const entry of data.items || []) {
            if (typeof entry.tmdbId === 'number' && entry.tmdbId > 0) {
              overrides[entry.tmdbId] = {
                image: entry.image,
                backdropImage: entry.backdropImage,
                rating: entry.rating,
                year: entry.year,
                isNew: entry.isNew,
              };
            }
          }
          setTmdbSignal({
            latestTmdbIds: Array.isArray(data.latestTmdbIds) ? data.latestTmdbIds : [],
            latestTitles: Array.isArray(data.latestMovieTitles) ? data.latestMovieTitles : [],
            mediaOverridesByTmdbId: overrides,
          });
        }
      )
      .catch(() => {
        // Silent fallback to local TMDB metadata when offline or unconfigured
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const enrichedCatalog = useMemo(() => {
    const overrides = tmdbSignal?.mediaOverridesByTmdbId;
    if (!overrides) return catalog;
    return catalog.map((item) => {
      if (!item.tmdbId) return item;
      const meta = overrides[item.tmdbId];
      if (!meta) return item;
      return {
        ...item,
        image: item.image || meta.image,
        backdropImage: meta.backdropImage || item.backdropImage || meta.image,
        isNew: item.isNew || meta.isNew,
      };
    });
  }, [catalog, tmdbSignal]);

  const recommendedItem = useMemo(() => {
    const recs = getRecommendedMovies(enrichedCatalog, watchProgress, savedIds, 6, tmdbSignal);
    return (
      recs.find((m) => !isAdultThemeItem(m)) ||
      enrichedCatalog.find((m) => !isAdultThemeItem(m)) ||
      recs[0] ||
      enrichedCatalog[0]
    );
  }, [enrichedCatalog, savedIds, tmdbSignal, watchProgress]);

  // Sync HTML lang & RTL direction
  useEffect(() => {
    document.documentElement.lang = language;
    const meta = INTERNATIONAL_LANGUAGES.find((l) => l.code === language);
    document.documentElement.dir = meta?.dir === 'rtl' ? 'rtl' : 'ltr';
  }, [language]);

  // Region hint detection only (main app language always stays English unless changed manually)
  useEffect(() => {
    const clientRegion = detectClientRegion();
    let cancelled = false;
    fetch('/api/geo-language')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            language?: LanguageCode;
            country?: string | null;
            countryCode?: string | null;
          } | null
        ) => {
          if (cancelled || !data) return;

          const resolvedCountryCode = data.countryCode || clientRegion.countryCode;
          const resolvedCountryName = data.country || clientRegion.countryName;
          const resolvedLang =
            data.countryCode && data.language && SUPPORTED_LANG_CODES.includes(data.language)
              ? data.language
              : clientRegion.language ||
                (data.language && SUPPORTED_LANG_CODES.includes(data.language) ? data.language : null);

          setDetectedRegion({
            countryCode: resolvedCountryCode,
            countryName: resolvedCountryName,
            language: resolvedLang,
          });
          setRegionResolved(true);
        }
      )
      .catch(() => {
        // Keep client region hint fallback
      })
      .finally(() => {
        if (!cancelled) {
          setRegionResolved(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Timed recommendation popup on homepage (desktop only)
  useEffect(() => {
    if (isMobileViewport) return;
    try {
      if (window.sessionStorage.getItem(STORAGE_KEYS.recDismissed) === '1') return;
    } catch {
      // Ignore storage access errors
    }
    const timer = window.setTimeout(() => {
      if (!detailsItem && !playerState && !pendingAudioChoice && activePage === 'home') {
        setShowRecommendation(true);
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [activePage, detailsItem, isMobileViewport, pendingAudioChoice, playerState]);

  // Global Content & Data Protection (allows highlight-to-copy strictly on .select-text titles & descriptions)
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const getClosestElement = (node: Node | null): HTMLElement | null => {
      if (!node) return null;
      return node instanceof HTMLElement ? node : node.parentElement;
    };

    const isSelectableText = (target: EventTarget | null) => {
      const targetEl = target instanceof Node ? getClosestElement(target) : null;
      const sel = window.getSelection?.();
      if (sel && !sel.isCollapsed) {
        const anchorEl = getClosestElement(sel.anchorNode);
        const focusEl = getClosestElement(sel.focusNode);
        if (anchorEl?.closest('.select-text') && focusEl?.closest('.select-text')) {
          return true;
        }
      }
      return Boolean(targetEl?.closest('.select-text'));
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!isEditable(e.target) && !isSelectableText(e.target)) {
        e.preventDefault();
      }
    };
    const handleCopy = (e: ClipboardEvent) => {
      if (!isEditable(e.target) && !isSelectableText(e.target)) {
        e.preventDefault();
      }
    };
    const handleCut = (e: ClipboardEvent) => {
      if (!isEditable(e.target)) e.preventDefault();
    };
    const handleDragStart = (e: DragEvent) => e.preventDefault();
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (key === 'f12') {
        e.preventDefault();
        return;
      }
      if (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
        e.preventDefault();
        return;
      }
      if (mod && (key === 'u' || key === 's')) {
        e.preventDefault();
        return;
      }
      if (mod && key === 'c' && !isEditable(e.target) && !isSelectableText(e.target)) {
        e.preventDefault();
        return;
      }
      if (mod && key === 'a' && !isEditable(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
      document.removeEventListener('dragstart', handleDragStart);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Sync dynamic document SEO title, OpenGraph image, canonical URL & JSON-LD
  useEffect(() => {
    updateDocumentSeo({
      activePage,
      detailsItem,
      activeLiveChannel: activeWatchChannel,
      filters: catalogFilters,
    });
    if (activePage === 'embed') return;
    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
    trackPageView(currentPath, typeof document !== 'undefined' ? document.title : 'NeliPlay');
  }, [activePage, activeWatchChannel, catalogFilters, detailsItem]);

  // Fetch active managed live channels from /api/channels (non-demo channels appear in Live TV)
  useEffect(() => {
    let active = true;
    const loadManaged = async () => {
      try {
        const res = await fetch('/api/channels');
        if (!res.ok) return;
        const data = (await res.json()) as {
          channels?: Array<{
            id: string;
            code: string;
            name: string;
            category: string;
            country: string;
            description: string;
            currentShow: string;
            nextShow: string;
            logoUrl: string;
            streamUrl: string;
            streamType?: 'auto' | 'hls' | 'dash' | 'mp4';
            isDemo?: boolean;
          }>;
        };
        if (!active || !Array.isArray(data.channels)) return;
        const mapped: LiveChannel[] = data.channels
          .filter((ch) => !ch.isDemo)
          .map((ch) => {
            const tag: LiveChannel['streamTag'] =
              ch.category === 'news' ||
              ch.category === 'music' ||
              ch.category === 'cinema' ||
              ch.category === 'kids'
                ? ch.category
                : 'general';
            const categoryLabel =
              ch.category.charAt(0).toUpperCase() + ch.category.slice(1);
            return {
              id: `managed-${ch.id}`,
              contentId: ch.code,
              watchId: ch.code.toLowerCase(),
              shareId: ch.code.toLowerCase(),
              name: ch.name,
              country: ch.country,
              categorySw: categoryLabel,
              categoryEn: categoryLabel,
              currentShowSw: ch.currentShow || 'Live Broadcast',
              currentShowEn: ch.currentShow || 'Live Broadcast',
              nextShowSw: ch.nextShow || ch.name,
              nextShowEn: ch.nextShow || ch.name,
              descriptionSw: ch.description || `${ch.name} live stream`,
              descriptionEn: ch.description || `${ch.name} live stream`,
              viewers: 'LIVE',
              previewImage: ch.logoUrl || '/assets/neliplay-logo.png',
              streamUrl: ch.streamUrl,
              streamType: ch.streamType || 'auto',
              shortCode: ch.code,
              streamTag: tag,
            };
          });
        setManagedLiveChannels(mapped);
      } catch {
        // Keep existing LIVE_CHANNELS if network is unavailable
      }
    };
    void loadManaged();
    return () => {
      active = false;
    };
  }, []);

  // Support browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const next = resolveInitialRoute(catalog, LIVE_CHANNELS);
      setActivePage(next.page);
      setDetailsItem(next.item);
      setActiveWatchChannel(next.liveChannel);
      setCatalogFilters(next.filters);
      const params = new URLSearchParams(window.location.search);
      const pName = params.get('person') || undefined;
      const pId = params.get('personId') || undefined;
      setCastTargetActor(pName || pId ? { name: pName, id: pId } : null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [catalog]);

  // Support Chromium PWA Launch Handler (links tapped in WhatsApp open inside running PWA window)
  useEffect(() => {
    const win = window as unknown as {
      launchQueue?: {
        setConsumer: (cb: (params: { targetURL?: string }) => void) => void;
      };
    };
    if (!win.launchQueue?.setConsumer) return;

    win.launchQueue.setConsumer((launchParams) => {
      if (!launchParams?.targetURL) return;
      try {
        const parsed = new URL(launchParams.targetURL, window.location.origin);
        if (parsed.origin !== window.location.origin) return;
        const targetPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        window.history.replaceState({}, '', targetPath);
        setIsInstalledApp(true);

        const next = resolveInitialRoute(catalog, LIVE_CHANNELS);
        setActivePage(next.page);
        setDetailsItem(next.item);
        setActiveWatchChannel(next.liveChannel);
        setCatalogFilters(next.filters);

        if (!next.item && !next.liveChannel && next.hasWatchToken && next.candidateTokens.length > 0) {
          setResolvingDeepLink(true);
          void (async () => {
            try {
              for (const tok of next.candidateTokens) {
                const res = await fetch(`/api/catalog/item/${encodeURIComponent(tok)}`);
                if (!res.ok) continue;
                const data = (await res.json()) as {
                  item?: Parameters<typeof hydrateMediaList>[0][0];
                };
                if (data.item) {
                  const [hydrated] = hydrateMediaList([data.item], CAST_DIRECTORY);
                  if (hydrated) {
                    setDetailsItem(hydrated);
                    setActivePage('home');
                    break;
                  }
                }
              }
            } finally {
              setResolvingDeepLink(false);
            }
          })();
        }
      } catch {
        // Ignore invalid targetURL
      }
    });
  }, [catalog]);

  // Firebase Auth listener + redirect sign-in completion
  useEffect(() => {
    resolveGoogleRedirectResult().then((redirectUser) => {
      if (redirectUser) {
        setToastMessage(`Welcome ${redirectUser.displayName || ''}`);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      setAuthResolved(true);
    }, 2500);

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthResolved(true);
      window.clearTimeout(fallbackTimer);
      if (nextUser) {
        const cloud = await loadUserCloudData(nextUser.uid).catch(() => null);
        if (cloud) {
          if (Array.isArray(cloud.savedIds)) setSavedIds(cloud.savedIds);
          if (Array.isArray(cloud.downloadedIds)) setDownloadedIds(cloud.downloadedIds);
          if (Array.isArray(cloud.watchProgress)) setWatchProgress(cloud.watchProgress);
          if (cloud.preferences) setPreferences(cloud.preferences);
        }
      }
    });
    return () => {
      window.clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.language, JSON.stringify(language));
    } catch {
      // Ignore
    }
  }, [language]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify(savedIds));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { savedIds }).catch(() => {});
  }, [savedIds, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.downloaded, JSON.stringify(downloadedIds));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { downloadedIds }).catch(() => {});
  }, [downloadedIds, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(watchProgress));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { watchProgress }).catch(() => {});
  }, [watchProgress, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.preferences, JSON.stringify(preferences));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { preferences }).catch(() => {});
  }, [preferences, user]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const handleGoogleSignIn = useCallback(async () => {
    try {
      const signedInUser = await signInWithGoogleOnly();
      setToastMessage(`Welcome ${signedInUser.displayName || ''}`);
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/redirect-initiated' || code === 'auth/cancelled-popup-request' || code === 'auth/popup-closed-by-user') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setToastMessage(
          `Add "${window.location.hostname}" to Firebase Auth Authorized Domains`
        );
      } else if (code === 'auth/popup-blocked') {
        setToastMessage('Sign-In popup was blocked by the browser. Please allow popups and try again.');
      } else if (code === 'auth/network-request-failed') {
        setToastMessage('Network error during Google Sign-In. Check your connection and retry.');
      } else {
        setToastMessage('Google Sign-In failed. Please retry or check browser popup settings.');
      }
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutUser();
    setActivePage('home');
    setToastMessage('Signed out');
  }, []);

  const pushPath = (urlPath: string) => {
    try {
      window.history.pushState({}, '', urlPath);
    } catch {
      // Ignore pushState restrictions
    }
  };

  const handleNavigate = useCallback((page: PageView) => {
    userNavigatedRef.current = true;
    setDetailsItem(null);
    setActiveWatchChannel(null);
    setCastTargetActor(null);
    setActivePage(page);
    if (page === 'movies' || page === 'series' || page === 'anime' || page === 'short_drama') {
      setCatalogFilters({ ...DEFAULT_FILTERS });
    }
    const pathMap: Record<PageView, string> = {
      home: '/',
      movies: '/movies',
      series: '/series',
      anime: '/anime',
      short_drama: '/short-dramas',
      cast: '/cast',
      live: '/live',
      search: '/search',
      saved: '/my-list',
      embed: '/embed',
      admin: '/123/admin',
    };
    pushPath(pathMap[page]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectLanguage = useCallback((nextLang: LanguageCode) => {
    setLanguage(nextLang);
    try {
      window.localStorage.setItem(STORAGE_KEYS.langManual, '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  const handleUseDetectedLanguage = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_KEYS.langManual);
    } catch {
      // Ignore
    }
    if (detectedRegion.language) {
      setLanguage(detectedRegion.language);
      setToastMessage(
        detectedRegion.countryName
          ? `Language set for ${detectedRegion.countryName}`
          : 'Auto language applied'
      );
    }
  }, [detectedRegion]);

  const handleSelectCountry = useCallback((country: string) => {
    setDetailsItem(null);
    setActiveWatchChannel(null);
    setActivePage('movies');
    setCatalogFilters({ ...DEFAULT_FILTERS, country });
    pushPath(country === 'All' ? '/movies' : `/country/${slugifyCategory(country)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const runWithAgeCheck = useCallback(
    (needsGate: boolean, titleContext: string | undefined, onAllow: () => void) => {
      if (!needsGate || loadAgeVerificationState().verified) {
        onAllow();
        return;
      }
      setAgeGatePrompt({
        titleContext,
        onVerified: onAllow,
      });
    },
    []
  );

  const handleSelectGenre = useCallback(
    (genre: string) => {
      runWithAgeCheck(isAdultGenreLabel(genre), undefined, () => {
        setDetailsItem(null);
        setActiveWatchChannel(null);
        setActivePage('movies');
        setCatalogFilters({ ...DEFAULT_FILTERS, genre });
        pushPath(genre === 'All' ? '/movies' : `/genre/${slugifyCategory(genre)}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    },
    [runWithAgeCheck]
  );

  const handleChangeCatalogFilters = useCallback(
    (next: CatalogFilterState) => {
      const applyFilters = () => {
        setCatalogFilters(next);
        if (next.country !== 'All') {
          pushPath(`/country/${slugifyCategory(next.country)}`);
        } else if (next.genre !== 'All') {
          pushPath(`/genre/${slugifyCategory(next.genre)}`);
        } else if (next.year !== 'All') {
          pushPath(`/year/${next.year}`);
        } else if (next.audio === 'swahili') {
          pushPath('/swahili-narrated');
        } else {
          pushPath(
            activePage === 'series'
              ? '/series'
              : activePage === 'anime'
              ? '/anime'
              : activePage === 'short_drama'
              ? '/short-dramas'
              : '/movies'
          );
        }
      };

      runWithAgeCheck(isAdultGenreLabel(next.genre), undefined, applyFilters);
    },
    [activePage, runWithAgeCheck]
  );

  const handleOpenDetails = useCallback(
    (item: MediaItem) => {
      runWithAgeCheck(isAdultThemeItem(item), item.title, () => {
        userNavigatedRef.current = true;
        setActiveWatchChannel(null);
        setDetailsItem(item);
        pushPath(`/watch/${item.watchId}`);
        trackContentDetailsView(item);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    },
    [runWithAgeCheck]
  );

  const handleCloseDetails = useCallback(() => {
    userNavigatedRef.current = true;
    setDetailsItem(null);
    const pathMap: Record<PageView, string> = {
      home: '/',
      movies: '/movies',
      series: '/series',
      anime: '/anime',
      short_drama: '/short-dramas',
      cast: '/cast',
      live: '/live',
      search: '/search',
      saved: '/my-list',
      embed: '/embed',
      admin: '/123/admin',
    };
    pushPath(pathMap[activePage]);
  }, [activePage]);

  const handleToggleSave = useCallback((mediaId: string) => {
    setSavedIds((prev) => {
      const removing = prev.includes(mediaId);
      setToastMessage(removing ? 'Removed from My List' : 'Added to My List');
      return removing ? prev.filter((id) => id !== mediaId) : [...prev, mediaId];
    });
  }, []);

  const handleToggleDownload = useCallback(
    async (itemOrId: MediaItem | string, episodeId?: string) => {
      const targetItem =
        typeof itemOrId === 'string'
          ? catalog.find((m) => m.id === itemOrId) ||
            offlineRecords.find((r) => r.item.id === itemOrId)?.item
          : itemOrId;
      const mediaId = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
      const isAlreadyDownloaded = episodeId
        ? offlineRecords.some((r) => r.item.id === mediaId && r.episodeId === episodeId)
        : downloadedIds.includes(mediaId);

      if (isAlreadyDownloaded || (typeof itemOrId === 'string' && episodeId)) {
        await removeOfflineMedia(mediaId, episodeId);
        const nextRecords = loadOfflineRecords();
        setOfflineRecords(nextRecords);
        setDownloadedIds(Array.from(new Set(nextRecords.map((r) => r.item.id))));
        setToastMessage('Removed from Offline Downloads');
        return;
      }

      if (!targetItem) return;
      if (typeof downloadProgressMap[mediaId] === 'number') return;

      setDownloadProgressMap((prev) => ({ ...prev, [mediaId]: 2 }));
      setToastMessage(`Downloading "${targetItem.title}" for offline playback...`);

      try {
        const options = resolveAudioOptionsForItem(targetItem, catalog);
        const { record } = await downloadMediaForOffline(targetItem, options, (pct) => {
          setDownloadProgressMap((prev) => ({ ...prev, [mediaId]: pct }));
        });
        setDownloadedIds((prev) => (prev.includes(mediaId) ? prev : [...prev, mediaId]));
        setOfflineRecords(loadOfflineRecords());
        setToastMessage(
          record.hasPlayableVideo
            ? `"${targetItem.title}" saved locally for offline playback`
            : `"${targetItem.title}" saved in Offline list`
        );
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Download interrupted — check connection and retry';
        setToastMessage(errMsg);
      } finally {
        setDownloadProgressMap((prev) => {
          const next = { ...prev };
          delete next[mediaId];
          return next;
        });
      }
    },
    [catalog, downloadProgressMap, downloadedIds, offlineRecords]
  );

  const handleDownloadSelectedEpisodes = useCallback(
    (item: MediaItem, episodes: Episode[]) => {
      const options = resolveAudioOptionsForItem(item, catalog);
      const { queuedCount, skippedDuplicates } = enqueueBatchEpisodeDownloads(
        item,
        episodes,
        options[0]?.streamUrl || item.streamUrl
      );
      if (queuedCount > 0) {
        setToastMessage(
          `Queued ${queuedCount} episode${queuedCount > 1 ? 's' : ''} of "${item.title}" for offline download`
        );
      } else if (skippedDuplicates > 0) {
        setToastMessage(`Selected episodes are already saved or in download queue`);
      } else {
        setToastMessage('No episodes selected to download');
      }
    },
    [catalog]
  );

  const handleSaveFileToDevice = useCallback(
    async (item: MediaItem, episodeId?: string) => {
      const options = resolveAudioOptionsForItem(item, catalog);
      const epStream = episodeId
        ? item.episodes?.find((e) => e.id === episodeId)?.streamUrl
        : undefined;
      const ok = await triggerDeviceFileSave(
        item,
        epStream || options[0]?.streamUrl || item.streamUrl,
        episodeId
      );
      setToastMessage(
        ok
          ? `Saving "${item.title}" to your device Downloads...`
          : 'This stream format only supports in-app offline playback'
      );
    },
    [catalog]
  );

  const handleShare = useCallback((item: MediaItem, initialTab: 'share' | 'embed' = 'share') => {
    setShareModalState({ item, initialTab });
  }, []);

  const handleOpenCastDirectory = useCallback((actorName?: string, actorId?: string) => {
    userNavigatedRef.current = true;
    setDetailsItem(null);
    setActiveWatchChannel(null);
    setActivePage('cast');
    if (actorName || actorId) {
      setCastTargetActor({ name: actorName, id: actorId });
      const params = new URLSearchParams();
      if (actorName) params.set('person', actorName);
      if (actorId) params.set('personId', actorId);
      pushPath(`/cast?${params.toString()}`);
    } else {
      setCastTargetActor(null);
      pushPath('/cast');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleShareLiveChannel = useCallback(async (channel: LiveChannel) => {
    const shareUrl = `${window.location.origin}/live/${channel.watchId}?s=${channel.shareId}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {
      // Ignore
    }
    trackShareTelemetry(channel.id, 'copy', channel.name);
    setToastMessage(`Live link for "${channel.name}" (${channel.contentId}) copied`);
  }, []);

  // Gate direct deep links to 18+ items or /genre/adult-theme-18 until user verifies age
  useEffect(() => {
    if (isAgeVerified || ageGatePrompt) return;
    if (detailsItem && isAdultThemeItem(detailsItem)) {
      setAgeGatePrompt({
        titleContext: detailsItem.title,
        onVerified: () => {},
        onCancel: () => {
          setDetailsItem(null);
          pushPath('/');
        },
      });
    } else if (isAdultGenreLabel(catalogFilters.genre)) {
      setAgeGatePrompt({
        onVerified: () => {},
        onCancel: () => {
          setCatalogFilters((prev) => ({ ...prev, genre: 'All' }));
          pushPath('/movies');
        },
      });
    }
  }, [ageGatePrompt, catalogFilters.genre, detailsItem, isAgeVerified]);

  // Inform Electron desktop shell about active playback so auto-updater and background cache refresh never interrupt watching
  useEffect(() => {
    window.neliplayDesktop?.setPlaybackActive?.(Boolean(playerState));
  }, [playerState]);

  // Super VIP session sync (alexbaineth@gmail.com / admin email / verified admin session token)
  const [adminVipTick, setAdminVipTick] = useState(0);
  useEffect(() => {
    return subscribeVipSessionChange(() => setAdminVipTick((t) => t + 1));
  }, []);
  const isSuperVip = useMemo(
    () => isSuperVipUser(user?.email, Boolean(getStoredAdminSessionToken())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.email, adminVipTick]
  );

  // Dual-audio check + lazy full-episode hydration (saves multi-MB catalog payloads for large user traffic)
  const handleOpenPlay = useCallback(
    async (item: MediaItem, episodeId?: string) => {
      if (!isSuperVip && isAppOnlyItem(item)) {
        setAppOnlyModalItem(item);
        return;
      }
      const startPlayback = async () => {
        let playableItem = item;
        const needsSuperVipUnlock =
          isSuperVip && (isAppOnlyItem(item) || !item.streamUrl);
        if (
          needsSuperVipUnlock ||
          (item.totalEpisodes || 0) > (item.episodes?.length || 0)
        ) {
          try {
            const token = item.watchId || item.id;
            const headers: Record<string, string> = {};
            if (isSuperVip) {
              const vipToken = await getSuperVipAuthToken(user);
              if (vipToken) headers.Authorization = `Bearer ${vipToken}`;
            }
            const res = await fetch(`/api/catalog/item/${encodeURIComponent(token)}`, {
              headers,
              cache: isSuperVip ? 'no-store' : 'default',
            });
            if (res.ok) {
              const payload = (await res.json()) as {
                item?: Parameters<typeof hydrateMediaList>[0][0];
              };
              if (payload.item) {
                const [hydrated] = hydrateMediaList([payload.item], CAST_DIRECTORY);
                if (hydrated) playableItem = hydrated;
              }
            }
          } catch {
            // Fall back to existing preview episode list if offline/error
          }
        }
        if (!isSuperVip && isAppOnlyItem(playableItem)) {
          setAppOnlyModalItem(playableItem);
          return;
        }

        const existing = watchProgress.find(
          (entry) =>
            entry.mediaId === playableItem.id &&
            (episodeId ? entry.episodeId === episodeId : true)
        );
        const resolvedEpId =
          episodeId || existing?.episodeId || playableItem.episodes?.[0]?.id;
        const initialTimeSec = existing ? existing.currentTimeSec : 0;

        const options = resolveAudioOptionsForItem(playableItem, catalog);
        if (options.length >= 2) {
          setPendingAudioChoice({
            item: playableItem,
            episodeId: resolvedEpId,
            initialTimeSec,
            options,
          });
        } else {
          setIsPlayerMinimized(false);
          setPlayerState({
            item: playableItem,
            episodeId: resolvedEpId,
            initialTimeSec,
            selectedAudioTrack: options[0],
            availableAudioTracks: options,
          });
        }
      };

      runWithAgeCheck(isAdultThemeItem(item), item.title, () => {
        void startPlayback();
      });
    },
    [catalog, isSuperVip, runWithAgeCheck, user, watchProgress]
  );

  const handleSaveProgress = useCallback(
    (mediaId: string, currentTimeSec: number, durationSec: number, episodeId?: string) => {
      setWatchProgress((prev) => {
        const filtered = prev.filter((entry) => entry.mediaId !== mediaId);
        return [
          {
            mediaId,
            episodeId,
            currentTimeSec,
            durationSec,
            updatedAt: Date.now(),
          },
          ...filtered,
        ];
      });
    },
    []
  );

  const handleSelectChannel = useCallback((channelOrId: LiveChannel | string) => {
    const target =
      typeof channelOrId === 'string'
        ? allLiveChannels.find((c) => c.id === channelOrId || c.watchId === channelOrId) ||
          allLiveChannels[0]
        : channelOrId;
    setDetailsItem(null);
    setActiveWatchChannel(target);
    setActivePage('live');
    pushPath(`/live/${target.watchId}`);
    trackLiveChannelWatch(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [allLiveChannels]);

  const handleBackToLiveGrid = useCallback(() => {
    setActiveWatchChannel(null);
    setActivePage('live');
    pushPath('/live');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleDismissRecommendation = useCallback(() => {
    setShowRecommendation(false);
    try {
      window.sessionStorage.setItem(STORAGE_KEYS.recDismissed, '1');
    } catch {
      // Ignore
    }
  }, []);

  const handleSelectAiRecommendation = useCallback(
    async (card: { id: string; watchId?: string; contentId?: string }) => {
      const localMatch = enrichedCatalog.find(
        (m) =>
          m.id === card.id ||
          (card.watchId && m.watchId === card.watchId) ||
          (card.contentId && m.contentId === card.contentId)
      );
      if (localMatch) {
        handleOpenDetails(localMatch);
        return;
      }
      const token = card.watchId || card.id;
      try {
        const res = await fetch(`/api/catalog/item/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const payload = (await res.json()) as {
          item?: Parameters<typeof hydrateMediaList>[0][0];
        };
        if (payload.item) {
          const [hydrated] = hydrateMediaList([payload.item], CAST_DIRECTORY);
          if (hydrated) {
            handleOpenDetails(hydrated);
          }
        }
      } catch {
        setToastMessage('Unable to load title details right now.');
      }
    },
    [enrichedCatalog, handleOpenDetails]
  );

  const castList = Object.values(CAST_DIRECTORY);
  const navCopy = UI_COPY[language].nav;
  const showTanzaniaAds = useMemo(
    () => !isSuperVip && isTanzaniaCountry(detectedRegion.countryCode, detectedRegion.countryName),
    [detectedRegion.countryCode, detectedRegion.countryName, isSuperVip]
  );

  const regionContextValue = useMemo(
    () => ({ ...detectedRegion, regionResolved, isSuperVip }),
    [detectedRegion, isSuperVip, regionResolved]
  );

  // Standalone Embeddable Player (/embed/:token or /embed/live/:token) — zero shell chrome, bypasses mobile gate & splash
  if (activePage === 'embed') {
    return (
      <RegionProvider value={regionContextValue}>
        <Suspense fallback={<div className="fixed inset-0 h-full w-full bg-black" />}>
          <EmbedPlayerView />
        </Suspense>
      </RegionProvider>
    );
  }

  if (isMobileViewport && !allowMobileWeb && !isInstalledApp) {
    return (
      <RegionProvider value={regionContextValue}>
        <AdBlockGate language={language} authResolved={authResolved} />
        <AdsterraSocialBarLoader />
        <MobileAppLanding
          catalog={enrichedCatalog}
          language={language}
          deepLinkItem={detailsItem}
          deepLinkChannel={activeWatchChannel}
          resolvingDeepLink={resolvingDeepLink}
          onChangeLanguage={handleSelectLanguage}
          onVisitWebsite={() => setAllowMobileWeb(true)}
          showTanzaniaAds={showTanzaniaAds}
        />
      </RegionProvider>
    );
  }

  return (
    <RegionProvider value={regionContextValue}>
    <CelebrationProvider
      user={user}
      authResolved={authResolved}
      detectedCountryCode={detectedRegion.countryCode}
      detectedCountryName={detectedRegion.countryName}
      language={language}
      preferences={preferences}
      onUpdatePreferences={setPreferences}
      isPlaybackActive={Boolean(playerState && !isPlayerMinimized)}
      suppressPopups={showSplash || activePage === 'admin' || Boolean(pendingAudioChoice) || Boolean(showAppDownload) || Boolean(shareModalState)}
    >
    <AdBlockGate language={language} authResolved={authResolved} />
    <AdsterraSocialBarLoader
      disabled={Boolean(playerState)}
    />
    <CelebrationAtmosphere />
    <div className="relative z-10 min-h-screen bg-transparent text-zinc-100 flex flex-col select-none">
      <Header
        activePage={activePage}
        user={user}
        onSignIn={handleGoogleSignIn}
        onNavigate={handleNavigate}
        onOpenAppDownload={() => setShowAppDownload(true)}
        language={language}
        detectedCountryName={detectedRegion.countryName}
        onChangeLanguage={handleSelectLanguage}
      />

      <main className="flex-1 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:pb-8">
        {activePage === 'home' && <CelebrationBanner language={language} />}
        {!isOnline ? (
          <OfflineContainersView
            records={offlineRecords}
            language={language}
            onPlayOffline={(offlineItem, epId) => handleOpenPlay(offlineItem, epId)}
            onRemoveOffline={(mediaId, epId) => handleToggleDownload(mediaId, epId)}
            onRetryConnection={() => window.location.reload()}
          />
        ) : resolvingDeepLink ? (
          <div className="flex min-h-[70vh] items-center justify-center pt-20">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#F41E83] border-t-transparent" />
              <p className="text-xs font-medium text-zinc-400">Loading movie...</p>
            </div>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] items-center justify-center pt-20">
                <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#F41E83] border-t-transparent" />
              </div>
            }
          >
            {detailsItem ? (
              <MovieDetailsView
                item={detailsItem}
                catalog={catalog}
                language={language}
                savedIds={savedIds}
                downloadedIds={downloadedIds}
                offlineRecords={offlineRecords}
                downloadProgress={downloadProgressMap[detailsItem.id]}
                onBack={handleCloseDetails}
                onSelectItem={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
                onToggleDownload={handleToggleDownload}
                onDownloadSelectedEpisodes={handleDownloadSelectedEpisodes}
                onSaveFileToDevice={handleSaveFileToDevice}
                onShare={handleShare}
                onOpenCastPerson={handleOpenCastDirectory}
                showTanzaniaAds={showTanzaniaAds}
                isGlobalPlayerOpen={Boolean(playerState)}
              />
            ) : (
              <>
                {activePage === 'home' && (
                  <HomeView
                    catalog={enrichedCatalog}
                    liveChannels={allLiveChannels}
                    language={language}
                    savedIds={savedIds}
                    watchProgress={watchProgress}
                    tmdbSignal={tmdbSignal}
                    onNavigate={handleNavigate}
                    onSelectCountry={handleSelectCountry}
                    onSelectGenre={handleSelectGenre}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    onRemoveContinueItem={(mediaId) =>
                      setWatchProgress((prev) => prev.filter((entry) => entry.mediaId !== mediaId))
                    }
                    onClearContinueWatching={() => setWatchProgress([])}
                    onSelectChannel={handleSelectChannel}
                    onRequestAgeVerify={() =>
                      setAgeGatePrompt({
                        onVerified: () => setToastMessage('Adult Theme (18+) unlocked'),
                      })
                    }
                    isGlobalPlayerOpen={Boolean(playerState)}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'movies' && (
                  <CatalogView
                    contentType="movie"
                    catalog={catalog}
                    language={language}
                    savedIds={savedIds}
                    filters={catalogFilters}
                    onChangeFilters={handleChangeCatalogFilters}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'series' && (
                  <CatalogView
                    contentType="series"
                    catalog={catalog}
                    language={language}
                    savedIds={savedIds}
                    filters={catalogFilters}
                    onChangeFilters={handleChangeCatalogFilters}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'anime' && (
                  <CatalogView
                    contentType="anime"
                    catalog={catalog}
                    language={language}
                    savedIds={savedIds}
                    filters={catalogFilters}
                    onChangeFilters={handleChangeCatalogFilters}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'short_drama' && (
                  <CatalogView
                    contentType="short_drama"
                    catalog={catalog}
                    language={language}
                    savedIds={savedIds}
                    filters={catalogFilters}
                    onChangeFilters={handleChangeCatalogFilters}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'cast' && (
                  <CastDirectoryView
                    catalog={enrichedCatalog}
                    language={language}
                    savedIds={savedIds}
                    initialActorName={castTargetActor?.name}
                    initialActorId={castTargetActor?.id}
                    onClearInitialActor={() => {
                      setCastTargetActor(null);
                      pushPath('/cast');
                    }}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                  />
                )}

                {activePage === 'search' && (
                  <SearchView
                    catalog={catalog}
                    liveChannels={allLiveChannels}
                    castList={castList}
                    language={language}
                    savedIds={savedIds}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    onSelectChannel={handleSelectChannel}
                    onOpenCastDirectory={handleOpenCastDirectory}
                  />
                )}

                {activePage === 'live' && (
                  <LiveTVView
                    channels={allLiveChannels}
                    activeWatchChannel={activeWatchChannel}
                    language={language}
                    onSelectChannel={handleSelectChannel}
                    onBackToGrid={handleBackToLiveGrid}
                    onShareChannel={handleShareLiveChannel}
                    showTanzaniaAds={showTanzaniaAds}
                  />
                )}

                {activePage === 'saved' && (
                  <SavedView
                    catalog={catalog}
                    language={language}
                    detectedCountryName={detectedRegion.countryName}
                    user={user}
                    onSignIn={handleGoogleSignIn}
                    onSignOut={handleSignOut}
                    savedIds={savedIds}
                    downloadedIds={downloadedIds}
                    offlineRecords={offlineRecords}
                    downloadTasks={downloadTasks}
                    onPauseDownloadTask={pauseDownloadTask}
                    onResumeDownloadTask={resumeDownloadTask}
                    onRetryDownloadTask={retryDownloadTask}
                    onCancelDownloadTask={cancelDownloadTask}
                    onClearFinishedDownloads={clearFinishedDownloadTasks}
                    watchProgress={watchProgress}
                    preferences={preferences}
                    onUpdatePreferences={setPreferences}
                    onChangeLanguage={handleSelectLanguage}
                    onUseDetectedLanguage={handleUseDetectedLanguage}
                    onNavigate={handleNavigate}
                    onOpenDetails={handleOpenDetails}
                    onPlay={handleOpenPlay}
                    onToggleSave={handleToggleSave}
                    onRemoveDownload={handleToggleDownload}
                    onSaveFileToDevice={handleSaveFileToDevice}
                    onRemoveHistoryItem={(mediaId) =>
                      setWatchProgress((prev) => prev.filter((entry) => entry.mediaId !== mediaId))
                    }
                    onClearHistory={() => setWatchProgress([])}
                  />
                )}

                {activePage === 'admin' && (
                  <AdminPanelView
                    user={user}
                    language={language}
                    catalog={catalog}
                    onSignIn={handleGoogleSignIn}
                    onBackHome={() => handleNavigate('home')}
                    onCatalogUpdated={refreshLiveCatalog}
                  />
                )}
              </>
            )}
          </Suspense>
        )}
      </main>

      <footer className="hidden md:block border-t border-white/8 bg-[#09090D] py-6 select-none">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 sm:px-6 lg:px-10 text-xs text-zinc-500">
          <span>NeliPlay · Global Movies, Short Dramas, Anime, Swahili Narrated & Live TV</span>
          <div className="flex flex-wrap items-center gap-4 lg:gap-6">
            <button
              type="button"
              onClick={() => handleNavigate('movies')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.movies}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('series')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.series}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('short_drama')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.shortDrama}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('anime')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.anime}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('cast')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.cast}
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('live')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.live}
            </button>
            <button
              type="button"
              onClick={() => setShowAppDownload(true)}
              className="text-[#F41E83] hover:text-white font-semibold transition-colors"
            >
              {language === 'sw' ? 'Pakua App (APK)' : 'Get Android App'}
            </button>
            <label className="inline-flex items-center gap-2 text-zinc-400">
              <span className="sr-only">Language</span>
              <select
                aria-label="Interface Language"
                value={language}
                onChange={(e) => handleSelectLanguage(e.target.value as LanguageCode)}
                className="rounded border border-white/15 bg-[#121218] px-2.5 py-1 text-xs text-zinc-200 focus:border-[#F41E83] focus:outline-none"
              >
                {INTERNATIONAL_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nativeName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </footer>

      {showRecommendation &&
        !detailsItem &&
        !playerState &&
        !pendingAudioChoice &&
        activePage === 'home' && (
          <CelebrationGuardedRecommendation
            item={recommendedItem}
            language={language}
            onOpenDetails={handleOpenDetails}
            onPlay={handleOpenPlay}
            onDismiss={handleDismissRecommendation}
          />
        )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 max-w-md rounded-md bg-zinc-900 border border-[#F41E83]/40 px-4 py-2.5 text-xs sm:text-sm font-medium text-white shadow-xl"
        >
          {toastMessage}
        </div>
      )}

      {pendingAudioChoice && (
        <AudioChoiceModal
          item={pendingAudioChoice.item}
          options={pendingAudioChoice.options}
          language={language}
          onSelect={(selectedTrack) => {
            const pending = pendingAudioChoice;
            setPendingAudioChoice(null);
            setIsPlayerMinimized(false);
            setPlayerState({
              item: pending.item,
              episodeId: pending.episodeId,
              initialTimeSec: pending.initialTimeSec,
              selectedAudioTrack: selectedTrack,
              availableAudioTracks: pending.options,
            });
          }}
          onClose={() => setPendingAudioChoice(null)}
        />
      )}

      {playerState && (
        <Suspense fallback={null}>
          <VideoPlayerModal
            item={playerState.item}
            episodeId={playerState.episodeId}
            initialTimeSec={playerState.initialTimeSec}
            selectedAudioTrack={playerState.selectedAudioTrack}
            availableAudioTracks={playerState.availableAudioTracks}
            language={language}
            defaultQuality={preferences.defaultQuality}
            defaultSubtitle={preferences.defaultSubtitle}
            autoplayNext={preferences.autoplayNext}
            isMinimized={isPlayerMinimized}
            showTanzaniaAds={showTanzaniaAds}
            onToggleMinimize={() => setIsPlayerMinimized((prev) => !prev)}
            onSaveProgress={handleSaveProgress}
            onClose={() => {
              setIsPlayerMinimized(false);
              setPlayerState(null);
            }}
          />
        </Suspense>
      )}

      {showAppDownload && (
        <Suspense fallback={null}>
          <AppDownloadModal
            language={language}
            onClose={() => setShowAppDownload(false)}
          />
        </Suspense>
      )}

      {appOnlyModalItem && (
        <Suspense fallback={null}>
          <AppDownloadModal
            item={appOnlyModalItem}
            language={language}
            isSaved={savedIds.includes(appOnlyModalItem.id)}
            onToggleSave={handleToggleSave}
            appOnlyMode
            onClose={() => setAppOnlyModalItem(null)}
          />
        </Suspense>
      )}

      {shareModalState && (
        <Suspense fallback={null}>
          <ShareTitleModal
            item={shareModalState.item}
            initialTab={shareModalState.initialTab}
            language={language}
            onClose={() => setShareModalState(null)}
          />
        </Suspense>
      )}

      {isOnline &&
        !resolvingDeepLink &&
        !(playerState && !isPlayerMinimized) &&
        !pendingAudioChoice &&
        !showAppDownload &&
        !shareModalState &&
        activePage !== 'admin' && (
          <Suspense fallback={null}>
            <FloatingNeliAI
              language={language}
              avoidBottomRight={Boolean(
                (playerState && isPlayerMinimized) ||
                  (showRecommendation && !detailsItem && !playerState && activePage === 'home') ||
                  Boolean(toastMessage)
              )}
              onSelectRecommendation={handleSelectAiRecommendation}
            />
          </Suspense>
        )}

      <DesktopUpdateBanner isPlaybackActive={Boolean(playerState)} />

      {ageGatePrompt && (
        <AgeVerificationModal
          language={language}
          titleContext={ageGatePrompt.titleContext}
          onVerified={() => {
            const cb = ageGatePrompt.onVerified;
            setAgeGatePrompt(null);
            cb();
          }}
          onClose={() => {
            const onCancel = ageGatePrompt.onCancel;
            setAgeGatePrompt(null);
            onCancel?.();
          }}
        />
      )}

      <OfflineIndicator />
      <CelebrationPopup />
      <SimulationBanner />
      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}
    </div>
    </CelebrationProvider>
    </RegionProvider>
  );
}
