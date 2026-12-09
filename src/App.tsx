import { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  AudioTrackOption,
  CastMember,
  CatalogFilterState,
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
  saveUserCloudData,
  signInWithGoogleOnly,
  signOutUser,
} from './lib/firebase';
import { slugifyCategory, updateDocumentSeo } from './lib/seo';
import { Header } from './components/Header';
import { HomeView } from './components/HomeView';
import { CatalogView } from './components/CatalogView';
import { SearchView } from './components/SearchView';
import { LiveTVView } from './components/LiveTVView';
import { SavedView } from './components/SavedView';
import { MovieDetailsView } from './components/MovieDetailsView';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AudioChoiceModal } from './components/AudioChoiceModal';
import { RecommendationPopup } from './components/RecommendationPopup';
import { AdminPanelView } from './components/AdminPanelView';

const STORAGE_KEYS = {
  saved: 'neliplay_saved_ids_v2',
  downloaded: 'neliplay_downloaded_ids_v2',
  progress: 'neliplay_watch_progress_v2',
  language: 'neliplay_language_v2',
  langManual: 'neliplay_lang_manual_v1',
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

function detectClientRegionLanguage(): LanguageCode | null {
  try {
    const langs = [...(navigator.languages || []), navigator.language].filter(Boolean);
    for (const raw of langs) {
      const lower = raw.toLowerCase();
      const base = lower.split('-')[0] as LanguageCode;
      if (SUPPORTED_LANG_CODES.includes(base) && base !== 'en') {
        return base;
      }
      if (lower.endsWith('-in')) return 'hi';
      if (lower.endsWith('-sa') || lower.endsWith('-ae') || lower.endsWith('-eg')) return 'ar';
      if (lower.endsWith('-tz') || lower.endsWith('-ke') || lower.endsWith('-ug')) return 'sw';
      if (lower.endsWith('-cn') || lower.endsWith('-tw') || lower.endsWith('-hk')) return 'zh';
      if (lower.endsWith('-kr')) return 'ko';
      if (lower.endsWith('-br') || lower.endsWith('-pt')) return 'pt';
      if (lower.endsWith('-fr')) return 'fr';
      if (lower.endsWith('-es') || lower.endsWith('-mx')) return 'es';
      if (lower.endsWith('-de') || lower.endsWith('-at')) return 'de';
    }
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
    if (tz.includes('kolkata') || tz.includes('calcutta')) return 'hi';
    if (tz.includes('riyadh') || tz.includes('dubai') || tz.includes('cairo') || tz.includes('baghdad') || tz.includes('doha') || tz.includes('kuwait')) return 'ar';
    if (tz.includes('dar_es_salaam') || tz.includes('nairobi') || tz.includes('kampala') || tz.includes('kigali')) return 'sw';
    if (tz.includes('shanghai') || tz.includes('hong_kong') || tz.includes('taipei')) return 'zh';
    if (tz.includes('seoul')) return 'ko';
    if (tz.includes('sao_paulo') || tz.includes('lisbon')) return 'pt';
    if (tz.includes('paris')) return 'fr';
    if (tz.includes('madrid') || tz.includes('mexico_city')) return 'es';
    if (tz.includes('berlin') || tz.includes('vienna') || tz.includes('zurich')) return 'de';
  } catch {
    // Ignore client detection error
  }
  return null;
}

const DEFAULT_FILTERS: CatalogFilterState = {
  country: 'All',
  genre: 'All',
  year: 'All',
  audio: 'all',
};

const DEFAULT_PREFERENCES: UserPreferences = {
  defaultQuality: 'Auto',
  defaultSubtitle: 'en',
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

function resolveInitialRoute(
  catalog: MediaItem[],
  liveChannels: LiveChannel[]
): {
  page: PageView;
  item: MediaItem | null;
  liveChannel: LiveChannel | null;
  filters: CatalogFilterState;
} {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const hashToken = window.location.hash.replace(/^#/, '');

  // 1. Live TV Watch Page (/live/:watchId or /live/:contentId)
  if (path.startsWith('/live/')) {
    const token = path.slice('/live/'.length).trim().toLowerCase();
    const channelMatch = liveChannels.find(
      (ch) =>
        ch.id.toLowerCase() === token ||
        ch.contentId.toLowerCase() === token ||
        ch.watchId.toLowerCase() === token ||
        ch.shareId.toLowerCase() === token
    );
    return {
      page: 'live',
      item: null,
      liveChannel: channelMatch || null,
      filters: { ...DEFAULT_FILTERS },
    };
  }

  // 2. Movie / Series Watch Page
  const watchPathToken = path.startsWith('/watch/') ? path.slice('/watch/'.length) : '';
  const token = (
    watchPathToken ||
    params.get('watch') ||
    params.get('s') ||
    params.get('id') ||
    hashToken
  )
    .trim()
    .toLowerCase();

  if (token) {
    const match = catalog.find(
      (m) =>
        m.id.toLowerCase() === token ||
        m.contentId.toLowerCase() === token ||
        m.watchId.toLowerCase() === token ||
        m.shareId.toLowerCase() === token
    );
    if (match) {
      return { page: 'home', item: match, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
    }
    const chMatch = liveChannels.find(
      (ch) =>
        ch.id.toLowerCase() === token ||
        ch.contentId.toLowerCase() === token ||
        ch.watchId.toLowerCase() === token ||
        ch.shareId.toLowerCase() === token
    );
    if (chMatch) {
      return { page: 'live', item: null, liveChannel: chMatch, filters: { ...DEFAULT_FILTERS } };
    }
  }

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
    };
  }

  if (path.startsWith('/genre/')) {
    const slug = path.slice('/genre/'.length).trim().toLowerCase();
    const matchedGenre = GENRE_OPTIONS.find((g) => slugifyCategory(g) === slug) || 'All';
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, genre: matchedGenre },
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
    };
  }

  if (path === '/swahili-narrated') {
    return {
      page: 'movies',
      item: null,
      liveChannel: null,
      filters: { ...DEFAULT_FILTERS, audio: 'swahili' },
    };
  }

  if (path === '/admin') {
    return { page: 'admin', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
  }
  if (path === '/movies') {
    return { page: 'movies', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
  }
  if (path === '/series') {
    return { page: 'series', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
  }
  if (path === '/live') {
    return { page: 'live', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
  }
  if (path === '/search') {
    return { page: 'search', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
  }

  return { page: 'home', item: null, liveChannel: null, filters: { ...DEFAULT_FILTERS } };
}

export default function App() {
  const [catalog, setCatalog] = useState<MediaItem[]>(MEDIA_CATALOG);
  const initialRoute = useMemo(
    () => resolveInitialRoute(MEDIA_CATALOG, LIVE_CHANNELS),
    []
  );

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
        setDetailsItem((prev) =>
          prev ? nextCatalog.find((m) => m.id === prev.id) || prev : prev
        );
      }
    } catch {
      // Keep bundled catalog resilient if offline
    }
  }, []);

  useEffect(() => {
    refreshLiveCatalog();
  }, [refreshLiveCatalog]);

  const [activePage, setActivePage] = useState<PageView>(initialRoute.page);
  const [catalogFilters, setCatalogFilters] = useState<CatalogFilterState>(initialRoute.filters);
  const [activeWatchChannel, setActiveWatchChannel] = useState<LiveChannel | null>(
    initialRoute.liveChannel
  );
  const [user, setUser] = useState<User | null>(null);
  const [language, setLanguage] = useState<LanguageCode>(() => {
    const saved = readJson<LanguageCode>(STORAGE_KEYS.language, 'en');
    return UI_COPY[saved] ? saved : 'en';
  });
  const [savedIds, setSavedIds] = useState<string[]>(() =>
    readJson<string[]>(STORAGE_KEYS.saved, [])
  );
  const [downloadedIds, setDownloadedIds] = useState<string[]>(() =>
    readJson<string[]>(STORAGE_KEYS.downloaded, [])
  );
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showRecommendation, setShowRecommendation] = useState(false);

  const recommendedItem = useMemo(
    () => catalog.find((m) => m.popular && m.featured) || catalog[0],
    [catalog]
  );

  // Sync HTML lang & RTL direction
  useEffect(() => {
    document.documentElement.lang = language;
    const meta = INTERNATIONAL_LANGUAGES.find((l) => l.code === language);
    document.documentElement.dir = meta?.dir === 'rtl' ? 'rtl' : 'ltr';
  }, [language]);

  // Automatic Country / Locale Language Detector (skipped once user picks a language manually)
  useEffect(() => {
    let manual = false;
    try {
      manual = window.localStorage.getItem(STORAGE_KEYS.langManual) === '1';
    } catch {
      // Ignore storage error
    }
    if (manual) return;

    const clientDetected = detectClientRegionLanguage();
    if (clientDetected) {
      setLanguage(clientDetected);
      return;
    }

    let cancelled = false;
    fetch('/api/geo-language')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { language?: LanguageCode } | null) => {
        if (cancelled || !data?.language) return;
        try {
          if (window.localStorage.getItem(STORAGE_KEYS.langManual) === '1') return;
        } catch {
          // Ignore
        }
        if (SUPPORTED_LANG_CODES.includes(data.language)) {
          setLanguage(data.language);
        }
      })
      .catch(() => {
        // Keep fallback language
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Timed recommendation popup on homepage
  useEffect(() => {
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
  }, [activePage, detailsItem, pendingAudioChoice, playerState]);

  // Global Content & Data Protection
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const handleContextMenu = (e: MouseEvent) => e.preventDefault();
    const handleCopyOrCut = (e: ClipboardEvent) => {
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
      if (mod && (key === 'c' || key === 'a') && !isEditable(e.target)) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleCopyOrCut);
    document.addEventListener('cut', handleCopyOrCut);
    document.addEventListener('dragstart', handleDragStart);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleCopyOrCut);
      document.removeEventListener('cut', handleCopyOrCut);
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
  }, [activePage, activeWatchChannel, catalogFilters, detailsItem]);

  // Support browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const next = resolveInitialRoute(catalog, LIVE_CHANNELS);
      setActivePage(next.page);
      setDetailsItem(next.item);
      setActiveWatchChannel(next.liveChannel);
      setCatalogFilters(next.filters);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [catalog]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const cloud = await loadUserCloudData(nextUser.uid);
        if (cloud) {
          if (Array.isArray(cloud.savedIds)) setSavedIds(cloud.savedIds);
          if (Array.isArray(cloud.downloadedIds)) setDownloadedIds(cloud.downloadedIds);
          if (Array.isArray(cloud.watchProgress)) setWatchProgress(cloud.watchProgress);
          if (cloud.preferences) setPreferences(cloud.preferences);
        }
      } else {
        setActivePage((prev) => (prev === 'saved' ? 'home' : prev));
      }
    });
    return () => unsubscribe();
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
    if (user) saveUserCloudData(user.uid, { savedIds });
  }, [savedIds, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.downloaded, JSON.stringify(downloadedIds));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { downloadedIds });
  }, [downloadedIds, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(watchProgress));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { watchProgress });
  }, [watchProgress, user]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.preferences, JSON.stringify(preferences));
    } catch {
      // Ignore
    }
    if (user) saveUserCloudData(user.uid, { preferences });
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
      const code = (error as { code?: string })?.code;
      if (code === 'auth/unauthorized-domain') {
        setToastMessage(
          `Add "${window.location.hostname}" to Firebase Auth Authorized Domains`
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setToastMessage('Google Sign-In failed. Ensure Google provider is enabled in Firebase.');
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

  const handleNavigate = useCallback(
    (page: PageView) => {
      if (page === 'saved' && !user) {
        handleGoogleSignIn();
        return;
      }
      setDetailsItem(null);
      setActiveWatchChannel(null);
      setActivePage(page);
      if (page === 'movies' || page === 'series') {
        setCatalogFilters({ ...DEFAULT_FILTERS });
      }
      const pathMap: Record<PageView, string> = {
        home: '/',
        movies: '/movies',
        series: '/series',
        live: '/live',
        search: '/search',
        saved: '/',
        admin: '/admin',
      };
      pushPath(pathMap[page]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [handleGoogleSignIn, user]
  );

  const handleSelectLanguage = useCallback((nextLang: LanguageCode) => {
    setLanguage(nextLang);
    try {
      window.localStorage.setItem(STORAGE_KEYS.langManual, '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  const handleSelectCountry = useCallback((country: string) => {
    setDetailsItem(null);
    setActiveWatchChannel(null);
    setActivePage('movies');
    setCatalogFilters({ ...DEFAULT_FILTERS, country });
    pushPath(country === 'All' ? '/movies' : `/country/${slugifyCategory(country)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectGenre = useCallback((genre: string) => {
    setDetailsItem(null);
    setActiveWatchChannel(null);
    setActivePage('movies');
    setCatalogFilters({ ...DEFAULT_FILTERS, genre });
    pushPath(genre === 'All' ? '/movies' : `/genre/${slugifyCategory(genre)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleChangeCatalogFilters = useCallback(
    (next: CatalogFilterState) => {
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
        pushPath(activePage === 'series' ? '/series' : '/movies');
      }
    },
    [activePage]
  );

  const handleOpenDetails = useCallback((item: MediaItem) => {
    setActiveWatchChannel(null);
    setDetailsItem(item);
    pushPath(`/watch/${item.watchId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCloseDetails = useCallback(() => {
    setDetailsItem(null);
    const pathMap: Record<PageView, string> = {
      home: '/',
      movies: '/movies',
      series: '/series',
      live: '/live',
      search: '/search',
      saved: '/',
      admin: '/admin',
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

  const handleToggleDownload = useCallback((mediaId: string) => {
    setDownloadedIds((prev) => {
      const removing = prev.includes(mediaId);
      setToastMessage(removing ? 'Removed from Downloads' : 'Saved for offline playback');
      return removing ? prev.filter((id) => id !== mediaId) : [...prev, mediaId];
    });
  }, []);

  const handleShare = useCallback(async (item: MediaItem) => {
    const shareUrl = `${window.location.origin}/watch/${item.watchId}?s=${item.shareId}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {
      // Ignore clipboard errors
    }
    setToastMessage(`Share link for "${item.title}" (${item.shareId}) copied`);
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
    setToastMessage(`Live link for "${channel.name}" (${channel.contentId}) copied`);
  }, []);

  // Dual-audio check: ask user ONLY if BOTH Main Language and Swahili Narrated exist; otherwise play directly
  const handleOpenPlay = useCallback(
    (item: MediaItem, episodeId?: string) => {
      const existing = watchProgress.find(
        (entry) =>
          entry.mediaId === item.id &&
          (episodeId ? entry.episodeId === episodeId : true)
      );
      const resolvedEpId = episodeId || existing?.episodeId || item.episodes?.[0]?.id;
      const initialTimeSec = existing ? existing.currentTimeSec : 0;

      const options = resolveAudioOptionsForItem(item, catalog);
      if (options.length >= 2) {
        setPendingAudioChoice({
          item,
          episodeId: resolvedEpId,
          initialTimeSec,
          options,
        });
      } else {
        setPlayerState({
          item,
          episodeId: resolvedEpId,
          initialTimeSec,
          selectedAudioTrack: options[0],
          availableAudioTracks: options,
        });
      }
    },
    [catalog, watchProgress]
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
        ? LIVE_CHANNELS.find((c) => c.id === channelOrId || c.watchId === channelOrId) ||
          LIVE_CHANNELS[0]
        : channelOrId;
    setDetailsItem(null);
    setActiveWatchChannel(target);
    setActivePage('live');
    pushPath(`/live/${target.watchId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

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

  const castList = Object.values(CAST_DIRECTORY);
  const navCopy = UI_COPY[language].nav;

  return (
    <div className="min-h-screen bg-[#0A0A0F] text-zinc-100 flex flex-col select-none">
      <Header
        activePage={activePage}
        user={user}
        onSignIn={handleGoogleSignIn}
        onNavigate={handleNavigate}
        language={language}
        onChangeLanguage={handleSelectLanguage}
      />

      <main className="flex-1 pb-20 md:pb-8">
        {detailsItem ? (
          <MovieDetailsView
            item={detailsItem}
            catalog={catalog}
            language={language}
            savedIds={savedIds}
            downloadedIds={downloadedIds}
            onBack={handleCloseDetails}
            onSelectItem={handleOpenDetails}
            onPlay={handleOpenPlay}
            onToggleSave={handleToggleSave}
            onToggleDownload={handleToggleDownload}
            onShare={handleShare}
          />
        ) : (
          <>
            {activePage === 'home' && (
              <HomeView
                catalog={catalog}
                liveChannels={LIVE_CHANNELS}
                language={language}
                savedIds={savedIds}
                watchProgress={watchProgress}
                onNavigate={handleNavigate}
                onSelectCountry={handleSelectCountry}
                onSelectGenre={handleSelectGenre}
                onOpenDetails={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
                onSelectChannel={handleSelectChannel}
              />
            )}

            {activePage === 'movies' && (
              <CatalogView
                kind="movie"
                catalog={catalog}
                language={language}
                savedIds={savedIds}
                filters={catalogFilters}
                onChangeFilters={handleChangeCatalogFilters}
                onOpenDetails={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
              />
            )}

            {activePage === 'series' && (
              <CatalogView
                kind="series"
                catalog={catalog}
                language={language}
                savedIds={savedIds}
                filters={catalogFilters}
                onChangeFilters={handleChangeCatalogFilters}
                onOpenDetails={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
              />
            )}

            {activePage === 'search' && (
              <SearchView
                catalog={catalog}
                liveChannels={LIVE_CHANNELS}
                castList={castList}
                language={language}
                savedIds={savedIds}
                onOpenDetails={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
                onSelectChannel={handleSelectChannel}
              />
            )}

            {activePage === 'live' && (
              <LiveTVView
                channels={LIVE_CHANNELS}
                activeWatchChannel={activeWatchChannel}
                language={language}
                onSelectChannel={handleSelectChannel}
                onBackToGrid={handleBackToLiveGrid}
                onShareChannel={handleShareLiveChannel}
              />
            )}

            {activePage === 'saved' && (
              <SavedView
                catalog={catalog}
                language={language}
                user={user}
                onSignIn={handleGoogleSignIn}
                onSignOut={handleSignOut}
                savedIds={savedIds}
                downloadedIds={downloadedIds}
                watchProgress={watchProgress}
                preferences={preferences}
                onUpdatePreferences={setPreferences}
                onChangeLanguage={handleSelectLanguage}
                onNavigate={handleNavigate}
                onOpenDetails={handleOpenDetails}
                onPlay={handleOpenPlay}
                onToggleSave={handleToggleSave}
                onRemoveDownload={handleToggleDownload}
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
      </main>

      <footer className="hidden md:block border-t border-white/8 bg-[#08080C] py-6 select-none">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-10 text-xs text-zinc-500">
          <span>NeliPlay · Global Movies, Swahili Narrated & Live TV</span>
          <div className="flex items-center gap-6">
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
              onClick={() => handleNavigate('live')}
              className="hover:text-zinc-300 transition-colors"
            >
              {navCopy.live}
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
          <RecommendationPopup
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
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 rounded-md bg-zinc-900 border border-[#F41E83]/40 px-4 py-2.5 text-xs sm:text-sm font-medium text-white shadow-xl"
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
        <VideoPlayerModal
          item={playerState.item}
          episodeId={playerState.episodeId}
          initialTimeSec={playerState.initialTimeSec}
          selectedAudioTrack={playerState.selectedAudioTrack}
          availableAudioTracks={playerState.availableAudioTracks}
          language={language}
          defaultQuality={preferences.defaultQuality}
          defaultSubtitle={preferences.defaultSubtitle}
          onSaveProgress={handleSaveProgress}
          onClose={() => setPlayerState(null)}
        />
      )}
    </div>
  );
}
