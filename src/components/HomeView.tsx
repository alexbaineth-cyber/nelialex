import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Info,
  Lock,
  Play,
  Radio,
  ShieldCheck,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  LanguageCode,
  LiveChannel,
  MediaItem,
  PageView,
  WatchProgressEntry,
} from '../types/media';
import { UI_COPY } from '../data/translations';
import { COUNTRY_OPTIONS, GENRE_OPTIONS } from '../data/catalog';
import {
  TmdbDiscoverySignal,
  dailySeededShuffle,
  filterFreshContinueWatching,
  getDailyHeroLineup,
  getRecommendedMovies,
} from '../lib/recommendations';
import { MediaCard } from './MediaCard';
import { NeliBrandWordmark, PosterVisual } from './BrandMark';
import { TrailerModal } from './TrailerModal';
import {
  ADULT_THEME_LABEL,
  isAdultThemeItem,
  useAgeVerification,
} from '../lib/ageVerification';
import { trackTrailerView } from '../lib/analytics';
import {
  TanzaniaBannerAdStrip,
  TanzaniaLeaderboardSlider728x90,
  TanzaniaShowcasePair,
} from './TanzaniaSponsorAd';

interface HomeViewProps {
  catalog: MediaItem[];
  liveChannels: LiveChannel[];
  language: LanguageCode;
  savedIds: string[];
  watchProgress: WatchProgressEntry[];
  onNavigate: (page: PageView) => void;
  onSelectCountry: (country: string) => void;
  onSelectGenre: (genre: string) => void;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  onRemoveContinueItem: (mediaId: string) => void;
  onClearContinueWatching: () => void;
  onSelectChannel: (channelId: string) => void;
  onRequestAgeVerify?: () => void;
  tmdbSignal?: TmdbDiscoverySignal;
  isGlobalPlayerOpen?: boolean;
  showTanzaniaAds?: boolean;
}

function formatCompactSliderTitle(rawTitle: string, maxChars = 32): string {
  const cleaned = rawTitle
    .replace(/\s*[\[(](?:swahili|hd|4k|dubbed|subbed|full\s*movie|\d{4})[\])]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;

  for (const sep of [': ', ' — ', ' - ', ' | ', ' (']) {
    const idx = cleaned.indexOf(sep);
    if (idx >= 6 && idx <= maxChars) {
      return cleaned.slice(0, idx).trim();
    }
  }

  const sliced = cleaned.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace >= 12 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,:;.\-]+$/, '').trim()}…`;
}

const StudioLogoRenderer: React.FC<{ id: string }> = ({ id }) => {
  switch (id) {
    case 'netflix':
      return (
        <span className="font-display text-[13px] font-black tracking-[0.18em] text-[#E50914] uppercase">
          NETFLIX
        </span>
      );
    case 'disney':
      return (
        <span className="font-display text-sm font-extrabold tracking-tight text-white">
          Disney<span className="text-[#38BDF8] font-black ml-0.5">+</span>
        </span>
      );
    case 'prime':
      return (
        <span className="font-display text-[13px] font-bold tracking-tight text-white">
          prime <span className="text-[#00A8E1] font-extrabold">video</span>
        </span>
      );
    case 'hulu':
      return (
        <span className="font-display text-sm font-black tracking-tight text-[#1CE783]">
          hulu
        </span>
      );
    case 'apple':
      return (
        <span className="font-display text-[13px] font-semibold tracking-tight text-zinc-100">
          Apple <span className="font-black text-white">TV+</span>
        </span>
      );
    case 'hbo':
      return (
        <span className="inline-flex items-baseline gap-1">
          <span className="font-display text-sm font-black tracking-tighter text-white">HBO</span>
          <span className="font-display text-[10px] font-extrabold tracking-[0.14em] text-zinc-300 uppercase">
            MAX
          </span>
        </span>
      );
    case 'warner':
      return (
        <span className="font-display text-[11px] font-extrabold tracking-[0.14em] text-amber-300 uppercase">
          WARNER BROS.
        </span>
      );
    case 'sony':
      return (
        <span className="inline-flex items-baseline gap-1.5">
          <span className="font-display text-xs font-black tracking-[0.22em] text-white uppercase">
            SONY
          </span>
          <span className="font-display text-[9px] font-bold tracking-[0.14em] text-sky-400 uppercase">
            PICTURES
          </span>
        </span>
      );
    case 'paramount':
      return (
        <span className="font-display text-[13px] font-extrabold italic tracking-tight text-white">
          Paramount<span className="not-italic font-black text-[#3B82F6] ml-0.5">+</span>
        </span>
      );
    case 'baynith':
      return (
        <span className="inline-flex items-baseline gap-1.5">
          <span className="font-display text-xs font-black tracking-[0.16em] text-[#FF7A1A] uppercase">
            BAYNITH
          </span>
          <span className="font-display text-[9px] font-bold tracking-[0.14em] text-zinc-200 uppercase">
            CINEMA
          </span>
        </span>
      );
    case 'originals':
      return (
        <span className="inline-flex items-baseline gap-1.5">
          <NeliBrandWordmark className="text-sm font-black" />
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-amber-300">
            Originals
          </span>
        </span>
      );
    case 'neliplay':
    default:
      return (
        <span className="inline-flex items-baseline gap-1.5">
          <NeliBrandWordmark className="text-sm font-black" />
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#F41E83]">
            Swahili
          </span>
        </span>
      );
  }
};

const MOVIE_COMPANIES: { id: string; name: string }[] = [
  { id: 'baynith', name: 'Baynith Cinema' },
  { id: 'originals', name: 'NeliPlay Originals' },
  { id: 'netflix', name: 'Netflix' },
  { id: 'disney', name: 'Disney+' },
  { id: 'prime', name: 'Prime Video' },
  { id: 'hulu', name: 'Hulu' },
  { id: 'apple', name: 'Apple TV+' },
  { id: 'hbo', name: 'HBO Max' },
  { id: 'warner', name: 'Warner Bros' },
  { id: 'sony', name: 'Sony Pictures' },
  { id: 'paramount', name: 'Paramount+' },
  { id: 'neliplay', name: 'NeliPlay Swahili' },
];

const HorizontalRail: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}> = ({ title, actionLabel, onAction, children }) => {
  const railRef = useRef<HTMLDivElement>(null);

  const scrollBy = (direction: 'left' | 'right') => {
    if (!railRef.current) return;
    const delta = railRef.current.clientWidth * 0.78;
    railRef.current.scrollBy({
      left: direction === 'left' ? -delta : delta,
      behavior: 'smooth',
    });
  };

  return (
    <section className="group/rail relative">
      <div className="mb-3 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
          {title}
        </h2>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-zinc-400 hover:text-white whitespace-nowrap shrink-0 transition-colors"
          >
            <span>{actionLabel}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scrollBy('left')}
          aria-label="Scroll left"
          className="hidden md:flex absolute left-2 top-[40%] -translate-y-1/2 z-20 h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white opacity-0 group-hover/rail:opacity-100 hover:bg-black transition-opacity shadow-lg"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div
          ref={railRef}
          className="flex gap-3 sm:gap-3.5 overflow-x-auto no-scrollbar scroll-smooth px-4 sm:px-6 lg:px-10 snap-x snap-mandatory"
        >
          {children}
        </div>

        <button
          type="button"
          onClick={() => scrollBy('right')}
          aria-label="Scroll right"
          className="hidden md:flex absolute right-2 top-[40%] -translate-y-1/2 z-20 h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white opacity-0 group-hover/rail:opacity-100 hover:bg-black transition-opacity shadow-lg"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </section>
  );
};

export const HomeView: React.FC<HomeViewProps> = ({
  catalog,
  liveChannels,
  language,
  savedIds,
  watchProgress,
  onNavigate,
  onSelectCountry,
  onSelectGenre,
  onOpenDetails,
  onPlay,
  onToggleSave,
  onRemoveContinueItem,
  onClearContinueWatching,
  onSelectChannel,
  onRequestAgeVerify,
  tmdbSignal,
  isGlobalPlayerOpen = false,
  showTanzaniaAds = false,
}) => {
  const t = UI_COPY[language];
  const { verified: isAgeVerified } = useAgeVerification();

  // Daily-rotated + TMDB latest-movie Hero Slider lineup (safe for all audiences by default)
  const featuredItems = useMemo(() => {
    const safePool = catalog.filter((m) => !isAdultThemeItem(m));
    return getDailyHeroLineup(
      safePool.length > 0 ? safePool : catalog,
      watchProgress,
      savedIds,
      9,
      tmdbSignal
    );
  }, [catalog, savedIds, tmdbSignal, watchProgress]);

  const STANDARD_TRAILER_SLIDE_MS = 60_000;
  const SHORT_TRAILER_SLIDE_MS = 30_000;
  const [heroIndex, setHeroIndex] = useState(0);
  const [trailerItem, setTrailerItem] = useState<MediaItem | null>(null);
  const [previewYoutubeKeys, setPreviewYoutubeKeys] = useState<string[]>([]);
  const [previewKeyIdx, setPreviewKeyIdx] = useState(0);
  const [previewIframeReady, setPreviewIframeReady] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const [slideDurationMs, setSlideDurationMs] = useState(STANDARD_TRAILER_SLIDE_MS);
  const [slideElapsedMs, setSlideElapsedMs] = useState(0);
  const trailerPreviewCacheRef = useRef<
    Map<string, { youtubeKeys: string[]; videoType: string | null; videoName: string | null }>
  >(new Map());
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isHeroPaused = Boolean(trailerItem) || isGlobalPlayerOpen;

  useEffect(() => {
    setHeroIndex((prev) => (prev >= featuredItems.length ? 0 : prev));
  }, [featuredItems.length]);

  const activeHero = featuredItems[heroIndex] || catalog[0];
  const isHeroSaved = savedIds.includes(activeHero.id);
  const activePreviewYoutubeKey = previewYoutubeKeys[previewKeyIdx] || null;
  const slideProgressPct = Math.min(100, Math.max(0, (slideElapsedMs / Math.max(1, slideDurationMs)) * 100));

  const inferDurationFromMeta = (meta: {
    youtubeKeys: string[];
    videoType: string | null;
    videoName: string | null;
  } | null) => {
    if (!meta || meta.youtubeKeys.length === 0) return SHORT_TRAILER_SLIDE_MS;
    const typeLower = (meta.videoType || '').toLowerCase();
    const nameLower = (meta.videoName || '').toLowerCase();
    if (
      typeLower === 'teaser' ||
      typeLower === 'clip' ||
      typeLower === 'featurette' ||
      /\b(teaser|tv spot|short|30s|clip|preview)\b/.test(nameLower)
    ) {
      return SHORT_TRAILER_SLIDE_MS;
    }
    return STANDARD_TRAILER_SLIDE_MS;
  };

  // Bottom progress bar timer: trailer stays active until the bottom bar reaches 100%, then stops and advances to next movie
  useEffect(() => {
    setSlideElapsedMs(0);
    setSlideDurationMs(STANDARD_TRAILER_SLIDE_MS);
  }, [heroIndex, activeHero?.id]);

  useEffect(() => {
    if (featuredItems.length <= 1 || isHeroPaused) return undefined;
    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        lastTick = Date.now();
        return;
      }
      const now = Date.now();
      const delta = Math.min(500, Math.max(0, now - lastTick));
      lastTick = now;
      setSlideElapsedMs((prev) => {
        const next = prev + delta;
        if (next >= slideDurationMs) {
          return slideDurationMs;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [featuredItems.length, isHeroPaused, slideDurationMs]);

  useEffect(() => {
    if (featuredItems.length <= 1 || isHeroPaused) return;
    if (slideElapsedMs >= slideDurationMs) {
      setPreviewIframeReady(false);
      setPreviewYoutubeKeys([]);
      setSlideElapsedMs(0);
      setHeroIndex((prev) => (prev + 1) % featuredItems.length);
    }
  }, [featuredItems.length, isHeroPaused, slideDurationMs, slideElapsedMs]);

  // Automatically fetch & start the hero trailer immediately for each active slide (and pre-warm the next slide)
  useEffect(() => {
    setPreviewYoutubeKeys([]);
    setPreviewKeyIdx(0);
    setPreviewIframeReady(false);
    setPreviewMuted(true);

    if (Boolean(trailerItem) || isGlobalPlayerOpen || !activeHero) {
      return undefined;
    }

    let cancelled = false;
    const cacheKey = `${activeHero.kind}:${activeHero.tmdbId || activeHero.id}:${activeHero.year}`;

    const fetchTrailerMeta = async (heroTarget: MediaItem) => {
      const targetCacheKey = `${heroTarget.kind}:${heroTarget.tmdbId || heroTarget.id}:${heroTarget.year}`;
      const hit = trailerPreviewCacheRef.current.get(targetCacheKey);
      if (hit) return hit;

      const params = new URLSearchParams({
        kind: heroTarget.kind,
        title: heroTarget.title,
        year: String(heroTarget.year),
      });
      if (heroTarget.tmdbId) params.set('tmdbId', String(heroTarget.tmdbId));

      try {
        const res = await fetch(`/api/tmdb/trailer?${params.toString()}`);
        if (!res.ok) return null;
        const data = (await res.json()) as {
          youtubeKeys?: string[];
          youtubeKey?: string | null;
          videoType?: string | null;
          videoName?: string | null;
        } | null;
        if (!data) return null;
        const keys = Array.from(
          new Set(
            [
              ...(Array.isArray(data.youtubeKeys) ? data.youtubeKeys : []),
              ...(data.youtubeKey ? [data.youtubeKey] : []),
            ].filter(Boolean)
          )
        );
        const entry = {
          youtubeKeys: keys,
          videoType: data.videoType || null,
          videoName: data.videoName || null,
        };
        trailerPreviewCacheRef.current.set(targetCacheKey, entry);
        return entry;
      } catch {
        return null;
      }
    };

    const cached = trailerPreviewCacheRef.current.get(cacheKey);
    if (cached) {
      setSlideDurationMs(inferDurationFromMeta(cached));
      if (cached.youtubeKeys.length > 0) {
        setPreviewYoutubeKeys(cached.youtubeKeys);
        setPreviewKeyIdx(0);
      }
    } else {
      void fetchTrailerMeta(activeHero).then((entry) => {
        if (cancelled) return;
        setSlideDurationMs(inferDurationFromMeta(entry));
        if (entry && entry.youtubeKeys.length > 0) {
          setPreviewYoutubeKeys(entry.youtubeKeys);
          setPreviewKeyIdx(0);
        }
      });
    }

    if (featuredItems.length > 1) {
      const nextHero = featuredItems[(heroIndex + 1) % featuredItems.length];
      if (nextHero) {
        void fetchTrailerMeta(nextHero);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [activeHero, featuredItems, heroIndex, isGlobalPlayerOpen, trailerItem]);

  // Listen to YouTube IFrame API messages: detect short main trailers (<= 45s -> 30s bar) and handle embed errors cleanly
  useEffect(() => {
    if (!activePreviewYoutubeKey) return undefined;

    const handleYtMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube.com')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onError' && (data.info === 100 || data.info === 101 || data.info === 150)) {
          setPreviewIframeReady(false);
          setPreviewKeyIdx((prev) => {
            const nextIdx = prev + 1;
            if (nextIdx >= previewYoutubeKeys.length) {
              setSlideDurationMs(SHORT_TRAILER_SLIDE_MS);
            }
            return nextIdx;
          });
          return;
        }
        const reportedDuration = Number(data?.info?.duration || 0);
        if (reportedDuration > 0) {
          setSlideDurationMs(reportedDuration <= 45 ? SHORT_TRAILER_SLIDE_MS : STANDARD_TRAILER_SLIDE_MS);
        }
      } catch {
        // Ignore non-JSON YouTube messages
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [activePreviewYoutubeKey, previewYoutubeKeys.length]);

  const registerYouTubeIframeListener = () => {
    setPreviewIframeReady(true);
    const frameWindow = previewIframeRef.current?.contentWindow;
    if (!frameWindow) return;
    try {
      frameWindow.postMessage(JSON.stringify({ event: 'listening', id: 1 }), 'https://www.youtube.com');
      frameWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
        'https://www.youtube.com'
      );
    } catch {
      // Ignore postMessage restriction if iframe unmounted
    }
  };

  const toggleHeroPreviewMute = () => {
    const nextMuted = !previewMuted;
    setPreviewMuted(nextMuted);
    const frameWindow = previewIframeRef.current?.contentWindow;
    if (frameWindow) {
      frameWindow.postMessage(
        JSON.stringify({
          event: 'command',
          func: nextMuted ? 'mute' : 'unMute',
          args: [],
        }),
        'https://www.youtube.com'
      );
    }
  };

  // Side Spotlight Posters beside the Hero Slider (next 3 upcoming picks)
  const sideSpotlightItems = useMemo(() => {
    if (featuredItems.length <= 1) return [];
    const picks: { item: MediaItem; idx: number }[] = [];
    for (let offset = 1; offset <= Math.min(3, featuredItems.length - 1); offset += 1) {
      const idx = (heroIndex + offset) % featuredItems.length;
      picks.push({ item: featuredItems[idx], idx });
    }
    return picks;
  }, [featuredItems, heroIndex]);

  // Auto-hide Continue Watching entries older than 2 days (48 hours)
  const continueItems = useMemo(
    () =>
      filterFreshContinueWatching(watchProgress)
        .slice()
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((entry) => {
          const media = catalog.find((m) => m.id === entry.mediaId);
          return media ? { media, entry } : null;
        })
        .filter((pair): pair is { media: MediaItem; entry: WatchProgressEntry } => pair !== null),
    [catalog, watchProgress]
  );

  // Personalized & TMDB Latest New Movies Auto-Recommended rail
  const recommendedItems = useMemo(
    () => getRecommendedMovies(catalog, watchProgress, savedIds, 14, tmdbSignal),
    [catalog, savedIds, tmdbSignal, watchProgress]
  );

  const trendingTop = useMemo(
    () => dailySeededShuffle(catalog.filter((item) => item.popular), 'trending').slice(0, 10),
    [catalog]
  );

  const topOfWeekItems = useMemo(
    () => dailySeededShuffle(catalog.filter((item) => item.topOfWeek), 'topweek'),
    [catalog]
  );

  const narratedItems = useMemo(
    () => dailySeededShuffle(catalog.filter((item) => item.swahiliNarrated), 'swahili'),
    [catalog]
  );

  const shortDramaItems = useMemo(
    () =>
      dailySeededShuffle(
        catalog.filter((item) => item.contentType === 'short_drama'),
        'short-drama'
      ).slice(0, 18),
    [catalog]
  );

  const animeItems = useMemo(
    () =>
      dailySeededShuffle(
        catalog.filter((item) => item.contentType === 'anime'),
        'anime'
      ).slice(0, 18),
    [catalog]
  );

  const recentlyAddedItems = useMemo(
    () =>
      catalog
        .slice()
        .sort((a, b) => {
          const ua = a.updatedAt || 0;
          const ub = b.updatedAt || 0;
          if (ub !== ua) return ub - ua;
          const na = a.isNew ? 1 : 0;
          const nb = b.isNew ? 1 : 0;
          if (nb !== na) return nb - na;
          return (b.year || 0) - (a.year || 0);
        })
        .slice(0, 20),
    [catalog]
  );

  const countryHubs = COUNTRY_OPTIONS.filter((c) => c !== 'All').slice(0, 7);

  // Auto Categories dynamically generated from single Main Genre
  const autoCategories = useMemo(
    () =>
      GENRE_OPTIONS.filter((g) => g !== 'All' && g !== 'Mature Drama' && g !== ADULT_THEME_LABEL).map(
        (genre) => ({
          genre,
          items: dailySeededShuffle(
            catalog.filter((item) => item.genres[0] === genre),
            `genre-${genre}`
          ),
        })
      ),
    [catalog]
  );

  const adultThemeItems = useMemo(
    () => catalog.filter((item) => isAdultThemeItem(item)).slice(0, 20),
    [catalog]
  );

  const baynithOriginalsItems = useMemo(
    () =>
      catalog.filter((item) =>
        /baynith|neliplay originals/i.test(
          `${item.sourceProvider || ''} ${item.categoryLabel || ''}`
        )
      ),
    [catalog]
  );

  return (
    <div className="space-y-9 sm:space-y-11 pb-14 select-none">
      {/* Full-Bleed Cinema Billboard Hero */}
      <section
        aria-label="Featured"
        className="relative w-full overflow-hidden bg-[#09090D] min-h-[460px] sm:min-h-[540px] lg:min-h-[620px] flex flex-col justify-end pt-20"
      >
        {/* Cross-Fading Backdrops */}
        {featuredItems.map((slideItem, idx) => {
          const isActive = idx === heroIndex;
          return (
            <div
              key={slideItem.id}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-[opacity,transform] duration-700 ease-out ${
                isActive
                  ? 'opacity-100 scale-100 z-0'
                  : 'opacity-0 scale-[1.03] pointer-events-none z-0'
              }`}
            >
              <PosterVisual
                item={slideItem}
                variant="backdrop"
                priority={idx < 3 || isActive}
                className="h-full w-full object-cover object-top"
              />
            </div>
          );
        })}

        {/* Auto-Playing Muted Trailer Preview Background (starts automatically on slide mount) */}
        {activePreviewYoutubeKey && !isHeroPaused && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-0 overflow-hidden transition-opacity duration-700 ${
              previewIframeReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <iframe
              ref={previewIframeRef}
              key={`${activeHero.id}-${activePreviewYoutubeKey}`}
              src={`https://www.youtube.com/embed/${encodeURIComponent(activePreviewYoutubeKey)}?autoplay=1&mute=1&controls=0&loop=1&playlist=${encodeURIComponent(activePreviewYoutubeKey)}&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1`}
              title={`${activeHero.title} trailer preview`}
              allow="autoplay; encrypted-media; picture-in-picture"
              tabIndex={-1}
              onLoad={registerYouTubeIframeListener}
              className="h-full w-full scale-[1.24] border-0 pointer-events-none"
            />
          </div>
        )}

        {/* Cinema Edge Scrims */}
        <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-[#09090D] via-[#09090D]/65 to-transparent" />
        <div className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-t from-[#09090D] via-[#09090D]/30 to-[#09090D]/45" />

        {/* Foreground Billboard Content */}
        <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-10 pb-8 sm:pb-10 pt-16">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8">
            <div className="max-w-2xl">
              <div key={activeHero.id} className="animate-hero-content-in">
                <p className="text-xs sm:text-[13px] font-medium text-zinc-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[#F41E83] font-bold uppercase tracking-wider text-[11px]">
                    {activeHero.kind === 'movie' ? t.hero.movie : t.hero.series}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeHero.year}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeHero.genres[0]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeHero.country}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeHero.durationLabel}</span>
                </p>

                <h1
                  title={activeHero.title}
                  className="mt-2 font-display text-3xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight text-white leading-[1.06] line-clamp-2 [text-wrap:balance]"
                >
                  {formatCompactSliderTitle(activeHero.title, 40)}
                </h1>

                <p className="mt-3 max-w-xl text-sm sm:text-[15px] text-zinc-300 leading-relaxed line-clamp-2 sm:line-clamp-3">
                  {language === 'sw' ? activeHero.synopsisSw : activeHero.synopsisEn}
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenDetails(activeHero)}
                    className="inline-flex items-center gap-2 rounded-md bg-white hover:bg-zinc-200 px-6 py-3 text-sm font-bold text-[#09090D] whitespace-nowrap shrink-0 min-h-[44px] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>{t.hero.watchNow}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      trackTrailerView(activeHero);
                      setTrailerItem(activeHero);
                    }}
                    className="inline-flex items-center gap-2 rounded-md bg-white/15 hover:bg-white/25 backdrop-blur-md px-5 py-3 text-sm font-semibold text-white whitespace-nowrap shrink-0 min-h-[44px] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    <Film className="h-4 w-4" />
                    <span>{language === 'sw' ? 'Trailer' : 'Trailer'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleSave(activeHero.id)}
                    aria-label={isHeroSaved ? t.hero.inMyList : t.hero.addToList}
                    className="inline-flex items-center gap-2 rounded-md bg-white/10 hover:bg-white/20 backdrop-blur-md px-4 py-3 text-sm font-medium text-zinc-100 whitespace-nowrap shrink-0 min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {isHeroSaved ? (
                      <Check className="h-4 w-4 text-[#F41E83]" />
                    ) : (
                      <Bookmark className="h-4 w-4" />
                    )}
                    <span>{isHeroSaved ? t.hero.inMyList : t.hero.addToList}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenDetails(activeHero)}
                    aria-label={t.hero.details}
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-3 text-sm font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0 min-h-[44px] transition-colors"
                  >
                    <Info className="h-4 w-4" />
                    <span className="hidden sm:inline">{t.hero.details}</span>
                  </button>
                </div>
              </div>

              {/* Progress Bar Indicators + Controls */}
              <div className="mt-7 flex items-center gap-4">
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Featured slides">
                  {featuredItems.map((item, idx) => {
                    const isActive = idx === heroIndex;
                    const isCompleted = idx < heroIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        aria-label={`Featured ${item.title}`}
                        onClick={() => setHeroIndex(idx)}
                        className={`relative h-1 rounded-full overflow-hidden transition-[width,background-color] duration-300 bg-white/25 hover:bg-white/45 ${
                          isActive ? 'w-12 sm:w-14' : 'w-4 sm:w-5'
                        }`}
                      >
                        {isActive && (
                          <span
                            className="absolute inset-y-0 left-0 rounded-full bg-white transition-[width] duration-150 ease-linear"
                            style={{ width: `${slideProgressPct}%` }}
                          />
                        )}
                        {isCompleted && (
                          <span className="absolute inset-0 rounded-full bg-white/60" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  {activePreviewYoutubeKey && previewIframeReady && (
                    <button
                      type="button"
                      onClick={toggleHeroPreviewMute}
                      aria-label={previewMuted ? 'Unmute trailer preview' : 'Mute trailer preview'}
                      title={previewMuted ? 'Unmute preview' : 'Mute preview'}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 border border-white/15 text-white transition-colors"
                    >
                      {previewMuted ? (
                        <VolumeX className="h-3.5 w-3.5 text-zinc-200" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-[#F41E83]" />
                      )}
                    </button>
                  )}

                  {featuredItems.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setHeroIndex((prev) => (prev - 1 + featuredItems.length) % featuredItems.length)
                        }
                        aria-label="Previous slide"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white transition-colors"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroIndex((prev) => (prev + 1) % featuredItems.length)}
                        aria-label="Next slide"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-black/50 hover:bg-black/80 border border-white/15 text-white transition-colors"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Subtle Up Next Poster Thumbs (Desktop) */}
            {sideSpotlightItems.length > 0 && (
              <div className="hidden lg:flex items-end gap-2.5 shrink-0">
                {sideSpotlightItems.map(({ item, idx }) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setHeroIndex(idx)}
                    aria-label={`Preview ${item.title}`}
                    className="group relative w-[86px] aspect-[2/3] overflow-hidden rounded-md bg-[#121218] ring-1 ring-white/20 hover:ring-white/60 transition-all duration-200 hover:-translate-y-1 shadow-xl"
                  >
                    <PosterVisual item={item} variant="poster" priority />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                    <span className="absolute bottom-1.5 inset-x-1.5 text-[10px] font-semibold text-white line-clamp-1 text-left">
                      {item.title}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {showTanzaniaAds && (
            <div className="mt-5 pt-2">
              <TanzaniaLeaderboardSlider728x90
                visible={showTanzaniaAds}
                language={language}
                placement="home_hero_slider_728x90"
              />
            </div>
          )}
        </div>

        {/* Full-Width Bottom Progress Bar (trailer plays until this line completes, 60s or 30s for short trailers) */}
        {featuredItems.length > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-white/15"
          >
            <div
              className="h-full bg-gradient-to-r from-[#F41E83] via-[#F41E83] to-[#FF7A1A] transition-[width] duration-150 ease-linear"
              style={{ width: `${slideProgressPct}%` }}
            />
          </div>
        )}
      </section>

      {/* Clean Genre & Region Navigation Strip */}
      <section
        aria-label="Browse Categories"
        className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 border-b border-white/8 pb-5 space-y-4"
      >
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => onNavigate('cast')}
            className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] hover:bg-[#F41E83]/18 border border-white/12 hover:border-[#F41E83]/45 px-3.5 py-2 text-xs sm:text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
          >
            <Users className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
            <span>{t.nav.cast}</span>
          </button>
          {autoCategories.map(({ genre }) => (
            <button
              key={genre}
              type="button"
              onClick={() => onSelectGenre(genre)}
              className="rounded-md bg-white/[0.04] hover:bg-white/[0.10] border border-white/8 hover:border-white/20 px-3.5 py-2 text-xs sm:text-[13px] font-medium text-zinc-200 hover:text-white whitespace-nowrap shrink-0 transition-colors"
            >
              {genre}
            </button>
          ))}
          {adultThemeItems.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectGenre(ADULT_THEME_LABEL)}
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/35 px-3.5 py-2 text-xs sm:text-[13px] font-semibold text-amber-200 hover:text-white whitespace-nowrap shrink-0 transition-colors"
            >
              {!isAgeVerified && <Lock className="h-3.5 w-3.5 text-amber-400" />}
              <span>{ADULT_THEME_LABEL}</span>
            </button>
          )}
          <span aria-hidden="true" className="h-4 w-px bg-white/12 mx-1 shrink-0" />
          {countryHubs.map((country) => (
            <button
              key={country}
              type="button"
              onClick={() => onSelectCountry(country)}
              className="rounded-md px-3 py-2 text-xs sm:text-[13px] font-medium text-zinc-400 hover:text-white hover:bg-white/[0.05] whitespace-nowrap shrink-0 transition-colors"
            >
              {country}
            </button>
          ))}
        </div>

        {/* Quiet Editorial Studio Row (Unboxed) */}
        <div className="overflow-hidden pointer-events-none select-none opacity-60">
          <div className="flex w-max animate-studio-marquee items-center gap-10">
            {[...MOVIE_COMPANIES, ...MOVIE_COMPANIES].map((studio, idx) => (
              <div key={`${studio.id}-${idx}`} className="shrink-0">
                <StudioLogoRenderer id={studio.id} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Cinema Poster Rails */}
      <div className="mx-auto max-w-[1440px] space-y-10 relative z-20">
        {baynithOriginalsItems.length > 0 && (
          <HorizontalRail
            title="Baynith Cinema · NeliPlay Originals"
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {baynithOriginalsItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        <TanzaniaBannerAdStrip
          visible={showTanzaniaAds}
          language={language}
          placement="home_mid_banner"
          className="px-4 sm:px-6 lg:px-10 max-w-5xl mx-auto"
        />

        {continueItems.length > 0 && (
          <section className="group/rail relative">
            <div className="mb-3 flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
              <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
                {t.sections.continueWatching}
              </h2>
              <button
                type="button"
                onClick={onClearContinueWatching}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-rose-400 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{language === 'sw' ? 'Futa Zote' : 'Clear All'}</span>
              </button>
            </div>
            <div className="flex gap-3 sm:gap-3.5 overflow-x-auto no-scrollbar scroll-smooth px-4 sm:px-6 lg:px-10 snap-x snap-mandatory">
              {continueItems.map(({ media, entry }) => (
                <div
                  key={`${media.id}-${entry.episodeId || 'movie'}`}
                  className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start"
                >
                  <MediaCard
                    item={media}
                    catalog={catalog}
                    language={language}
                    isSaved={savedIds.includes(media.id)}
                    progress={entry}
                    onOpenDetails={onOpenDetails}
                    onPlay={onPlay}
                    onToggleSave={onToggleSave}
                    onRemoveProgress={onRemoveContinueItem}
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {recommendedItems.length > 0 && (
          <HorizontalRail
            title={language === 'sw' ? 'Zilizopendekezwa Kwako Leo' : 'Recommended For You'}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {recommendedItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {trendingTop.length > 0 && (
          <HorizontalRail
            title={t.sections.mostWatched}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {trendingTop.map((item, idx) => (
              <div key={item.id} className="w-[46vw] min-[400px]:w-[39vw] sm:w-[168px] lg:w-[184px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  rankNumber={idx + 1}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {recentlyAddedItems.length > 0 && (
          <HorizontalRail
            title={
              language === 'sw'
                ? `${t.sections.recentlyAdded} · Mpya Kwenye App`
                : `${t.sections.recentlyAdded} · What's New`
            }
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {recentlyAddedItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {topOfWeekItems.length > 0 && (
          <HorizontalRail
            title={t.sections.topOfWeek}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {topOfWeekItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {/* Auto-Generated Single Main Genre Rails (No duplicate movie across genres) */}
        {autoCategories.map(({ genre, items }) =>
          items.length > 0 ? (
            <HorizontalRail
              key={genre}
              title={genre}
              actionLabel={t.sections.seeAll}
              onAction={() => onSelectGenre(genre)}
            >
              {items.map((item) => (
                <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                  <MediaCard
                    item={item}
                    catalog={catalog}
                    language={language}
                    isSaved={savedIds.includes(item.id)}
                    onOpenDetails={onOpenDetails}
                    onPlay={onPlay}
                    onToggleSave={onToggleSave}
                  />
                </div>
              ))}
            </HorizontalRail>
          ) : null
        )}

        {narratedItems.length > 0 && (
          <HorizontalRail
            title={t.sections.swahiliNarrated}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('movies')}
          >
            {narratedItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {shortDramaItems.length > 0 && (
          <HorizontalRail
            title={t.sections.shortDramas}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('short_drama')}
          >
            {shortDramaItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {animeItems.length > 0 && (
          <HorizontalRail
            title={t.sections.anime}
            actionLabel={t.sections.seeAll}
            onAction={() => onNavigate('anime')}
          >
            {animeItems.map((item) => (
              <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                <MediaCard
                  item={item}
                  catalog={catalog}
                  language={language}
                  isSaved={savedIds.includes(item.id)}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onToggleSave={onToggleSave}
                />
              </div>
            ))}
          </HorizontalRail>
        )}

        {adultThemeItems.length > 0 && (
          <section className="space-y-3">
            {!isAgeVerified && (
              <div className="mx-4 sm:mx-6 lg:mx-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-amber-400 shrink-0" />
                  <span>
                    {language === 'sw'
                      ? 'Sehemu ya Adult Theme (18+) imefungwa kwa usalama. Thibitisha umri wako kufungua.'
                      : 'Adult Theme (18+) mature cinema is locked for safety. Verify your age to unlock.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onRequestAgeVerify?.()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-black transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>{language === 'sw' ? 'Thibitisha 18+' : 'Verify 18+'}</span>
                </button>
              </div>
            )}
            <HorizontalRail
              title={
                language === 'sw'
                  ? 'Adult Theme (18+) · Filamu za Watu Wazima'
                  : 'Adult Theme (18+) · Mature Cinema'
              }
              actionLabel={t.sections.seeAll}
              onAction={() => onSelectGenre(ADULT_THEME_LABEL)}
            >
              {adultThemeItems.map((item) => (
                <div key={item.id} className="w-[41vw] min-[400px]:w-[34vw] sm:w-[148px] md:w-[156px] lg:w-[164px] xl:w-[174px] shrink-0 snap-start">
                  <MediaCard
                    item={item}
                    catalog={catalog}
                    language={language}
                    isSaved={savedIds.includes(item.id)}
                    onOpenDetails={onOpenDetails}
                    onPlay={onPlay}
                    onToggleSave={onToggleSave}
                  />
                </div>
              ))}
            </HorizontalRail>
          </section>
        )}

        <TanzaniaShowcasePair
          visible={showTanzaniaAds}
          language={language}
          placement="home_showcase"
          className="px-4 sm:px-6 lg:px-10"
        />

        {/* Live TV Channels Rail */}
        <HorizontalRail
          title={t.sections.liveChannels}
          actionLabel={t.sections.seeAll}
          onAction={() => onNavigate('live')}
        >
          {liveChannels.map((channel) => (
            <button
              key={channel.id}
              type="button"
              onClick={() => onSelectChannel(channel.id)}
              className="group w-[68vw] min-[420px]:w-[56vw] sm:w-[220px] lg:w-[240px] shrink-0 snap-start text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] rounded-lg"
            >
              <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#16161B] border border-white/8 transition-colors group-hover:border-white/25">
                <img
                  src={channel.previewImage}
                  alt={channel.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain bg-[#181820] p-4"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-white">
                  <Radio className="h-2.5 w-2.5" />
                  LIVE
                </span>
                <div className="absolute bottom-2 left-2.5 right-2.5">
                  <p className="font-display text-xs sm:text-sm font-bold text-white truncate">
                    {channel.name}
                  </p>
                  <p className="text-[11px] text-zinc-300 truncate">
                    {language === 'sw' ? channel.currentShowSw : channel.currentShowEn}
                  </p>
                </div>
              </div>
            </button>
          ))}
        </HorizontalRail>
      </div>

      {trailerItem && (
        <TrailerModal
          item={trailerItem}
          language={language}
          onPlayMovie={(movie) => onPlay(movie)}
          onOpenDetails={onOpenDetails}
          onClose={() => setTrailerItem(null)}
        />
      )}
    </div>
  );
};
