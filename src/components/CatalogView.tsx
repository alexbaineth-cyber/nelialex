import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  AudioFilterKey,
  CatalogFilterState,
  LanguageCode,
  MediaItem,
  MediaKind,
} from '../types/media';
import { UI_COPY } from '../data/translations';
import {
  COUNTRY_OPTIONS,
  GENRE_OPTIONS,
  YEAR_OPTIONS,
  countryToDemonym,
  resolveAudioOptionsForItem,
} from '../data/catalog';
import { MediaCard } from './MediaCard';

interface CatalogViewProps {
  kind: MediaKind;
  catalog: MediaItem[];
  language: LanguageCode;
  savedIds: string[];
  filters: CatalogFilterState;
  onChangeFilters: (next: CatalogFilterState) => void;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
}

export const CatalogView: React.FC<CatalogViewProps> = ({
  kind,
  catalog,
  language,
  savedIds,
  filters,
  onChangeFilters,
  onOpenDetails,
  onPlay,
  onToggleSave,
}) => {
  const t = UI_COPY[language].catalog;
  const [query, setQuery] = useState('');

  const items = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return catalog.filter((item) => {
      if (item.kind !== kind) return false;
      if (
        filters.country !== 'All' &&
        item.country.toLowerCase() !== filters.country.toLowerCase()
      ) {
        return false;
      }
      if (filters.genre !== 'All' && !item.genres.includes(filters.genre)) {
        return false;
      }
      if (filters.year !== 'All' && String(item.year) !== filters.year) {
        return false;
      }
      if (filters.audio !== 'all') {
        const audioOpts = resolveAudioOptionsForItem(item, catalog);
        const hasMain = audioOpts.some((a) => a.id === 'main');
        const hasSw = audioOpts.some((a) => a.id === 'sw' || a.isSwahiliNarrated);
        if (filters.audio === 'swahili' && !hasSw) return false;
        if (filters.audio === 'original' && !hasMain) return false;
        if (filters.audio === 'dual' && !(hasMain && hasSw)) return false;
      }

      if (!normalizedQuery) return true;
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.country.toLowerCase().includes(normalizedQuery) ||
        String(item.year).includes(normalizedQuery) ||
        item.contentId.toLowerCase().includes(normalizedQuery) ||
        item.watchId.toLowerCase().includes(normalizedQuery) ||
        item.shareId.toLowerCase().includes(normalizedQuery) ||
        item.genres.some((g) => g.toLowerCase().includes(normalizedQuery)) ||
        item.cast.some((c) => c.name.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [catalog, filters.audio, filters.country, filters.genre, filters.year, kind, query]);

  const dynamicHeading = useMemo(() => {
    const kindWord = kind === 'movie' ? t.moviesTitle : t.seriesTitle;
    if (filters.country !== 'All') {
      const demonym = countryToDemonym(filters.country);
      return `Watch All ${demonym} ${kind === 'movie' ? 'Movies' : 'Series'} on NeliPlay`;
    }
    if (filters.genre !== 'All') {
      return `${filters.genre} ${kindWord}`;
    }
    if (filters.year !== 'All') {
      return `${filters.year} ${kindWord}`;
    }
    if (filters.audio === 'swahili') {
      return `${t.swahiliNarratedOnly} · ${kindWord}`;
    }
    return kindWord;
  }, [filters, kind, t]);

  const hasActiveFilters =
    filters.country !== 'All' ||
    filters.genre !== 'All' ||
    filters.year !== 'All' ||
    filters.audio !== 'all' ||
    query.trim().length > 0;

  return (
    <section className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10 pt-20 md:pt-24 pb-12 space-y-6 select-none">
      {/* Header + Search Input */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {dynamicHeading}
          </h1>
          <p className="mt-1 text-sm text-zinc-400 font-mono-tabular">
            {items.length} {t.titlesAvailable}
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={kind === 'movie' ? t.searchMoviesPlaceholder : t.searchSeriesPlaceholder}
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

      {/* Interactive Country, Genre, Year & Audio Filter Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-[#121218] border border-white/8 p-3.5">
        <div>
          <label
            htmlFor="filter-country"
            className="block text-[11px] font-medium text-zinc-400 mb-1"
          >
            {t.countryLabel}
          </label>
          <select
            id="filter-country"
            value={filters.country}
            onChange={(e) => onChangeFilters({ ...filters, country: e.target.value })}
            className="w-full rounded-md border border-white/10 bg-[#191921] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
          >
            {COUNTRY_OPTIONS.map((country) => (
              <option key={country} value={country}>
                {country === 'All' ? t.allCountries : country}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-genre"
            className="block text-[11px] font-medium text-zinc-400 mb-1"
          >
            {t.genreLabel}
          </label>
          <select
            id="filter-genre"
            value={filters.genre}
            onChange={(e) => onChangeFilters({ ...filters, genre: e.target.value })}
            className="w-full rounded-md border border-white/10 bg-[#191921] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
          >
            {GENRE_OPTIONS.map((genre) => (
              <option key={genre} value={genre}>
                {genre === 'All' ? t.allGenres : genre}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-year"
            className="block text-[11px] font-medium text-zinc-400 mb-1"
          >
            {t.yearLabel}
          </label>
          <select
            id="filter-year"
            value={filters.year}
            onChange={(e) => onChangeFilters({ ...filters, year: e.target.value })}
            className="w-full rounded-md border border-white/10 bg-[#191921] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
          >
            {YEAR_OPTIONS.map((yr) => (
              <option key={yr} value={yr}>
                {yr === 'All' ? t.allYears : yr}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-audio"
            className="block text-[11px] font-medium text-zinc-400 mb-1"
          >
            {t.audioLabel}
          </label>
          <select
            id="filter-audio"
            value={filters.audio}
            onChange={(e) =>
              onChangeFilters({ ...filters, audio: e.target.value as AudioFilterKey })
            }
            className="w-full rounded-md border border-white/10 bg-[#191921] px-3 py-2 text-xs sm:text-sm text-white focus:border-[#F41E83] focus:outline-none"
          >
            <option value="all">{t.allAudio}</option>
            <option value="swahili">{t.swahiliNarratedOnly}</option>
            <option value="original">{t.originalAudioOnly}</option>
            <option value="dual">{t.dualAudioOnly}</option>
          </select>
        </div>
      </div>

      {/* Quick Country Tabs for Instant Browsing */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {COUNTRY_OPTIONS.map((country) => {
          const active = filters.country === country;
          return (
            <button
              key={country}
              type="button"
              onClick={() => onChangeFilters({ ...filters, country })}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 min-h-[36px] transition-colors ${
                active
                  ? 'bg-[#F41E83] text-white font-semibold'
                  : 'bg-[#16161B] text-zinc-300 hover:text-white hover:bg-[#1E1E24]'
              }`}
            >
              {country === 'All' ? t.allCountries : country}
            </button>
          );
        })}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onChangeFilters({ country: 'All', genre: 'All', year: 'All', audio: 'all' });
            }}
            className="ml-auto rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white whitespace-nowrap shrink-0 min-h-[36px]"
          >
            {t.clearFilters}
          </button>
        )}
      </div>

      {items.length > 0 ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 gap-3 sm:gap-4">
          {items.map((item) => (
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
    </section>
  );
};
