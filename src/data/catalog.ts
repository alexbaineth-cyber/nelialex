import rawCatalog from './catalog-data.json';
import {
  AudioTrackOption,
  CastMember,
  LiveChannel,
  MediaItem,
  WatchProgressEntry,
} from '../types/media';

interface RawMediaEntry extends Omit<MediaItem, 'cast'> {
  castIds?: string[];
}

export const STREAM_DOMAINS: Record<string, string> =
  ((rawCatalog as unknown as { streamDomains?: Record<string, string> }).streamDomains) || {
    hongniu: 'https://hn.bfvvs.com',
  };

export function resolveDynamicStreamUrl(
  item: { streamUrl?: string; streamDomainKey?: string; streamPath?: string },
  domains: Record<string, string> = STREAM_DOMAINS
): string | undefined {
  if (item.streamDomainKey && item.streamPath) {
    const base = domains[item.streamDomainKey]?.trim().replace(/\/+$/, '');
    if (base) {
      const pathPart = item.streamPath.startsWith('/') ? item.streamPath : `/${item.streamPath}`;
      return `${base}${pathPart}`;
    }
  }
  return item.streamUrl;
}

function isSportsChannel(ch: LiveChannel): boolean {
  const tag = String(ch.streamTag || '').toLowerCase();
  const catEn = String(ch.categoryEn || '').toLowerCase();
  const catSw = String(ch.categorySw || '').toLowerCase();
  const name = String(ch.name || '').toLowerCase();
  return (
    tag === 'sports' ||
    /\bsports?\b/i.test(catEn) ||
    /\bmichezo\b/i.test(catSw) ||
    /\bsports?\b/i.test(name)
  );
}

function isSportsMedia(item: MediaItem): boolean {
  const cat = String(item.categoryLabel || '').toLowerCase();
  const genres = (item.genres || []).map((g) => g.toLowerCase());
  return /\bsports?\b/i.test(cat) || genres.some((g) => /\bsports?\b/i.test(g));
}

export function hydrateMediaList(
  rawList: RawMediaEntry[],
  castDir: Record<string, CastMember>,
  domains: Record<string, string> = STREAM_DOMAINS
): MediaItem[] {
  return rawList
    .map(({ castIds = [], ...rest }) => ({
      ...rest,
      streamUrl: resolveDynamicStreamUrl(rest, domains),
      cast: castIds.map((id) => castDir[id]).filter(Boolean),
    }))
    .filter((item) => !isSportsMedia(item));
}

export const CAST_DIRECTORY: Record<string, CastMember> =
  rawCatalog.cast as unknown as Record<string, CastMember>;

export const MEDIA_CATALOG: MediaItem[] = hydrateMediaList(
  rawCatalog.media as unknown as RawMediaEntry[],
  CAST_DIRECTORY,
  STREAM_DOMAINS
);

export const LIVE_CHANNELS: LiveChannel[] = (
  rawCatalog.liveChannels as unknown as LiveChannel[]
).filter((ch) => !isSportsChannel(ch));

export function computeCatalogFilterOptions(catalog: MediaItem[]) {
  const countryCounts = catalog.reduce<Record<string, number>>((acc, item) => {
    acc[item.country] = (acc[item.country] || 0) + 1;
    return acc;
  }, {});

  const countries: string[] = [
    'All',
    ...Object.keys(countryCounts).sort(
      (a, b) => countryCounts[b] - countryCounts[a] || a.localeCompare(b)
    ),
  ];

  const genreCounts = catalog.reduce<Record<string, number>>((acc, item) => {
    const main = item.genres[0];
    if (main) acc[main] = (acc[main] || 0) + 1;
    return acc;
  }, {});

  const genres: string[] = [
    'All',
    ...Object.keys(genreCounts).sort(
      (a, b) => genreCounts[b] - genreCounts[a] || a.localeCompare(b)
    ),
  ];

  const years: string[] = [
    'All',
    ...Array.from(new Set(catalog.map((item) => String(item.year)))).sort(
      (a, b) => Number(b) - Number(a)
    ),
  ];

  return { countries, genres, years };
}

const initialFilters = computeCatalogFilterOptions(MEDIA_CATALOG);
export const COUNTRY_OPTIONS: string[] = initialFilters.countries;
export const GENRE_OPTIONS: string[] = initialFilters.genres;
export const YEAR_OPTIONS: string[] = initialFilters.years;

export function countryToDemonym(country: string): string {
  const map: Record<string, string> = {
    china: 'Chinese',
    'south korea': 'Korean',
    usa: 'American',
    india: 'Indian',
    tanzania: 'Tanzanian',
    nigeria: 'Nigerian',
    kenya: 'Kenyan',
    uk: 'British',
    japan: 'Japanese',
    poland: 'Polish',
    chile: 'Chilean',
    spain: 'Spanish',
    thailand: 'Thai',
    ireland: 'Irish',
    australia: 'Australian',
    kazakhstan: 'Kazakh',
    france: 'French',
    italy: 'Italian',
    'new zealand': 'New Zealand',
    finland: 'Finnish',
    colombia: 'Colombian',
    canada: 'Canadian',
    malaysia: 'Malaysian',
  };
  return map[country.trim().toLowerCase()] || country;
}

/**
 * Resolves all playable audio versions for a title.
 * Automatically merges versions sharing the same tmdbId OR defined in item.audioTracks.
 * - If BOTH Main Language & Swahili Narrated exist -> returns both so UI prompts user.
 * - If ONLY Swahili OR ONLY Main Language exists -> returns 1 option so playback starts directly.
 */
export function resolveAudioOptionsForItem(
  item: MediaItem,
  catalog: MediaItem[]
): AudioTrackOption[] {
  const collected: AudioTrackOption[] = [];

  if (item.audioTracks && item.audioTracks.length > 0) {
    collected.push(...item.audioTracks);
  }

  // Merge sibling catalog entries sharing the same tmdbId
  if (item.tmdbId) {
    const siblings = catalog.filter(
      (other) => other.tmdbId === item.tmdbId && other.id !== item.id
    );
    siblings.forEach((sib) => {
      if (sib.audioTracks && sib.audioTracks.length > 0) {
        sib.audioTracks.forEach((track) => {
          if (!collected.some((t) => t.id === track.id)) {
            collected.push(track);
          }
        });
      } else {
        const trackId: 'main' | 'sw' = sib.swahiliNarrated ? 'sw' : 'main';
        if (!collected.some((t) => t.id === trackId)) {
          collected.push({
            id: trackId,
            label: sib.swahiliNarrated
              ? 'Swahili Narrated'
              : `Main Language (${sib.language})`,
            languageName: sib.swahiliNarrated ? 'Swahili' : sib.language,
            streamUrl: sib.streamUrl || '',
            bunnyLibraryId: sib.bunnyLibraryId,
            bunnyVideoId: sib.bunnyVideoId,
            isSwahiliNarrated: sib.swahiliNarrated,
          });
        }
      }
    });
  }

  if (collected.length === 0) {
    const isSw = Boolean(item.swahiliNarrated || item.language.toLowerCase() === 'swahili');
    return [
      {
        id: isSw ? 'sw' : 'main',
        label: isSw ? 'Swahili Narrated' : `Main Language (${item.language})`,
        languageName: isSw ? 'Swahili' : item.language,
        streamUrl: item.streamUrl || '',
        bunnyLibraryId: item.bunnyLibraryId,
        bunnyVideoId: item.bunnyVideoId,
        isSwahiliNarrated: isSw,
      },
    ];
  }

  return collected;
}

export const INITIAL_WATCH_PROGRESS: WatchProgressEntry[] = [];
