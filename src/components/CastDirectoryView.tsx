import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clapperboard,
  Film,
  Loader2,
  MapPin,
  Play,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import {
  CastCategoryId,
  CastDirectoryEntry,
  LanguageCode,
  MediaItem,
} from '../types/media';
import { UI_COPY } from '../data/translations';
import { CAST_DIRECTORY, STREAM_DOMAINS, hydrateMediaList } from '../data/catalog';
import { MediaCard } from './MediaCard';
import { AdsterraResponsiveLeaderboard } from './AdsterraAds';

interface CastCategoryMeta {
  id: CastCategoryId;
  labelEn: string;
  labelSw: string;
}

const CAST_CATEGORIES: CastCategoryMeta[] = [
  { id: 'all', labelEn: 'All Cast', labelSw: 'Wote' },
  { id: 'featured', labelEn: 'On NeliPlay Now', labelSw: 'Wapo NeliPlay' },
  { id: 'trending', labelEn: 'Trending Stars', labelSw: 'Maarufu Sasa' },
  { id: 'action', labelEn: 'Action & Thriller', labelSw: 'Action & Kusisimua' },
  { id: 'asian', labelEn: 'Asian & K-Drama', labelSw: 'Asia & K-Drama' },
  { id: 'drama_romance', labelEn: 'Drama & Romance', labelSw: 'Drama & Mapenzi' },
  { id: 'anime', labelEn: 'Anime & Voice', labelSw: 'Anime & Sauti' },
  { id: 'swahili_africa', labelEn: 'Swahili & Africa', labelSw: 'Swahili & Afrika' },
  { id: 'directors', labelEn: 'Directors', labelSw: 'Waongozaji' },
];

interface FilmographyCredit {
  tmdbId: number;
  title: string;
  year: number | null;
  character?: string;
  mediaType: 'movie' | 'series';
  poster?: string;
  rating?: number;
  watchId?: string;
}

interface ActorProfileResponse {
  actor: CastDirectoryEntry;
  playableTitles: unknown[];
  filmography: FilmographyCredit[];
}

interface CastDirectoryViewProps {
  catalog: MediaItem[];
  language: LanguageCode;
  savedIds: string[];
  initialActorName?: string | null;
  initialActorId?: string | null;
  onClearInitialActor?: () => void;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'NP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AVATAR_GRADIENTS = [
  'from-rose-600/80 to-fuchsia-900',
  'from-indigo-600/80 to-slate-900',
  'from-amber-600/80 to-stone-900',
  'from-cyan-600/80 to-slate-900',
  'from-emerald-600/80 to-zinc-900',
];

function pickAvatarGradient(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

export const CastDirectoryView: React.FC<CastDirectoryViewProps> = ({
  catalog,
  language,
  savedIds,
  initialActorName,
  initialActorId,
  onClearInitialActor,
  onOpenDetails,
  onPlay,
  onToggleSave,
}) => {
  const isSw = language === 'sw';
  const t = UI_COPY[language].cast;
  const catalogCopy = UI_COPY[language].catalog;

  const [category, setCategory] = useState<CastCategoryId>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [entries, setEntries] = useState<CastDirectoryEntry[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedProfile, setSelectedProfile] = useState<ActorProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [query]);

  const fetchDirectory = useCallback(
    async (pageNum: number, append: boolean, signal?: AbortSignal) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams({
          category,
          page: String(pageNum),
          limit: '24',
        });
        if (debouncedQuery) params.set('q', debouncedQuery);

        const res = await fetch(`/api/cast?${params.toString()}`, { signal });
        if (!res.ok) throw new Error('Failed to load cast directory');
        const data = (await res.json()) as {
          items?: CastDirectoryEntry[];
          page?: number;
          total?: number;
          hasMore?: boolean;
          categoryCounts?: Record<string, number>;
        };

        const incoming = Array.isArray(data.items) ? data.items : [];
        if (data.categoryCounts) setCategoryCounts(data.categoryCounts);
        setTotal(Number(data.total ?? incoming.length));
        setPage(Number(data.page ?? pageNum));
        setHasMore(Boolean(data.hasMore));

        if (append) {
          setEntries((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...incoming.filter((p) => !seen.has(p.id))];
          });
        } else {
          setEntries(incoming);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [category, debouncedQuery]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchDirectory(1, false, controller.signal);
    return () => controller.abort();
  }, [fetchDirectory]);

  const openActorProfile = useCallback(async (actorId: string, actorName?: string) => {
    setProfileLoading(true);
    setBioExpanded(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      const params = new URLSearchParams();
      if (actorName) params.set('name', actorName);
      const res = await fetch(
        `/api/cast/${encodeURIComponent(actorId)}?${params.toString()}`
      );
      if (!res.ok) throw new Error('Failed to load actor profile');
      const data = (await res.json()) as ActorProfileResponse;
      setSelectedProfile(data);
    } catch {
      if (actorName) {
        setSelectedProfile({
          actor: {
            id: actorId,
            name: actorName,
            roleEn: 'Actor / Cast',
            roleSw: 'Mwigizaji',
            categories: ['all'],
            knownTitles: [],
            playableCount: 0,
          },
          playableTitles: [],
          filmography: [],
        });
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // Open specific actor automatically if navigated from MovieDetailsView / SearchView / URL
  useEffect(() => {
    if (!initialActorName && !initialActorId) return;
    const id =
      initialActorId ||
      `cat-actor-${(initialActorName || 'star').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    openActorProfile(id, initialActorName || undefined);
  }, [initialActorId, initialActorName, openActorProfile]);

  const hydratedPlayableTitles = useMemo(() => {
    if (!selectedProfile?.playableTitles?.length) return [];
    return hydrateMediaList(
      selectedProfile.playableTitles as Parameters<typeof hydrateMediaList>[0],
      CAST_DIRECTORY,
      STREAM_DOMAINS
    );
  }, [selectedProfile?.playableTitles]);

  const handleOpenCreditByWatchId = useCallback(
    async (watchId: string) => {
      const local = catalog.find(
        (m) => m.watchId.toLowerCase() === watchId.toLowerCase() || m.id === watchId
      );
      if (local) {
        onOpenDetails(local);
        return;
      }
      try {
        const res = await fetch(`/api/catalog/item/${encodeURIComponent(watchId)}`);
        if (!res.ok) return;
        const payload = (await res.json()) as {
          item?: Parameters<typeof hydrateMediaList>[0][0];
        };
        if (payload.item) {
          const [hydrated] = hydrateMediaList([payload.item], CAST_DIRECTORY, STREAM_DOMAINS);
          if (hydrated) onOpenDetails(hydrated);
        }
      } catch {
        // Ignore network error
      }
    },
    [catalog, onOpenDetails]
  );

  // Selected Actor Profile Detail View
  if (profileLoading || selectedProfile) {
    const actor = selectedProfile?.actor;
    return (
      <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-14 space-y-8">
        <div>
          <button
            type="button"
            onClick={() => {
              setSelectedProfile(null);
              onClearInitialActor?.();
            }}
            className="inline-flex items-center gap-2 rounded-md bg-white/8 hover:bg-white/15 border border-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white min-h-[42px] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t.backToCast}</span>
          </button>
        </div>

        {profileLoading && !actor ? (
          <div className="flex min-h-[45vh] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-[#F41E83]" />
          </div>
        ) : actor ? (
          <>
            {/* Actor Hero Summary */}
            <div className="flex flex-col md:flex-row gap-6 lg:gap-9 items-start rounded-2xl border border-white/8 bg-[#121218] p-5 sm:p-7">
              <div className="w-36 sm:w-44 aspect-[3/4] shrink-0 overflow-hidden rounded-xl bg-[#1A1A22] ring-1 ring-white/12">
                {actor.profileImage && !failedImages[actor.id] ? (
                  <img
                    src={actor.profileImage}
                    alt={actor.name}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [actor.id]: true }))
                    }
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div
                    className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${pickAvatarGradient(
                      actor.name
                    )}`}
                  >
                    <span className="font-display text-3xl font-extrabold text-white/90">
                      {getInitials(actor.name)}
                    </span>
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#F41E83]">
                    {isSw ? actor.roleSw : actor.roleEn}
                  </p>
                  <h1 className="mt-1 font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
                    {actor.name}
                  </h1>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-zinc-300">
                  {actor.placeOfBirth && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{actor.placeOfBirth}</span>
                    </span>
                  )}
                  {actor.birthday && (
                    <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                      <Calendar className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{actor.birthday}</span>
                    </span>
                  )}
                  {actor.knownForDepartment && (
                    <span className="inline-flex items-center gap-1.5 text-zinc-400">
                      <Clapperboard className="h-3.5 w-3.5" />
                      <span>{actor.knownForDepartment}</span>
                    </span>
                  )}
                </div>

                {/* Clickable Category Links */}
                {actor.categories && actor.categories.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {actor.categories
                      .map((catId) => CAST_CATEGORIES.find((c) => c.id === catId))
                      .filter((c): c is CastCategoryMeta => Boolean(c && c.id !== 'all'))
                      .map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setSelectedProfile(null);
                            onClearInitialActor?.();
                            setCategory(cat.id);
                          }}
                          className="rounded-md border border-white/12 bg-white/[0.04] hover:bg-[#F41E83]/20 hover:border-[#F41E83]/50 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors"
                        >
                          {isSw ? cat.labelSw : cat.labelEn}
                        </button>
                      ))}
                  </div>
                )}

                {actor.biography ? (
                  <div className="space-y-1.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      {t.biography}
                    </h2>
                    <p
                      className={`text-sm text-zinc-300 leading-relaxed ${
                        bioExpanded ? '' : 'line-clamp-4'
                      }`}
                    >
                      {actor.biography}
                    </p>
                    {actor.biography.length > 260 && (
                      <button
                        type="button"
                        onClick={() => setBioExpanded((prev) => !prev)}
                        className="text-xs font-semibold text-[#F41E83] hover:text-white transition-colors"
                      >
                        {bioExpanded
                          ? isSw
                            ? 'Funga'
                            : 'Show less'
                          : isSw
                          ? 'Soma zaidi'
                          : 'Read more'}
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-zinc-400">
                    {isSw
                      ? `Tazama kazi zinazopatikana za ${actor.name} moja kwa moja kwenye NeliPlay.`
                      : `Explore streamable movies, series, and credits featuring ${actor.name} on NeliPlay.`}
                  </p>
                )}
              </div>
            </div>

            {/* Streamable NeliPlay Titles */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <Play className="h-4.5 w-4.5 text-[#F41E83] fill-[#F41E83]" />
                  <span>{t.watchOnNeliPlay}</span>
                  <span className="text-xs font-mono-tabular text-zinc-400">
                    ({hydratedPlayableTitles.length})
                  </span>
                </h2>
              </div>

              {hydratedPlayableTitles.length > 0 ? (
                <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
                  {hydratedPlayableTitles.map((item) => (
                    <MediaCard
                      key={item.id}
                      item={item}
                      catalog={catalog}
                      language={language}
                      isSaved={savedIds.includes(item.id)}
                      onOpenDetails={onOpenDetails}
                      onPlay={onPlay}
                      onToggleSave={onToggleSave}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-white/8 bg-[#121218] p-6 text-sm text-zinc-400">
                  {isSw
                    ? `Kwa sasa hakuna filamu iliyowekwa chini ya ${actor.name} kwenye katalogi ya NeliPlay bado.`
                    : `No direct catalog titles matched ${actor.name} yet — browse their full filmography credits below.`}
                </div>
              )}
            </div>

            {/* Full Filmography */}
            {selectedProfile.filmography.length > 0 && (
              <div className="space-y-4">
                <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <Film className="h-4.5 w-4.5 text-zinc-400" />
                  <span>{t.filmography}</span>
                </h2>
                <div className="grid grid-cols-2 min-[460px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 sm:gap-4">
                  {selectedProfile.filmography.map((credit) => {
                    const playable = Boolean(credit.watchId);
                    return (
                      <div
                        key={`${credit.mediaType}-${credit.tmdbId}`}
                        className="group flex flex-col overflow-hidden rounded-lg border border-white/8 bg-[#13131A]"
                      >
                        <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#1A1A22]">
                          {credit.poster ? (
                            <img
                              src={credit.poster}
                              alt={credit.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center p-3 text-center text-xs text-zinc-500">
                              {credit.title}
                            </div>
                          )}
                          {playable && (
                            <button
                              type="button"
                              onClick={() => handleOpenCreditByWatchId(credit.watchId!)}
                              className="absolute inset-0 flex items-end bg-gradient-to-t from-black/85 via-black/25 to-transparent p-2.5 text-left"
                            >
                              <span className="inline-flex items-center gap-1 rounded bg-[#F41E83] px-2 py-1 text-[11px] font-bold text-white shadow">
                                <Play className="h-3 w-3 fill-white" />
                                <span>Watch</span>
                              </span>
                            </button>
                          )}
                        </div>
                        <div className="p-2.5 space-y-1">
                          <p className="font-display text-xs sm:text-sm font-semibold text-white line-clamp-1">
                            {credit.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {credit.year || '—'}
                            {credit.rating ? ` · ★ ${credit.rating.toFixed(1)}` : ''}
                          </p>
                          {credit.character && (
                            <p className="text-[11px] text-zinc-500 truncate">
                              as {credit.character}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : null}
      </section>
    );
  }

  // Main Cast Directory with Actor Categories
  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-12 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F41E83]">
            <Users className="h-4 w-4" />
            <span>NeliPlay Directory</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {t.title}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">{t.subtitle}</p>
        </div>

        {/* Search Input */}
        <div className="relative w-full lg:w-80 shrink-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="w-full rounded-lg border border-white/12 bg-[#14141A] py-2.5 pl-10 pr-9 text-xs sm:text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none min-h-[42px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Category Tabs */}
      <div
        role="tablist"
        aria-label="Cast Categories"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
      >
        {CAST_CATEGORIES.map((cat) => {
          const active = category === cat.id;
          const count = categoryCounts[cat.id];
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategory(cat.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 min-h-[42px] transition-colors ${
                active
                  ? 'bg-[#F41E83] text-white font-semibold shadow-sm'
                  : 'bg-[#14141B] text-zinc-300 border border-white/8 hover:text-white hover:bg-[#1C1C26]'
              }`}
            >
              <span>{isSw ? cat.labelSw : cat.labelEn}</span>
              {typeof count === 'number' && count > 0 && (
                <span
                  className={`font-mono-tabular text-[11px] ${
                    active ? 'text-white/90' : 'text-zinc-500'
                  }`}
                >
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Count Line */}
      <div className="flex items-center justify-between text-xs text-zinc-400 font-mono-tabular">
        <span>
          {total.toLocaleString()} {isSw ? 'waigizaji' : 'cast & creators'}
          {debouncedQuery ? ` — "${debouncedQuery}"` : ''}
        </span>
      </div>

      {/* Actor Grid */}
      {loading && entries.length === 0 ? (
        <div className="grid grid-cols-2 min-[460px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="space-y-2 animate-pulse">
              <div className="aspect-[3/4] w-full rounded-xl bg-[#16161E]" />
              <div className="h-4 w-3/4 rounded bg-[#16161E]" />
              <div className="h-3 w-1/2 rounded bg-[#16161E]" />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-xl border border-white/8 bg-[#121218] py-16 px-6 text-center space-y-3">
          <Users className="mx-auto h-10 w-10 text-zinc-500" />
          <p className="text-sm text-zinc-300">{t.noActors}</p>
          {(category !== 'all' || query) && (
            <button
              type="button"
              onClick={() => {
                setCategory('all');
                setQuery('');
              }}
              className="rounded-md bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-semibold text-white transition-colors"
            >
              {catalogCopy.clearFilters}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-7">
          <div className="grid grid-cols-2 min-[460px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
            {entries.map((actor) => {
              const showPhoto = Boolean(actor.profileImage && !failedImages[actor.id]);
              return (
                <button
                  key={actor.id}
                  type="button"
                  onClick={() => openActorProfile(actor.id, actor.name)}
                  className="group text-left flex flex-col overflow-hidden rounded-xl border border-white/8 bg-[#13131A] hover:border-[#F41E83]/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#1A1A24]">
                    {showPhoto ? (
                      <img
                        src={actor.profileImage}
                        alt={actor.name}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [actor.id]: true }))
                        }
                        className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${pickAvatarGradient(
                          actor.name
                        )}`}
                      >
                        <span className="font-display text-2xl font-extrabold text-white/90">
                          {getInitials(actor.name)}
                        </span>
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#13131A] via-[#13131A]/40 to-transparent" />

                    {actor.playableCount > 0 && (
                      <div className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded bg-[#F41E83]/95 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                        <Play className="h-2.5 w-2.5 fill-white" />
                        <span>
                          {actor.playableCount} {t.titlesCount}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-3 space-y-1 flex-1 flex flex-col justify-between w-full">
                    <div>
                      <h2 className="font-display text-sm font-bold text-white group-hover:text-[#F41E83] transition-colors line-clamp-1">
                        {actor.name}
                      </h2>
                      <p className="mt-0.5 text-[11px] text-zinc-400 truncate">
                        {isSw ? actor.roleSw : actor.roleEn}
                        {actor.knownTitles.length > 0
                          ? ` · ${actor.knownTitles.slice(0, 2).join(', ')}`
                          : ''}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchDirectory(page + 1, true)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#16161F] hover:bg-[#F41E83] border border-white/12 px-6 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors min-h-[44px] disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{loadingMore ? catalogCopy.loadingMore : catalogCopy.loadMore}</span>
              </button>
            </div>
          )}
        </div>
      )}

      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto pt-6"
      />
    </section>
  );
};
