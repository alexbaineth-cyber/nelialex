import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import {
  AudioFilterKey,
  CatalogFilterState,
  ContentCategory,
  LanguageCode,
  MediaItem,
} from '../types/media';
import { UI_COPY } from '../data/translations';
import {
  CAST_DIRECTORY,
  STREAM_DOMAINS,
  computeCatalogFilterOptions,
  countryToDemonym,
  hydrateMediaList,
  resolveAudioOptionsForItem,
} from '../data/catalog';
import { MediaCard } from './MediaCard';
import { matchesGenreFilter, scoreMediaSearchMatch } from '../lib/searchMatch';
import { TanzaniaBannerAdStrip } from './TanzaniaSponsorAd';
import { AdsterraResponsiveLeaderboard } from './AdsterraAds';

interface CatalogViewProps {
  contentType: Extract<ContentCategory, 'movie' | 'series' | 'anime' | 'short_drama'>;
  catalog: MediaItem[];
  language: LanguageCode;
  savedIds: string[];
  filters: CatalogFilterState;
  onChangeFilters: (next: CatalogFilterState) => void;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  showTanzaniaAds?: boolean;
}

const PAGE_SIZE = 48;

export const CatalogView: React.FC<CatalogViewProps> = ({
  contentType,
  catalog,
  language,
  savedIds,
  filters,
  onChangeFilters,
  onOpenDetails,
  onPlay,
  onToggleSave,
  showTanzaniaAds = false,
}) => {
  const t = UI_COPY[language].catalog;
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [serverItems, setServerItems] = useState<MediaItem[] | null>(null);
  const [serverTotal, setServerTotal] = useState<number>(0);
  const [serverPage, setServerPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  const [serverFacets, setServerFacets] = useState<{
    countries: string[];
    genres: string[];
    years: string[];
  } | null>(null);

  const localFilterOptions = useMemo(() => {
    const scoped = catalog.filter(
      (item) => (item.contentType || (item.kind === 'series' ? 'series' : 'movie')) === contentType
    );
    return computeCatalogFilterOptions(scoped.length > 0 ? scoped : catalog);
  }, [catalog, contentType]);

  const hasAdultItems = useMemo(
    () =>
      catalog.some(
        (item) =>
          item.ageRating === '18+' ||
          item.providerOriginalCategory === '伦理片' ||
          item.genres.some((g) => /^(adult theme|mature drama|18\+)$/i.test(g))
      ),
    [catalog]
  );

  const dynamicFilterOptions = useMemo(() => {
    const base = serverFacets || localFilterOptions;
    const ensureSelected = (list: string[], val: string) =>
      val && val !== 'All' && !list.includes(val) ? [list[0], val, ...list.slice(1)] : list;
    let genres = ensureSelected(base.genres, filters.genre);
    if (hasAdultItems && !genres.includes('Adult Theme (18+)')) {
      genres = [...genres, 'Adult Theme (18+)'];
    }
    return {
      countries: ensureSelected(base.countries, filters.country),
      genres,
      years: ensureSelected(base.years, filters.year),
    };
  }, [filters.country, filters.genre, filters.year, hasAdultItems, localFilterOptions, serverFacets]);

  // Local optimistic/offline slice matching current category + overlapping genres & partial keywords
  const localItems = useMemo(() => {
    const baseFiltered = catalog.filter((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      if (cType !== contentType) return false;
      if (
        filters.country !== 'All' &&
        item.country.toLowerCase() !== filters.country.toLowerCase()
      ) {
        return false;
      }
      if (filters.genre !== 'All' && !matchesGenreFilter(item, filters.genre)) {
        return false;
      }
      if (filters.year !== 'All' && String(item.year) !== filters.year) {
        return false;
      }
      if (filters.audio !== 'all') {
        const audioOpts = resolveAudioOptionsForItem(item, catalog);
        const hasMain = audioOpts.some((a) => !a.isSwahiliNarrated);
        const hasSw = audioOpts.some((a) => a.id === 'sw' || a.isSwahiliNarrated);
        if (filters.audio === 'swahili' && !hasSw) return false;
        if (filters.audio === 'original' && !hasMain) return false;
        if (filters.audio === 'dual' && !(hasMain && hasSw)) return false;
      }
      return true;
    });

    if (!debouncedQuery) return baseFiltered;

    return baseFiltered
      .map((item) => ({ item, score: scoreMediaSearchMatch(item, debouncedQuery) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.item.year - a.item.year)
      .map((entry) => entry.item);
  }, [
    catalog,
    contentType,
    debouncedQuery,
    filters.audio,
    filters.country,
    filters.genre,
    filters.year,
  ]);

  const fetchBrowsePage = useCallback(
    async (pageNum: number, append: boolean, signal?: AbortSignal) => {
      if (append) setLoadingMore(true);
      else setLoadingInitial(true);

      try {
        const params = new URLSearchParams({
          contentType,
          page: String(pageNum),
          limit: String(PAGE_SIZE),
          country: filters.country,
          genre: filters.genre,
          year: filters.year,
          audio: filters.audio,
        });
        if (debouncedQuery) params.set('q', debouncedQuery);

        const res = await fetch(`/api/catalog/browse?${params.toString()}`, { signal });
        if (!res.ok) throw new Error('Browse request failed');
        const data = (await res.json()) as {
          items?: unknown[];
          page?: number;
          total?: number;
          hasMore?: boolean;
          facets?: { countries?: string[]; genres?: string[]; years?: string[] };
        };
        const hydrated = hydrateMediaList(
          (data.items || []) as Parameters<typeof hydrateMediaList>[0],
          CAST_DIRECTORY,
          STREAM_DOMAINS
        );

        if (
          data.facets &&
          Array.isArray(data.facets.genres) &&
          Array.isArray(data.facets.years) &&
          Array.isArray(data.facets.countries)
        ) {
          setServerFacets({
            countries: data.facets.countries,
            genres: data.facets.genres,
            years: data.facets.years,
          });
        }

        setServerTotal(Number(data.total || hydrated.length));
        setServerPage(Number(data.page || pageNum));
        setHasMore(Boolean(data.hasMore));

        if (append) {
          setServerItems((prev) => {
            const base = prev || [];
            const seen = new Set(base.map((m) => m.id));
            return [...base, ...hydrated.filter((m) => !seen.has(m.id))];
          });
        } else {
          setServerItems(hydrated);
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (!append) {
          setServerItems(null);
          setHasMore(false);
        }
      } finally {
        setLoadingInitial(false);
        setLoadingMore(false);
      }
    },
    [contentType, debouncedQuery, filters.audio, filters.country, filters.genre, filters.year]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchBrowsePage(1, false, controller.signal);
    return () => controller.abort();
  }, [fetchBrowsePage]);

  const displayedItems = serverItems ?? localItems;
  const totalCount = serverItems !== null ? serverTotal : localItems.length;

  const baseTitle =
    contentType === 'movie'
      ? t.moviesTitle
      : contentType === 'series'
      ? t.seriesTitle
      : contentType === 'anime'
      ? t.animeTitle
      : t.shortDramaTitle;

  const searchPlaceholder =
    contentType === 'movie'
      ? t.searchMoviesPlaceholder
      : contentType === 'series'
      ? t.searchSeriesPlaceholder
      : contentType === 'anime'
      ? t.searchAnimePlaceholder
      : t.searchShortDramaPlaceholder;

  const dynamicHeading = useMemo(() => {
    if (filters.country !== 'All') {
      const demonym = countryToDemonym(filters.country);
      return `Watch All ${demonym} ${baseTitle} on NeliPlay`;
    }
    if (filters.genre !== 'All') {
      return `${filters.genre} ${baseTitle}`;
    }
    if (filters.year !== 'All') {
      return `${filters.year} ${baseTitle}`;
    }
    if (filters.audio === 'swahili') {
      return `${t.swahiliNarratedOnly} · ${baseTitle}`;
    }
    return baseTitle;
  }, [baseTitle, filters, t.swahiliNarratedOnly]);

  const hasActiveFilters =
    filters.country !== 'All' ||
    filters.genre !== 'All' ||
    filters.year !== 'All' ||
    filters.audio !== 'all' ||
    query.trim().length > 0;

  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-12 space-y-6 select-none">
      {/* Header + Search Input */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {dynamicHeading}
          </h1>
          <p className="mt-1 text-sm text-zinc-400 font-mono-tabular">
            {totalCount.toLocaleString()} {t.titlesAvailable}
            {displayedItems.length < totalCount ? ` · Showing ${displayedItems.length}` : ''}
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-lg border border-white/10 bg-[#141418] py-2.5 pl-10 pr-9 text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Streamlined Filter Toolbar: Quick Genre & Year Pills + Country & Audio Controls */}
      <div className="space-y-3 border-b border-white/8 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Quick Genre Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
            <span className="text-[11px] font-medium text-zinc-400 whitespace-nowrap shrink-0 pr-1">
              {t.genreLabel}:
            </span>
            {dynamicFilterOptions.genres.map((genre) => {
              const active = filters.genre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChangeFilters({
                      ...filters,
                      genre: active && genre !== 'All' ? 'All' : genre,
                    })
                  }
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 min-h-[34px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] ${
                    active
                      ? 'bg-white text-[#09090D] font-semibold'
                      : 'bg-white/[0.04] text-zinc-300 border border-white/8 hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  {genre === 'All' ? t.allGenres : genre}
                </button>
              );
            })}
          </div>

          {/* Inline Country & Audio Selectors */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              id="filter-country"
              aria-label={t.countryLabel}
              value={filters.country}
              onChange={(e) => onChangeFilters({ ...filters, country: e.target.value })}
              className="rounded-md border border-white/10 bg-[#14141A] px-3 py-1.5 text-xs text-zinc-200 focus:border-[#F41E83] focus:outline-none min-h-[34px]"
            >
              {dynamicFilterOptions.countries.map((country) => (
                <option key={country} value={country}>
                  {country === 'All' ? t.allCountries : country}
                </option>
              ))}
            </select>

            <select
              id="filter-audio"
              aria-label={t.audioLabel}
              value={filters.audio}
              onChange={(e) =>
                onChangeFilters({ ...filters, audio: e.target.value as AudioFilterKey })
              }
              className="rounded-md border border-white/10 bg-[#14141A] px-3 py-1.5 text-xs text-zinc-200 focus:border-[#F41E83] focus:outline-none min-h-[34px]"
            >
              <option value="all">{t.allAudio}</option>
              <option value="swahili">{t.swahiliNarratedOnly}</option>
              <option value="original">{t.originalAudioOnly}</option>
              <option value="dual">{t.dualAudioOnly}</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  onChangeFilters({ country: 'All', genre: 'All', year: 'All', audio: 'all' });
                }}
                className="rounded-md border border-white/12 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:border-white/30 whitespace-nowrap shrink-0 min-h-[34px] transition-colors"
              >
                {t.clearFilters}
              </button>
            )}
          </div>
        </div>

        {/* Quick Release Year Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="text-[11px] font-medium text-zinc-400 whitespace-nowrap shrink-0 pr-1">
            {t.yearLabel}:
          </span>
          {dynamicFilterOptions.years.slice(0, 16).map((yr) => {
            const active = filters.year === yr;
            return (
              <button
                key={yr}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChangeFilters({
                    ...filters,
                    year: active && yr !== 'All' ? 'All' : yr,
                  })
                }
                className={`rounded-md px-3 py-1.5 text-xs font-medium font-mono-tabular whitespace-nowrap shrink-0 min-h-[34px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83] ${
                  active
                    ? 'bg-[#F41E83] text-white font-semibold'
                    : 'bg-white/[0.04] text-zinc-300 border border-white/8 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {yr === 'All' ? t.allYears : yr}
              </button>
            );
          })}
        </div>
      </div>

      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto"
      />

      {loadingInitial && displayedItems.length === 0 ? (
        <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 sm:gap-4">
          {Array.from({ length: 16 }).map((_, idx) => (
            <div key={idx} className="space-y-2 animate-pulse">
              <div className="aspect-[9/16] w-full rounded-lg bg-[#16161E]" />
              <div className="h-3.5 w-4/5 rounded bg-[#16161E]" />
            </div>
          ))}
        </div>
      ) : displayedItems.length > 0 ? (
        <>
          <div className="grid grid-cols-2 min-[400px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-3 sm:gap-4">
            {displayedItems.map((item) => (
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
            <div className="flex justify-center pt-4">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => fetchBrowsePage(serverPage + 1, true)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#16161F] hover:bg-[#F41E83] border border-white/12 px-6 py-3 text-xs sm:text-sm font-bold text-white transition-colors min-h-[44px] disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{loadingMore ? t.loadingMore : t.loadMore}</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl bg-[#141418] py-16 px-6 text-center border border-white/8">
          <p className="font-display text-lg font-semibold text-white">{t.noMatches}</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onChangeFilters({ country: 'All', genre: 'All', year: 'All', audio: 'all' });
            }}
            className="mt-4 inline-flex items-center rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-[#0A0A0F] min-h-[44px]"
          >
            {t.clearFilters}
          </button>
        </div>
      )}
      <TanzaniaBannerAdStrip
        visible={showTanzaniaAds}
        language={language}
        placement={`catalog_${contentType}`}
        initialBannerIndex={1}
        className="max-w-5xl mx-auto pt-2"
      />
      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto pt-4"
      />
    </section>
  );
};
