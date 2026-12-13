import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { ServerMediaRecord, TranslationCacheEntry } from './shared-types.ts';
import {
  loadHongniuCatalogueStore,
  loadTmdbCache,
  loadTranslationCache,
  saveHongniuCatalogueStore,
  saveTmdbCache,
  saveTranslationCache,
  type TmdbCacheRecord,
} from './storage-store.ts';
import {
  normalizeConfirmedLanguage,
  stripVersionTagsFromTitle,
  tmdbIsoToLanguageName,
} from './version-grouping.ts';

const CHINESE_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

export function containsChinese(text?: string | null): boolean {
  if (!text || typeof text !== 'string') return false;
  return CHINESE_CHAR_RE.test(text);
}

export function computeTranslationSourceHash(item: {
  originalTitle?: string;
  title: string;
  originalSynopsis?: string;
  synopsisEn: string;
  categoryLabel?: string;
}): string {
  const payload = JSON.stringify({
    t: item.originalTitle || item.title,
    s: item.originalSynopsis || item.synopsisEn,
    c: item.categoryLabel || '',
  });
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16);
}

const GENRE_TRANSLATION_MAP: Record<string, string> = {
  动作: 'Action',
  动作片: 'Action',
  喜剧: 'Comedy',
  喜剧片: 'Comedy',
  爱情: 'Romance',
  爱情片: 'Romance',
  科幻: 'Sci-Fi',
  科幻片: 'Sci-Fi',
  恐怖: 'Horror',
  恐怖片: 'Horror',
  惊悚: 'Thriller',
  剧情: 'Drama',
  剧情片: 'Drama',
  战争: 'War',
  战争片: 'War',
  犯罪: 'Crime',
  悬疑: 'Thriller',
  奇幻: 'Fantasy',
  冒险: 'Adventure',
  动画: 'Animation',
  动漫: 'Animation',
  动漫电影: 'Animation',
  中国动漫: 'Animation',
  日本动漫: 'Animation',
  欧美动漫: 'Animation',
  纪录片: 'Documentary',
  国产剧: 'Drama',
  韩剧: 'Drama',
  日剧: 'Drama',
  欧美剧: 'Drama',
  泰剧: 'Drama',
  港台剧: 'Drama',
  港澳剧: 'Drama',
  台湾剧: 'Drama',
  连续剧: 'Drama',
  电影: 'Drama',
  短剧: 'Short Drama',
  古装仙侠: 'Costume Fantasy',
  现代都市: 'Modern Urban',
  穿越年代: 'Time Travel',
  言情总裁: 'CEO Romance',
  重生民国: 'Period Rebirth',
  反转爽剧: 'Plot Twist Drama',
  脑洞悬疑: 'Mystery Thriller',
  擦边短剧: 'Romantic Drama',
  AI漫剧: 'AI Animated Drama',
  综艺: 'Variety',
  大陆综艺: 'Variety',
  日韩综艺: 'Variety',
  港台综艺: 'Variety',
  欧美综艺: 'Variety',
  伦理片: 'Mature Drama',
  伦理: 'Mature Drama',
  情色: 'Romance',
};

const COUNTRY_TRANSLATION_MAP: Record<string, string> = {
  中国: 'China',
  中国大陆: 'China',
  内地: 'China',
  大陆: 'China',
  香港: 'Hong Kong',
  中国香港: 'Hong Kong',
  台湾: 'Taiwan',
  中国台湾: 'Taiwan',
  韩国: 'South Korea',
  南韩: 'South Korea',
  日本: 'Japan',
  美国: 'USA',
  英国: 'UK',
  法国: 'France',
  德国: 'Germany',
  泰国: 'Thailand',
  印度: 'India',
  西班牙: 'Spain',
  意大利: 'Italy',
  加拿大: 'Canada',
  澳大利亚: 'Australia',
  俄罗斯: 'Russia',
  波兰: 'Poland',
  其他: 'International',
};

const LANGUAGE_TRANSLATION_MAP: Record<string, string> = {
  国语: 'Mandarin',
  汉语普通话: 'Mandarin',
  普通话: 'Mandarin',
  粤语: 'Cantonese',
  英语: 'English',
  韩语: 'Korean',
  日语: 'Japanese',
  泰语: 'Thai',
  法语: 'French',
  德语: 'German',
  西班牙语: 'Spanish',
  葡萄牙语: 'Portuguese',
  印地语: 'Hindi',
  阿拉伯语: 'Arabic',
  波兰语: 'Polish',
  俄语: 'Russian',
  中字: 'Chinese Sub',
};

export function mapChineseGenreToEnglish(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Drama';
  return GENRE_TRANSLATION_MAP[trimmed] || (containsChinese(trimmed) ? 'Drama' : trimmed);
}

export function mapChineseGenresList(raw?: string, fallbackPrimary?: string): string[] {
  const tokens = String(raw || '')
    .split(/[,/、|;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  const add = (g: string) => {
    if (g && !out.includes(g)) out.push(g);
  };
  if (fallbackPrimary) add(mapChineseGenreToEnglish(fallbackPrimary));
  for (const tok of tokens) {
    if (tok === '伦理片' || tok === '伦理') {
      add('Mature Drama');
      add('Romance');
      add('Drama');
      continue;
    }
    const mapped = GENRE_TRANSLATION_MAP[tok];
    if (mapped) add(mapped);
    else if (!containsChinese(tok) && tok.length >= 2) add(tok);
  }
  if (out.length === 0) out.push('Drama');
  return out;
}

export function mapChineseCountryToEnglish(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'China';
  return COUNTRY_TRANSLATION_MAP[trimmed] || (containsChinese(trimmed) ? 'International' : trimmed);
}

export function mapChineseLanguageToEnglish(raw?: string): string {
  return normalizeConfirmedLanguage(raw).language;
}

export function normalizeEpisodeLabelToEnglish(raw: string, epNumber: number): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return `Episode ${epNumber}`;
  if (trimmed === '正片' || trimmed === 'HD' || trimmed === 'HD中字') {
    return 'Full Feature';
  }
  const epMatch = trimmed.match(/第(\d+)[集期话]/);
  if (epMatch) {
    return trimmed.includes('期') ? `Part ${epMatch[1]}` : `Episode ${epMatch[1]}`;
  }
  if (!containsChinese(trimmed)) return trimmed;
  return `Episode ${epNumber}`;
}

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export interface TranslationRunStatus {
  isRunning: boolean;
  geminiConfigured: boolean;
  lastRunAt: number | null;
  translatedInLastRun: number;
  failedInLastRun: number;
  lastError: string | null;
}

const translationRunStatus: TranslationRunStatus = {
  isRunning: false,
  geminiConfigured: isGeminiConfigured(),
  lastRunAt: null,
  translatedInLastRun: 0,
  failedInLastRun: 0,
  lastError: null,
};

export function getTranslationStatusSnapshot() {
  const store = loadHongniuCatalogueStore();
  const items = Object.values(store);
  const translated = items.filter((m) => m.translationStatus === 'translated').length;
  const pending = items.filter((m) => m.translationStatus === 'pending').length;
  const failed = items.filter((m) => m.translationStatus === 'failed').length;
  const notNeeded = items.filter((m) => m.translationStatus === 'not_needed').length;
  const tmdbMatched = items.filter((m) => Boolean(m.tmdbId)).length;

  return {
    ...translationRunStatus,
    geminiConfigured: isGeminiConfigured(),
    cacheEntries: Object.keys(loadTranslationCache()).length,
    tmdbCacheEntries: Object.keys(loadTmdbCache()).length,
    totalImported: items.length,
    translated,
    pending,
    failed,
    notNeeded,
    tmdbMatched,
  };
}

const TMDB_GENRE_ID_NAMES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'Drama',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
  10759: 'Action',
  10765: 'Sci-Fi',
  10768: 'War',
};

function applyTmdbHitToItem(item: ServerMediaRecord, tmdbHit: TmdbCacheRecord): void {
  if (!tmdbHit.tmdbId || tmdbHit.status !== 'matched') return;
  item.tmdbId = tmdbHit.tmdbId;
  item.tmdbStatus = 'matched';

  if (tmdbHit.title && !containsChinese(tmdbHit.title)) {
    item.title = stripVersionTagsFromTitle(tmdbHit.title) || tmdbHit.title;
  }
  if (tmdbHit.overview) {
    item.synopsisEn = tmdbHit.overview;
  }
  if (tmdbHit.poster) {
    // Preserve Chinese/provider-specific poster internally, always prefer official original TMDB poster
    if (item.image && !item.image.includes('image.tmdb.org')) {
      item.providerPoster = item.providerPoster || item.image;
    }
    item.image = tmdbHit.poster;
  }
  if (tmdbHit.backdrop) {
    item.backdropImage = tmdbHit.backdrop;
  }
  if (tmdbHit.rating) {
    item.rating = tmdbHit.rating;
  }
  if (tmdbHit.year && tmdbHit.year >= 1950 && tmdbHit.year <= 2030) {
    item.year = tmdbHit.year;
  }
  if (tmdbHit.originalLanguage) {
    item.originalLanguage = tmdbHit.originalLanguage;
  }
  if (tmdbHit.genres && tmdbHit.genres.length > 0) {
    item.genres = tmdbHit.genres;
  }
}

// Strict TMDB matcher: validates cleaned English + zh-CN titles + year (+/-1) + media type
export async function matchTmdbStrictlyForItem(
  item: ServerMediaRecord,
  tmdbFetch: ((path: string) => Promise<unknown>) | null
): Promise<TmdbCacheRecord | null> {
  if (!tmdbFetch) return null;

  const cleanEnglish = !containsChinese(item.title)
    ? stripVersionTagsFromTitle(item.title)
    : '';
  const cleanOriginal = stripVersionTagsFromTitle(item.originalTitle || '');
  const altClean = (item.alternativeTitles || [])
    .map((t) => stripVersionTagsFromTitle(t))
    .filter((t) => t && !containsChinese(t));

  const searchCandidates = Array.from(
    new Set([cleanEnglish, altClean[0] || '', cleanOriginal].map((s) => s.trim()).filter(Boolean))
  );
  if (searchCandidates.length === 0) return null;

  const querySignature = `${item.kind}:${item.year}:${searchCandidates.join('|').toLowerCase()}`;
  const tmdbCache = loadTmdbCache();
  const existingCache = tmdbCache[item.id];
  if (existingCache) {
    if (existingCache.status === 'matched') {
      return existingCache;
    }
    // Only skip retry if signature matches AND English candidate didn't newly arrive after translation
    if (existingCache.querySignature === querySignature) {
      return existingCache;
    }
    if (!cleanEnglish && existingCache.matchedAt > Date.now() - 12 * 60 * 60 * 1000) {
      return existingCache;
    }
  }

  const endpointKind = item.kind === 'series' ? 'tv' : 'movie';
  type TmdbSearchRow = {
    id: number;
    title?: string;
    name?: string;
    original_title?: string;
    original_name?: string;
    original_language?: string;
    overview?: string;
    poster_path?: string | null;
    backdrop_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    genre_ids?: number[];
    vote_average?: number;
    vote_count?: number;
    popularity?: number;
  };

  for (const q of searchCandidates) {
    try {
      const yearParam =
        item.year >= 1970 && item.year <= 2030
          ? endpointKind === 'movie'
            ? `&year=${item.year}`
            : `&first_air_date_year=${item.year}`
          : '';

      const langParam = containsChinese(q) ? 'zh-CN' : 'en-US';
      const data = (await tmdbFetch(
        `/search/${endpointKind}?query=${encodeURIComponent(q)}&include_adult=false&language=${langParam}${yearParam}&page=1`
      )) as { results?: TmdbSearchRow[] };

      const results = Array.isArray(data?.results) ? data.results : [];
      if (results.length === 0) continue;

      const normQ = stripVersionTagsFromTitle(q)
        .toLowerCase()
        .replace(/['’`:：\-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const matched = results.find((r) => {
        const candDate = r.release_date || r.first_air_date || '';
        const candYear = Number(candDate.slice(0, 4)) || 0;
        const yearValid = !item.year || !candYear || Math.abs(candYear - item.year) <= 1;
        if (!yearValid) return false;

        const titles = [r.title, r.name, r.original_title, r.original_name]
          .filter((t): t is string => Boolean(t))
          .map((t) =>
            stripVersionTagsFromTitle(t)
              .toLowerCase()
              .replace(/['’`:：\-]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
          );

        return titles.some(
          (t) => t === normQ || (containsChinese(normQ) && (t.includes(normQ) || normQ.includes(t)))
        );
      });

      if (matched) {
        // If matched via zh-CN query, also fetch canonical en-US TMDB details/poster
        let canonical = matched;
        if (langParam === 'zh-CN') {
          try {
            const enDetails = (await tmdbFetch(
              `/${endpointKind}/${matched.id}?language=en-US`
            )) as TmdbSearchRow & { genres?: { id: number; name: string }[] };
            if (enDetails && (enDetails.title || enDetails.name)) {
              canonical = enDetails;
            }
          } catch {
            // Keep matched payload
          }
        }

        const candDate = canonical.release_date || canonical.first_air_date || matched.release_date || '';
        const candYear = Number(candDate.slice(0, 4)) || undefined;
        const mappedGenres = Array.isArray((canonical as { genres?: { name: string }[] }).genres)
          ? (canonical as { genres?: { name: string }[] }).genres!.map((g) => g.name).slice(0, 4)
          : (canonical.genre_ids || [])
              .map((gid) => TMDB_GENRE_ID_NAMES[gid])
              .filter(Boolean)
              .slice(0, 4);

        const posterPath = canonical.poster_path || matched.poster_path;
        const backdropPath = canonical.backdrop_path || matched.backdrop_path;
        const record: TmdbCacheRecord = {
          tmdbId: canonical.id || matched.id,
          mediaType: endpointKind,
          title: (canonical.title || canonical.name || matched.title || matched.name || '').trim(),
          originalTitle: (canonical.original_title || canonical.original_name || '').trim() || undefined,
          originalLanguage: tmdbIsoToLanguageName(canonical.original_language || matched.original_language),
          overview: (canonical.overview || matched.overview || '').trim() || undefined,
          poster: posterPath ? `https://image.tmdb.org/t/p/w500${posterPath}` : undefined,
          backdrop: backdropPath ? `https://image.tmdb.org/t/p/w1280${backdropPath}` : undefined,
          genres: mappedGenres.length > 0 ? mappedGenres : undefined,
          year: candYear,
          rating:
            typeof canonical.vote_average === 'number' && canonical.vote_average > 0
              ? Number(canonical.vote_average.toFixed(1))
              : undefined,
          querySignature,
          matchedAt: Date.now(),
          status: 'matched',
        };
        tmdbCache[item.id] = record;
        saveTmdbCache(tmdbCache);
        return record;
      }
    } catch {
      // Non-fatal TMDB lookup failure
    }
  }

  const unmatched: TmdbCacheRecord = {
    tmdbId: null,
    querySignature,
    matchedAt: Date.now(),
    status: 'unmatched',
  };
  tmdbCache[item.id] = unmatched;
  saveTmdbCache(tmdbCache);
  return unmatched;
}

export async function translateBatchWithGemini(
  items: ServerMediaRecord[],
  tmdbFetch: ((path: string) => Promise<unknown>) | null = null
): Promise<{ translated: number; failed: number }> {
  const ai = getGeminiClient();
  const translationCache = loadTranslationCache();
  let translatedCount = 0;
  let failedCount = 0;

  // First apply any cached translations or confident TMDB matches
  const needsGemini: ServerMediaRecord[] = [];
  for (const item of items) {
    const hash = computeTranslationSourceHash(item);
    const cached = translationCache[item.id];
    if (cached && cached.sourceHash === hash && cached.translatedTitle && !containsChinese(cached.translatedTitle)) {
      item.title = stripVersionTagsFromTitle(cached.translatedTitle) || cached.translatedTitle;
      if (cached.translatedSynopsis) item.synopsisEn = cached.translatedSynopsis;
      if (cached.translatedGenres?.length) item.genres = cached.translatedGenres;
      if (cached.translatedCategory) item.categoryLabel = cached.translatedCategory;
      item.translationStatus = 'translated';
      item.translationSource = cached.provider;
      item.translationError = undefined;
      translatedCount += 1;

      if (tmdbFetch && !item.tmdbId) {
        const tmdbHit = await matchTmdbStrictlyForItem(item, tmdbFetch);
        if (tmdbHit && tmdbHit.status === 'matched') {
          applyTmdbHitToItem(item, tmdbHit);
        }
      }
      continue;
    }

    // Try confident TMDB enrichment first if TMDB is configured
    if (tmdbFetch) {
      const tmdbHit = await matchTmdbStrictlyForItem(item, tmdbFetch);
      if (tmdbHit && tmdbHit.status === 'matched' && tmdbHit.tmdbId && tmdbHit.title && !containsChinese(tmdbHit.title)) {
        applyTmdbHitToItem(item, tmdbHit);
        item.translationStatus = 'translated';
        item.translationSource = 'tmdb';
        item.translationError = undefined;
        if (item.explicitContentReviewStatus === 'manual_review') {
          item.explicitContentReviewStatus = 'approved';
          item.catalogueEligibility = 'eligible';
          item.reviewReason = 'Confirmed non-explicit feature film via TMDB match';
        }

        translationCache[item.id] = {
          sourceHash: hash,
          originalTitle: item.originalTitle || item.title,
          translatedTitle: item.title,
          originalSynopsis: item.originalSynopsis,
          translatedSynopsis: item.synopsisEn,
          provider: 'tmdb',
          updatedAt: Date.now(),
        };
        translatedCount += 1;
        continue;
      } else {
        item.tmdbStatus = 'unmatched';
      }
    }

    const hasChinese =
      containsChinese(item.title) ||
      containsChinese(item.originalTitle) ||
      containsChinese(item.synopsisEn) ||
      containsChinese(item.originalSynopsis);

    if (!hasChinese) {
      item.translationStatus = 'not_needed';
      continue;
    }

    needsGemini.push(item);
  }

  if (needsGemini.length === 0) {
    saveTranslationCache(translationCache);
    return { translated: translatedCount, failed: failedCount };
  }

  if (!ai) {
    for (const item of needsGemini) {
      item.translationStatus = 'pending';
      item.translationError = 'GEMINI_API_KEY not configured on server';
    }
    return { translated: translatedCount, failed: needsGemini.length };
  }

  // Process in compact batches of 20 using gemini-4-hydrogen with automatic gemini-3.5-flash-lite fallback on 429/503
  const BATCH_SIZE = 20;
  for (let i = 0; i < needsGemini.length; i += BATCH_SIZE) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
    const chunk = needsGemini.slice(i, i + BATCH_SIZE);
    const payload = chunk.map((item) => ({
      id: item.id,
      title: item.originalTitle || item.title,
      synopsis: (item.originalSynopsis || item.synopsisEn || '').slice(0, 240),
      category: item.categoryLabel || '',
      genres: item.genres,
    }));

    const callModel = async (modelName: string) =>
      ai.models.generateContent({
        model: modelName,
        contents: `Translate the following Chinese movie, series, anime, and short drama metadata cleanly into natural English for a streaming catalog. Keep titles crisp and cinematic (no extra quotes or commentary). Return accurate English translations for each item matching its exact id.\n\nInput JSON:\n${JSON.stringify(payload)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    englishTitle: { type: Type.STRING },
                    englishSynopsis: { type: Type.STRING },
                    englishCategory: { type: Type.STRING },
                    englishGenre: { type: Type.STRING },
                  },
                  required: ['id', 'englishTitle', 'englishSynopsis'],
                },
              },
            },
            required: ['items'],
          },
        },
      });

    try {
      let response;
      try {
        response = await callModel('gemini-4-hydrogen');
      } catch (primaryErr) {
        const pMsg = primaryErr instanceof Error ? primaryErr.message : '';
        const isTransientPrimary =
          pMsg.includes('429') ||
          pMsg.includes('503') ||
          pMsg.includes('RESOURCE_EXHAUSTED') ||
          pMsg.includes('UNAVAILABLE');
        if (isTransientPrimary) {
          response = await callModel('gemini-3.5-flash-lite');
        } else {
          throw primaryErr;
        }
      }

      const parsed = JSON.parse(response.text || '{}') as {
        items?: {
          id: string;
          englishTitle: string;
          englishSynopsis: string;
          englishCategory?: string;
          englishGenre?: string;
        }[];
      };
      const resultMap = new Map((parsed.items || []).map((r) => [r.id, r]));

      for (const item of chunk) {
        const res = resultMap.get(item.id);
        if (res && res.englishTitle && res.englishTitle.trim()) {
          const engTitle = stripVersionTagsFromTitle(res.englishTitle.trim().slice(0, 160)) || res.englishTitle.trim().slice(0, 160);
          const engSynopsis =
            res.englishSynopsis && res.englishSynopsis.trim() && res.englishSynopsis.trim() !== 'No synopsis'
              ? res.englishSynopsis.trim().slice(0, 600)
              : `${engTitle} (${item.year}, ${item.country}) — Streaming on NeliPlay.`;
          const engGenre = res.englishGenre?.trim()
            ? res.englishGenre
                .split(/[,/、|;]+/)
                .map((s) => mapChineseGenreToEnglish(s.trim()))
                .filter(Boolean)
                .slice(0, 4)
            : item.genres;

          item.originalTitle = item.originalTitle || item.title;
          item.title = engTitle;
          item.synopsisEn = engSynopsis;
          item.genres = engGenre.length > 0 ? engGenre : item.genres;
          if (res.englishCategory?.trim()) {
            item.categoryLabel = res.englishCategory.trim();
          }
          item.translationStatus = 'translated';
          item.translationSource = 'gemini';
          item.translationError = undefined;

          // After translating into clean English, attempt strict TMDB match to attach official TMDB poster & tmdbId
          if (tmdbFetch && !item.tmdbId) {
            const postHit = await matchTmdbStrictlyForItem(item, tmdbFetch);
            if (postHit && postHit.status === 'matched') {
              applyTmdbHitToItem(item, postHit);
            }
          }

          translationCache[item.id] = {
            sourceHash: computeTranslationSourceHash(item),
            originalTitle: item.originalTitle,
            translatedTitle: item.title,
            originalSynopsis: item.originalSynopsis,
            translatedSynopsis: item.synopsisEn,
            translatedGenres: item.genres,
            translatedCategory: item.categoryLabel,
            provider: item.tmdbId ? 'tmdb' : 'gemini',
            updatedAt: Date.now(),
          };
          translatedCount += 1;
        } else {
          item.translationStatus = 'pending';
          item.translationError = 'Retrying missing item from structured translation output';
          failedCount += 1;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini translation request failed';
      const isTransient =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('UNAVAILABLE');
      translationRunStatus.lastError = isTransient
        ? 'Gemini rate limit / transient demand spike — queued for auto-retry'
        : msg;
      for (const item of chunk) {
        item.translationStatus = isTransient ? 'pending' : 'failed';
        item.translationError = isTransient ? 'Waiting for Gemini quota window (auto-retrying)' : msg;
        failedCount += 1;
      }
      if (isTransient) {
        for (const rem of needsGemini.slice(i + BATCH_SIZE)) {
          if (rem.translationStatus !== 'translated') {
            rem.translationStatus = 'pending';
          }
        }
        break;
      }
    }
  }

  saveTranslationCache(translationCache);
  return { translated: translatedCount, failed: failedCount };
}

export async function runBackgroundTranslationPass(
  options: { limit?: number; retryFailed?: boolean; tmdbFetch?: ((path: string) => Promise<unknown>) | null } = {}
): Promise<{ processed: number; translated: number; failed: number }> {
  if (translationRunStatus.isRunning) {
    return { processed: 0, translated: 0, failed: 0 };
  }
  const limit = Math.min(200, Math.max(1, options.limit || 40));
  translationRunStatus.isRunning = true;
  translationRunStatus.lastError = null;

  try {
    const store = loadHongniuCatalogueStore();
    const candidates = Object.values(store)
      .filter((item) => {
        if (options.retryFailed) {
          return item.translationStatus === 'failed' || item.translationStatus === 'pending';
        }
        const transientFailed =
          item.translationStatus === 'failed' &&
          Boolean(
            item.translationError &&
              (item.translationError.includes('429') ||
                item.translationError.includes('503') ||
                item.translationError.includes('RESOURCE_EXHAUSTED') ||
                item.translationError.includes('UNAVAILABLE'))
          );
        const needsTmdbAttach =
          Boolean(options.tmdbFetch) &&
          !item.tmdbId &&
          item.tmdbStatus !== 'skipped' &&
          !containsChinese(item.title) &&
          item.contentType !== 'short_drama';
        return (
          item.translationStatus === 'pending' ||
          transientFailed ||
          needsTmdbAttach ||
          (!item.translationStatus && (containsChinese(item.title) || containsChinese(item.synopsisEn)))
        );
      })
      .slice(0, limit);

    if (candidates.length === 0) {
      translationRunStatus.lastRunAt = Date.now();
      translationRunStatus.translatedInLastRun = 0;
      translationRunStatus.failedInLastRun = 0;
      return { processed: 0, translated: 0, failed: 0 };
    }

    const result = await translateBatchWithGemini(candidates, options.tmdbFetch || null);
    for (const updated of candidates) {
      store[updated.id] = updated;
    }
    saveHongniuCatalogueStore(store);

    translationRunStatus.lastRunAt = Date.now();
    translationRunStatus.translatedInLastRun = result.translated;
    translationRunStatus.failedInLastRun = result.failed;
    return { processed: candidates.length, ...result };
  } finally {
    translationRunStatus.isRunning = false;
  }
}
