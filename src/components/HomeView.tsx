import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Globe2,
  Info,
  Layers,
  Play,
  Radio,
  Sparkles,
  Star,
  Trash2,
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
import { COUNTRY_OPTIONS, GENRE_OPTIONS, countryToDemonym } from '../data/catalog';
import {
  TmdbDiscoverySignal,
  dailySeededShuffle,
  filterFreshContinueWatching,
  getDailyHeroLineup,
  getRecommendedMovies,
} from '../lib/recommendations';
import { MediaCard, getVideoAudioBadge } from './MediaCard';
import { NeliBrandWordmark, NeliLogoMark, PosterVisual } from './BrandMark';
import { TrailerModal } from './TrailerModal';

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
  tmdbSignal?: TmdbDiscoverySignal;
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
  tmdbSignal,
}) => {
  const t = UI_COPY[language];

  // Daily-rotated + TMDB latest-movie Hero Slider lineup
  const featuredItems = useMemo(
    () => getDailyHeroLineup(catalog, watchProgress, savedIds, 9, tmdbSignal),
    [catalog, savedIds, tmdbSignal, watchProgress]
  );

  const HERO_SLIDE_DURATION_MS = 8500;
  const HERO_HOVER_TRAILER_DELAY_MS = 3000;
  const [heroIndex, setHeroIndex] = useState(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);
  const [trailerItem, setTrailerItem] = useState<MediaItem | null>(null);
  const [previewYoutubeKeys, setPreviewYoutubeKeys] = useState<string[]>([]);
  const [previewKeyIdx, setPreviewKeyIdx] = useState(0);
  const [previewIframeReady, setPreviewIframeReady] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);
  const trailerPreviewCacheRef = useRef<Map<string, string[]>>(new Map());
  const previewIframeRef = useRef<HTMLIFrameElement | null>(null);
  const isHeroPaused = isHeroHovered || Boolean(trailerItem);

  useEffect(() => {
    setHeroIndex((prev) => (prev >= featuredItems.length ? 0 : prev));
  }, [featuredItems.length]);

  useEffect(() => {
    if (featuredItems.length <= 1 || isHeroPaused) return undefined;
    const timer = window.setTimeout(() => {
      setHeroIndex((prev) => (prev + 1) % featuredItems.length);
    }, HERO_SLIDE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [featuredItems.length, heroIndex, isHeroPaused]);

  const activeHero = featuredItems[heroIndex] || catalog[0];
  const isHeroSaved = savedIds.includes(activeHero.id);
  const activePreviewYoutubeKey = previewYoutubeKeys[previewKeyIdx] || null;

  // After 3 seconds of hovering over the active hero banner, auto-load a muted background trailer preview
  useEffect(() => {
    setPreviewYoutubeKeys([]);
    setPreviewKeyIdx(0);
    setPreviewIframeReady(false);
    setPreviewMuted(true);

    if (!isHeroHovered || Boolean(trailerItem) || !activeHero) {
      return undefined;
    }

    let cancelled = false;
    const cacheKey = `${activeHero.kind}:${activeHero.tmdbId || activeHero.id}:${activeHero.year}`;

    const timer = window.setTimeout(() => {
      const cachedKeys = trailerPreviewCacheRef.current.get(cacheKey);
      if (cachedKeys) {
        if (!cancelled && cachedKeys.length > 0) {
          setPreviewYoutubeKeys(cachedKeys);
          setPreviewKeyIdx(0);
        }
        return;
      }

      const params = new URLSearchParams({
        kind: activeHero.kind,
        title: activeHero.title,
        year: String(activeHero.year),
      });
      if (activeHero.tmdbId) params.set('tmdbId', String(activeHero.tmdbId));

      fetch(`/api/tmdb/trailer?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { youtubeKeys?: string[]; youtubeKey?: string | null } | null) => {
          if (cancelled || !data) return;
          const keys = Array.from(
            new Set([
              ...(Array.isArray(data.youtubeKeys) ? data.youtubeKeys : []),
              ...(data.youtubeKey ? [data.youtubeKey] : []),
            ].filter(Boolean))
          );
          trailerPreviewCacheRef.current.set(cacheKey, keys);
          if (keys.length > 0) {
            setPreviewYoutubeKeys(keys);
            setPreviewKeyIdx(0);
          }
        })
        .catch(() => {
          // Silently stay on poster backdrop if trailer lookup fails
        });
    }, HERO_HOVER_TRAILER_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeHero, isHeroHovered, trailerItem]);

  // Rotate to next YouTube candidate or revert cleanly to backdrop if embed playback is blocked (100/101/150)
  useEffect(() => {
    if (!activePreviewYoutubeKey) return undefined;

    const handleYtMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube.com')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onError' && (data.info === 100 || data.info === 101 || data.info === 150)) {
          setPreviewIframeReady(false);
          setPreviewKeyIdx((prev) => prev + 1);
        }
      } catch {
        // Ignore non-JSON YouTube messages
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [activePreviewYoutubeKey]);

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
        .filter((item) => item.sourceProvider === 'hongniu' || item.isNew)
        .slice()
        .sort((a, b) => (b.updatedAt || b.year) - (a.updatedAt || a.year))
        .slice(0, 16),
    [catalog]
  );

  const countryHubs = COUNTRY_OPTIONS.filter((c) => c !== 'All').slice(0, 7);

  // Auto Categories dynamically generated from single Main Genre
  const autoCategories = useMemo(
    () =>
      GENRE_OPTIONS.filter((g) => g !== 'All').map((genre) => ({
        genre,
        items: dailySeededShuffle(
          catalog.filter((item) => item.genres[0] === genre),
          `genre-${genre}`
        ),
      })),
    [catalog]
  );

  return (
    <div className="space-y-8 pb-12 select-none">
      {/* Compact Split Hero Slider + Unique Side Movie Posters */}
      <section aria-label="Featured" className="pt-[calc(4rem+env(safe-area-inset-top,0px))] md:pt-20 bg-[#0A0A0F]">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left: Framed Compact Cinema Slider with Smooth Cross-Fade */}
            <div
              onMouseEnter={() => setIsHeroHovered(true)}
              onMouseLeave={() => setIsHeroHovered(false)}
              className="lg:col-span-8 relative overflow-hidden rounded-2xl border border-white/10 bg-[#121218] shadow-2xl min-h-[300px] sm:min-h-[385px] lg:min-h-[435px] flex flex-col justify-end"
            >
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

              {activePreviewYoutubeKey && (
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
                    onLoad={() => setPreviewIframeReady(true)}
                    className="h-full w-full scale-[1.24] border-0 pointer-events-none"
                  />
                </div>
              )}

              <div className="absolute inset-0 z-[1] bg-gradient-to-r from-[#0A0A0F]/95 via-[#0A0A0F]/60 to-transparent" />
              <div className="absolute inset-0 z-[1] bg-gradient-to-t from-[#0A0A0F] via-[#0A0A0F]/25 to-transparent" />

              {/* Top Controls Row inside Slider */}
              <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 border border-white/10">
                  <NeliLogoMark size={16} className="rounded" />
                  <span className="text-[11px] font-medium text-zinc-200 font-mono-tabular">
                    {activeHero.contentId}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {activePreviewYoutubeKey && previewIframeReady && (
                    <button
                      type="button"
                      onClick={toggleHeroPreviewMute}
                      aria-label={previewMuted ? 'Unmute trailer preview' : 'Mute trailer preview'}
                      title={previewMuted ? 'Unmute preview' : 'Mute preview'}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 hover:bg-black/90 border border-white/15 text-white transition-colors"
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
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 hover:bg-black/90 border border-white/15 text-white transition-colors"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroIndex((prev) => (prev + 1) % featuredItems.length)}
                        aria-label="Next slide"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-black/65 hover:bg-black/90 border border-white/15 text-white transition-colors"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Hero Copy & CTAs */}
              <div className="relative z-10 p-5 sm:p-7 lg:p-8 max-w-xl">
                <div key={activeHero.id} className="animate-hero-content-in">
                  <p className="text-xs font-semibold text-zinc-300">
                    <span className="text-[#F41E83] font-bold">
                      {activeHero.kind === 'movie' ? t.hero.movie : t.hero.series}
                    </span>
                    {' · '}
                    {activeHero.country}
                    {' · '}
                    {activeHero.genres[0]}
                    {' · '}
                    {activeHero.year}
                    {' · '}
                    {activeHero.durationLabel}
                  </p>

                  <h1
                    title={activeHero.title}
                    className="mt-1.5 font-display text-2xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight text-white leading-tight line-clamp-1 sm:line-clamp-2 [text-wrap:balance]"
                  >
                    {formatCompactSliderTitle(activeHero.title)}
                  </h1>

                  <p className="mt-2 text-xs sm:text-sm text-zinc-300 leading-relaxed line-clamp-2 sm:line-clamp-3">
                    {language === 'sw' ? activeHero.synopsisSw : activeHero.synopsisEn}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenDetails(activeHero)}
                      className="inline-flex items-center gap-2 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 min-h-[40px] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <Play className="h-4 w-4 fill-white" />
                      <span>{t.hero.watchNow}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTrailerItem(activeHero)}
                      className="inline-flex items-center gap-2 rounded-md bg-white/15 hover:bg-white/25 border border-white/20 backdrop-blur-md px-4 py-2.5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 min-h-[40px] transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <Film className="h-4 w-4 text-[#FF7A1A]" />
                      <span>{language === 'sw' ? 'Tazama Trailer' : 'Play Trailer'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSave(activeHero.id)}
                      className="inline-flex items-center gap-2 rounded-md bg-white/12 hover:bg-white/20 backdrop-blur-md px-4 py-2.5 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 min-h-[40px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
                      className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2.5 text-xs sm:text-sm font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0 min-h-[40px] transition-colors"
                    >
                      <Info className="h-4 w-4" />
                      <span>{t.hero.details}</span>
                    </button>
                  </div>
                </div>

                {/* Progress Bar Slide Indicators */}
                <div className="mt-5 flex items-center gap-1.5" role="tablist" aria-label="Featured slides">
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
                        className={`relative h-1.5 rounded-full overflow-hidden transition-[width,background-color] duration-300 bg-white/25 hover:bg-white/45 ${
                          isActive ? 'w-12 sm:w-14' : 'w-4 sm:w-5'
                        }`}
                      >
                        {isActive && (
                          <span
                            key={`progress-${heroIndex}`}
                            className="absolute inset-0 origin-left rounded-full bg-gradient-to-r from-[#FF7A1A] to-[#F41E83]"
                            style={{
                              animation: `neliHeroProgress ${HERO_SLIDE_DURATION_MS}ms linear forwards`,
                              animationPlayState: isHeroPaused ? 'paused' : 'running',
                            }}
                          />
                        )}
                        {isCompleted && (
                          <span className="absolute inset-0 rounded-full bg-white/65" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Unique Interactive Spotlight Movie Posters Beside Slider */}
            <aside
              aria-label="Spotlight Movies"
              className="lg:col-span-4 rounded-2xl border border-white/10 bg-[#111118] p-3.5 sm:p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#F41E83]" />
                  <h2 className="font-display text-sm font-bold text-white">
                    {language === 'sw' ? 'Zinazofuata Leo' : 'Today’s Spotlight'}
                  </h2>
                </div>
                <span className="text-[11px] font-medium text-zinc-400">
                  {heroIndex + 1} / {featuredItems.length}
                </span>
              </div>

              <div className="flex overflow-x-auto no-scrollbar snap-x snap-mandatory sm:grid sm:grid-cols-3 lg:grid-cols-1 gap-2.5 flex-1">
                {sideSpotlightItems.map(({ item, idx }) => {
                  const badge = getVideoAudioBadge(item, catalog);
                  return (
                    <div
                      key={item.id}
                      className="group relative w-[225px] sm:w-auto shrink-0 snap-start flex flex-row sm:flex-col lg:flex-row items-center sm:items-stretch lg:items-center gap-2.5 rounded-xl bg-[#171720] hover:bg-[#1E1E2A] border border-white/8 hover:border-[#F41E83]/50 p-2 transition-all cursor-pointer"
                      onClick={() => setHeroIndex(idx)}
                    >
                      {/* Portrait Poster Thumbnail */}
                      <div className="relative w-14 aspect-[9/16] sm:w-full lg:w-16 lg:h-24 shrink-0 overflow-hidden rounded-lg bg-[#101016] ring-1 ring-white/10">
                        <PosterVisual item={item} variant="poster" priority />
                        <span
                          className={`absolute top-1 right-1 rounded px-1 py-0.5 text-[8px] font-extrabold uppercase ${
                            badge.tone === 'dub'
                              ? 'bg-[#0099FF] text-white'
                              : badge.tone === 'sw'
                              ? 'bg-[#F41E83] text-white'
                              : 'bg-black/80 text-zinc-100'
                          }`}
                        >
                          {badge.label.replace(' ONLY', '')}
                        </span>
                      </div>

                      {/* Metadata & Direct Watch Trigger */}
                      <div className="min-w-0 flex-1 flex flex-col justify-between py-0.5">
                        <div>
                          <p className="font-display text-xs sm:text-sm font-bold text-white group-hover:text-[#F41E83] transition-colors line-clamp-1">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[10px] sm:text-[11px] text-zinc-400 truncate">
                            {item.year} · {item.genres[0]}
                          </p>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono-tabular text-zinc-300">
                            <Star className="h-3 w-3 fill-[#FF7A1A] text-[#FF7A1A]" />
                            {item.rating.toFixed(1)}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenDetails(item);
                            }}
                            aria-label={`Watch ${item.title}`}
                            className="inline-flex items-center gap-1 rounded bg-white/10 hover:bg-[#F41E83] px-2 py-1 text-[10px] font-bold text-white transition-colors"
                          >
                            <Play className="h-2.5 w-2.5 fill-white" />
                            <span>Watch</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* Studio Companies Marquee with Real Logos (Unclickable) */}
      <section aria-label="Movie Studios" className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <div className="overflow-hidden rounded-lg bg-[#111116] py-2.5 border border-white/6 pointer-events-none select-none">
          <div className="flex w-max animate-studio-marquee gap-3.5 px-4">
            {[...MOVIE_COMPANIES, ...MOVIE_COMPANIES].map((studio, idx) => (
              <div
                key={`${studio.id}-${idx}`}
                className="flex h-11 w-44 shrink-0 items-center justify-center rounded-md bg-[#16161D] px-3 border border-white/5"
              >
                <StudioLogoRenderer id={studio.id} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Auto Categories Strip (Dynamically built from Main Genres) */}
      <section
        aria-label="Auto Categories"
        className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#F41E83]" />
            <span>{language === 'sw' ? 'Kategoria za Filamu' : 'Browse Categories'}</span>
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('movies')}
            className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-zinc-400 hover:text-white transition-colors"
          >
            <span>{t.sections.seeAll}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {autoCategories.map(({ genre, items }) => (
            <button
              key={genre}
              type="button"
              onClick={() => onSelectGenre(genre)}
              className="group inline-flex items-center gap-2 rounded-lg bg-[#14141C] hover:bg-[#1E1E29] border border-white/10 hover:border-[#F41E83]/60 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <span className="group-hover:text-[#F41E83] transition-colors">{genre}</span>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono-tabular text-zinc-300">
                {items.length}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Browse by Country Strip */}
      <section
        aria-label={t.sections.browseByCountry}
        className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10"
      >
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-zinc-400" />
            <span>{t.sections.browseByCountry}</span>
          </h2>
        </div>
        <div className="grid grid-cols-2 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {countryHubs.map((country) => (
            <button
              key={country}
              type="button"
              onClick={() => onSelectCountry(country)}
              className="group flex flex-col justify-between rounded-lg bg-[#13131A] hover:bg-[#1B1B24] border border-white/8 hover:border-white/20 p-3 text-left transition-colors"
            >
              <span className="font-display text-sm font-bold text-white group-hover:text-[#F41E83] transition-colors">
                {country}
              </span>
              <span className="mt-0.5 text-[11px] text-zinc-400">
                {countryToDemonym(country)} Movies
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Smaller 9:16 Portrait Poster Rails */}
      <div className="mx-auto max-w-[1440px] space-y-8 relative z-20">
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

        {recentlyAddedItems.length > 0 && (
          <HorizontalRail
            title={t.sections.recentlyAdded}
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
                <span className="absolute top-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-mono-tabular text-zinc-200">
                  {channel.contentId}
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
