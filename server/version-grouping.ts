import type {
  ServerEpisodeRecord,
  ServerMediaRecord,
  ServerPlaybackVersionRecord,
} from './shared-types.ts';

const CHINESE_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

const CONFIRMED_LANGUAGE_ALIASES: Record<string, string> = {
  mandarin: 'Mandarin',
  国语: 'Mandarin',
  汉语普通话: 'Mandarin',
  普通话: 'Mandarin',
  中文: 'Mandarin',
  华语: 'Mandarin',
  cantonese: 'Cantonese',
  粤语: 'Cantonese',
  english: 'English',
  英语: 'English',
  英文: 'English',
  en: 'English',
  swahili: 'Swahili',
  kiswahili: 'Swahili',
  斯瓦希里语: 'Swahili',
  sw: 'Swahili',
  japanese: 'Japanese',
  日语: 'Japanese',
  日文: 'Japanese',
  ja: 'Japanese',
  korean: 'Korean',
  韩语: 'Korean',
  韩文: 'Korean',
  ko: 'Korean',
  hindi: 'Hindi',
  印地语: 'Hindi',
  印度语: 'Hindi',
  hi: 'Hindi',
  french: 'French',
  法语: 'French',
  fr: 'French',
  spanish: 'Spanish',
  西班牙语: 'Spanish',
  es: 'Spanish',
  portuguese: 'Portuguese',
  葡萄牙语: 'Portuguese',
  pt: 'Portuguese',
  german: 'German',
  德语: 'German',
  de: 'German',
  arabic: 'Arabic',
  阿拉伯语: 'Arabic',
  ar: 'Arabic',
  thai: 'Thai',
  泰语: 'Thai',
  th: 'Thai',
  russian: 'Russian',
  俄语: 'Russian',
  ru: 'Russian',
  italian: 'Italian',
  意大利语: 'Italian',
  it: 'Italian',
  polish: 'Polish',
  波兰语: 'Polish',
  pl: 'Polish',
  vietnamese: 'Vietnamese',
  越南语: 'Vietnamese',
  indonesian: 'Indonesian',
  印尼语: 'Indonesian',
  turkish: 'Turkish',
  土耳其语: 'Turkish',
};

const TMDB_ISO_TO_LANGUAGE: Record<string, string> = {
  en: 'English',
  zh: 'Mandarin',
  cn: 'Cantonese',
  ja: 'Japanese',
  ko: 'Korean',
  hi: 'Hindi',
  sw: 'Swahili',
  fr: 'French',
  es: 'Spanish',
  pt: 'Portuguese',
  de: 'German',
  ar: 'Arabic',
  th: 'Thai',
  ru: 'Russian',
  it: 'Italian',
  pl: 'Polish',
  vi: 'Vietnamese',
  id: 'Indonesian',
  tr: 'Turkish',
};

const UNCONFIRMED_LANGUAGE_TOKENS = new Set([
  '',
  'unknown',
  'unconfirmed',
  'international',
  'other',
  'others',
  'n/a',
  'na',
  '内详',
  '未知',
  '其他',
  '暂无',
  'language not confirmed',
]);

const DUBBED_MARKERS: { pattern: RegExp; language: string }[] = [
  { pattern: /(\(mandarin dubbed\)|mandarin dubbed|普通话版|国语版|国语配音|汉语普通话版)/i, language: 'Mandarin' },
  { pattern: /(\(cantonese dubbed\)|cantonese dubbed|粤语版|粤语配音)/i, language: 'Cantonese' },
  { pattern: /(\(english dubbed\)|english dubbed|英语版|英文版|英语配音)/i, language: 'English' },
  { pattern: /(\(japanese dubbed\)|japanese dubbed|日语版|日文版|日语配音)/i, language: 'Japanese' },
  { pattern: /(\(korean dubbed\)|korean dubbed|韩语版|韩文版|韩语配音)/i, language: 'Korean' },
  { pattern: /(\(hindi dubbed\)|hindi dubbed|印地语版|印度语版)/i, language: 'Hindi' },
  { pattern: /(\(swahili narrated\)|swahili narrated|swahili dubbed|斯瓦希里语版)/i, language: 'Swahili' },
  { pattern: /(\(french dubbed\)|french dubbed|法语版)/i, language: 'French' },
  { pattern: /(\(spanish dubbed\)|spanish dubbed|西班牙语版)/i, language: 'Spanish' },
  { pattern: /(\(thai dubbed\)|thai dubbed|泰语版)/i, language: 'Thai' },
];

export function isOfficialTmdbPosterUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\/image\.tmdb\.org\/t\/p\//i.test(url.trim()));
}

export function normalizeConfirmedLanguage(raw?: string | null): {
  language: string;
  confirmed: boolean;
} {
  const clean = String(raw || '').trim();
  if (!clean) {
    return { language: 'Language not confirmed', confirmed: false };
  }
  const lower = clean.toLowerCase();
  if (UNCONFIRMED_LANGUAGE_TOKENS.has(lower)) {
    return { language: 'Language not confirmed', confirmed: false };
  }
  if (lower === 'swahili narrated') {
    return { language: 'Swahili', confirmed: true };
  }

  // Handle combined tags like "国语/中字" or "英语中字"
  const parts = clean
    .replace(/中字|双字|字幕|清晰/g, ' ')
    .split(/[\/,、|;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of [clean, ...parts]) {
    const mapped = CONFIRMED_LANGUAGE_ALIASES[part.toLowerCase()];
    if (mapped) {
      return { language: mapped, confirmed: true };
    }
  }

  if (/^main language\s*\(([^)]+)\)$/i.test(clean)) {
    const inner = clean.match(/^main language\s*\(([^)]+)\)$/i)?.[1] || '';
    return normalizeConfirmedLanguage(inner);
  }

  if (CHINESE_CHAR_RE.test(clean)) {
    return { language: 'Language not confirmed', confirmed: false };
  }

  if (/^[a-zA-Z]{2,20}$/.test(clean)) {
    return { language: clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase(), confirmed: true };
  }

  return { language: 'Language not confirmed', confirmed: false };
}

export function tmdbIsoToLanguageName(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  return TMDB_ISO_TO_LANGUAGE[iso.trim().toLowerCase()];
}

/**
 * Strips version/language/quality markers from movie titles WITHOUT stripping season/sequel numbers.
 */
export function stripVersionTagsFromTitle(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();

  // Strip English & Chinese version suffixes/brackets carefully
  const patterns: RegExp[] = [
    /\s*[\[(（【]\s*(?:mandarin|english|cantonese|japanese|korean|hindi|swahili|french|spanish|thai|chinese|sw|en|zh)?\s*(?:dubbed|dub|narrated|subbed|sub|original audio|original|hd|4k|tc|cam|ts|uncut)\s*[\])）】]/gi,
    /\s*(?:普通话版|国语版|粤语版|英语版|英文版|日语版|日文版|韩语版|印地语版|泰语版|双语版|中字版|抢先版|超清版|高清版|国语配音|粤语配音|英语配音|中文字幕|双语字幕|TC清晰版|TC中字)$/gi,
    /(?:普通话|国语|粤语|英语|英文|日语|韩语)版$/gi,
    /\s+(?:dubbed|mandarin dubbed|english dubbed|swahili narrated)$/gi,
  ];

  for (let pass = 0; pass < 2; pass += 1) {
    for (const re of patterns) {
      text = text.replace(re, '');
    }
    text = text.replace(/[:：\-\s]+$/g, '').trim();
  }

  return text || raw.trim();
}

export function hasExplicitDubbingTag(item: {
  title?: string;
  originalTitle?: string;
  remarks?: string;
  language?: string;
}): { isDubbed: boolean; dubbedLanguage?: string } {
  const haystack = [item.title || '', item.originalTitle || '', item.remarks || ''].join(' ');
  for (const entry of DUBBED_MARKERS) {
    if (entry.pattern.test(haystack)) {
      return { isDubbed: true, dubbedLanguage: entry.language };
    }
  }
  return { isDubbed: false };
}

export function detectVerifiedSubtitleLanguage(item: {
  title?: string;
  originalTitle?: string;
  remarks?: string;
  language?: string;
}): string | undefined {
  const haystack = [item.title || '', item.originalTitle || '', item.remarks || '', item.language || ''].join(' ');
  if (/(中字|简繁中字|双语字幕|中文字幕|chinese sub)/i.test(haystack)) {
    return 'Chinese';
  }
  if (/(英文字幕|english sub)/i.test(haystack)) {
    return 'English';
  }
  if (/(斯瓦希里语字幕|swahili sub)/i.test(haystack)) {
    return 'Swahili';
  }
  return undefined;
}

export function inferCanonicalOriginalLanguage(records: ServerMediaRecord[]): string | undefined {
  // 1. Explicit originalLanguage set by TMDB or curated entry
  for (const r of records) {
    if (r.originalLanguage) {
      const norm = normalizeConfirmedLanguage(r.originalLanguage);
      if (norm.confirmed) return norm.language;
    }
  }

  // 2. Non-dubbed non-Swahili record in group
  const nonDub = records.find(
    (r) => !r.swahiliNarrated && !hasExplicitDubbingTag(r).isDubbed
  );
  if (nonDub) {
    const langInfo = normalizeConfirmedLanguage(nonDub.language);
    // For Hollywood / UK / European / Japanese / Korean films, avoid mistaking Mandarin fallback if country differs
    const countryLower = (nonDub.country || '').toLowerCase();
    if (langInfo.confirmed) {
      if (countryLower === 'usa' || countryLower === 'uk' || countryLower === 'canada' || countryLower === 'australia') {
        if (langInfo.language === 'English') return 'English';
      } else {
        return langInfo.language;
      }
    }
  }

  // 3. Fallback country origin only when matching country/language pair is clear
  const country = (records[0]?.country || '').toLowerCase();
  if (country === 'usa' || country === 'uk' || country === 'canada' || country === 'australia' || country === 'ireland' || country === 'new zealand') {
    return 'English';
  }
  if (country === 'japan') return 'Japanese';
  if (country === 'south korea') return 'Korean';
  if (country === 'china' || country === 'taiwan') return 'Mandarin';
  if (country === 'hong kong') return 'Cantonese';
  if (country === 'india') return 'Hindi';
  if (country === 'france') return 'French';
  if (country === 'spain') return 'Spanish';
  if (country === 'germany') return 'German';
  if (country === 'thailand') return 'Thai';
  if (country === 'tanzania' || country === 'kenya') return 'Swahili';

  return undefined;
}

function formatProviderName(rawProvider?: string): string {
  const p = String(rawProvider || '').trim().toLowerCase();
  if (p === 'hongniu') return 'Hongniu';
  if (p === 'neliplay-swahili') return 'NeliPlay Swahili';
  if (p === 'neliplay-core') return 'NeliPlay';
  if (p === 'tmdb') return 'TMDB';
  return rawProvider ? rawProvider : 'NeliPlay';
}

export function buildVersionLabel(params: {
  audioLanguage: string;
  languageConfirmed: boolean;
  isSwahiliNarrated?: boolean;
  isDubbed?: boolean;
  originalLanguage?: string;
}): {
  versionLabel: string;
  isOriginalAudio: boolean;
  isDubbed: boolean;
} {
  if (params.isSwahiliNarrated || params.audioLanguage === 'Swahili') {
    if (params.originalLanguage === 'Swahili' && !params.isSwahiliNarrated) {
      return { versionLabel: 'Original Audio', isOriginalAudio: true, isDubbed: false };
    }
    return { versionLabel: 'Swahili Narrated', isOriginalAudio: false, isDubbed: true };
  }

  if (!params.languageConfirmed) {
    return { versionLabel: 'Language not confirmed', isOriginalAudio: false, isDubbed: false };
  }

  const orig = params.originalLanguage;
  if (params.isDubbed && orig && params.audioLanguage === orig) {
    return {
      versionLabel: `${params.audioLanguage} Dubbed`,
      isOriginalAudio: false,
      isDubbed: true,
    };
  }

  if (orig) {
    if (params.audioLanguage === orig && !params.isDubbed) {
      return {
        versionLabel: 'Original Audio',
        isOriginalAudio: true,
        isDubbed: false,
      };
    }
    return {
      versionLabel: `${params.audioLanguage} Dubbed`,
      isOriginalAudio: false,
      isDubbed: true,
    };
  }

  if (params.isDubbed) {
    return {
      versionLabel: `${params.audioLanguage} Dubbed`,
      isOriginalAudio: false,
      isDubbed: true,
    };
  }

  return {
    versionLabel: `Original Audio (${params.audioLanguage})`,
    isOriginalAudio: true,
    isDubbed: false,
  };
}

function normalizeIdentityTitle(raw?: string): string {
  const stripped = stripVersionTagsFromTitle(raw);
  return stripped
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3400-\u4dbf]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getRecordIdentityTitles(record: ServerMediaRecord): string[] {
  const rawList = [
    record.title,
    record.originalTitle,
    ...(record.alternativeTitles || []),
  ];
  const out = new Set<string>();
  for (const t of rawList) {
    const norm = normalizeIdentityTitle(t);
    if (norm && norm.length >= 2) {
      out.add(norm);
    }
  }
  return Array.from(out);
}

function isConfidentTitleYearMatch(a: ServerMediaRecord, b: ServerMediaRecord): boolean {
  if (a.kind !== b.kind) return false;
  if (Math.abs((a.year || 0) - (b.year || 0)) > 1) return false;

  const titlesA = getRecordIdentityTitles(a);
  const titlesB = new Set(getRecordIdentityTitles(b));
  for (const tA of titlesA) {
    if (!titlesB.has(tA)) continue;
    // Skip ultra-short ambiguous 2-char alphanumeric titles unless TMDB matched
    const isChinese = CHINESE_CHAR_RE.test(tA);
    if (!isChinese && tA.length < 4 && !a.tmdbId && !b.tmdbId) continue;
    if (isChinese && tA.length < 2) continue;
    return true;
  }
  return false;
}

function buildVersionsForRecord(
  record: ServerMediaRecord,
  canonicalMovieId: string,
  originalLanguage: string | undefined,
  canonicalTmdbId: number | undefined
): ServerPlaybackVersionRecord[] {
  const out: ServerPlaybackVersionRecord[] = [];
  const subtitleLang = detectVerifiedSubtitleLanguage(record);
  const providerName = formatProviderName(record.sourceProvider);
  const verifiedAt = record.updatedAt || Date.now();
  const rightsStatus = record.rightsStatus || 'provider_api';
  const dubCheck = hasExplicitDubbingTag(record);
  const langCheck = normalizeConfirmedLanguage(
    dubCheck.dubbedLanguage || (record.swahiliNarrated ? 'Swahili' : record.language)
  );

  // If record already defines multiple embedded audioTracks (e.g., Bunny Dual Audio), emit a version per track
  if (Array.isArray(record.audioTracks) && record.audioTracks.length > 0) {
    for (const tr of record.audioTracks) {
      const trUrl = (tr.streamUrl || record.streamUrl || '').trim();
      if (!trUrl) continue;
      const trLangInfo = normalizeConfirmedLanguage(
        tr.isSwahiliNarrated ? 'Swahili' : tr.audioLanguage || tr.languageName
      );
      const labelMeta = buildVersionLabel({
        audioLanguage: trLangInfo.language,
        languageConfirmed: trLangInfo.confirmed,
        isSwahiliNarrated: Boolean(tr.isSwahiliNarrated),
        isDubbed: Boolean(tr.isDubbed || dubCheck.isDubbed),
        originalLanguage,
      });

      out.push({
        versionId: `${record.id}::${tr.id}`,
        canonicalMovieId,
        tmdbId: canonicalTmdbId || record.tmdbId,
        providerMovieId: record.sourceId || record.contentId || record.id,
        providerName: tr.providerName || providerName,
        watchId: record.watchId,
        shareId: record.shareId,
        streamUrl: trUrl,
        episodes: tr.episodes?.length ? tr.episodes : record.episodes,
        audioLanguage: trLangInfo.language,
        languageConfirmed: trLangInfo.confirmed,
        isOriginalAudio: labelMeta.isOriginalAudio,
        isDubbed: labelMeta.isDubbed,
        isSwahiliNarrated: Boolean(tr.isSwahiliNarrated),
        subtitleLanguage: tr.subtitleLanguage || subtitleLang,
        versionLabel: tr.versionLabel || labelMeta.versionLabel,
        sourceStatus: tr.sourceStatus || 'active',
        rightsStatus,
        verifiedAt,
        providerTitle: record.originalTitle || record.title,
        providerPoster: record.providerPoster || (!isOfficialTmdbPosterUrl(record.image) ? record.image : undefined),
      });
    }
    return out;
  }

  const streamUrl = (record.streamUrl || record.episodes?.[0]?.streamUrl || '').trim();
  if (!streamUrl) return out;

  const labelMeta = buildVersionLabel({
    audioLanguage: langCheck.language,
    languageConfirmed: langCheck.confirmed,
    isSwahiliNarrated: Boolean(record.swahiliNarrated),
    isDubbed: dubCheck.isDubbed,
    originalLanguage,
  });

  out.push({
    versionId: record.id,
    canonicalMovieId,
    tmdbId: canonicalTmdbId || record.tmdbId,
    providerMovieId: record.sourceId || record.contentId || record.id,
    providerName,
    watchId: record.watchId,
    shareId: record.shareId,
    streamUrl,
    episodes: record.episodes,
    audioLanguage: langCheck.language,
    languageConfirmed: langCheck.confirmed,
    isOriginalAudio: labelMeta.isOriginalAudio,
    isDubbed: labelMeta.isDubbed,
    isSwahiliNarrated: Boolean(record.swahiliNarrated),
    subtitleLanguage: subtitleLang,
    versionLabel: labelMeta.versionLabel,
    sourceStatus: 'active',
    rightsStatus,
    verifiedAt,
    providerTitle: record.originalTitle || record.title,
    providerPoster: record.providerPoster || (!isOfficialTmdbPosterUrl(record.image) ? record.image : undefined),
  });

  return out;
}

function scorePrimaryCanonicalCandidate(
  r: ServerMediaRecord,
  originalLanguage: string | undefined
): number {
  let score = 0;
  // Protected core non-Hongniu catalog items remain canonical anchor if present
  if (r.sourceProvider !== 'hongniu') score += 500;
  if (r.tmdbId) score += 220;
  if (isOfficialTmdbPosterUrl(r.image)) score += 300;
  if (r.tmdbStatus === 'matched') score += 160;
  if (r.translationStatus === 'translated') score += 80;
  if (!CHINESE_CHAR_RE.test(r.title)) score += 60;
  if (!hasExplicitDubbingTag(r).isDubbed) score += 110;
  if (!r.swahiliNarrated) score += 45;
  const lang = normalizeConfirmedLanguage(r.language);
  if (lang.confirmed && originalLanguage && lang.language === originalLanguage) {
    score += 90;
  }
  if ((r.episodes?.length || 0) > 1) score += 20;
  return score;
}

function mergeGroupIntoCanonicalRecord(group: ServerMediaRecord[]): ServerMediaRecord {
  if (group.length === 1) {
    const single = group[0];
    const origLang = inferCanonicalOriginalLanguage([single]);
    const cleanTitle = stripVersionTagsFromTitle(single.title) || single.title;
    const versions = buildVersionsForRecord(single, single.id, origLang, single.tmdbId);
    const primaryVer = versions[0];
    const audioTracks = versions.map((v, idx) => ({
      id: v.isSwahiliNarrated ? 'sw' : idx === 0 ? 'main' : `ver-${v.versionId}`,
      label: v.languageConfirmed ? `${v.versionLabel} (${v.audioLanguage})` : v.versionLabel,
      languageName: v.audioLanguage,
      streamUrl: v.streamUrl,
      isSwahiliNarrated: v.isSwahiliNarrated,
      versionLabel: v.versionLabel,
      audioLanguage: v.audioLanguage,
      languageConfirmed: v.languageConfirmed,
      isOriginalAudio: v.isOriginalAudio,
      isDubbed: v.isDubbed,
      subtitleLanguage: v.subtitleLanguage,
      providerName: v.providerName,
      sourceStatus: v.sourceStatus,
      episodes: v.episodes,
    }));

    return {
      ...single,
      title: single.sourceProvider === 'hongniu' ? cleanTitle : single.title,
      originalLanguage: single.originalLanguage || origLang,
      language: primaryVer ? primaryVer.audioLanguage : single.language,
      languageConfirmed: primaryVer ? primaryVer.languageConfirmed : true,
      playbackVersions: versions.length > 0 ? versions : single.playbackVersions,
      audioTracks: single.audioTracks?.length ? single.audioTracks : audioTracks.length > 0 ? audioTracks : undefined,
    };
  }

  const originalLanguage = inferCanonicalOriginalLanguage(group);
  const sorted = [...group].sort(
    (a, b) =>
      scorePrimaryCanonicalCandidate(b, originalLanguage) -
      scorePrimaryCanonicalCandidate(a, originalLanguage)
  );
  const primary = sorted[0];

  // Official TMDB record wins metadata & poster (NEVER let a Chinese-dubbed poster overwrite official TMDB poster!)
  const tmdbRecord = sorted.find((r) => Boolean(r.tmdbId && isOfficialTmdbPosterUrl(r.image))) ||
    sorted.find((r) => Boolean(r.tmdbId));
  const canonicalTmdbId = tmdbRecord?.tmdbId || primary.tmdbId;

  const officialPoster =
    sorted.find((r) => isOfficialTmdbPosterUrl(r.image))?.image ||
    primary.image ||
    sorted.find((r) => Boolean(r.image))?.image;

  const officialBackdrop =
    sorted.find((r) => isOfficialTmdbPosterUrl(r.backdropImage))?.backdropImage ||
    primary.backdropImage ||
    sorted.find((r) => Boolean(r.backdropImage))?.backdropImage ||
    officialPoster;

  const officialTitleCandidate =
    tmdbRecord && !CHINESE_CHAR_RE.test(tmdbRecord.title)
      ? stripVersionTagsFromTitle(tmdbRecord.title)
      : stripVersionTagsFromTitle(primary.title);

  const canonicalTitle =
    primary.sourceProvider !== 'hongniu'
      ? primary.title
      : officialTitleCandidate || primary.title;

  const bestSynopsisEn =
    sorted.find(
      (r) =>
        r.tmdbId &&
        r.synopsisEn &&
        !CHINESE_CHAR_RE.test(r.synopsisEn) &&
        !r.synopsisEn.includes('Streaming on NeliPlay')
    )?.synopsisEn ||
    sorted.find(
      (r) => r.synopsisEn && !CHINESE_CHAR_RE.test(r.synopsisEn) && !r.synopsisEn.includes('Streaming on NeliPlay')
    )?.synopsisEn ||
    primary.synopsisEn;

  const bestGenres = Array.from(
    new Set(
      sorted.flatMap((r) =>
        (r.genres || [])
          .flatMap((g) => g.split(',').map((s) => s.trim()))
          .filter(Boolean)
      )
    )
  ).slice(0, 4);

  const bestYear = tmdbRecord?.year || primary.year;
  const bestRating = Math.max(...sorted.map((r) => r.rating || 0), primary.rating || 7.5);

  const allVersionsRaw: ServerPlaybackVersionRecord[] = [];
  for (const r of sorted) {
    allVersionsRaw.push(...buildVersionsForRecord(r, primary.id, originalLanguage, canonicalTmdbId));
  }

  // Deduplicate exact identical stream URLs, preserving distinct language versions (e.g. Original Audio vs Mandarin Dubbed vs Swahili Narrated)
  const dedupedVersions: ServerPlaybackVersionRecord[] = [];
  const seenUrls = new Set<string>();
  const seenLangKeys = new Set<string>();

  for (const ver of allVersionsRaw) {
    const urlKey = ver.streamUrl.trim();
    if (!urlKey || seenUrls.has(urlKey)) continue;
    seenUrls.add(urlKey);

    // Avoid duplicate label for identical language+stream; if another valid distinct URL shares same language, tag as Alt Mirror
    const langKey = `${ver.versionLabel.toLowerCase()}::${ver.audioLanguage.toLowerCase()}`;
    let finalLabel = ver.versionLabel;
    if (seenLangKeys.has(langKey)) {
      const count = dedupedVersions.filter(
        (v) => v.audioLanguage.toLowerCase() === ver.audioLanguage.toLowerCase()
      ).length;
      finalLabel = `${ver.versionLabel} · Source ${count + 1}`;
    }
    seenLangKeys.add(langKey);

    dedupedVersions.push({
      ...ver,
      versionLabel: finalLabel,
    });
  }

  // Sort versions cleanly: Original Audio first, then Swahili Narrated, then other confirmed dubbed languages, then Language not confirmed
  dedupedVersions.sort((a, b) => {
    const rank = (v: ServerPlaybackVersionRecord) => {
      if (v.isOriginalAudio) return 0;
      if (v.isSwahiliNarrated) return 1;
      if (v.languageConfirmed) return 2;
      return 3;
    };
    return rank(a) - rank(b);
  });

  const audioTracks = dedupedVersions.map((v, idx) => ({
    id: v.isSwahiliNarrated
      ? seenUrls.size > 0 && idx === dedupedVersions.findIndex((x) => x.isSwahiliNarrated)
        ? 'sw'
        : `ver-${v.versionId}`
      : idx === 0
      ? 'main'
      : `ver-${v.versionId}`,
    label: v.languageConfirmed && !v.versionLabel.includes(v.audioLanguage) && !v.isSwahiliNarrated
      ? `${v.versionLabel} (${v.audioLanguage})`
      : v.versionLabel,
    languageName: v.audioLanguage,
    streamUrl: v.streamUrl,
    isSwahiliNarrated: v.isSwahiliNarrated,
    versionLabel: v.versionLabel,
    audioLanguage: v.audioLanguage,
    languageConfirmed: v.languageConfirmed,
    isOriginalAudio: v.isOriginalAudio,
    isDubbed: v.isDubbed,
    subtitleLanguage: v.subtitleLanguage,
    providerName: v.providerName,
    sourceStatus: v.sourceStatus,
    episodes: v.episodes,
  }));

  const altIds = new Set<string>();
  const altTitles = new Set<string>();
  for (const r of sorted) {
    if (r.id && r.id !== primary.id) altIds.add(r.id);
    if (r.watchId && r.watchId !== primary.watchId) altIds.add(r.watchId);
    if (r.shareId && r.shareId !== primary.shareId) altIds.add(r.shareId);
    if (r.contentId && r.contentId !== primary.contentId) altIds.add(r.contentId);
    if (r.sourceId && r.sourceId !== primary.sourceId) altIds.add(r.sourceId);
    if (r.alternativeIds) r.alternativeIds.forEach((aid) => altIds.add(aid));

    if (r.title && r.title !== canonicalTitle) altTitles.add(r.title);
    if (r.originalTitle && r.originalTitle !== canonicalTitle) altTitles.add(r.originalTitle);
    (r.alternativeTitles || []).forEach((t) => {
      if (t && t !== canonicalTitle) altTitles.add(t);
    });
  }

  const hasSwahili = dedupedVersions.some((v) => v.isSwahiliNarrated) || sorted.some((r) => Boolean(r.swahiliNarrated));
  const bestPrimaryVersion = dedupedVersions[0];

  return {
    ...primary,
    tmdbId: canonicalTmdbId,
    imdbId: sorted.find((r) => Boolean(r.imdbId))?.imdbId || primary.imdbId,
    title: canonicalTitle,
    originalTitle:
      sorted.find((r) => r.tmdbId)?.originalTitle ||
      primary.originalTitle,
    alternativeTitles: Array.from(altTitles).slice(0, 10),
    alternativeIds: Array.from(altIds),
    year: bestYear,
    genres: bestGenres.length > 0 ? bestGenres : primary.genres,
    rating: Number(bestRating.toFixed(1)),
    synopsisEn: bestSynopsisEn,
    image: officialPoster,
    providerPoster:
      isOfficialTmdbPosterUrl(officialPoster)
        ? sorted.find((r) => r.image && !isOfficialTmdbPosterUrl(r.image))?.image
        : primary.providerPoster,
    backdropImage: officialBackdrop,
    originalLanguage: originalLanguage || primary.originalLanguage,
    language: bestPrimaryVersion ? bestPrimaryVersion.audioLanguage : primary.language,
    languageConfirmed: bestPrimaryVersion ? bestPrimaryVersion.languageConfirmed : true,
    swahiliNarrated: hasSwahili,
    playbackVersions: dedupedVersions,
    audioTracks,
    ageRating: sorted.some((r) => r.ageRating === '18+') ? '18+' : primary.ageRating,
    isNew: sorted.some((r) => Boolean(r.isNew)),
    updatedAt: Math.max(...sorted.map((r) => r.updatedAt || 0), primary.updatedAt || 0),
    tmdbStatus: canonicalTmdbId ? 'matched' : primary.tmdbStatus,
  };
}

/**
 * Intelligently groups multi-language / multi-source movie records representing the same movie
 * into ONE canonical catalog item with all verified playback versions attached cleanly.
 * Never discards valid playback URLs or uncertain matches.
 */
export function groupCatalogRecordsByIdentity(
  records: ServerMediaRecord[]
): ServerMediaRecord[] {
  if (records.length === 0) return [];

  // Build union-find or linked component groups safely using TMDB ID + confident normalized title+year+kind
  const parent = records.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const tmdbBucket = new Map<string, number>();
  const titleBuckets = new Map<string, number[]>();

  for (let i = 0; i < records.length; i += 1) {
    const r = records[i];
    if (r.tmdbId) {
      const tKey = `${r.kind}:${r.tmdbId}`;
      const prevIdx = tmdbBucket.get(tKey);
      if (prevIdx !== undefined) {
        union(prevIdx, i);
      } else {
        tmdbBucket.set(tKey, i);
      }
    }

    for (const normTitle of getRecordIdentityTitles(r)) {
      const bucketKey = `${r.kind}:${normTitle}`;
      const list = titleBuckets.get(bucketKey);
      if (list) {
        for (const candidateIdx of list) {
          const other = records[candidateIdx];
          // If both have DIFFERENT confirmed TMDB IDs, never merge them!
          if (r.tmdbId && other.tmdbId && r.tmdbId !== other.tmdbId) continue;
          if (isConfidentTitleYearMatch(r, other)) {
            union(candidateIdx, i);
            break;
          }
        }
        list.push(i);
      } else {
        titleBuckets.set(bucketKey, [i]);
      }
    }
  }

  const components = new Map<number, ServerMediaRecord[]>();
  for (let i = 0; i < records.length; i += 1) {
    const root = find(i);
    const list = components.get(root);
    if (list) list.push(records[i]);
    else components.set(root, [records[i]]);
  }

  const grouped: ServerMediaRecord[] = [];
  for (const group of components.values()) {
    grouped.push(mergeGroupIntoCanonicalRecord(group));
  }
  return grouped;
}
