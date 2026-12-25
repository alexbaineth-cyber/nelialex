import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Clock, Loader2, Lock, Radio, Search, WifiOff, X } from 'lucide-react';
import { CastMember, LanguageCode, LiveChannel, MediaItem } from '../types/media';
import { UI_COPY } from '../data/translations';
import { CAST_DIRECTORY, STREAM_DOMAINS, hydrateMediaList } from '../data/catalog';
import { ADULT_THEME_LABEL, isAdultGenreLabel, useAgeVerification } from '../lib/ageVerification';
import { matchesGenreFilter, scoreMediaSearchMatch } from '../lib/searchMatch';
import { AgeVerificationModal } from './AgeVerificationModal';
import { MediaCard } from './MediaCard';
import { CastCredit } from './BrandMark';
import { trackSearchQuery } from '../lib/analytics';
import { AdsterraResponsiveLeaderboard } from './AdsterraAds';

type SearchTab = 'all' | 'movies' | 'series' | 'anime' | 'short_drama' | 'cast' | 'live';

interface ProviderStateInfo {
  status: 'loading' | 'ok' | 'empty' | 'timeout' | 'error' | 'unconfigured';
  count?: number;
  latencyMs?: number;
  message?: string;
}

interface SearchCacheEntry {
  items: MediaItem[];
  total: number;
  hasMore: boolean;
  providers: Record<string, ProviderStateInfo>;
  cachedAt: number;
}

const SEARCH_GENRES = [
  'All',
  'Action',
  'Drama',
  'Romance',
  'Thriller',
  'Crime',
  'Comedy',
  'Sci-Fi',
  'Fantasy',
  'Animation',
  'Horror',
  ADULT_THEME_LABEL,
  'War',
];

interface SearchViewProps {
  catalog: MediaItem[];
  liveChannels: LiveChannel[];
  castList: CastMember[];
  language: LanguageCode;
  savedIds: string[];
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  onSelectChannel: (channelId: string) => void;
  onOpenCastDirectory?: (actorName?: string, actorId?: string) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  catalog,
  liveChannels,
  castList,
  language,
  savedIds,
  onOpenDetails,
  onPlay,
  onToggleSave,
  onSelectChannel,
  onOpenCastDirectory,
}) => {
  const t = UI_COPY[language].search;
  const catalogCopy = UI_COPY[language].catalog;
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [showAgeModal, setShowAgeModal] = useState(false);
  const { verified: isAgeVerified } = useAgeVerification();

  const [remoteMedia, setRemoteMedia] = useState<MediaItem[] | null>(null);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [remotePage, setRemotePage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [providers, setProviders] = useState<Record<string, ProviderStateInfo>>({});

  const clientCacheRef = useRef<Map<string, SearchCacheEntry>>(new Map());
  const requestSeqRef = useRef(0);

  // 280ms debounce before executing remote multi-provider search
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const quickQueries = ['spider', 'ceo', 'revenge', 'marriage', 'Never a Thief', 'Short Drama'];
  const normalized = debouncedQuery.toLowerCase();
  const isTooShort = normalized.length === 1;

  const localMatchingMedia = useMemo(() => {
    if (activeTab === 'cast' || activeTab === 'live') return [];

    const scoped = catalog.filter((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      if (activeTab === 'movies' && cType !== 'movie') return false;
      if (activeTab === 'series' && cType !== 'series') return false;
      if (activeTab === 'anime' && cType !== 'anime') return false;
      if (activeTab === 'short_drama' && cType !== 'short_drama') return false;
      if (selectedGenre !== 'All' && !matchesGenreFilter(item, selectedGenre)) return false;
      return true;
    });

    if (!normalized) return scoped;
    if (isTooShort) return [];

    return scoped
      .map((item) => ({ item, score: scoreMediaSearchMatch(item, debouncedQuery) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.item.year - a.item.year)
      .map((entry) => entry.item);
  }, [activeTab, catalog, debouncedQuery, isTooShort, normalized, selectedGenre]);

  const fetchProgressiveSearch = useCallback(
    async (pageNum: number, append: boolean, signal?: AbortSignal) => {
      if (activeTab === 'cast' || activeTab === 'live') {
        setRemoteMedia([]);
        setRemoteTotal(0);
        setHasMore(false);
        setSearching(false);
        setProviders({});
        setSearchError(null);
        return;
      }

      if (isTooShort) {
        setRemoteMedia([]);
        setRemoteTotal(0);
        setHasMore(false);
        setSearching(false);
        setProviders({});
        setSearchError(null);
        return;
      }

      const contentTypeParam =
        activeTab === 'movies'
          ? 'movie'
          : activeTab === 'series'
          ? 'series'
          : activeTab === 'anime'
          ? 'anime'
          : activeTab === 'short_drama'
          ? 'short_drama'
          : 'all';

      const cacheKey = `${debouncedQuery.toLowerCase()}::${contentTypeParam}::${selectedGenre.toLowerCase()}`;
      if (!append && pageNum === 1 && debouncedQuery.length >= 2) {
        const hit = clientCacheRef.current.get(cacheKey);
        const hasUntranslated = hit?.items.some((m) => /[\u4e00-\u9fff]/.test(m.title));
        if (hit && hit.items.length > 0 && !hasUntranslated && Date.now() - hit.cachedAt < 2 * 60 * 1000) {
          setRemoteMedia(hit.items);
          setRemoteTotal(hit.total);
          setRemotePage(1);
          setHasMore(hit.hasMore);
          setProviders(hit.providers);
          setSearching(false);
          setSearchError(null);
          return;
        }
      }

      const mySeq = ++requestSeqRef.current;
      if (append) setLoadingMore(true);
      else {
        setSearching(true);
        setSearchError(null);
        if (debouncedQuery.length >= 2) {
          setProviders({
            catalog: { status: 'loading' },
            tmdb: { status: 'loading' },
            hongniu: { status: 'loading' },
          });
        } else {
          setProviders({});
        }
      }

      try {
        if (debouncedQuery.length < 2) {
          // Empty query -> fast browse endpoint with genre + category overlap
          const params = new URLSearchParams({
            contentType: contentTypeParam,
            genre: selectedGenre,
            page: String(pageNum),
            limit: '36',
          });
          const res = await fetch(`/api/catalog/browse?${params.toString()}`, { signal });
          if (!res.ok) throw new Error('Catalog browse failed');
          const data = (await res.json()) as {
            items?: unknown[];
            total?: number;
            page?: number;
            hasMore?: boolean;
          };
          if (mySeq !== requestSeqRef.current) return;
          const hydrated = hydrateMediaList(
            (data.items || []) as Parameters<typeof hydrateMediaList>[0],
            CAST_DIRECTORY,
            STREAM_DOMAINS
          );
          setRemoteTotal(Number(data.total || hydrated.length));
          setRemotePage(Number(data.page || pageNum));
          setHasMore(Boolean(data.hasMore));
          if (append) {
            setRemoteMedia((prev) => {
              const base = prev || [];
              const seen = new Set(base.map((m) => m.id));
              return [...base, ...hydrated.filter((m) => !seen.has(m.id))];
            });
          } else {
            setRemoteMedia(hydrated);
          }
          return;
        }

        // Progressive multi-provider NDJSON streaming search for queries >= 2 chars
        const params = new URLSearchParams({
          q: debouncedQuery,
          contentType: contentTypeParam,
          genre: selectedGenre,
          page: String(pageNum),
          limit: '30',
          stream: append ? '0' : '1',
        });

        const timeoutController = new AbortController();
        const onParentAbort = () => timeoutController.abort();
        if (signal) {
          if (signal.aborted) timeoutController.abort();
          else signal.addEventListener('abort', onParentAbort, { once: true });
        }
        const searchTimeoutId = window.setTimeout(() => timeoutController.abort(), 12000);

        const res = await fetch(`/api/search?${params.toString()}`, {
          signal: timeoutController.signal,
        });
        if (!res.ok) {
          window.clearTimeout(searchTimeoutId);
          if (signal) signal.removeEventListener('abort', onParentAbort);
          throw new Error(`Search failed (${res.status})`);
        }

        try {
          if (append || !res.body) {
            const data = (await res.json()) as {
              items?: unknown[];
              total?: number;
              page?: number;
              hasMore?: boolean;
              providers?: Record<string, ProviderStateInfo>;
            };
            if (mySeq !== requestSeqRef.current) return;
            const hydrated = hydrateMediaList(
              (data.items || []) as Parameters<typeof hydrateMediaList>[0],
              CAST_DIRECTORY,
              STREAM_DOMAINS
            );
            setRemoteTotal(Number(data.total || hydrated.length));
            setRemotePage(Number(data.page || pageNum));
            setHasMore(Boolean(data.hasMore));
            if (data.providers) setProviders(data.providers);
            if (!append) trackSearchQuery(debouncedQuery, Number(data.total || hydrated.length));
            if (append) {
              setRemoteMedia((prev) => {
                const base = prev || [];
                const seen = new Set(base.map((m) => m.id));
                return [...base, ...hydrated.filter((m) => !seen.has(m.id))];
              });
            } else {
              setRemoteMedia(hydrated);
            }
            return;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let latestProviders: Record<string, ProviderStateInfo> = {};

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (mySeq !== requestSeqRef.current) {
              try {
                await reader.cancel();
              } catch {
                // Ignore cancel error
              }
              return;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              try {
                const evt = JSON.parse(trimmed) as {
                  type: 'provider' | 'done';
                  provider?: string;
                  status?: ProviderStateInfo['status'];
                  message?: string;
                  latencyMs?: number;
                  items?: unknown[];
                  totalSoFar?: number;
                  total?: number;
                  page?: number;
                  hasMore?: boolean;
                  providers?: Record<string, ProviderStateInfo>;
                };

                if (mySeq !== requestSeqRef.current) return;

                if (evt.type === 'provider' && evt.provider) {
                  const hydrated = hydrateMediaList(
                    (evt.items || []) as Parameters<typeof hydrateMediaList>[0],
                    CAST_DIRECTORY,
                    STREAM_DOMAINS
                  );
                  latestProviders = {
                    ...latestProviders,
                    [evt.provider]: {
                      status: evt.status || 'ok',
                      count: hydrated.length,
                      latencyMs: evt.latencyMs,
                      message: evt.message,
                    },
                  };
                  setProviders((prev) => ({ ...prev, ...latestProviders }));
                  setRemoteMedia(hydrated);
                  setRemoteTotal(Number(evt.totalSoFar ?? hydrated.length));
                } else if (evt.type === 'done') {
                  const hydrated = hydrateMediaList(
                    (evt.items || []) as Parameters<typeof hydrateMediaList>[0],
                    CAST_DIRECTORY,
                    STREAM_DOMAINS
                  );
                  const finalProviders = evt.providers || latestProviders;
                  setProviders(finalProviders);
                  setRemoteMedia(hydrated);
                  setRemoteTotal(Number(evt.total || hydrated.length));
                  setRemotePage(Number(evt.page || 1));
                  setHasMore(Boolean(evt.hasMore));
                  trackSearchQuery(debouncedQuery, Number(evt.total || hydrated.length));
                  if (clientCacheRef.current.size >= 25) clientCacheRef.current.clear();
                  clientCacheRef.current.set(cacheKey, {
                    items: hydrated,
                    total: Number(evt.total || hydrated.length),
                    hasMore: Boolean(evt.hasMore),
                    providers: finalProviders,
                    cachedAt: Date.now(),
                  });
                }
              } catch {
                // Ignore malformed partial chunk
              }
            }
          }
        } finally {
          window.clearTimeout(searchTimeoutId);
          if (signal) signal.removeEventListener('abort', onParentAbort);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (mySeq !== requestSeqRef.current) return;
        setSearchError(err instanceof Error ? err.message : 'Unable to complete live search');
        if (!append) {
          setRemoteMedia(null);
          setHasMore(false);
        }
      } finally {
        if (mySeq === requestSeqRef.current) {
          setSearching(false);
          setLoadingMore(false);
        }
      }
    },
    [activeTab, debouncedQuery, isTooShort, selectedGenre]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchProgressiveSearch(1, false, controller.signal);
    return () => controller.abort();
  }, [fetchProgressiveSearch]);

  const matchingMedia = remoteMedia ?? localMatchingMedia;

  const matchingCast = useMemo(() => {
    if (activeTab !== 'all' && activeTab !== 'cast') return [];
    if (!normalized) return activeTab === 'cast' ? castList : [];
    if (isTooShort) return [];
    return castList.filter(
      (c) =>
        c.name.toLowerCase().includes(normalized) ||
        c.roleSw.toLowerCase().includes(normalized) ||
        c.roleEn.toLowerCase().includes(normalized)
    );
  }, [activeTab, castList, isTooShort, normalized]);

  const matchingChannels = useMemo(() => {
    if (activeTab !== 'all' && activeTab !== 'live') return [];
    if (!normalized) return activeTab === 'live' ? liveChannels : [];
    if (isTooShort) return [];
    return liveChannels.filter(
      (ch) =>
        ch.name.toLowerCase().includes(normalized) ||
        ch.contentId.toLowerCase().includes(normalized) ||
        ch.watchId.toLowerCase().includes(normalized) ||
        ch.shareId.toLowerCase().includes(normalized) ||
        (ch.country && ch.country.toLowerCase().includes(normalized)) ||
        ch.categorySw.toLowerCase().includes(normalized) ||
        ch.categoryEn.toLowerCase().includes(normalized) ||
        ch.currentShowSw.toLowerCase().includes(normalized) ||
        ch.currentShowEn.toLowerCase().includes(normalized)
    );
  }, [activeTab, isTooShort, liveChannels, normalized]);

  const mediaTotal = remoteMedia !== null ? remoteTotal : localMatchingMedia.length;
  const totalCount = mediaTotal + matchingCast.length + matchingChannels.length;

  const providerIssues = useMemo(
    () =>
      Object.entries(providers).filter(
        ([, info]) => info.status === 'timeout' || info.status === 'error'
      ),
    [providers]
  );

  const tabs: { id: SearchTab; label: string }[] = [
    { id: 'all', label: t.all },
    { id: 'movies', label: t.movies },
    { id: 'series', label: t.series },
    { id: 'short_drama', label: t.shortDramas },
    { id: 'anime', label: t.anime },
    { id: 'cast', label: t.cast },
    { id: 'live', label: t.liveTv },
  ];

  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-10 space-y-5">
      <div className="space-y-4">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
          {t.title}
        </h1>

        <div className="relative max-w-2xl">
          <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.placeholder}
            autoFocus
            className="w-full rounded-lg border border-white/12 bg-[#141418] py-3.5 pl-12 pr-11 text-sm sm:text-base text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
          />
          {searching && (
            <Loader2 className="pointer-events-none absolute right-10 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-[#F41E83]" />
          )}
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-400 mr-1">{t.popularTopics}:</span>
          {quickQueries.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="rounded-md bg-[#16161B] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#1E1E24] transition-colors min-h-[34px]"
            >
              {term}
            </button>
          ))}
        </div>
      </div>

      {/* Category Tabs */}
      <div
        role="tablist"
        aria-label="Search categories"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                isActive
                  ? 'bg-[#F41E83] text-white font-semibold'
                  : 'bg-[#16161B] text-zinc-300 hover:text-white hover:bg-[#1E1E24]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Genre Overlap Filter Strip */}
      {activeTab !== 'cast' && activeTab !== 'live' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <span className="text-[11px] font-medium text-zinc-400 whitespace-nowrap shrink-0 pr-1">
            {catalogCopy.genreLabel}:
          </span>
          {SEARCH_GENRES.map((genre) => {
            const active = selectedGenre === genre;
            const isAdultChip = isAdultGenreLabel(genre);
            return (
              <button
                key={genre}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (active && genre !== 'All') {
                    setSelectedGenre('All');
                    return;
                  }
                  if (isAdultChip && !isAgeVerified) {
                    setShowAgeModal(true);
                    return;
                  }
                  setSelectedGenre(genre);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 min-h-[32px] transition-colors ${
                  active
                    ? 'bg-white text-[#09090D] font-semibold'
                    : isAdultChip
                    ? 'bg-amber-500/12 text-amber-200 border border-amber-500/35 hover:bg-amber-500/20'
                    : 'bg-white/[0.04] text-zinc-300 border border-white/8 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {isAdultChip && !isAgeVerified && <Lock className="h-3 w-3 text-amber-400" />}
                <span>{genre === 'All' ? catalogCopy.allGenres : genre}</span>
              </button>
            );
          })}
        </div>
      )}

      {showAgeModal && (
        <AgeVerificationModal
          language={language}
          onVerified={() => {
            setShowAgeModal(false);
            setSelectedGenre(ADULT_THEME_LABEL);
          }}
          onClose={() => setShowAgeModal(false)}
        />
      )}

      {/* Results Count + Live Provider Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs sm:text-sm text-zinc-400 font-mono-tabular">
          {isTooShort ? (
            <span>
              {language === 'sw'
                ? 'Andika angalau herufi 2 kuanza utafutaji...'
                : 'Type at least 2 characters to search...'}
            </span>
          ) : (
            <>
              {totalCount.toLocaleString()} {t.resultsFound}
              {debouncedQuery ? ` — "${debouncedQuery}"` : ''}
            </>
          )}
        </p>

        {Object.keys(providers).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
            {Object.entries(providers).map(([name, info]) => {
              if (info.status === 'unconfigured') return null;
              return (
                <span
                  key={name}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                    info.status === 'loading'
                      ? 'bg-white/5 text-zinc-300'
                      : info.status === 'timeout'
                      ? 'bg-amber-500/15 text-amber-300'
                      : info.status === 'error'
                      ? 'bg-rose-500/15 text-rose-300'
                      : info.status === 'ok'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-white/5 text-zinc-400'
                  }`}
                >
                  {info.status === 'loading' && <Loader2 className="h-3 w-3 animate-spin" />}
                  {info.status === 'timeout' && <Clock className="h-3 w-3" />}
                  {info.status === 'error' && <AlertCircle className="h-3 w-3" />}
                  <span className="capitalize">{name}</span>
                  {typeof info.count === 'number' && info.status !== 'loading' ? `(${info.count})` : ''}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Explicit Error or Timeout Notice (non-blocking) */}
      {(searchError || providerIssues.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-200">
          <WifiOff className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            {searchError
              ? `${searchError} — showing cached NeliPlay index matches.`
              : `Partial timeout/error from: ${providerIssues
                  .map(([p, i]) => `${p} (${i.message || i.status})`)
                  .join(', ')}. Other sources responded normally.`}
          </span>
        </div>
      )}

      {isTooShort ? (
        <div className="rounded-xl bg-[#141418] border border-white/8 py-12 px-6 text-center">
          <p className="text-sm text-zinc-300">
            {language === 'sw'
              ? 'Ingiza angalau herufi 2 kutafuta filamu, tamthilia, anime au aina.'
              : 'Enter at least 2 characters (e.g. "spi", "ava", "bat") to search across all providers.'}
          </p>
        </div>
      ) : searching && totalCount === 0 ? (
        <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 sm:gap-4">
          {Array.from({ length: 14 }).map((_, idx) => (
            <div key={idx} className="space-y-2 animate-pulse">
              <div className="aspect-[9/16] w-full rounded-lg bg-[#16161E]" />
              <div className="h-3.5 w-4/5 rounded bg-[#16161E]" />
            </div>
          ))}
        </div>
      ) : totalCount === 0 ? (
        <div className="rounded-xl bg-[#141418] border border-white/8 py-16 px-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/5 text-zinc-400">
            <Search className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-bold text-white">{t.emptyTitle}</h2>
          <p className="mt-1 text-sm text-zinc-400 max-w-md mx-auto">{t.emptySubtitle}</p>
        </div>
      ) : (
        <div className="space-y-10">
          {matchingMedia.length > 0 && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 sm:gap-4">
                {matchingMedia.map((item) => (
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
              {hasMore && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => fetchProgressiveSearch(remotePage + 1, true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#16161F] hover:bg-[#F41E83] border border-white/12 px-6 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors min-h-[42px] disabled:opacity-60"
                  >
                    {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{loadingMore ? catalogCopy.loadingMore : catalogCopy.loadMore}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {matchingCast.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">{t.cast}</h2>
                {onOpenCastDirectory && (
                  <button
                    type="button"
                    onClick={() => onOpenCastDirectory()}
                    className="text-xs font-semibold text-[#F41E83] hover:text-white transition-colors"
                  >
                    {UI_COPY[language].sections.seeAll}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {matchingCast.map((actor) => (
                  <button
                    key={actor.id}
                    type="button"
                    onClick={() => {
                      if (onOpenCastDirectory) {
                        onOpenCastDirectory(actor.name, actor.id);
                      } else {
                        setActiveTab('all');
                        setQuery(actor.name);
                      }
                    }}
                    className="text-left hover:opacity-90 transition-opacity"
                  >
                    <CastCredit
                      member={actor}
                      role={language === 'sw' ? actor.roleSw : actor.roleEn}
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingChannels.length > 0 && (
            <div className="space-y-4">
              <h2 className="font-display text-lg font-bold text-white">{t.liveTv}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {matchingChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className="flex items-center justify-between gap-4 rounded-lg bg-[#141418] border border-white/8 p-3.5 text-left hover:bg-[#1C1C22] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={ch.previewImage}
                        alt={ch.name}
                        referrerPolicy="no-referrer"
                        className="h-12 w-20 rounded object-contain bg-[#181820] p-1 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-display text-sm font-semibold text-white truncate">
                          {ch.name}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {language === 'sw' ? ch.categorySw : ch.categoryEn} · {ch.contentId}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                      <Radio className="h-3 w-3" />
                      LIVE
                    </span>
                  </button>
                ))}
              </div>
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
