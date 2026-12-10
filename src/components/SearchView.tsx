import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Radio, Search, X } from 'lucide-react';
import { CastMember, LanguageCode, LiveChannel, MediaItem } from '../types/media';
import { UI_COPY } from '../data/translations';
import { CAST_DIRECTORY, STREAM_DOMAINS, hydrateMediaList } from '../data/catalog';
import { MediaCard } from './MediaCard';
import { CastCredit } from './BrandMark';

type SearchTab = 'all' | 'movies' | 'series' | 'anime' | 'short_drama' | 'cast' | 'live';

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
}) => {
  const t = UI_COPY[language].search;
  const catalogCopy = UI_COPY[language].catalog;
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SearchTab>('all');

  const [remoteMedia, setRemoteMedia] = useState<MediaItem[] | null>(null);
  const [remoteTotal, setRemoteTotal] = useState(0);
  const [remotePage, setRemotePage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [query]);

  const quickQueries = ['Never a Thief', 'Zootopia 2', 'China', 'Short Drama', 'NP101', 'LV120'];
  const normalized = debouncedQuery.toLowerCase();

  const localMatchingMedia = useMemo(() => {
    if (activeTab === 'cast' || activeTab === 'live') return [];

    return catalog.filter((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      if (activeTab === 'movies' && cType !== 'movie') return false;
      if (activeTab === 'series' && cType !== 'series') return false;
      if (activeTab === 'anime' && cType !== 'anime') return false;
      if (activeTab === 'short_drama' && cType !== 'short_drama') return false;
      if (!normalized) return true;
      return (
        item.title.toLowerCase().includes(normalized) ||
        (item.originalTitle || '').toLowerCase().includes(normalized) ||
        item.country.toLowerCase().includes(normalized) ||
        String(item.year).includes(normalized) ||
        item.contentId.toLowerCase().includes(normalized) ||
        item.watchId.toLowerCase().includes(normalized) ||
        item.shareId.toLowerCase().includes(normalized) ||
        item.genres.some((g) => g.toLowerCase().includes(normalized)) ||
        item.cast.some((c) => c.name.toLowerCase().includes(normalized)) ||
        item.synopsisSw.toLowerCase().includes(normalized) ||
        item.synopsisEn.toLowerCase().includes(normalized)
      );
    });
  }, [activeTab, catalog, normalized]);

  const fetchBackendSearch = useCallback(
    async (pageNum: number, append: boolean, signal?: AbortSignal) => {
      if (activeTab === 'cast' || activeTab === 'live') {
        setRemoteMedia([]);
        setRemoteTotal(0);
        setHasMore(false);
        return;
      }

      if (append) setLoadingMore(true);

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

      try {
        const params = new URLSearchParams({
          contentType: contentTypeParam,
          page: String(pageNum),
          limit: '24',
        });
        if (debouncedQuery) params.set('q', debouncedQuery);

        const res = await fetch(`/api/catalog/browse?${params.toString()}`, { signal });
        if (!res.ok) throw new Error('Search fetch failed');
        const data = (await res.json()) as {
          items?: unknown[];
          total?: number;
          page?: number;
          hasMore?: boolean;
        };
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
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (!append) {
          setRemoteMedia(null);
          setHasMore(false);
        }
      } finally {
        setLoadingMore(false);
      }
    },
    [activeTab, debouncedQuery]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchBackendSearch(1, false, controller.signal);
    return () => controller.abort();
  }, [fetchBackendSearch]);

  const matchingMedia = remoteMedia ?? localMatchingMedia;

  const matchingCast = useMemo(() => {
    if (activeTab !== 'all' && activeTab !== 'cast') return [];
    if (!normalized) return activeTab === 'cast' ? castList : [];
    return castList.filter(
      (c) =>
        c.name.toLowerCase().includes(normalized) ||
        c.roleSw.toLowerCase().includes(normalized) ||
        c.roleEn.toLowerCase().includes(normalized)
    );
  }, [activeTab, castList, normalized]);

  const matchingChannels = useMemo(() => {
    if (activeTab !== 'all' && activeTab !== 'live') return [];
    if (!normalized) return activeTab === 'live' ? liveChannels : [];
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
  }, [activeTab, liveChannels, normalized]);

  const mediaTotal = remoteMedia !== null ? remoteTotal : localMatchingMedia.length;
  const totalCount = mediaTotal + matchingCast.length + matchingChannels.length;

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
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-10 space-y-6">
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

      <p className="text-xs sm:text-sm text-zinc-400 font-mono-tabular">
        {totalCount.toLocaleString()} {t.resultsFound}
        {query ? ` — "${query}"` : ''}
      </p>

      {totalCount === 0 ? (
        <div className="rounded-xl bg-[#141418] py-16 px-6 text-center">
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
                    onClick={() => fetchBackendSearch(remotePage + 1, true)}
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
              <h2 className="font-display text-lg font-bold text-white">{t.cast}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {matchingCast.map((actor) => (
                  <button
                    key={actor.id}
                    type="button"
                    onClick={() => {
                      setActiveTab('all');
                      setQuery(actor.name);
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
    </section>
  );
};
