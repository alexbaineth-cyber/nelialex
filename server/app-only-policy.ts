import type { ServerMediaRecord } from './shared-types.ts';
import { containsChinese } from './translation-service.ts';

/**
 * Automatic quota: exactly 200 non-adult movies in every 1,000-movie bucket (20%)
 * are locked to Watch in App only.
 *
 * Rules:
 *  1. Exempt titles (Spider-Man: Brand New Day) are NEVER locked.
 *  2. Adult / 18+ / manual_review / spoof entries are NEVER locked and are excluded
 *     from the 1,000-movie quota pool so they don't compress locks onto Page 1.
 *  3. Flagship / mandatory premium movies (Avengers: Doomsday, Dune: Part Three,
 *     Top of Week, high-rated 2025+ TMDB blockbusters) are locked first.
 *  4. Remaining slots in every 1,000-movie bucket are spread EVENLY across the
 *     entire bucket via proportional stride so web visitors still see ~70-80%
 *     playable movies across pages.
 */
export const APP_ONLY_BUCKET_SIZE = 1000;
export const APP_ONLY_PER_1000_MOVIES = 200;

const SPIDERMAN_BRAND_NEW_DAY_RE = /spider[\s:._-]*man[\s:._-]*brand[\s:._-]*new[\s:._-]*day/i;
const AVENGERS_DOOMSDAY_RE = /avengers[\s:._-]*dooms?\s*day/i;
const FLAGSHIP_PREMIUM_RE = /\b(dune[\s:._-]*part[\s:._-]*three|dune[\s:._-]*3)\b/i;
const LOW_QUALITY_OR_ADULT_RE = /\b(gta\s*5|creampie|porn|xxx|erotic|nsfw|hentai|softcore|nude)\b/i;

type AppOnlyCandidate = Pick<
  ServerMediaRecord,
  | 'id'
  | 'title'
  | 'originalTitle'
  | 'tmdbId'
  | 'kind'
  | 'appOnly'
  | 'rating'
  | 'year'
  | 'featured'
  | 'popular'
  | 'topOfWeek'
  | 'swahiliNarrated'
  | 'sourceProvider'
  | 'ageRating'
  | 'explicitContentReviewStatus'
>;

export function isExcludedFromAppOnly(item?: Partial<AppOnlyCandidate> | null): boolean {
  if (!item) return false;
  if (String(item.id || '').toLowerCase() === 'hn-152730') return true;
  const hay = `${item.id || ''} ${item.title || ''} ${item.originalTitle || ''}`;
  return SPIDERMAN_BRAND_NEW_DAY_RE.test(hay);
}

export function isMandatoryAppOnly(item?: Partial<AppOnlyCandidate> | null): boolean {
  if (!item || isExcludedFromAppOnly(item)) return false;
  if (item.appOnly === true) return true;
  if (item.tmdbId === 1003596) return true;
  const hay = `${item.id || ''} ${item.title || ''} ${item.originalTitle || ''}`;
  return AVENGERS_DOOMSDAY_RE.test(hay);
}

function isDisqualifiedForPremiumLock(item: AppOnlyCandidate): boolean {
  const titleText = `${item.title || ''} ${item.originalTitle || ''}`;
  return (
    item.ageRating === '18+' ||
    item.explicitContentReviewStatus === 'manual_review' ||
    item.explicitContentReviewStatus === 'rejected' ||
    LOW_QUALITY_OR_ADULT_RE.test(titleText)
  );
}

function isFlagshipPremiumMovie(item: AppOnlyCandidate): boolean {
  if (isExcludedFromAppOnly(item) || isDisqualifiedForPremiumLock(item)) return false;
  if (isMandatoryAppOnly(item)) return true;

  const titleText = String(item.title || '');
  if (containsChinese(titleText)) return false;

  const hay = `${item.id || ''} ${titleText} ${item.originalTitle || ''}`;
  if (FLAGSHIP_PREMIUM_RE.test(hay)) return true;

  const rating = Number(item.rating) || 0;
  const year = Number(item.year) || 0;

  if (item.topOfWeek) return true;

  if (year >= 2025 && rating >= 8.0 && item.tmdbId && item.tmdbId > 0) {
    return true;
  }

  return false;
}

export function applyAutomaticAppOnlyPolicy<T extends AppOnlyCandidate>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length === 0) return items;

  // Exclude 18+/adult/spoof titles from the quota pool so the 200/1,000 ratio stays true
  // and never concentrates all locks onto the front page.
  const eligibleMovies = items.filter(
    (item) => item.kind === 'movie' && !isDisqualifiedForPremiumLock(item)
  );
  const lockedIds = new Set<string>();

  for (let start = 0; start < eligibleMovies.length; start += APP_ONLY_BUCKET_SIZE) {
    const bucket = eligibleMovies.slice(start, start + APP_ONLY_BUCKET_SIZE);
    const bucketQuota = Math.max(
      1,
      Math.round((bucket.length * APP_ONLY_PER_1000_MOVIES) / APP_ONLY_BUCKET_SIZE)
    );
    const bucketLocked = new Set<string>();

    // 1. Mandatory & flagship premium movies first (never Spider-Man: Brand New Day)
    for (const movie of bucket) {
      if (isFlagshipPremiumMovie(movie)) {
        bucketLocked.add(movie.id);
      }
    }

    // 2. Fill remaining quota evenly across the rest of this 1,000-movie bucket
    //    using proportional stride so locks are distributed evenly across all pages.
    const needed = bucketQuota - bucketLocked.size;
    if (needed > 0) {
      const remaining = bucket.filter(
        (movie) => !bucketLocked.has(movie.id) && !isExcludedFromAppOnly(movie)
      );

      if (remaining.length <= needed) {
        for (const movie of remaining) {
          bucketLocked.add(movie.id);
        }
      } else {
        const stride = remaining.length / needed;
        for (let i = 0; i < needed; i += 1) {
          const idx = Math.min(
            remaining.length - 1,
            Math.floor(i * stride + stride * 0.5)
          );
          const pick = remaining[idx];
          if (pick) bucketLocked.add(pick.id);
        }
      }
    }

    for (const id of bucketLocked) {
      lockedIds.add(id);
    }
  }

  return items.map((item) => {
    if (isExcludedFromAppOnly(item)) {
      return item.appOnly ? { ...item, appOnly: false } : item;
    }
    if (lockedIds.has(item.id) || isMandatoryAppOnly(item)) {
      return item.appOnly === true ? item : { ...item, appOnly: true };
    }
    return item.appOnly ? { ...item, appOnly: undefined } : item;
  });
}

/**
 * Strip playable stream links from web-facing API responses for appOnly titles.
 * Android App API (/api/v1/android/catalog) does NOT call this so app users can play them.
 */
export function sanitizeAppOnlyForWeb<T extends ServerMediaRecord>(item: T): T {
  if (!item || !item.appOnly || isExcludedFromAppOnly(item)) return item;
  return {
    ...item,
    streamUrl: undefined,
    bunnyVideoId: undefined,
    audioTracks: undefined,
    playbackVersions: undefined,
    episodes: Array.isArray(item.episodes)
      ? item.episodes.map((ep) => ({ ...ep, streamUrl: '' }))
      : undefined,
  };
}

const SPIDERMAN_TMDB_POSTER = 'https://image.tmdb.org/t/p/w500/bjiS5ipwxb9JFy3XRRN4OAilSeX.jpg';
const SPIDERMAN_TMDB_BACKDROP = 'https://image.tmdb.org/t/p/w1280/subj7knTn4DeS6KS7qI66EQKe9i.jpg';

/**
 * Configure verified baked-in provider gambling-intro skip timings and official TMDB
 * artwork for Spider-Man: Brand New Day (hn-152730), persisting across Hongniu re-syncs.
 */
export function applyKnownIntroAdConfig<T extends ServerMediaRecord>(item: T): T {
  if (!item) return item;
  if (String(item.id || '').toLowerCase() === 'hn-152730') {
    const nextAdConfig = item.adConfig?.hasEmbeddedAd
      ? item.adConfig
      : {
          hasEmbeddedAd: true,
          adDurationSeconds: 23,
          skipWindowSeconds: 45,
          skipTargetSeconds: 23,
        };
    return {
      ...item,
      tmdbId: item.tmdbId || 969681,
      tmdbStatus: 'matched',
      providerPoster: item.providerPoster || (item.image && item.image !== SPIDERMAN_TMDB_POSTER ? item.image : undefined),
      image: SPIDERMAN_TMDB_POSTER,
      backdropImage: SPIDERMAN_TMDB_BACKDROP,
      adConfig: nextAdConfig,
    };
  }
  return item;
}
