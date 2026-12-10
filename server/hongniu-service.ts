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
  computeTranslationSourceHash,
  containsChinese,
  mapChineseCountryToEnglish,
  mapChineseGenreToEnglish,
  mapChineseLanguageToEnglish,
  normalizeEpisodeLabelToEnglish,
  runBackgroundTranslationPass,
  translateBatchWithGemini,
} from './translation-service.ts';

const UPSTREAM_MIN_INTERVAL_MS = 1080; // Respect >= 1 second provider recommendation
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

async function fetchHongniuEndpointPage(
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

export function normalizeHongniuVod(raw: RawHongniuVod): ServerMediaRecord | null {
  const vodId = String(raw.vod_id || '').trim();
  const originalTitle = String(raw.vod_name || '').trim();
  if (!vodId || !originalTitle) return null;

  const rawTypeCheck = `${raw.type_name || ''} ${originalTitle}`;
  if (/体育|sport/i.test(rawTypeCheck)) return null;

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
  const language = mapChineseLanguageToEnglish(raw.vod_lang);
  const rawTypeName = String(raw.type_name || '').trim();
  const primaryGenre = mapChineseGenreToEnglish(rawTypeName);

  const subHint = String(raw.vod_sub || '')
    .split(/[\/,]/)
    .map((s) => s.trim())
    .find((s) => s && !containsChinese(s) && /[a-zA-Z]{2,}/.test(s));

  const translationCache = loadTranslationCache();
  const hash = computeTranslationSourceHash({
    originalTitle,
    title: subHint || originalTitle,
    originalSynopsis: cleanSynopsis,
    synopsisEn: cleanSynopsis,
    categoryLabel: rawTypeName,
  });
  const cachedTrans = translationCache[id];

  let displayTitle = subHint || originalTitle;
  let displaySynopsis =
    cleanSynopsis ||
    `${subHint || originalTitle} (${yearNum}, ${country}) — Streaming on NeliPlay.`;
  let translationStatus: ServerMediaRecord['translationStatus'] = containsChinese(displayTitle) ||
    containsChinese(cleanSynopsis)
      ? 'pending'
      : 'not_needed';
  let translationSource: ServerMediaRecord['translationSource'] = 'none';
  let genres = [primaryGenre];
  let categoryLabel = rawTypeName ? mapChineseGenreToEnglish(rawTypeName) : undefined;

  if (cachedTrans && cachedTrans.sourceHash === hash && cachedTrans.translatedTitle) {
    displayTitle = cachedTrans.translatedTitle;
    if (cachedTrans.translatedSynopsis) displaySynopsis = cachedTrans.translatedSynopsis;
    if (cachedTrans.translatedGenres?.length) genres = cachedTrans.translatedGenres;
    if (cachedTrans.translatedCategory) categoryLabel = cachedTrans.translatedCategory;
    translationStatus = 'translated';
    translationSource = cachedTrans.provider;
  }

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
    year: yearNum >= 1950 && yearNum <= 2030 ? yearNum : 2025,
    country,
    genres,
    language,
    swahiliNarrated: false,
    rating,
    votes: '1.2k',
    durationMinutes: durationMin,
    durationLabel,
    ageRating: '13+',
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
      // Preserve existing translated English metadata, admin settings, IDs, and ad config
      const streamUnchanged = existing.streamUrl === normalized.streamUrl;
      const episodeCountChanged =
        (existing.episodes?.length || 0) !== (normalized.episodes?.length || 0);
      const remarksChanged = existing.remarks !== normalized.remarks;

      if (streamUnchanged && !episodeCountChanged && !remarksChanged && existing.vodTime === normalized.vodTime) {
        skipped += 1;
        continue;
      }

      store[normalized.id] = {
        ...normalized,
        title: existing.translationStatus === 'translated' ? existing.title : normalized.title,
        synopsisEn:
          existing.translationStatus === 'translated' ? existing.synopsisEn : normalized.synopsisEn,
        translationStatus: existing.translationStatus || normalized.translationStatus,
        translationSource: existing.translationSource || normalized.translationSource,
        tmdbId: existing.tmdbId || normalized.tmdbId,
        tmdbStatus: existing.tmdbStatus || normalized.tmdbStatus,
        rightsVerified: existing.rightsVerified ?? normalized.rightsVerified,
        rightsStatus: existing.rightsStatus || normalized.rightsStatus,
        visibility: existing.visibility || normalized.visibility,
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
        // Fetch balanced priority slices across Short Dramas, Anime, Series, and Movies + pg=1..2
        const queries: Record<string, string | number>[] = [
          { ac: 'videolist', pg: 1 },
          { ac: 'videolist', pg: 2 },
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
        // Full / incremental / manual page range using provider pagecount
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
        const maxPagesCap = options.maxPages || (options.mode === 'incremental' ? firstPage.pagecount : 25);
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
            // Checkpoint periodically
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

      // Save newly imported Hongniu records immediately so catalog endpoints never block on translation
      saveHongniuCatalogueStore(store);

      // Auto-translate a compact initial slice cleanly with Gemini 4 Hydrogen
      if (newlyTouched.length > 0) {
        const toTranslate = newlyTouched.slice(0, 25);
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

      // Fire background translation pass for any remaining untranslated records
      void runBackgroundTranslationPass({ limit: 25, tmdbFetch: options.tmdbFetch || null });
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

export function initializeHongniuStartup(tmdbFetch: ((path: string) => Promise<unknown>) | null): void {
  const bootState = loadHongniuSyncState();
  if (bootState.isSyncing) {
    bootState.isSyncing = false;
    bootState.activeSyncMode = null;
    saveHongniuSyncState(bootState);
  }

  const existing = loadHongniuCatalogueStore();
  const count = Object.keys(existing).length;
  if (count < 40) {
    // Non-blocking initial bootstrap after server listens
    setTimeout(() => {
      void syncHongniuPages({ mode: 'bootstrap', tmdbFetch });
    }, 1200);
  } else {
    // Resume translating any untranslated or transient-failed records immediately
    setTimeout(() => {
      void runBackgroundTranslationPass({ limit: 60, retryFailed: true, tmdbFetch });
    }, 2000);
    // Also auto-pull latest new releases within 18 seconds of server boot
    setTimeout(() => {
      const st = loadHongniuSyncState();
      if (st.scheduledSyncEnabled && !st.isSyncing) {
        void syncHongniuPages({ mode: 'incremental', hours: 24, maxPages: 5, tmdbFetch });
      }
    }, 18000);
  }

  // Fast paced background translation worker (40 items every 25s using primary + Flash Lite fallback)
  setInterval(() => {
    void runBackgroundTranslationPass({ limit: 40, tmdbFetch });
  }, 25 * 1000);

  // Automatic incremental auto-pull of newly added Hongniu movies/episodes every 15 minutes
  setInterval(() => {
    const st = loadHongniuSyncState();
    if (st.scheduledSyncEnabled && !st.isSyncing) {
      void syncHongniuPages({ mode: 'incremental', hours: 24, maxPages: 5, tmdbFetch });
    }
  }, 15 * 60 * 1000);

  // Automatic progressive deep-catalog expansion every 30 minutes (pulls next 3 pages)
  setInterval(() => {
    const st = loadHongniuSyncState();
    if (st.scheduledSyncEnabled && !st.isSyncing && st.lastProcessedPage < (st.totalRemotePages || 99999)) {
      void syncHongniuPages({ mode: 'full', maxPages: 3, tmdbFetch });
    }
  }, 30 * 60 * 1000);
}
