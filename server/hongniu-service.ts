import type {
  HongniuDomainConfig,
  HongniuImportLog,
  HongniuSyncState,
  ServerContentType,
  ServerEpisodeRecord,
  ServerMediaRecord,
} from './shared-types.ts';
import {
  loadHongniuCatalogueStore,
  loadHongniuSyncState,
  loadTranslationCache,
  saveHongniuCatalogueStore,
  saveHongniuSyncState,
} from './storage-store.ts';
import {
  applyCachedTranslationToRecord,
  cleanEpisodesAndSubtitlesForItem,
  computeTranslationSourceHash,
  containsChinese,
  mapChineseCountryToEnglish,
  mapChineseGenreToEnglish,
  mapChineseGenresList,
  normalizeEpisodeLabelToEnglish,
  runBackgroundTranslationPass,
  translateBatchWithGemini,
} from './translation-service.ts';
import {
  hasExplicitDubbingTag,
  isOfficialTmdbPosterUrl,
  normalizeConfirmedLanguage,
  stripVersionTagsFromTitle,
} from './version-grouping.ts';

const UPSTREAM_MIN_INTERVAL_MS = 220; // Fast paced continuous sync with single-flight throttling
let lastUpstreamRequestAt = 0;

async function throttleHongniuRequest(): Promise<void> {
  const elapsed = Date.now() - lastUpstreamRequestAt;
  if (elapsed < UPSTREAM_MIN_INTERVAL_MS) {
    await new Promise((resolve) => setTimeout(resolve, UPSTREAM_MIN_INTERVAL_MS - elapsed));
  }
  lastUpstreamRequestAt = Date.now();
}

export interface RawHongniuVod {
  vod_id: number | string;
  type_id?: number | string;
  type_id_1?: number | string;
  type_name?: string;
  vod_class?: string;
  vod_name?: string;
  vod_sub?: string;
  vod_en?: string;
  vod_year?: string;
  vod_area?: string;
  vod_lang?: string;
  vod_remarks?: string;
  vod_total?: number | string;
  vod_duration?: string;
  vod_score?: string;
  vod_pic?: string;
  vod_pic_thumb?: string;
  vod_pic_slide?: string;
  vod_actor?: string;
  vod_director?: string;
  vod_blurb?: string;
  vod_content?: string;
  vod_time?: string;
  vod_play_from?: string;
  vod_play_url?: string;
}

interface ParsedHongniuPage {
  page: number;
  pagecount: number;
  limit: number;
  total: number;
  list: RawHongniuVod[];
}

function stripHtmlTags(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? stripHtmlTags(m[1]) : '';
}

function parseHongniuXmlResponse(xmlText: string): ParsedHongniuPage | null {
  const listAttr = xmlText.match(/<list\s+([^>]+)>/i);
  if (!listAttr) return null;
  const attrs = listAttr[1];
  const page = Number(attrs.match(/page="(\d+)"/i)?.[1] || 1);
  const pagecount = Number(attrs.match(/pagecount="(\d+)"/i)?.[1] || 1);
  const limit = Number(attrs.match(/pagesize="(\d+)"/i)?.[1] || 20);
  const total = Number(attrs.match(/recordcount="(\d+)"/i)?.[1] || 0);

  const videoBlocks = xmlText.match(/<video>[\s\S]*?<\/video>/gi) || [];
  const list: RawHongniuVod[] = [];
  for (const blk of videoBlocks) {
    const vodId = parseXmlTag(blk, 'id');
    const name = parseXmlTag(blk, 'name');
    if (!vodId || !name) continue;
    const ddBlocks = blk.match(/<dd[^>]*>([\s\S]*?)<\/dd>/gi) || [];
    const playFroms: string[] = [];
    const playUrls: string[] = [];
    for (const dd of ddBlocks) {
      const flag = dd.match(/flag="([^"]*)"/i)?.[1] || 'hnm3u8';
      const inner = stripHtmlTags(dd.replace(/^<dd[^>]*>|<\/dd>$/gi, ''));
      if (inner) {
        playFroms.push(flag);
        playUrls.push(inner);
      }
    }
    list.push({
      vod_id: Number(vodId) || vodId,
      type_id: Number(parseXmlTag(blk, 'tid')) || 0,
      type_name: parseXmlTag(blk, 'type'),
      vod_name: name,
      vod_year: parseXmlTag(blk, 'year'),
      vod_area: parseXmlTag(blk, 'area'),
      vod_lang: parseXmlTag(blk, 'lang'),
      vod_remarks: parseXmlTag(blk, 'note'),
      vod_pic: parseXmlTag(blk, 'pic'),
      vod_actor: parseXmlTag(blk, 'actor'),
      vod_director: parseXmlTag(blk, 'director'),
      vod_blurb: parseXmlTag(blk, 'des'),
      vod_time: parseXmlTag(blk, 'last'),
      vod_play_from: playFroms.join('$$$'),
      vod_play_url: playUrls.join('$$$'),
    });
  }
  return { page, pagecount, limit, total, list };
}

export async function fetchHongniuEndpointPage(
  endpointBase: string,
  params: Record<string, string | number>,
  timeoutMs = 9500
): Promise<ParsedHongniuPage> {
  await throttleHongniuRequest();

  const url = new URL(endpointBase);
  for (const [k, v] of Object.entries(params)) {
    if (v !== '' && v !== undefined && v !== null) {
      url.searchParams.set(k, String(v));
    }
  }

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url.href, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NeliPlaySync/2.0)',
          Accept: 'application/json, text/xml, */*',
        },
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const raw = await res.text();
      const trimmed = raw.trim();
      if (trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed) as {
          code?: number;
          msg?: string;
          page?: number | string;
          pagecount?: number | string;
          limit?: number | string;
          total?: number | string;
          list?: RawHongniuVod[];
        };
        if (!Array.isArray(parsed.list)) {
          throw new Error(parsed.msg || 'Invalid JSON schema (missing list array)');
        }
        return {
          page: Number(parsed.page || 1),
          pagecount: Number(parsed.pagecount || 1),
          limit: Number(parsed.limit || 20),
          total: Number(parsed.total || parsed.list.length),
          list: parsed.list,
        };
      }

      if (trimmed.startsWith('<?xml') || trimmed.includes('<rss')) {
        const xmlParsed = parseHongniuXmlResponse(trimmed);
        if (!xmlParsed) throw new Error('Invalid XML schema');
        return xmlParsed;
      }

      throw new Error('Unsupported HTML or non-API response');
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('Upstream request error');
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
    }
  }

  throw lastErr || new Error('Failed to fetch Hongniu endpoint');
}

const SHORT_DRAMA_TYPE_IDS = new Set([30, 43, 44, 45, 46, 47, 48, 49, 50, 51]);
const ANIME_TYPE_IDS = new Set([4, 20, 36, 37, 38]);
const SERIES_TYPE_IDS = new Set([2, 3, 12, 13, 14, 15, 16, 17, 18, 39, 40, 41, 42]);

export function classifyHongniuContent(
  raw: RawHongniuVod,
  episodeCount: number
): { contentType: ServerContentType; kind: 'movie' | 'series'; videoAspectRatio: '16:9' | '9:16' | 'auto' } {
  const typeId = Number(raw.type_id || 0);
  const parentId = Number(raw.type_id_1 || 0);
  const typeName = String(raw.type_name || '');

  if (
    parentId === 30 ||
    SHORT_DRAMA_TYPE_IDS.has(typeId) ||
    typeName.includes('短剧') ||
    typeName.includes('漫剧')
  ) {
    return {
      contentType: 'short_drama',
      kind: episodeCount > 1 ? 'series' : 'movie',
      videoAspectRatio: '9:16',
    };
  }

  if (parentId === 4 || ANIME_TYPE_IDS.has(typeId) || typeName.includes('动漫')) {
    return {
      contentType: 'anime',
      kind: typeId === 20 || (episodeCount <= 1 && typeName.includes('电影')) ? 'movie' : 'series',
      videoAspectRatio: '16:9',
    };
  }

  if (parentId === 2 || parentId === 3 || SERIES_TYPE_IDS.has(typeId) || episodeCount > 1) {
    return {
      contentType: 'series',
      kind: 'series',
      videoAspectRatio: '16:9',
    };
  }

  return {
    contentType: 'movie',
    kind: 'movie',
    videoAspectRatio: '16:9',
  };
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Ignore malformed
  }
  return undefined;
}

export function parseHongniuPlaySources(
  raw: RawHongniuVod,
  idPrefix: string,
  poster?: string
): { streamUrl?: string; episodes?: ServerEpisodeRecord[] } {
  const playFroms = String(raw.vod_play_from || '')
    .split('$$$')
    .map((s) => s.trim().toLowerCase());
  const playUrlGroups = String(raw.vod_play_url || '').split('$$$');

  // Prefer hnm3u8 or group containing .m3u8 URLs (never overwrite working URLs!)
  let chosenIdx = playFroms.findIndex((f) => f === 'hnm3u8' || f.includes('m3u8'));
  if (chosenIdx < 0 || !playUrlGroups[chosenIdx]) {
    chosenIdx = playUrlGroups.findIndex((g) => g.includes('.m3u8') || g.includes('.mp4'));
  }
  if (chosenIdx < 0) chosenIdx = 0;

  const block = (playUrlGroups[chosenIdx] || '').trim();
  if (!block) return {};

  const entries = block
    .split('#')
    .map((item) => item.trim())
    .filter(Boolean);

  const episodes: ServerEpisodeRecord[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const part = entries[i];
    const dollarIdx = part.indexOf('$');
    const rawLabel = dollarIdx >= 0 ? part.slice(0, dollarIdx).trim() : `Episode ${i + 1}`;
    const rawUrl = dollarIdx >= 0 ? part.slice(dollarIdx + 1).trim() : part.trim();
    const safeUrl = sanitizeHttpUrl(rawUrl);
    if (!safeUrl) continue;

    const epNum = i + 1;
    const engLabel = normalizeEpisodeLabelToEnglish(rawLabel, epNum);
    episodes.push({
      id: `${idPrefix}-s1e${epNum}`,
      season: 1,
      seasonName: 'Season 1',
      number: epNum,
      titleSw: engLabel,
      titleEn: engLabel,
      originalTitle: rawLabel,
      durationMinutes: 40,
      synopsisSw: `${raw.vod_name || 'Episode'} — Kipindi cha ${epNum} kwenye NeliPlay.`,
      synopsisEn: `${engLabel} of ${raw.vod_name || 'this title'} on NeliPlay.`,
      streamUrl: safeUrl,
      posterImage: poster,
    });
  }

  return {
    streamUrl: episodes[0]?.streamUrl,
    episodes: episodes.length > 0 ? episodes : undefined,
  };
}

const EXPLICIT_PORNOGRAPHY_RE =
  /(pornograph|hardcore\s*porn|\bxxx\b|\bnsfw\b|onlyfans\s*leak|jav\s*uncensored|av女优|无码破解|无码中出|做爱实录|群交|淫乱|成人av|色情直播|三级艳情色|丝袜诱惑|偷拍自拍)/i;

const NON_EXPLICIT_DRAMA_SIGNAL_RE =
  /(romance|romantic|relationship|family|marriage|crime|thriller|mystery|detective|drama|police|war|history|biography|comedy|action|suspense|affair|love|story|plot|festival|award|爱情|剧情|悬疑|犯罪|家庭|婚姻|动作|喜剧|战争|历史|情感|文艺|社会|故事)/i;

export function evaluateContentClassification(input: {
  providerCategory?: string;
  vodClass?: string;
  title?: string;
  originalTitle?: string;
  synopsisEn?: string;
  originalSynopsis?: string;
  genres?: string[];
  verifiedContentType: ServerContentType;
  tmdbAdult?: boolean;
  tmdbMatched?: boolean;
  tmdbGenres?: string[];
  tmdbOverview?: string;
}): {
  providerOriginalCategory?: string;
  verifiedContentType: ServerContentType;
  explicitContentReviewStatus: 'approved' | 'manual_review' | 'rejected';
  catalogueEligibility: 'eligible' | 'review_required' | 'excluded';
  reviewReason: string;
  suggestedAgeRating: '18+' | '16+' | '13+';
} {
  const providerCategory = String(input.providerCategory || '').trim() || undefined;
  const synopsisCombined = [
    input.tmdbOverview || '',
    input.synopsisEn || '',
    input.originalSynopsis || '',
  ]
    .join(' ')
    .trim();

  const allText = [
    input.title || '',
    input.originalTitle || '',
    synopsisCombined,
    input.vodClass || '',
    ...(input.genres || []),
    ...(input.tmdbGenres || []),
  ].join(' ');

  const isSensitiveSourceCategory =
    Boolean(providerCategory) &&
    /^(伦理片|伦理|erotic|adult|情色|福利片|擦边短剧)$/i.test(providerCategory || '');

  // 1. Genuine explicit pornographic material -> excluded
  if (EXPLICIT_PORNOGRAPHY_RE.test(allText) || (input.tmdbAdult === true && !NON_EXPLICIT_DRAMA_SIGNAL_RE.test(synopsisCombined))) {
    return {
      providerOriginalCategory: providerCategory,
      verifiedContentType: input.verifiedContentType,
      explicitContentReviewStatus: 'rejected',
      catalogueEligibility: 'excluded',
      reviewReason: input.tmdbAdult
        ? 'TMDB adult flag & explicit metadata confirmed — excluded from public catalogue'
        : 'Explicit pornographic indicators detected in metadata/synopsis — excluded from public catalogue',
      suggestedAgeRating: '18+',
    };
  }

  // 2. TMDB confirmed non-adult OR rich non-explicit synopsis/genre signals -> eligible
  const hasMeaningfulSynopsis =
    synopsisCombined.length >= 28 && !synopsisCombined.includes('Streaming on NeliPlay');
  const hasNonExplicitSignals =
    NON_EXPLICIT_DRAMA_SIGNAL_RE.test(allText) ||
    (input.tmdbMatched === true && input.tmdbAdult !== true) ||
    (hasMeaningfulSynopsis && !EXPLICIT_PORNOGRAPHY_RE.test(allText));

  if (isSensitiveSourceCategory) {
    if (hasNonExplicitSignals) {
      return {
        providerOriginalCategory: providerCategory,
        verifiedContentType: input.verifiedContentType,
        explicitContentReviewStatus: 'approved',
        catalogueEligibility: 'eligible',
        reviewReason: input.tmdbMatched
          ? `Provider category "${providerCategory}" verified via TMDB/synopsis as non-explicit 18+ mature feature film`
          : `Provider category "${providerCategory}" verified as non-explicit 18+ mature drama/romance/thriller`,
        suggestedAgeRating: '18+',
      };
    }

    // Uncertain: broad/sensitive provider tag without TMDB confirmation or meaningful synopsis -> manual_review
    return {
      providerOriginalCategory: providerCategory,
      verifiedContentType: input.verifiedContentType,
      explicitContentReviewStatus: 'manual_review',
      catalogueEligibility: 'review_required',
      reviewReason: `Provider labeled "${providerCategory}" with sparse metadata & no TMDB match — queued for manual review`,
      suggestedAgeRating: '18+',
    };
  }

  const hasAdultThemeGenre = (input.genres || []).some((g) =>
    /^(adult theme|mature drama|18\+)$/i.test(String(g).trim())
  );

  return {
    providerOriginalCategory: providerCategory,
    verifiedContentType: input.verifiedContentType,
    explicitContentReviewStatus: 'approved',
    catalogueEligibility: 'eligible',
    reviewReason: 'Standard non-explicit catalogue record',
    suggestedAgeRating: input.tmdbAdult || hasAdultThemeGenre ? '18+' : '13+',
  };
}

export function normalizeHongniuVod(raw: RawHongniuVod): ServerMediaRecord | null {
  const vodId = String(raw.vod_id || '').trim();
  const originalTitle = String(raw.vod_name || '').trim();
  if (!vodId || !originalTitle) return null;

  const rawTypeCheck = `${raw.type_name || ''} ${originalTitle}`;
  if (/(体育|\bsports?\b|NBA|CBA|英超|西甲|意甲|德甲|法甲|欧冠|欧联|中超|足球|篮球|排球|网球|乒乓球|羽毛球|la\s*liga|premier\s*league|bundesliga|serie\s*a|champions\s*league)/i.test(rawTypeCheck)) {
    return null;
  }

  const id = `hn-${vodId}`;
  const poster = sanitizeHttpUrl(raw.vod_pic || raw.vod_pic_thumb);
  const backdrop = sanitizeHttpUrl(raw.vod_pic_slide || raw.vod_pic);
  const { streamUrl, episodes } = parseHongniuPlaySources(raw, id, poster);
  if (!streamUrl) return null;

  const classification = classifyHongniuContent(raw, episodes?.length || 1);
  const yearNum = Number(String(raw.vod_year || '').match(/\d{4}/)?.[0] || 2025);
  const scoreNum = Number(raw.vod_score || 0);
  const rating = scoreNum > 0 && scoreNum <= 10 ? Number(scoreNum.toFixed(1)) : 7.6;

  const rawSynopsis = stripHtmlTags(raw.vod_blurb || raw.vod_content);
  const cleanSynopsis =
    rawSynopsis && rawSynopsis !== '暂无简介' ? rawSynopsis : '';
  const country = mapChineseCountryToEnglish(raw.vod_area);
  const rawRemarks = stripHtmlTags(raw.vod_remarks) || undefined;
  const langProbe = normalizeConfirmedLanguage(raw.vod_lang);
  const dubProbe = hasExplicitDubbingTag({
    title: raw.vod_sub || originalTitle,
    originalTitle,
    remarks: rawRemarks,
  });
  const language = langProbe.confirmed
    ? langProbe.language
    : dubProbe.dubbedLanguage || 'Language not confirmed';
  const languageConfirmed = langProbe.confirmed || Boolean(dubProbe.dubbedLanguage);
  const rawTypeName = String(raw.type_name || '').trim();
  const rawVodClass = String(raw.vod_class || '').trim();

  const rawSubs = String(raw.vod_sub || '')
    .split(/[\/,、|]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const subHint = rawSubs.find((s) => s && !containsChinese(s) && /[a-zA-Z]{2,}/.test(s));

  const translationCache = loadTranslationCache();
  const hash = computeTranslationSourceHash({
    originalTitle,
    title: subHint || originalTitle,
    originalSynopsis: cleanSynopsis,
    synopsisEn: cleanSynopsis,
    categoryLabel: rawTypeName,
  });
  const cachedTrans = translationCache[id];

  let displayTitle = stripVersionTagsFromTitle(subHint || originalTitle) || subHint || originalTitle;
  let displaySynopsis =
    cleanSynopsis ||
    `${displayTitle} (${yearNum}, ${country}) — Streaming on NeliPlay.`;
  let translationStatus: ServerMediaRecord['translationStatus'] = containsChinese(displayTitle) ||
    containsChinese(cleanSynopsis)
      ? 'pending'
      : 'not_needed';
  let translationSource: ServerMediaRecord['translationSource'] = 'none';
  let genres = mapChineseGenresList(rawVodClass, rawTypeName);
  let categoryLabel = rawTypeName ? mapChineseGenreToEnglish(rawTypeName) : undefined;

  if (
    cachedTrans &&
    cachedTrans.translatedTitle &&
    !containsChinese(cachedTrans.translatedTitle) &&
    (cachedTrans.sourceHash === hash || cachedTrans.originalTitle === originalTitle)
  ) {
    displayTitle = stripVersionTagsFromTitle(cachedTrans.translatedTitle) || cachedTrans.translatedTitle;
    if (cachedTrans.translatedSynopsis && !containsChinese(cachedTrans.translatedSynopsis)) {
      displaySynopsis = cachedTrans.translatedSynopsis;
    } else if (containsChinese(displaySynopsis)) {
      displaySynopsis = `${displayTitle} (${yearNum}, ${country}) — Streaming on NeliPlay.`;
    }
    if (cachedTrans.translatedGenres?.length) {
      genres = Array.from(
        new Set([
          ...cachedTrans.translatedGenres.flatMap((g) => g.split(',').map((s) => mapChineseGenreToEnglish(s.trim()))),
          ...genres,
        ])
      )
        .filter(Boolean)
        .slice(0, 4);
    }
    if (cachedTrans.translatedCategory && !containsChinese(cachedTrans.translatedCategory)) {
      categoryLabel = cachedTrans.translatedCategory;
    }
    translationStatus = 'translated';
    translationSource = cachedTrans.provider;
  }

  const alternativeTitles = Array.from(
    new Set(
      [
        originalTitle,
        ...rawSubs,
        typeof raw.vod_en === 'string' && raw.vod_en.trim().length > 2 && !/^hn\d+$/i.test(raw.vod_en.trim())
          ? raw.vod_en.trim()
          : '',
        cachedTrans?.translatedTitle || '',
      ]
        .map((s) => s.trim())
        .filter((s) => s && s !== displayTitle)
    )
  ).slice(0, 6);

  const policyEvaluation = evaluateContentClassification({
    providerCategory: rawTypeName || undefined,
    vodClass: rawVodClass || undefined,
    title: displayTitle,
    originalTitle,
    synopsisEn: displaySynopsis,
    originalSynopsis: cleanSynopsis,
    genres,
    verifiedContentType: classification.contentType,
  });

  const actorNames = String(raw.vod_actor || '')
    .split(/[,/、|，]+/)
    .map((s) => stripHtmlTags(s).trim())
    .filter((s) => s.length >= 2 && !/^(内详|未知|暂无|n\/a|na|unknown)$/i.test(s))
    .slice(0, 12);

  const epCount = episodes?.length || Number(raw.vod_total || 1) || 1;
  const durationMin = classification.contentType === 'short_drama' ? 3 : classification.kind === 'series' ? 42 : 98;
  const durationLabel =
    classification.contentType === 'short_drama'
      ? epCount > 1
        ? `${epCount} Short Ep`
        : 'Short Drama'
      : classification.kind === 'series'
      ? `${epCount} Ep`
      : 'Full HD';

  return {
    id,
    contentId: `HN${vodId}`,
    sourceId: vodId,
    watchId: `WHN${vodId}`,
    shareId: `SHN${vodId}`,
    kind: classification.kind,
    contentType: classification.contentType,
    categoryLabel,
    title: displayTitle,
    originalTitle,
    alternativeTitles: alternativeTitles.length > 0 ? alternativeTitles : undefined,
    year: yearNum >= 1950 && yearNum <= 2030 ? yearNum : 2025,
    country,
    genres,
    language,
    languageConfirmed,
    swahiliNarrated: false,
    rating,
    votes: '1.2k',
    durationMinutes: durationMin,
    durationLabel,
    ageRating: policyEvaluation.suggestedAgeRating,
    image: poster,
    backdropImage: backdrop || poster,
    artworkTheme: {
      gradientFrom: '#1B1829',
      gradientVia: '#262139',
      gradientTo: '#0A0A0F',
      accent: '#F41E83',
      motif: 'horizon',
    },
    featured: yearNum >= 2026 && rating >= 7.5,
    popular: yearNum >= 2025,
    topOfWeek: false,
    isNew: yearNum >= 2025,
    streamUrl,
    sourceProvider: 'hongniu',
    synopsisEn: displaySynopsis,
    synopsisSw: `${displayTitle} (${yearNum}) — Tazama kwenye NeliPlay.`,
    originalSynopsis: cleanSynopsis || undefined,
    actorNames: actorNames.length > 0 ? actorNames : undefined,
    episodes,
    totalEpisodes: epCount,
    remarks: stripHtmlTags(raw.vod_remarks) || undefined,
    videoAspectRatio: classification.videoAspectRatio,
    translationStatus,
    translationSource,
    tmdbStatus: 'unmatched',
    rightsVerified: false,
    rightsStatus: 'provider_api',
    visibility: 'public',
    providerOriginalCategory: policyEvaluation.providerOriginalCategory,
    verifiedContentType: policyEvaluation.verifiedContentType,
    explicitContentReviewStatus: policyEvaluation.explicitContentReviewStatus,
    catalogueEligibility: policyEvaluation.catalogueEligibility,
    reviewReason: policyEvaluation.reviewReason,
    adConfig: {
      hasEmbeddedAd: false,
      adDurationSeconds: 0,
      skipWindowSeconds: 60,
      skipTargetSeconds: 0,
    },
    vodTime: raw.vod_time,
    updatedAt: Date.now(),
    subtitles: [
      {
        startSec: 0,
        endSec: 9,
        sw: `${displayTitle} — Tazama kwenye NeliPlay.`,
        en: `${displayTitle} — Streaming on NeliPlay.`,
      },
    ],
  };
}

function appendSyncLog(state: HongniuSyncState, log: HongniuImportLog): void {
  state.logs = [log, ...(state.logs || [])].slice(0, 60);
}

export async function runDomainHealthChecks(): Promise<HongniuSyncState> {
  const state = loadHongniuSyncState();
  const updatedDomains: HongniuDomainConfig[] = [];

  for (const dom of state.domains) {
    const endpointUrl = `https://${dom.host}${dom.apiPath}`;
    const start = Date.now();
    try {
      const page = await fetchHongniuEndpointPage(endpointUrl, { ac: 'list', pg: 1 }, 5500);
      const latencyMs = Date.now() - start;
      const valid = page.list.length > 0 && page.total > 0;
      updatedDomains.push({
        ...dom,
        verified: valid,
        lastCheckedAt: Date.now(),
        lastStatus: valid ? 'healthy' : 'unhealthy',
        lastHttpStatus: 200,
        lastError: valid ? null : 'Empty list returned',
        latencyMs,
        sampleTotal: page.total,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      const is404 = msg.includes('404') || msg.includes('HTML') || msg.includes('Unsupported');
      updatedDomains.push({
        ...dom,
        verified: false,
        lastCheckedAt: Date.now(),
        lastStatus: is404 ? 'unsupported' : 'unhealthy',
        lastHttpStatus: msg.includes('404') ? 404 : null,
        lastError: msg,
        latencyMs: Date.now() - start,
      });
    }
  }

  state.domains = updatedDomains;
  state.lastHealthCheckAt = Date.now();

  const primary = updatedDomains.find((d) => d.role === 'primary');
  const backup = updatedDomains.find((d) => d.role === 'backup' && d.verified && d.lastStatus === 'healthy');

  if (primary && primary.lastStatus === 'healthy') {
    state.activeEndpoint = `https://${primary.host}${primary.apiPath}`;
    if (state.failoverActive) {
      state.failoverActive = false;
      state.failoverReason = null;
    }
  } else if (backup) {
    state.activeEndpoint = `https://${backup.host}${backup.apiPath}`;
    state.failoverActive = true;
    state.failoverReason = primary?.lastError || 'Primary endpoint failed health check';
    state.lastFailoverAt = Date.now();
  }

  appendSyncLog(state, {
    id: `hc-${Date.now()}`,
    timestamp: Date.now(),
    mode: 'health_check',
    endpoint: state.activeEndpoint,
    pagesProcessed: updatedDomains.length,
    totalPages: updatedDomains.length,
    imported: updatedDomains.filter((d) => d.lastStatus === 'healthy').length,
    updated: 0,
    skipped: updatedDomains.filter((d) => d.lastStatus === 'unsupported').length,
    failed: updatedDomains.filter((d) => d.lastStatus === 'unhealthy').length,
    status: 'completed',
    message: `Checked ${updatedDomains.length} endpoints; active: ${state.activeEndpoint}`,
  });

  saveHongniuSyncState(state);
  return state;
}

async function fetchWithFailover(
  params: Record<string, string | number>,
  state: HongniuSyncState
): Promise<ParsedHongniuPage> {
  try {
    const res = await fetchHongniuEndpointPage(state.activeEndpoint, params);
    return res;
  } catch (primaryErr) {
    const reason = primaryErr instanceof Error ? primaryErr.message : 'Primary failed';
    const backups = state.domains.filter(
      (d) => d.verified && d.format === 'json' && `https://${d.host}${d.apiPath}` !== state.activeEndpoint
    );
    for (const bk of backups) {
      const bkUrl = `https://${bk.host}${bk.apiPath}`;
      try {
        const res = await fetchHongniuEndpointPage(bkUrl, params);
        state.activeEndpoint = bkUrl;
        state.failoverActive = true;
        state.failoverReason = reason;
        state.lastFailoverAt = Date.now();
        saveHongniuSyncState(state);
        return res;
      } catch {
        // Try next backup
      }
    }
    throw primaryErr;
  }
}

let activeSyncPromise: Promise<HongniuSyncState> | null = null;

function mergeHongniuBatchIntoStore(
  rawList: RawHongniuVod[],
  store: Record<string, ServerMediaRecord>
): { imported: number; updated: number; skipped: number; touchedRecords: ServerMediaRecord[] } {
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const touchedRecords: ServerMediaRecord[] = [];

  for (const raw of rawList) {
    const normalized = normalizeHongniuVod(raw);
    if (!normalized) {
      skipped += 1;
      continue;
    }

    const existing = store[normalized.id];
    if (existing) {
      // Preserve existing translated English metadata, admin settings, classification reviews, IDs, and ad config
      const streamUnchanged = existing.streamUrl === normalized.streamUrl;
      const episodeCountChanged =
        (existing.episodes?.length || 0) !== (normalized.episodes?.length || 0);
      const remarksChanged = existing.remarks !== normalized.remarks;
      const genresChanged =
        normalized.genres.length > (existing.genres?.length || 0) ||
        !existing.providerOriginalCategory;

      if (
        streamUnchanged &&
        !episodeCountChanged &&
        !remarksChanged &&
        !genresChanged &&
        existing.vodTime === normalized.vodTime
      ) {
        skipped += 1;
        continue;
      }

      const mergedGenres = Array.from(
        new Set([...(existing.genres || []), ...normalized.genres].flatMap((g) => g.split(',').map((s) => s.trim())))
      )
        .filter(Boolean)
        .slice(0, 4);
      const mergedAltTitles = Array.from(
        new Set([...(existing.alternativeTitles || []), ...(normalized.alternativeTitles || [])])
      ).slice(0, 8);
      const keepTmdbPoster = isOfficialTmdbPosterUrl(existing.image);
      const keepTmdbBackdrop = isOfficialTmdbPosterUrl(existing.backdropImage);

      store[normalized.id] = {
        ...normalized,
        title:
          existing.translationStatus === 'translated'
            ? stripVersionTagsFromTitle(existing.title) || existing.title
            : normalized.title,
        synopsisEn:
          existing.translationStatus === 'translated' ? existing.synopsisEn : normalized.synopsisEn,
        genres: mergedGenres.length > 0 ? mergedGenres : normalized.genres,
        alternativeTitles: mergedAltTitles.length > 0 ? mergedAltTitles : undefined,
        image: keepTmdbPoster ? existing.image : normalized.image,
        providerPoster: keepTmdbPoster ? normalized.image || existing.providerPoster : existing.providerPoster,
        backdropImage: keepTmdbBackdrop ? existing.backdropImage : normalized.backdropImage,
        originalLanguage: existing.originalLanguage || normalized.originalLanguage,
        languageConfirmed: normalized.languageConfirmed ?? existing.languageConfirmed,
        translationStatus: existing.translationStatus || normalized.translationStatus,
        translationSource: existing.translationSource || normalized.translationSource,
        tmdbId: existing.tmdbId || normalized.tmdbId,
        tmdbStatus: existing.tmdbStatus || normalized.tmdbStatus,
        rightsVerified: existing.rightsVerified ?? normalized.rightsVerified,
        rightsStatus: existing.rightsStatus || normalized.rightsStatus,
        visibility: existing.visibility || normalized.visibility,
        providerOriginalCategory: existing.providerOriginalCategory || normalized.providerOriginalCategory,
        verifiedContentType: existing.verifiedContentType || normalized.verifiedContentType,
        explicitContentReviewStatus:
          existing.explicitContentReviewStatus || normalized.explicitContentReviewStatus,
        catalogueEligibility: existing.catalogueEligibility || normalized.catalogueEligibility,
        reviewReason: existing.reviewReason || normalized.reviewReason,
        adConfig: existing.adConfig || normalized.adConfig,
      };
      updated += 1;
      touchedRecords.push(store[normalized.id]);
    } else {
      store[normalized.id] = normalized;
      imported += 1;
      touchedRecords.push(normalized);
    }
  }

  return { imported, updated, skipped, touchedRecords };
}

export async function syncHongniuPages(options: {
  mode: 'bootstrap' | 'incremental' | 'full' | 'retry_failed' | 'manual_page';
  startPage?: number;
  maxPages?: number;
  hours?: number;
  tmdbFetch?: ((path: string) => Promise<unknown>) | null;
}): Promise<HongniuSyncState> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const run = async (): Promise<HongniuSyncState> => {
    const state = loadHongniuSyncState();
    const store = loadHongniuCatalogueStore();
    state.isSyncing = true;
    state.activeSyncMode = options.mode;
    state.lastError = null;
    saveHongniuSyncState(state);

    let totalImported = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let pagesProcessed = 0;
    let totalPagesTarget = 1;
    const newlyTouched: ServerMediaRecord[] = [];

    try {
      if (options.mode === 'bootstrap') {
        // Fetch balanced priority slices across Short Dramas, Anime, Series, Movies, and 0CCCCS (t=21)
        const queries: Record<string, string | number>[] = [
          { ac: 'videolist', pg: 1 },
          { ac: 'videolist', pg: 2 },
          { ac: 'videolist', t: 21, pg: 1 }, // https://hongniuzy.com/index.php/vod/type/id/0CCCCS.html?ac=detail
          { ac: 'videolist', t: 21, pg: 2 }, // https://hongniuzy.com/index.php/vod/type/id/0CCCCS/page/2.html?ac=detail
          { ac: 'videolist', t: 44, pg: 1 }, // Modern Short Dramas
          { ac: 'videolist', t: 46, pg: 1 }, // Romance Short Dramas
          { ac: 'videolist', t: 43, pg: 1 }, // Costume Short Dramas
          { ac: 'videolist', t: 36, pg: 1 }, // Chinese Anime
          { ac: 'videolist', t: 37, pg: 1 }, // Japanese Anime
          { ac: 'videolist', t: 20, pg: 1 }, // Anime Movies
          { ac: 'videolist', t: 18, pg: 1 }, // K-Dramas
          { ac: 'videolist', t: 5, pg: 1 },  // Action Movies
        ];
        totalPagesTarget = queries.length;
        for (const q of queries) {
          try {
            const pageData = await fetchWithFailover(q, state);
            if (!q.t && pageData.total > 0) {
              state.totalRemoteRecords = pageData.total;
              state.totalRemotePages = pageData.pagecount;
            }
            if (q.t === 21) {
              state.categoryCursors = state.categoryCursors || {};
              state.categoryCursors['0CCCCS_t21'] = {
                nextPage: Math.min(pageData.pagecount || 2, 3),
                pagecount: pageData.pagecount || 1,
                total: pageData.total || 0,
                lastSyncedAt: Date.now(),
              };
            }
            const res = mergeHongniuBatchIntoStore(pageData.list, store);
            totalImported += res.imported;
            totalUpdated += res.updated;
            totalSkipped += res.skipped;
            newlyTouched.push(...res.touchedRecords);
            pagesProcessed += 1;
          } catch (err) {
            state.lastError = err instanceof Error ? err.message : 'Bootstrap slice failed';
          }
        }
        state.lastProcessedPage = Math.max(state.lastProcessedPage, 2);
      } else if (options.mode === 'retry_failed') {
        const failedList = [...state.failedPages];
        totalPagesTarget = failedList.length;
        const stillFailed: number[] = [];
        for (const pg of failedList) {
          try {
            const pageData = await fetchWithFailover({ ac: 'videolist', pg }, state);
            const res = mergeHongniuBatchIntoStore(pageData.list, store);
            totalImported += res.imported;
            totalUpdated += res.updated;
            totalSkipped += res.skipped;
            newlyTouched.push(...res.touchedRecords);
            pagesProcessed += 1;
          } catch {
            stillFailed.push(pg);
          }
        }
        state.failedPages = stillFailed;
      } else {
        // Full / incremental / manual page range using provider pagecount (no artificial cap)
        const firstParams: Record<string, string | number> = {
          ac: 'videolist',
          pg: options.startPage || (options.mode === 'full' ? Math.max(1, state.lastProcessedPage + 1) : 1),
        };
        if (options.mode === 'incremental') {
          firstParams.h = options.hours || 24;
        }
        const firstPage = await fetchWithFailover(firstParams, state);
        if (options.mode !== 'incremental' && firstPage.total > 0) {
          state.totalRemoteRecords = firstPage.total;
          state.totalRemotePages = firstPage.pagecount;
        }

        const startPg = Number(firstParams.pg);
        const maxPagesCap = options.maxPages || (options.mode === 'incremental' ? firstPage.pagecount : 40);
        const endPg = Math.min(firstPage.pagecount || startPg, startPg + maxPagesCap - 1);
        totalPagesTarget = Math.max(1, endPg - startPg + 1);

        // Process first page already fetched
        const firstMerge = mergeHongniuBatchIntoStore(firstPage.list, store);
        totalImported += firstMerge.imported;
        totalUpdated += firstMerge.updated;
        totalSkipped += firstMerge.skipped;
        newlyTouched.push(...firstMerge.touchedRecords);
        pagesProcessed += 1;
        if (options.mode !== 'incremental') {
          state.lastProcessedPage = Math.max(state.lastProcessedPage, startPg);
        }

        for (let pg = startPg + 1; pg <= endPg; pg += 1) {
          try {
            const params: Record<string, string | number> = { ac: 'videolist', pg };
            if (options.mode === 'incremental') params.h = options.hours || 24;
            const pageData = await fetchWithFailover(params, state);
            const res = mergeHongniuBatchIntoStore(pageData.list, store);
            totalImported += res.imported;
            totalUpdated += res.updated;
            totalSkipped += res.skipped;
            newlyTouched.push(...res.touchedRecords);
            pagesProcessed += 1;
            if (options.mode !== 'incremental') {
              state.lastProcessedPage = Math.max(state.lastProcessedPage, pg);
            }
            if (pagesProcessed % 5 === 0) {
              saveHongniuCatalogueStore(store);
              saveHongniuSyncState(state);
            }
          } catch (err) {
            state.lastError = err instanceof Error ? err.message : `Failed page ${pg}`;
            if (!state.failedPages.includes(pg)) {
              state.failedPages.push(pg);
            }
          }
        }
      }

      saveHongniuCatalogueStore(store);

      // Auto-translate an initial slice (short dramas prioritized first) with Gemini
      if (newlyTouched.length > 0) {
        const sortedTouched = newlyTouched
          .slice()
          .sort((a, b) => (a.contentType === 'short_drama' ? 0 : 1) - (b.contentType === 'short_drama' ? 0 : 1));
        const toTranslate = sortedTouched.slice(0, 30);
        await translateBatchWithGemini(toTranslate, options.tmdbFetch || null);
        for (const item of toTranslate) {
          store[item.id] = item;
        }
        saveHongniuCatalogueStore(store);
      }

      state.importedCount = Object.keys(store).length;
      state.updatedCount += totalUpdated;
      state.skippedCount += totalSkipped;
      state.lastSyncedAt = Date.now();
      state.isSyncing = false;
      state.activeSyncMode = null;

      appendSyncLog(state, {
        id: `sync-${Date.now()}`,
        timestamp: Date.now(),
        mode: options.mode,
        endpoint: state.activeEndpoint,
        pagesProcessed,
        totalPages: totalPagesTarget,
        imported: totalImported,
        updated: totalUpdated,
        skipped: totalSkipped,
        failed: state.failedPages.length,
        status: 'completed',
        message: `Imported ${totalImported} new, updated ${totalUpdated}, skipped ${totalSkipped} across ${pagesProcessed} pages (store total: ${state.importedCount})`,
      });
      saveHongniuSyncState(state);

      void runBackgroundTranslationPass({ limit: 35, tmdbFetch: options.tmdbFetch || null });
      return state;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      state.isSyncing = false;
      state.activeSyncMode = null;
      state.lastError = msg;
      appendSyncLog(state, {
        id: `sync-err-${Date.now()}`,
        timestamp: Date.now(),
        mode: options.mode,
        endpoint: state.activeEndpoint,
        pagesProcessed,
        totalPages: totalPagesTarget,
        imported: totalImported,
        updated: totalUpdated,
        skipped: totalSkipped,
        failed: state.failedPages.length + 1,
        status: 'failed',
        message: msg,
      });
      saveHongniuSyncState(state);
      return state;
    }
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

let continuousTickRunning = false;
let continuousStepIndex = 0;
let continuousErrorCooldownUntil = 0;

export async function runContinuousHongniuTick(
  tmdbFetch: ((path: string) => Promise<unknown>) | null
): Promise<void> {
  const st = loadHongniuSyncState();
  if (st.continuousSyncEnabled === false || st.scheduledSyncEnabled === false) return;
  if (activeSyncPromise || continuousTickRunning) return;
  if (Date.now() < continuousErrorCooldownUntil) return;

  continuousTickRunning = true;
  try {
    const store = loadHongniuCatalogueStore();
    st.categoryCursors = st.categoryCursors || {};
    const step = continuousStepIndex % 4;
    continuousStepIndex += 1;

    let queryParams: Record<string, string | number>;
    if (step === 0) {
      // Pull newest releases added in the last 24h on page 1 every cycle
      queryParams = { ac: 'videolist', h: 24, pg: 1 };
    } else if (step === 1) {
      // Walk all pages of https://hongniuzy.com/index.php/vod/type/id/0CCCCS.html?ac=detail (API t=21)
      const cursor = st.categoryCursors['0CCCCS_t21'] || {
        nextPage: 1,
        pagecount: 228,
        total: 0,
        lastSyncedAt: 0,
      };
      queryParams = { ac: 'videolist', t: 21, pg: cursor.nextPage || 1 };
    } else if (step === 2) {
      // Walk full Hongniu global pages forward continuously
      const maxPages = st.totalRemotePages > 0 ? st.totalRemotePages : 9999;
      const nextGlobalPage =
        st.lastProcessedPage >= maxPages ? 1 : Math.max(1, st.lastProcessedPage + 1);
      queryParams = { ac: 'videolist', pg: nextGlobalPage };
    } else {
      // Refresh latest global page 1 for any immediate new arrivals across movies/series/anime/short_drama
      queryParams = { ac: 'videolist', pg: 1 };
    }

    const pageData = await fetchWithFailover(queryParams, st);
    const mergeRes = mergeHongniuBatchIntoStore(pageData.list, store);

    if (queryParams.t === 21) {
      const prevCursor = st.categoryCursors['0CCCCS_t21'] || {
        nextPage: 1,
        pagecount: pageData.pagecount || 1,
        total: pageData.total || 0,
        lastSyncedAt: 0,
      };
      const totalCategoryPages = Math.max(1, pageData.pagecount || prevCursor.pagecount || 1);
      const nextCatPage = (Number(queryParams.pg) % totalCategoryPages) + 1;
      st.categoryCursors['0CCCCS_t21'] = {
        nextPage: nextCatPage,
        pagecount: totalCategoryPages,
        total: pageData.total || prevCursor.total,
        lastSyncedAt: Date.now(),
      };
    } else if (!queryParams.h && Number(queryParams.pg) >= 1) {
      if (pageData.total > 0) st.totalRemoteRecords = pageData.total;
      if (pageData.pagecount > 0) st.totalRemotePages = pageData.pagecount;
      if (step === 2) {
        st.lastProcessedPage = Number(queryParams.pg);
      }
    }

    st.importedCount = Object.keys(store).length;
    st.updatedCount += mergeRes.updated;
    st.skippedCount += mergeRes.skipped;
    st.lastSyncedAt = Date.now();
    st.lastError = null;

    if (mergeRes.imported > 0 || mergeRes.updated > 0) {
      saveHongniuCatalogueStore(store);
      saveHongniuSyncState(st);
    } else {
      saveHongniuSyncState(st);
    }

    if (mergeRes.touchedRecords.length > 0) {
      // Translate newly ingested slice asynchronously without blocking 1-second loop (works with or without TMDB)
      void runBackgroundTranslationPass({ limit: 40, tmdbFetch: tmdbFetch || null });
    }
  } catch (err) {
    st.lastError = err instanceof Error ? err.message : 'Continuous sync error';
    continuousErrorCooldownUntil = Date.now() + 4000;
  } finally {
    continuousTickRunning = false;
  }
}

export function backfillExistingCatalogClassification(): number {
  const store = loadHongniuCatalogueStore();
  const translationCache = loadTranslationCache();
  let updatedCount = 0;
  for (const item of Object.values(store)) {
    let changed = false;

    if (item.translationStatus !== 'translated' || containsChinese(item.title)) {
      if (applyCachedTranslationToRecord(item, translationCache[item.id])) {
        changed = true;
      }
    }
    if (cleanEpisodesAndSubtitlesForItem(item)) {
      changed = true;
    }

    // 1. Split any legacy comma-joined genre strings cleanly
    if (Array.isArray(item.genres) && item.genres.some((g) => g.includes(','))) {
      item.genres = Array.from(
        new Set(item.genres.flatMap((g) => g.split(',').map((s) => s.trim())).filter(Boolean))
      ).slice(0, 4);
      changed = true;
    }

    // 2. Clean version/dubbing suffixes from stored title while preserving originalTitle & alternativeTitles
    const strippedTitle = stripVersionTagsFromTitle(item.title);
    if (strippedTitle && strippedTitle !== item.title) {
      item.alternativeTitles = Array.from(
        new Set([...(item.alternativeTitles || []), item.title])
      ).slice(0, 8);
      item.title = strippedTitle;
      changed = true;
    }

    // 3. Re-evaluate language confirmation honestly without guessing 'International'
    const langProbe = normalizeConfirmedLanguage(item.language);
    const dubProbe = hasExplicitDubbingTag(item);
    const resolvedLang = langProbe.confirmed
      ? langProbe.language
      : dubProbe.dubbedLanguage || 'Language not confirmed';
    const resolvedConfirmed = langProbe.confirmed || Boolean(dubProbe.dubbedLanguage);
    if (item.language !== resolvedLang || item.languageConfirmed !== resolvedConfirmed) {
      item.language = resolvedLang;
      item.languageConfirmed = resolvedConfirmed;
      changed = true;
    }

    const needsMatureUpgrade =
      item.ageRating !== '18+' &&
      (item.providerOriginalCategory === '伦理片' ||
        item.providerOriginalCategory === '伦理' ||
        (item.genres || []).some((g) => /^(mature drama|adult theme|18\+)$/i.test(g)));

    if (
      !item.explicitContentReviewStatus ||
      !item.catalogueEligibility ||
      !item.verifiedContentType ||
      needsMatureUpgrade
    ) {
      const evalRes = evaluateContentClassification({
        providerCategory: item.providerOriginalCategory || item.categoryLabel,
        title: item.title,
        originalTitle: item.originalTitle,
        synopsisEn: item.synopsisEn,
        originalSynopsis: item.originalSynopsis,
        genres: item.genres,
        verifiedContentType: item.contentType || (item.kind === 'series' ? 'series' : 'movie'),
        tmdbMatched: Boolean(item.tmdbId),
      });
      item.providerOriginalCategory = evalRes.providerOriginalCategory;
      item.verifiedContentType = evalRes.verifiedContentType;
      item.explicitContentReviewStatus = evalRes.explicitContentReviewStatus;
      item.catalogueEligibility = evalRes.catalogueEligibility;
      item.reviewReason = evalRes.reviewReason;
      if (evalRes.suggestedAgeRating === '18+' || needsMatureUpgrade) {
        item.ageRating = '18+';
      }
      changed = true;
    }

    if (changed) updatedCount += 1;
  }
  if (updatedCount > 0) {
    saveHongniuCatalogueStore(store);
  }
  return updatedCount;
}

export function initializeHongniuStartup(tmdbFetch: ((path: string) => Promise<unknown>) | null): void {
  const bootState = loadHongniuSyncState();
  if (bootState.isSyncing) {
    bootState.isSyncing = false;
    bootState.activeSyncMode = null;
    saveHongniuSyncState(bootState, true);
  }

  backfillExistingCatalogClassification();

  const existing = loadHongniuCatalogueStore();
  const count = Object.keys(existing).length;
  if (count < 40) {
    // Non-blocking initial bootstrap after server listens
    setTimeout(() => {
      void syncHongniuPages({ mode: 'bootstrap', tmdbFetch });
    }, 1000);
  } else {
    // Resume translating any untranslated short dramas & pending records immediately
    setTimeout(() => {
      void runBackgroundTranslationPass({ limit: 80, retryFailed: true, tmdbFetch });
    }, 1200);
  }

  // Polite background translation worker (20 items every 60s, Short Dramas prioritized first)
  setInterval(() => {
    void runBackgroundTranslationPass({ limit: 20, tmdbFetch });
  }, 60 * 1000);

  // Guarded Hongniu live ingestion & 0CCCCS/t=21 category sync every 30s to avoid CPU/disk thrashing
  setInterval(() => {
    void runContinuousHongniuTick(tmdbFetch);
  }, 30 * 1000);
}
