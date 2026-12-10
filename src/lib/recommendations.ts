import { MediaItem, WatchProgressEntry } from '../types/media';

export const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

export interface TmdbDiscoverySignal {
  latestTmdbIds: number[];
  latestTitles: string[];
  mediaOverridesByTmdbId?: Record<
    number,
    {
      image?: string;
      backdropImage?: string;
      rating?: number;
      year?: number;
      isNew?: boolean;
    }
  >;
}

const CJK_TITLE_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

function normalizeTitleForMatch(title?: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getDailyDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function dailySeededShuffle<T extends { id: string }>(
  items: T[],
  salt = 'neliplay'
): T[] {
  const dayKey = getDailyDateKey();
  return items
    .map((item) => ({
      item,
      weight: hashSeed(`${dayKey}:${salt}:${item.id}`),
    }))
    .sort((a, b) => a.weight - b.weight)
    .map((entry) => entry.item);
}

export function filterFreshContinueWatching(
  progress: WatchProgressEntry[],
  now = Date.now()
): WatchProgressEntry[] {
  return progress.filter(
    (entry) =>
      typeof entry.updatedAt === 'number' &&
      now - entry.updatedAt <= TWO_DAYS_MS
  );
}

function buildSignalLookup(signal?: TmdbDiscoverySignal) {
  const idSet = new Set<number>(signal?.latestTmdbIds || []);
  const titleSet = new Set<string>(
    (signal?.latestTitles || []).map(normalizeTitleForMatch).filter(Boolean)
  );
  return { idSet, titleSet };
}

function isTmdbLatestMatch(
  item: MediaItem,
  lookup: { idSet: Set<number>; titleSet: Set<string> }
): boolean {
  if (item.tmdbId && lookup.idSet.has(item.tmdbId)) return true;
  const norm = normalizeTitleForMatch(item.title);
  if (norm && norm.length >= 3 && lookup.titleSet.has(norm)) return true;
  return false;
}

export function getRecommendedMovies(
  catalog: MediaItem[],
  watchProgress: WatchProgressEntry[],
  savedIds: string[],
  limit = 14,
  tmdbSignal?: TmdbDiscoverySignal
): MediaItem[] {
  const dayKey = getDailyDateKey();
  const currentYear = new Date().getFullYear();
  const signalLookup = buildSignalLookup(tmdbSignal);
  const watchedMap = new Map<string, WatchProgressEntry>();
  watchProgress.forEach((p) => watchedMap.set(p.mediaId, p));

  const genreWeights = new Map<string, number>();
  const countryWeights = new Map<string, number>();
  let swBias = 0;

  const catalogById = new Map(catalog.map((m) => [m.id, m]));

  savedIds.forEach((id) => {
    const m = catalogById.get(id);
    if (!m) return;
    if (m.genres[0]) {
      genreWeights.set(m.genres[0], (genreWeights.get(m.genres[0]) || 0) + 2.5);
    }
    countryWeights.set(m.country, (countryWeights.get(m.country) || 0) + 1.5);
    if (m.swahiliNarrated) swBias += 1.2;
  });

  watchProgress.slice(0, 12).forEach((entry, idx) => {
    const m = catalogById.get(entry.mediaId);
    if (!m) return;
    const recencyWeight = Math.max(0.8, 3.2 - idx * 0.22);
    if (m.genres[0]) {
      genreWeights.set(m.genres[0], (genreWeights.get(m.genres[0]) || 0) + recencyWeight);
    }
    countryWeights.set(m.country, (countryWeights.get(m.country) || 0) + recencyWeight * 0.55);
    if (m.swahiliNarrated) swBias += 0.9;
  });

  // Prefer movies & latest TMDB-backed releases cleanly (avoid untranslated raw CJK titles when cleaner options exist)
  const cleanPool = catalog.filter((item) => !CJK_TITLE_RE.test(item.title));
  const candidatePool = cleanPool.length >= limit ? cleanPool : catalog;

  return candidatePool
    .map((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      const isMovie = cType === 'movie' || item.kind === 'movie';
      const tmdbMatched = isTmdbLatestMatch(item, signalLookup);

      const mainGenre = item.genres[0] || '';
      const genreScore = genreWeights.get(mainGenre) || 0;
      const countryScore = countryWeights.get(item.country) || 0;
      const swScore = item.swahiliNarrated && swBias > 0 ? Math.min(2.0, swBias * 0.45) : 0;

      // Strong priority for new & latest movies via TMDB + release year
      const movieBias = isMovie ? 4.8 : cType === 'series' ? 0.5 : -2.2;
      const yearBias =
        item.year >= currentYear
          ? 6.5
          : item.year === currentYear - 1
          ? 4.6
          : item.year === currentYear - 2
          ? 1.5
          : -4.5;
      const tmdbScore = (tmdbMatched ? 6.2 : 0) + (item.tmdbId ? 2.4 : 0);
      const freshnessScore = (item.isNew ? 2.4 : 0) + (item.popular ? 1.8 : 0) + (item.featured ? 1.4 : 0);
      const visualScore = item.backdropImage || item.image ? 1.2 : -3;
      const qualityScore = Math.max(0, item.rating - 5.5) * 0.65;
      const dailyJitter = (hashSeed(`${dayKey}:rec:${item.id}`) % 1000) / 360; // 0..2.77 daily rotation
      const alreadyWatchedPenalty = watchedMap.has(item.id) ? -2.4 : 0;

      const totalScore =
        movieBias +
        yearBias +
        tmdbScore +
        freshnessScore +
        visualScore +
        genreScore +
        countryScore +
        swScore +
        qualityScore +
        dailyJitter +
        alreadyWatchedPenalty;

      return { item, totalScore };
    })
    .sort((a, b) => b.totalScore - a.totalScore)
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function getDailyHeroLineup(
  catalog: MediaItem[],
  watchProgress: WatchProgressEntry[],
  savedIds: string[],
  limit = 9,
  tmdbSignal?: TmdbDiscoverySignal
): MediaItem[] {
  const dayKey = getDailyDateKey();
  const currentYear = new Date().getFullYear();
  const signalLookup = buildSignalLookup(tmdbSignal);

  // Filter out untranslated titles and prioritize visual-rich movies
  const visualCleanPool = catalog.filter(
    (item) =>
      Boolean(item.backdropImage || item.image) &&
      !CJK_TITLE_RE.test(item.title) &&
      (item.contentType || item.kind) !== 'short_drama'
  );
  const basePool = visualCleanPool.length >= limit ? visualCleanPool : catalog;

  // Score every candidate heavily towards TMDB latest + newest release movies (2025/2026+)
  const rankedPool = basePool
    .map((item) => {
      const cType = item.contentType || (item.kind === 'series' ? 'series' : 'movie');
      const isMovie = cType === 'movie' || item.kind === 'movie';
      const tmdbMatched = isTmdbLatestMatch(item, signalLookup);
      const movieScore = isMovie ? 6.0 : -1.5;
      const recencyScore =
        item.year >= currentYear
          ? 7.0
          : item.year === currentYear - 1
          ? 5.0
          : item.year === currentYear - 2
          ? 1.0
          : -5.0;
      const tmdbScore = (tmdbMatched ? 7.5 : 0) + (item.tmdbId ? 3.0 : 0);
      const editorialScore = (item.featured ? 2.2 : 0) + (item.isNew ? 2.0 : 0) + (item.popular ? 1.5 : 0);
      const backdropBonus = item.backdropImage ? 1.5 : 0;
      const dailyJitter = (hashSeed(`${dayKey}:hero:${item.id}`) % 1000) / 340; // ~0..2.94 fresh daily order

      return {
        item,
        score: movieScore + recencyScore + tmdbScore + editorialScore + backdropBonus + dailyJitter,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);

  // Take top fresh latest movies pool and mix in 1-2 personalized new picks if user has history
  const topNewMovies = rankedPool.slice(0, Math.max(limit * 2, 18));
  const rotatedTop = dailySeededShuffle(topNewMovies, 'hero-latest-movies');

  if (watchProgress.length > 0 || savedIds.length > 0) {
    const personalized = getRecommendedMovies(topNewMovies, watchProgress, savedIds, 2, tmdbSignal);
    const seen = new Set<string>();
    const combined: MediaItem[] = [];
    for (const m of [...personalized, ...rotatedTop]) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        combined.push(m);
      }
      if (combined.length >= limit) break;
    }
    return combined;
  }

  return rotatedTop.slice(0, limit);
}
