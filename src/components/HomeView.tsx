import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Info,
  Layers,
  Play,
  Radio,
  Sparkles,
  Star,
  Trash2,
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
import { NELIPLAY_LOGO_WORD, NeliLogoMark, PosterVisual } from './BrandMark';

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
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
            <path fill="#B1060F" d="M4 2h4.2l7.6 20H11.6L4 2z" />
            <path fill="#E50914" d="M4 2h4.2v20H4V2zm11.8 0H20v20h-4.2V2z" />
          </svg>
          <span className="font-display text-xs font-extrabold tracking-wider text-[#E50914]">
            NETFLIX
          </span>
        </div>
      );
    case 'disney':
      return (
        <div className="flex items-center gap-1.5">
          <svg viewBox="0 0 36 22" className="h-5 w-7 shrink-0" aria-hidden="true">
            <path
              d="M3 16 C12 2, 26 2, 33 13"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="29" cy="6" r="1.5" fill="#7DD3FC" />
          </svg>
          <span className="font-display text-xs font-extrabold tracking-tight text-white">
            Disney<span className="text-[#38BDF8]">+</span>
          </span>
        </div>
      );
    case 'prime':
      return (
        <div className="flex flex-col items-center justify-center leading-none">
          <span className="font-display text-[11px] font-bold tracking-tight text-white">
            prime <span className="text-[#00A8E1]">video</span>
          </span>
          <svg viewBox="0 0 48 10" className="h-2.5 w-12 -mt-0.5" aria-hidden="true">
            <path
              d="M6 2 Q24 9 41 2"
              fill="none"
              stroke="#00A8E1"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path d="M38 1 L43 2 L40 6" fill="none" stroke="#00A8E1" strokeWidth="1.8" />
          </svg>
        </div>
      );
    case 'hulu':
      return (
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#1CE783]" />
          <span className="font-display text-sm font-black tracking-tight text-[#1CE783]">
            hulu
          </span>
        </div>
      );
    case 'apple':
      return (
        <div className="flex items-center gap-1.5 text-white">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current shrink-0" aria-hidden="true">
            <path d="M16.4 12.7c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.6 0-1.6-.8-2.7-.7-1.4 0-2.6.8-3.3 2-.1.1-1.6 3.5.3 6.5.7 1.1 1.6 2.3 2.7 2.2 1.1 0 1.5-.7 2.8-.7 1.3 0 1.7.7 2.8.7 1.2 0 1.9-1.1 2.6-2.2.8-1.2 1.1-2.4 1.2-2.4-.1 0-2.1-.8-2.1-3.4zM14.3 6.5c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 2-.5 2.5-1.2z" />
          </svg>
          <span className="font-display text-xs font-bold tracking-tight">tv+</span>
        </div>
      );
    case 'hbo':
      return (
        <div className="flex items-center gap-1.5">
          <span className="font-display text-sm font-black tracking-tighter text-white">HBO</span>
          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-zinc-200">
            MAX
          </span>
        </div>
      );
    case 'warner':
      return (
        <div className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
            <path
              d="M4 4h16v8c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V4z"
              fill="#1D4ED8"
              stroke="#FACC15"
              strokeWidth="1.5"
            />
            <text
              x="12"
              y="15"
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="bold"
              fill="#FACC15"
            >
              WB
            </text>
          </svg>
          <span className="font-display text-xs font-bold text-zinc-100">Warner Bros</span>
        </div>
      );
    case 'sony':
      return (
        <div className="flex items-center gap-2">
          <span className="h-4 w-4 rounded-sm bg-gradient-to-br from-sky-400 to-indigo-600 inline-block shrink-0" />
          <span className="font-display text-xs font-extrabold tracking-widest text-white">
            SONY
          </span>
        </div>
      );
    case 'paramount':
      return (
        <div className="flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
            <path d="M12 4L3 20h18L12 4z" fill="#2563EB" />
            <circle cx="12" cy="8" r="1.2" fill="#FFFFFF" />
          </svg>
          <span className="font-display text-xs font-bold text-zinc-100">Paramount+</span>
        </div>
      );
    case 'neliplay':
    default:
      return (
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-20 shrink-0 items-center justify-center overflow-hidden rounded bg-white px-1.5">
            <img
              src={NELIPLAY_LOGO_WORD}
              alt="NeliPlay"
              draggable={false}
              className="h-14 w-auto max-w-none object-contain"
            />
          </span>
          <span className="text-[11px] font-semibold text-[#F41E83]">Swahili</span>
        </div>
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

  const [heroIndex, setHeroIndex] = useState(0);

  useEffect(() => {
    setHeroIndex((prev) => (prev >= featuredItems.length ? 0 : prev));
  }, [featuredItems.length]);

  useEffect(() => {
    if (featuredItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % featuredItems.length);
    }, 8500);
    return () => window.clearInterval(timer);
  }, [featuredItems.length]);

  const activeHero = featuredItems[heroIndex] || catalog[0];
  const isHeroSaved = savedIds.includes(activeHero.id);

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
            {/* Left: Framed Compact Cinema Slider */}
            <div className="lg:col-span-8 relative overflow-hidden rounded-2xl border border-white/10 bg-[#121218] shadow-2xl min-h-[300px] sm:min-h-[385px] lg:min-h-[435px] flex flex-col justify-end">
              <PosterVisual
                item={activeHero}
                variant="backdrop"
                priority
                className="absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-500"
              />

              <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A0F]/95 via-[#0A0A0F]/60 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0F] via-[#0A0A0F]/25 to-transparent" />

              {/* Top Controls Row inside Slider */}
              <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 border border-white/10">
                  <NeliLogoMark size={16} className="rounded" />
                  <span className="text-[11px] font-medium text-zinc-200 font-mono-tabular">
                    {activeHero.contentId}
                  </span>
                </div>

                {featuredItems.length > 1 && (
                  <div className="flex items-center gap-1.5">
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
                  </div>
                )}
              </div>

              {/* Hero Copy & CTAs */}
              <div className="relative z-10 p-5 sm:p-7 lg:p-8 max-w-xl">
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

                <div className="mt-5 flex items-center gap-1.5">
                  {featuredItems.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setHeroIndex(idx)}
                      aria-label={`Featured ${item.title}`}
                      className={`h-1 rounded-full transition-all duration-200 ${
                        idx === heroIndex
                          ? 'w-7 bg-[#F41E83]'
                          : 'w-2.5 bg-white/30 hover:bg-white/55'
                      }`}
                    />
                  ))}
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
    </div>
  );
};
