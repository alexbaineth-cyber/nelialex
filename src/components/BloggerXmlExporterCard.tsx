import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Search,
  Square,
  Star,
  X,
} from 'lucide-react';
import { Episode, MediaItem } from '../types/media';
import { STREAM_DOMAINS } from '../data/catalog';

interface BloggerXmlExporterCardProps {
  catalog: MediaItem[];
}

const LIVE_APP_URL = 'https://neliplay.ai.studio';
const DEFAULT_BLOG_ID = '7975943040189069511';
const PAGE_SIZE = 36;

type CategoryFilter = 'all' | 'movie' | 'series' | 'anime' | 'short_drama';
type SortOption = 'newest' | 'popular' | 'rating' | 'title';
type EmbedMode = 'direct_provider' | 'neliplay' | 'direct_or_neliplay';

interface ExportOptions {
  blogId: string;
  embedMode: EmbedMode;
  thumbType: '9:16' | '16:9';
  includeDirectLink: boolean;
}

interface ExportEpisodeEntry {
  id: string;
  season: number;
  num: number;
  title: string;
  duration?: string;
  streamUrl?: string;
  streamKind?: 'hls' | 'video' | 'iframe';
  embedUrl: string;
  poster?: string;
}

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toAbsoluteUrl(rawUrl?: string | null): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  return `${LIVE_APP_URL}${clean.startsWith('/') ? '' : '/'}${clean}`;
}

function upscaleTmdbImage(rawUrl: string, size: 'w500' | 'w780' | 'w1280'): string {
  if (!rawUrl) return '';
  if (/image\.tmdb\.org\/t\/p\//i.test(rawUrl)) {
    return rawUrl.replace(/\/t\/p\/(w\d+|original)\//i, `/t/p/${size}/`);
  }
  return rawUrl;
}

function isSeriesItem(item: MediaItem): boolean {
  return (
    item.kind === 'series' ||
    item.contentType === 'series' ||
    item.contentType === 'short_drama' ||
    (Array.isArray(item.episodes) && item.episodes.length > 1)
  );
}

function resolveCategoryLabel(item: MediaItem): string {
  if (item.contentType === 'anime') return 'Animation';
  if (item.contentType === 'short_drama') return 'Short Drama';
  if (isSeriesItem(item)) return 'Series';
  return 'Movies';
}

function buildPostTitle(item: MediaItem): string {
  const rawTitle = (item.title || 'Untitled').trim();
  if (!isSeriesItem(item)) return rawTitle;
  // Append "Season X" automatically if series title does not already mention a season
  if (/\bseason\s*\d+\b/i.test(rawTitle) || /\bS\d+\b/i.test(rawTitle)) {
    return rawTitle;
  }
  const eps = Array.isArray(item.episodes) ? item.episodes : [];
  const seasons = Array.from(
    new Set(eps.map((e) => Number(e.season || 1)).filter((n) => Number.isFinite(n) && n > 0))
  ).sort((a, b) => a - b);
  if (seasons.length > 1) {
    return `${rawTitle} Season ${seasons[0]}-${seasons[seasons.length - 1]}`;
  }
  const seasonNum = seasons[0] || 1;
  return `${rawTitle} Season ${seasonNum}`;
}

function toSlug(value: string, fallbackId?: string): string {
  const clean = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  if (clean && !/^season-\d+(-\d+)?$/.test(clean)) return clean;
  const suffix = String(fallbackId || 'movie')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(-10);
  return clean ? `${clean}-${suffix || 'item'}` : `title-${suffix || 'item'}`;
}

function toBloggerNumericPostId(rawId: string, usedIds: Set<string>): string {
  const input = String(rawId || 'movie');
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const base = (BigInt(h2 >>> 0) << 20n) ^ BigInt(h1 >>> 0);
  let candidate = 1000000000000000000n + (base % 8999999999999999999n);
  let idStr = candidate.toString();
  while (usedIds.has(idStr)) {
    candidate += 1n;
    idStr = candidate.toString();
  }
  usedIds.add(idStr);
  return idStr;
}

function reconstructStreamUrl(item: MediaItem): string {
  if (item.streamUrl && item.streamUrl.trim()) return item.streamUrl.trim();
  if (item.streamDomainKey && item.streamPath) {
    const domain = STREAM_DOMAINS[item.streamDomainKey];
    if (domain) {
      const base = domain.replace(/\/+$/, '');
      const path = item.streamPath.startsWith('/') ? item.streamPath : `/${item.streamPath}`;
      return `${base}${path}`;
    }
  }
  const trackUrl = item.audioTracks?.find((t) => Boolean(t.streamUrl))?.streamUrl;
  if (trackUrl && trackUrl.trim()) return trackUrl.trim();
  const firstEpUrl = item.episodes?.find((e) => Boolean(e.streamUrl))?.streamUrl;
  if (firstEpUrl && firstEpUrl.trim()) return firstEpUrl.trim();
  return '';
}

function classifyStreamKind(url: string): 'hls' | 'video' | 'iframe' {
  const lower = url.toLowerCase();
  if (lower.includes('.m3u8') || lower.includes('format=m3u8')) return 'hls';
  if (
    lower.includes('.mp4') ||
    lower.includes('.webm') ||
    lower.includes('.mov') ||
    lower.includes('.m4v') ||
    lower.includes('.mkv')
  ) {
    return 'video';
  }
  return 'iframe';
}

function resolveDirectEmbedUrl(rawUrl?: string, bunnyLibraryId?: string, bunnyVideoId?: string): string | null {
  if (bunnyLibraryId && bunnyVideoId) {
    return `https://iframe.mediadelivery.net/embed/${encodeURIComponent(
      bunnyLibraryId
    )}/${encodeURIComponent(bunnyVideoId)}?autoplay=true&preload=true`;
  }
  const raw = (rawUrl || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${encodeURIComponent(v)}?autoplay=1&rel=0`;
      if (pathLower.startsWith('/embed/') || pathLower.startsWith('/shorts/')) {
        const vidId = pathLower.split('/').filter(Boolean)[1];
        if (vidId) return `https://www.youtube.com/embed/${encodeURIComponent(vidId)}?autoplay=1&rel=0`;
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`;
    }
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      if (id && /^\d+$/.test(id)) return `https://player.vimeo.com/video/${id}?autoplay=1`;
    }
    if (host.includes('iframe.mediadelivery.net')) {
      const sep = raw.includes('?') ? '&' : '?';
      return raw.replace('/play/', '/embed/') + `${sep}autoplay=true&preload=true`;
    }
    return raw;
  } catch {
    return null;
  }
}

function buildEmbedUrl(
  item: MediaItem,
  embedMode: EmbedMode,
  thumbType: '9:16' | '16:9',
  episode?: Episode
): string {
  const rawCandidate = (episode?.streamUrl || '').trim() || reconstructStreamUrl(item);
  if (embedMode === 'direct_provider' || embedMode === 'direct_or_neliplay') {
    const direct = resolveDirectEmbedUrl(
      rawCandidate,
      episode ? undefined : item.bunnyLibraryId,
      episode ? undefined : item.bunnyVideoId
    );
    if (direct) return direct;
    if (embedMode === 'direct_provider') return '';
  }
  const token = encodeURIComponent(item.watchId || item.id);
  const thumbParam = thumbType === '16:9' ? '16x9' : '9x16';
  const epParam = episode ? `&ep=${encodeURIComponent(episode.id)}` : '';
  return `${LIVE_APP_URL}/embed/${token}?thumb=${thumbParam}&autoplay=1${epParam}`;
}

function buildEpisodesManifest(item: MediaItem, options: ExportOptions): ExportEpisodeEntry[] {
  const candidates: Episode[][] = [];
  if (Array.isArray(item.playbackVersions)) {
    item.playbackVersions.forEach((v) => {
      if (Array.isArray(v?.episodes) && v.episodes.length) candidates.push(v.episodes);
    });
  }
  if (Array.isArray(item.audioTracks)) {
    item.audioTracks.forEach((t) => {
      if (Array.isArray(t?.episodes) && t.episodes.length) candidates.push(t.episodes);
    });
  }
  if (Array.isArray(item.episodes) && item.episodes.length) {
    candidates.push(item.episodes);
  }
  let rawEps: Episode[] = [];
  candidates.forEach((list) => {
    if (list.length > rawEps.length) rawEps = list;
  });
  if (!isSeriesItem(item) && rawEps.length <= 1) return [];
  if (rawEps.length === 0) return [];

  return rawEps.map((ep, idx) => {
    const season = Number(ep.season || 1);
    const num = Number(ep.number || idx + 1);
    const rawStream = (ep.streamUrl || '').trim();
    const directUrl = resolveDirectEmbedUrl(rawStream) || '';
    const embedUrl = buildEmbedUrl(item, options.embedMode, options.thumbType, ep) ||
      `${LIVE_APP_URL}/embed/${encodeURIComponent(item.watchId || item.id)}?thumb=${
        options.thumbType === '16:9' ? '16x9' : '9x16'
      }&autoplay=1&ep=${encodeURIComponent(ep.id)}`;
    const activeUrl =
      options.embedMode === 'direct_provider' || options.embedMode === 'direct_or_neliplay'
        ? directUrl || embedUrl
        : embedUrl;
    const epTitle = (ep.titleEn || ep.titleSw || `Episode ${num}`).trim();
    return {
      id: ep.id || `s${season}e${num}`,
      season,
      num,
      title: epTitle,
      duration: ep.durationMinutes > 0 ? `${ep.durationMinutes} min` : undefined,
      streamUrl: activeUrl,
      streamKind: classifyStreamKind(activeUrl),
      embedUrl,
      poster: ep.posterImage ? upscaleTmdbImage(toAbsoluteUrl(ep.posterImage), 'w780') : undefined,
    };
  });
}

function safeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function buildPostHtml(item: MediaItem, options: ExportOptions): string {
  const displayTitle = buildPostTitle(item);
  const posterUrl = upscaleTmdbImage(
    toAbsoluteUrl(item.image || item.providerPoster || item.backdropImage),
    'w500'
  );
  const backdropUrl = upscaleTmdbImage(
    toAbsoluteUrl(item.backdropImage || item.image || item.providerPoster),
    'w1280'
  );
  const coverUrl = options.thumbType === '16:9' ? backdropUrl : posterUrl;
  const seriesFlag = isSeriesItem(item);
  const episodesManifest = buildEpisodesManifest(item, options);
  const firstEp = episodesManifest[0];

  const primaryEmbedUrl = firstEp?.embedUrl || buildEmbedUrl(item, options.embedMode, options.thumbType);
  const directProviderUrl =
    firstEp?.streamUrl && (options.embedMode === 'direct_provider' || options.embedMode === 'direct_or_neliplay')
      ? firstEp.streamUrl
      : resolveDirectEmbedUrl(reconstructStreamUrl(item), item.bunnyLibraryId, item.bunnyVideoId) || '';
  const useDirectPlayer =
    (options.embedMode === 'direct_provider' || options.embedMode === 'direct_or_neliplay') &&
    Boolean(directProviderUrl);
  const directKind = useDirectPlayer ? classifyStreamKind(directProviderUrl) : 'iframe';

  const watchIdValue = item.watchId || item.id;
  const watchUrl = `${LIVE_APP_URL}/watch/${encodeURIComponent(watchIdValue)}`;
  const synopsis = (item.synopsisEn || item.synopsisSw || '').trim();
  const genres = Array.from(new Set((item.genres || []).filter(Boolean)));
  const safeTitleAttr = escapeHtmlAttr(displayTitle);

  const parts: string[] = [];

  // Hidden feed-only cover thumbnail + real HD TMDB backdrop/poster & watchId metadata used by Blogger hero slider and player hydration
  if (coverUrl) {
    parts.push(
      `<div class="neliplay-thumb-cover" data-kind="${seriesFlag ? 'series' : 'movie'}" data-title="${safeTitleAttr}" data-watch-id="${escapeHtmlAttr(watchIdValue)}" data-tmdb-id="${escapeHtmlAttr(item.tmdbId ? String(item.tmdbId) : '')}" data-poster="${escapeHtmlAttr(posterUrl)}" data-backdrop="${escapeHtmlAttr(backdropUrl)}" data-year="${escapeHtmlAttr(String(item.year || ''))}" data-rating="${escapeHtmlAttr(item.rating ? item.rating.toFixed(1) : '')}" data-watch-url="${escapeHtmlAttr(watchUrl)}" style="display:none;overflow:hidden;height:0;width:0;max-height:0;max-width:0;opacity:0;"><img src="${escapeHtmlAttr(coverUrl)}" alt="${safeTitleAttr}" style="display:none;width:0;height:0;" /></div>`
    );
  }

  const safeFallbackEmbed = escapeHtmlAttr(
    primaryEmbedUrl || `${LIVE_APP_URL}/embed/${encodeURIComponent(watchIdValue)}?autoplay=1`
  );

  // Player Markup: Direct Provider (raw .m3u8/.mp4/iframe) OR NeliPlay Embed iframe (with automatic fallback)
  if (useDirectPlayer && (directKind === 'hls' || directKind === 'video')) {
    parts.push(
      `<div class="np-direct-player" data-kind="${directKind}" data-src="${escapeHtmlAttr(directProviderUrl)}" data-embed-url="${safeFallbackEmbed}" data-backdrop="${escapeHtmlAttr(backdropUrl)}" data-title="${safeTitleAttr}" style="position:relative;display:block;width:100%;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;"><video autoplay="autoplay" muted="muted" controls="controls" playsinline="playsinline" preload="auto" poster="${escapeHtmlAttr(backdropUrl)}" src="${escapeHtmlAttr(directKind === 'video' ? directProviderUrl : '')}" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;background:#000;"></video></div>`
    );
  } else {
    const iframeSrc = useDirectPlayer ? directProviderUrl : primaryEmbedUrl;
    parts.push(
      `<div class="np-direct-player" data-kind="iframe" data-src="${escapeHtmlAttr(iframeSrc)}" data-embed-url="${safeFallbackEmbed}" data-backdrop="${escapeHtmlAttr(backdropUrl)}" data-title="${safeTitleAttr}" style="position:relative;display:block;width:100%;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;"><iframe src="${escapeHtmlAttr(iframeSrc)}" title="${safeTitleAttr}" width="100%" height="480" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" frameborder="0" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen="true"></iframe></div>`
    );
  }

  // Synced Episodes JSON manifest (for Blogger theme Next/Prev buttons + Episodes Sidebar)
  if (episodesManifest.length > 0) {
    parts.push(
      `<script type="application/json" class="np-episodes-json">${safeJsonForHtmlScript(episodesManifest)}</script>`
    );
  }

  // Metadata details
  const detailItems: string[] = [];
  if (seriesFlag) {
    const epCount = episodesManifest.length || item.totalEpisodes || 1;
    detailItems.push(`<li><strong>Type:</strong> ${escapeHtmlText(resolveCategoryLabel(item))} (${epCount} ${epCount === 1 ? 'ep' : 'eps'})</li>`);
  }
  if (item.year) {
    detailItems.push(`<li><strong>Release Year:</strong> ${escapeHtmlText(String(item.year))}</li>`);
  }
  if (typeof item.rating === 'number' && item.rating > 0) {
    detailItems.push(
      `<li><strong>Rating:</strong> ${escapeHtmlText(item.rating.toFixed(1))} / 10</li>`
    );
  }
  if (genres.length > 0) {
    detailItems.push(`<li><strong>Genre:</strong> ${escapeHtmlText(genres.join(', '))}</li>`);
  }
  if (item.durationLabel) {
    detailItems.push(`<li><strong>Duration:</strong> ${escapeHtmlText(item.durationLabel)}</li>`);
  } else if (item.durationMinutes > 0) {
    detailItems.push(
      `<li><strong>Duration:</strong> ${escapeHtmlText(`${item.durationMinutes} min`)}</li>`
    );
  }
  if (item.country) {
    detailItems.push(`<li><strong>Country:</strong> ${escapeHtmlText(item.country)}</li>`);
  }

  if (synopsis) {
    parts.push(`<p><strong>Overview:</strong> ${escapeHtmlText(synopsis)}</p>`);
  }

  if (detailItems.length > 0) {
    parts.push(`<ul>\n  ${detailItems.join('\n  ')}\n</ul>`);
  }

  // Visible searchable episode index so Blogger web search finds every episode easily
  if (episodesManifest.length > 0) {
    const epTextList = episodesManifest
      .map((ep) => `S${ep.season}E${ep.num} ${escapeHtmlText(ep.title)}`)
      .join(', ');
    parts.push(
      `<p class="np-episodes-index"><strong>Episodes (${episodesManifest.length}):</strong> ${epTextList}</p>`
    );
  }

  if (options.includeDirectLink) {
    parts.push(
      `<p><a href="${escapeHtmlAttr(watchUrl)}" target="_blank" rel="noopener noreferrer">Watch on NeliPlay (${LIVE_APP_URL})</a></p>`
    );
  }

  return parts.join('\n');
}

function buildEntryXml(
  item: MediaItem,
  options: ExportOptions,
  publishedIso: string,
  updatedIso: string,
  numericPostId: string,
  filenamePath: string
): string {
  const cleanBlogId = (options.blogId || DEFAULT_BLOG_ID).replace(/\D+/g, '') || DEFAULT_BLOG_ID;
  const displayTitle = buildPostTitle(item);
  const categoryLabel = resolveCategoryLabel(item);
  const labels = Array.from(
    new Set(
      [categoryLabel, ...(item.genres || []), item.swahiliNarrated ? 'Swahili' : '']
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 12);

  const labelTags = labels
    .map(
      (label) =>
        `    <category scheme='tag:blogger.com,1999:blog-${cleanBlogId}' term='${escapeXml(label)}'/>`
    )
    .join('\n');

  const shortMeta = (item.synopsisEn || item.synopsisSw || '').trim().slice(0, 150);
  const metaDescTag = shortMeta
    ? `    <blogger:metaDescription>${escapeXml(shortMeta)}</blogger:metaDescription>`
    : `    <blogger:metaDescription/>`;

  const postHtml = buildPostHtml(item, options);

  // Exact Blogger 2018 Atom schema so multi-item imports (50+) import every single post without collapsing
  return `  <entry>
    <id>tag:blogger.com,1999:blog-${cleanBlogId}.post-${numericPostId}</id>
    <blogger:type>POST</blogger:type>
    <blogger:status>LIVE</blogger:status>
    <author>
      <name>NeliPlay</name>
      <blogger:type>BLOGGER</blogger:type>
    </author>
    <title>${escapeXml(displayTitle)}</title>
    <content type='html'>${escapeXml(postHtml)}</content>
${metaDescTag}
    <blogger:created>${updatedIso}</blogger:created>
    <published>${publishedIso}</published>
    <updated>${updatedIso}</updated>
    <blogger:location/>
${labelTags}
    <blogger:filename>${escapeXml(filenamePath)}</blogger:filename>
    <link/>
    <enclosure/>
    <blogger:trashed/>
  </entry>`;
}

function buildBloggerAtomFeed(items: MediaItem[], options: ExportOptions): string {
  const cleanBlogId = (options.blogId || DEFAULT_BLOG_ID).replace(/\D+/g, '') || DEFAULT_BLOG_ID;
  const baseMs = Date.now();
  const usedIds = new Set<string>();
  const usedTimestamps = new Set<number>();
  const usedFilenames = new Set<string>();

  const entries = items
    .map((item, index) => {
      const displayTitle = buildPostTitle(item);
      const numericPostId = toBloggerNumericPostId(
        String(item.id || item.watchId || item.contentId || `item-${index}`),
        usedIds
      );

      // Unique staggered published & created timestamps (prevents Blogger importer deduplication)
      let pubMs =
        typeof item.updatedAt === 'number' && item.updatedAt > 0
          ? item.updatedAt - index * 2000
          : item.year >= 1900 && item.year <= new Date().getUTCFullYear()
          ? Date.UTC(item.year, 0, 1, 12, 0, 0) + index * 60_000
          : baseMs - (index + 1) * 60_000;
      if (pubMs > baseMs - 1000) {
        pubMs = baseMs - (index + 1) * 60_000;
      }
      while (usedTimestamps.has(pubMs)) {
        pubMs -= 1500;
      }
      usedTimestamps.add(pubMs);
      const updMs = Math.min(baseMs, Math.max(pubMs + 1000, baseMs - index * 1500));

      const pubDate = new Date(pubMs);
      const yyyy = pubDate.getUTCFullYear();
      const mm = String(pubDate.getUTCMonth() + 1).padStart(2, '0');
      const baseSlug = toSlug(displayTitle, item.watchId || item.id);
      let filename = `/${yyyy}/${mm}/${baseSlug}.html`;
      let suffix = 2;
      while (usedFilenames.has(filename)) {
        filename = `/${yyyy}/${mm}/${baseSlug}-${suffix}.html`;
        suffix += 1;
      }
      usedFilenames.add(filename);

      return buildEntryXml(
        item,
        options,
        pubDate.toISOString(),
        new Date(updMs).toISOString(),
        numericPostId,
        filename
      );
    })
    .join('\n');

  return `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns='http://www.w3.org/2005/Atom' xmlns:blogger='http://schemas.google.com/blogger/2018'>
  <id>tag:blogger.com,1999:blog-${cleanBlogId}</id>
  <title>NeliPlay</title>
${entries}
</feed>
`;
}

export const BloggerXmlExporterCard: React.FC<BloggerXmlExporterCardProps> = ({ catalog }) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [genreFilter, setGenreFilter] = useState<string>('All');
  const [yearFilter, setYearFilter] = useState<string>('All');
  const [minRating, setMinRating] = useState<number>(0);
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  const [blogId, setBlogId] = useState<string>(DEFAULT_BLOG_ID);
  const [includeDirectLink, setIncludeDirectLink] = useState<boolean>(false);
  const [batchLimit, setBatchLimit] = useState<number>(50);
  const [embedMode, setEmbedMode] = useState<EmbedMode>('direct_or_neliplay');
  const [thumbType, setThumbType] = useState<'9:16' | '16:9'>('9:16');

  const [previewItem, setPreviewItem] = useState<MediaItem | null>(null);
  const [previewTab, setPreviewTab] = useState<'visual' | 'html' | 'xml'>('visual');
  const [copiedCode, setCopiedCode] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const filterOptions = useMemo(() => {
    const genreSet = new Set<string>();
    const yearSet = new Set<number>();
    for (const item of catalog) {
      for (const g of item.genres || []) {
        if (g.trim()) genreSet.add(g.trim());
      }
      if (item.year && item.year > 1900) {
        yearSet.add(item.year);
      }
    }
    return {
      genres: ['All', ...Array.from(genreSet).sort((a, b) => a.localeCompare(b))],
      years: ['All', ...Array.from(yearSet).sort((a, b) => b - a).map(String)],
    };
  }, [catalog]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = catalog.filter((item) => {
      const cType = item.contentType || (isSeriesItem(item) ? 'series' : 'movie');
      if (categoryFilter === 'movie' && isSeriesItem(item)) return false;
      if (categoryFilter === 'series' && cType !== 'series') return false;
      if (categoryFilter === 'anime' && cType !== 'anime') return false;
      if (categoryFilter === 'short_drama' && cType !== 'short_drama') return false;
      if (
        genreFilter !== 'All' &&
        !(item.genres || []).some((g) => g.toLowerCase() === genreFilter.toLowerCase())
      ) {
        return false;
      }
      if (yearFilter !== 'All' && String(item.year) !== yearFilter) return false;
      if (minRating > 0 && Number(item.rating || 0) < minRating) return false;
      if (q) {
        const hay = `${buildPostTitle(item)} ${item.originalTitle || ''} ${item.contentId || ''} ${
          item.watchId || ''
        } ${item.country || ''} ${(item.genres || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'popular') {
        const popDiff =
          Number(Boolean(b.popular)) - Number(Boolean(a.popular)) ||
          Number(Boolean(b.featured)) - Number(Boolean(a.featured));
        if (popDiff !== 0) return popDiff;
        return Number(b.rating || 0) - Number(a.rating || 0);
      }
      if (sortBy === 'rating') {
        return Number(b.rating || 0) - Number(a.rating || 0) || b.year - a.year;
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return b.year - a.year || Number(b.updatedAt || 0) - Number(a.updatedAt || 0);
    });
  }, [catalog, categoryFilter, genreFilter, minRating, query, sortBy, yearFilter]);

  const selectedItems = useMemo(
    () => catalog.filter((item) => selectedIds.has(item.id)),
    [catalog, selectedIds]
  );

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredItems) next.add(item.id);
      return next;
    });
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleResetFilters = () => {
    setQuery('');
    setCategoryFilter('all');
    setGenreFilter('All');
    setYearFilter('All');
    setMinRating(0);
    setSortBy('newest');
    setVisibleLimit(PAGE_SIZE);
  };

  const exportOptions: ExportOptions = useMemo(
    () => ({ blogId, embedMode, thumbType, includeDirectLink }),
    [blogId, embedMode, includeDirectLink, thumbType]
  );

  const safeBatchLimit = Math.max(1, Math.min(500, Math.floor(Number(batchLimit) || 50)));
  const totalBatches =
    selectedItems.length > 0 ? Math.ceil(selectedItems.length / safeBatchLimit) : 0;

  const triggerDownload = (xml: string, filename: string) => {
    const blob = new Blob([xml], { type: 'application/atom+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportXml = (batchIndex = 0) => {
    if (selectedItems.length === 0) {
      setExportNotice({ kind: 'err', text: 'Select at least 1 movie or series before exporting.' });
      return;
    }
    const start = batchIndex * safeBatchLimit;
    const chunk = selectedItems.slice(start, start + safeBatchLimit);
    if (chunk.length === 0) return;

    const xml = buildBloggerAtomFeed(chunk, exportOptions);

    if (typeof DOMParser !== 'undefined') {
      const parsed = new DOMParser().parseFromString(xml, 'application/xml');
      const parserError = parsed.querySelector('parsererror');
      if (parserError) {
        setExportNotice({
          kind: 'err',
          text: `XML validation failed: ${parserError.textContent?.slice(0, 140) || 'Invalid XML structure'}.`,
        });
        return;
      }
    }

    const filename =
      totalBatches <= 1 && batchIndex === 0
        ? 'neliplay-blogger-import.xml'
        : `neliplay-blogger-import-part-${batchIndex + 1}.xml`;

    triggerDownload(xml, filename);
    setExportNotice({
      kind: 'ok',
      text: `Downloaded ${filename} (${chunk.length} ${
        chunk.length === 1 ? 'post' : 'posts'
      }, Blogger 2018 schema with unique IDs, filenames & timestamps).`,
    });
  };

  const handleOpenPreview = () => {
    const target = selectedItems[0] || filteredItems[0] || null;
    if (!target) {
      setExportNotice({ kind: 'err', text: 'No matching title available to preview.' });
      return;
    }
    setPreviewTab('visual');
    setCopiedCode(false);
    setPreviewItem(target);
  };

  const previewHtml = useMemo(
    () => (previewItem ? buildPostHtml(previewItem, exportOptions) : ''),
    [exportOptions, previewItem]
  );

  const previewXml = useMemo(() => {
    if (!previewItem) return '';
    const nowIso = new Date().toISOString();
    const numericId = toBloggerNumericPostId(
      String(previewItem.id || previewItem.watchId || previewItem.contentId || 'movie'),
      new Set<string>()
    );
    const slug = toSlug(buildPostTitle(previewItem), previewItem.watchId || previewItem.id);
    const yr = new Date().getUTCFullYear();
    const mo = String(new Date().getUTCMonth() + 1).padStart(2, '0');
    return buildEntryXml(
      previewItem,
      exportOptions,
      nowIso,
      nowIso,
      numericId,
      `/${yr}/${mo}/${slug}.html`
    );
  }, [exportOptions, previewItem]);

  const handleCopyPreviewCode = async (text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary Card */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Code2 className="h-5 w-5 text-[#F41E83]" />
              <span>Blogger XML Exporter</span>
            </h2>
            <p className="text-xs text-zinc-400 max-w-2xl">
              Exports Blogger 2018 Atom XML with unique IDs, filenames &amp; timestamps so all 50+
              movies and series import cleanly. Series auto-include Season numbers and synced
              episodes for search &amp; Next/Previous playback.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-[#F41E83]/40 bg-[#F41E83]/15 px-3 py-1.5 text-xs font-bold text-[#ff73b5] font-mono-tabular">
              {selectedIds.size} selected
            </span>
            <a
              href="/downloads/neliplay-iqone-yt-blogger-template.xml"
              download="neliplay-iqone-yt-blogger-template.xml"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
              title="Download ready-to-upload Blogger movie & series template"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Theme XML</span>
            </a>
            <button
              type="button"
              onClick={handleOpenPreview}
              disabled={selectedItems.length === 0 && filteredItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-40 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview 1 Entry</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportXml(0)}
              disabled={selectedItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-40 px-4 py-2 text-xs font-bold text-white transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {totalBatches > 1
                  ? `Export Blogger XML (Part 1/${totalBatches})`
                  : 'Export Blogger XML'}
              </span>
            </button>
          </div>
        </div>

        {/* Multi-Batch Quick Downloads */}
        {totalBatches > 1 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
            <span>
              {selectedItems.length} selected exceeds batch limit ({safeBatchLimit}/file). Download
              safe batches:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: totalBatches }, (_, i) => {
                const start = i * safeBatchLimit + 1;
                const end = Math.min((i + 1) * safeBatchLimit, selectedItems.length);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleExportXml(i)}
                    className="rounded bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/30 px-2 py-1 text-[11px] font-semibold text-white transition-colors"
                  >
                    Part {i + 1} ({start}–{end})
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {exportNotice && (
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2 text-xs ${
              exportNotice.kind === 'err'
                ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <span>{exportNotice.text}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              aria-label="Dismiss notice"
              className={
                exportNotice.kind === 'err'
                  ? 'text-rose-300 hover:text-white'
                  : 'text-emerald-300 hover:text-white'
              }
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Export Options Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 border-t border-white/8 pt-4">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0C0C12] px-3 py-2 text-xs">
            <label htmlFor="blogger-blog-id" className="text-zinc-400 whitespace-nowrap">
              Blog ID:
            </label>
            <input
              id="blogger-blog-id"
              type="text"
              value={blogId}
              onChange={(e) => setBlogId(e.target.value.replace(/\D+/g, ''))}
              placeholder={DEFAULT_BLOG_ID}
              className="w-36 min-w-0 rounded border border-white/12 bg-[#161620] px-2 py-1 text-right font-mono-tabular text-[11px] text-white focus:border-[#F41E83] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0C0C12] px-3 py-2 text-xs lg:col-span-2">
            <span className="text-zinc-400 whitespace-nowrap">Player Source:</span>
            <select
              value={embedMode}
              onChange={(e) => setEmbedMode(e.target.value as EmbedMode)}
              aria-label="Embed source mode"
              className="min-w-0 flex-1 rounded border border-white/12 bg-[#161620] px-2 py-1 text-[11px] text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value="direct_or_neliplay">Direct Stream Provider (fallback NeliPlay)</option>
              <option value="direct_provider">Direct Stream Provider Only (.m3u8 / .mp4 / Iframe)</option>
              <option value="neliplay">NeliPlay Embed Player (with Intro)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0C0C12] px-3 py-2 text-xs">
            <span className="text-zinc-400 whitespace-nowrap">Cover:</span>
            <div className="flex items-center gap-1">
              {(['9:16', '16:9'] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setThumbType(ratio)}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                    thumbType === ratio
                      ? 'bg-[#F41E83] text-white'
                      : 'bg-white/5 text-zinc-400 hover:text-white'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0C0C12] px-3 py-2 text-xs">
            <label htmlFor="blogger-batch-limit" className="text-zinc-400 whitespace-nowrap">
              Batch Limit:
            </label>
            <input
              id="blogger-batch-limit"
              type="number"
              min={1}
              max={500}
              value={batchLimit}
              onChange={(e) => setBatchLimit(Number(e.target.value) || 50)}
              className="w-16 rounded border border-white/12 bg-[#161620] px-2 py-1 text-right font-mono-tabular text-xs text-white focus:border-[#F41E83] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDirectLink}
              onChange={(e) => setIncludeDirectLink(e.target.checked)}
              className="accent-[#F41E83] rounded"
            />
            <span>Include "Watch on NeliPlay" link below player</span>
          </label>
        </div>
      </div>

      {/* Search & Multi-Filters Bar */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Search title, ID, country, genre..."
              className="w-full rounded-lg border border-white/12 bg-[#0C0C12] pl-9 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as CategoryFilter);
              setVisibleLimit(PAGE_SIZE);
            }}
            aria-label="Category filter"
            className="rounded-lg border border-white/12 bg-[#0C0C12] px-3 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
          >
            <option value="all">All (Movies + Series)</option>
            <option value="movie">Movies Only</option>
            <option value="series">Series Only</option>
            <option value="anime">Animation</option>
            <option value="short_drama">Short Drama</option>
          </select>

          <select
            value={genreFilter}
            onChange={(e) => {
              setGenreFilter(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            aria-label="Genre filter"
            className="rounded-lg border border-white/12 bg-[#0C0C12] px-3 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
          >
            {filterOptions.genres.map((g) => (
              <option key={g} value={g}>
                {g === 'All' ? 'All Genres' : g}
              </option>
            ))}
          </select>

          <select
            value={yearFilter}
            onChange={(e) => {
              setYearFilter(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            aria-label="Release year filter"
            className="rounded-lg border border-white/12 bg-[#0C0C12] px-3 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
          >
            {filterOptions.years.map((y) => (
              <option key={y} value={y}>
                {y === 'All' ? 'All Years' : y}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              value={minRating}
              onChange={(e) => {
                setMinRating(Number(e.target.value));
                setVisibleLimit(PAGE_SIZE);
              }}
              aria-label="Minimum rating"
              className="w-1/2 rounded-lg border border-white/12 bg-[#0C0C12] px-2 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value={0}>Any ★</option>
              <option value={5}>5.0+</option>
              <option value={6}>6.0+</option>
              <option value={7}>7.0+</option>
              <option value={8}>8.0+</option>
              <option value={9}>9.0+</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort order"
              className="w-1/2 rounded-lg border border-white/12 bg-[#0C0C12] px-2 py-2 text-xs text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value="newest">Newest</option>
              <option value="popular">Popular</option>
              <option value="rating">Top Rated</option>
              <option value="title">A–Z</option>
            </select>
          </div>
        </div>

        {/* Selection Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-zinc-400">
            <span>
              Showing <strong className="text-white font-mono-tabular">{filteredItems.length}</strong>{' '}
              titles of <strong className="text-zinc-200 font-mono-tabular">{catalog.length}</strong>
            </span>
            {(query ||
              categoryFilter !== 'all' ||
              genreFilter !== 'All' ||
              yearFilter !== 'All' ||
              minRating > 0) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[#F41E83] hover:text-white font-semibold"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              disabled={filteredItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-white/5 hover:bg-white/10 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors"
            >
              <CheckSquare className="h-3.5 w-3.5 text-[#F41E83]" />
              <span>Select All Filtered</span>
            </button>
            <button
              type="button"
              onClick={handleDeselectAll}
              disabled={selectedIds.size === 0}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-white/5 hover:bg-white/10 disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:text-white transition-colors"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Deselect All</span>
            </button>
          </div>
        </div>
      </div>

      {/* Matching Results Table */}
      <div className="rounded-xl border border-white/10 bg-[#12121A] overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center text-zinc-400 space-y-2">
            <Film className="h-8 w-8 text-zinc-600" />
            <p className="text-sm font-medium text-zinc-200">No titles match your filters</p>
            <p className="text-xs">Try clearing your search query or adjusting rating/year filters.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-[#0C0C12] text-[11px] uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="w-10 px-3 py-3 text-center">Pick</th>
                    <th className="px-3 py-3">Title</th>
                    <th className="px-3 py-3 hidden sm:table-cell">Type</th>
                    <th className="px-3 py-3 hidden md:table-cell">Genre</th>
                    <th className="px-3 py-3 text-center">Year</th>
                    <th className="px-3 py-3 text-center">Rating</th>
                    <th className="px-3 py-3 text-right">Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {visibleItems.map((item) => {
                    const checked = selectedIds.has(item.id);
                    const poster = item.image || item.providerPoster || item.backdropImage;
                    const displayTitle = buildPostTitle(item);
                    const epCount = Array.isArray(item.episodes) ? item.episodes.length : 0;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => toggleItem(item.id)}
                        className={`cursor-pointer transition-colors ${
                          checked ? 'bg-[#F41E83]/10' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(item.id)}
                            aria-label={`Select ${displayTitle}`}
                            className="h-4 w-4 accent-[#F41E83] rounded cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-11 w-8 shrink-0 overflow-hidden rounded bg-[#1B1B26] ring-1 ring-white/10">
                              {poster ? (
                                <img
                                  src={poster}
                                  alt={displayTitle}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                  <Film className="h-3.5 w-3.5" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate max-w-[180px] sm:max-w-[260px]">
                                {displayTitle}
                              </p>
                              <p className="text-[10px] text-zinc-400 font-mono-tabular truncate">
                                {item.watchId || item.id}
                                {epCount > 0 ? ` · ${epCount} eps` : item.durationLabel ? ` · ${item.durationLabel}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 hidden sm:table-cell text-zinc-300">
                          {resolveCategoryLabel(item)}
                        </td>
                        <td className="px-3 py-2.5 hidden md:table-cell text-zinc-400 truncate max-w-[180px]">
                          {(item.genres || []).slice(0, 2).join(', ') || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-tabular text-zinc-300">
                          {item.year || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono-tabular">
                          <span className="inline-flex items-center gap-0.5 text-amber-300">
                            <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                            {Number(item.rating || 0).toFixed(1)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewTab('visual');
                              setCopiedCode(false);
                              setPreviewItem(item);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-white/12 bg-white/5 hover:bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:text-white transition-colors"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Inspect</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredItems.length > visibleLimit && (
              <div className="flex items-center justify-center border-t border-white/8 bg-[#0C0C12] p-3">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Load more ({filteredItems.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Preview 1 Entry Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Preview Blogger Entry"
          onClick={() => setPreviewItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#111118] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="font-display text-sm sm:text-base font-bold text-white truncate">
                  Blogger Entry Preview: {buildPostTitle(previewItem)}
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  Source:{' '}
                  {buildEmbedUrl(previewItem, embedMode, thumbType, previewItem.episodes?.[0]) ||
                    'No direct stream found'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close preview"
                className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-white/8 bg-[#0C0C12] px-4 py-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'visual', label: 'Visual Preview' },
                    { id: 'html', label: 'Post HTML' },
                    { id: 'xml', label: 'Blogger 2018 <entry>' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setPreviewTab(tab.id);
                      setCopiedCode(false);
                    }}
                    className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                      previewTab === tab.id
                        ? 'bg-[#F41E83] text-white'
                        : 'text-zinc-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {previewTab !== 'visual' && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopyPreviewCode(previewTab === 'html' ? previewHtml : previewXml)
                  }
                  className="inline-flex items-center gap-1 rounded bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  {copiedCode ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {previewTab === 'visual' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0C0C12] p-3">
                    <img
                      src={
                        thumbType === '16:9'
                          ? toAbsoluteUrl(previewItem.backdropImage || previewItem.image)
                          : toAbsoluteUrl(previewItem.image || previewItem.backdropImage)
                      }
                      alt={buildPostTitle(previewItem)}
                      referrerPolicy="no-referrer"
                      className={`shrink-0 rounded object-cover ring-1 ring-white/15 ${
                        thumbType === '16:9' ? 'w-20 aspect-video' : 'h-16 aspect-[2/3]'
                      }`}
                    />
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      <strong className="text-zinc-200">
                        Hidden feed-only thumbnail ({thumbType}) + backdrop metadata:
                      </strong>{' '}
                      Used on Blogger cards &amp; homepage hero slider, hidden inside the opened
                      player page.
                    </p>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-[#0C0C12] p-3 space-y-2 text-[11px] text-zinc-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">Active Player Mode</span>
                      <span className="rounded bg-[#F41E83]/20 px-2 py-0.5 text-[10px] font-bold text-[#ff79b8]">
                        {embedMode === 'neliplay'
                          ? 'NeliPlay Embed'
                          : embedMode === 'direct_provider'
                          ? 'Direct Stream Provider'
                          : 'Direct Provider (fallback NeliPlay)'}
                      </span>
                    </div>
                    {buildEmbedUrl(previewItem, embedMode, thumbType, previewItem.episodes?.[0]) && (
                      <a
                        href={buildEmbedUrl(
                          previewItem,
                          embedMode,
                          thumbType,
                          previewItem.episodes?.[0]
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#F41E83] hover:text-white font-semibold break-all"
                      >
                        <span>Open stream URL</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                    {isSeriesItem(previewItem) && (previewItem.episodes?.length || 0) > 0 && (
                      <p className="text-zinc-400">
                        Includes{' '}
                        <strong className="text-white">{previewItem.episodes?.length}</strong>{' '}
                        synced episodes (auto-populates Next/Prev buttons, sidebar list &amp;
                        searchable index).
                      </p>
                    )}
                  </div>
                </div>
              )}

              {previewTab === 'html' && (
                <pre className="whitespace-pre-wrap break-all rounded-lg border border-white/10 bg-[#0A0A0F] p-4 font-mono text-[11px] leading-relaxed text-zinc-200">
                  {previewHtml}
                </pre>
              )}

              {previewTab === 'xml' && (
                <pre className="whitespace-pre-wrap break-all rounded-lg border border-white/10 bg-[#0A0A0F] p-4 font-mono text-[11px] leading-relaxed text-zinc-200">
                  {previewXml}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
