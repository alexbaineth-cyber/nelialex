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
import { MediaItem } from '../types/media';
import { isSingleMovie } from '../lib/appOnly';

interface BloggerXmlExporterCardProps {
  catalog: MediaItem[];
}

const LIVE_APP_URL = 'https://neliplay.ai.studio';
const PAGE_SIZE = 36;

type CategoryFilter = 'all' | 'movie' | 'anime';
type SortOption = 'newest' | 'popular' | 'rating' | 'title';
type EmbedMode = 'neliplay' | 'direct_or_neliplay';

function escapeXml(value: string): string {
  return String(value || '')
    // Strip characters illegal in XML 1.0 so Blogger import never fails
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

function resolveCategoryLabel(item: MediaItem): string {
  if (item.contentType === 'anime') return 'Animation';
  return 'Movies';
}

function toBloggerNumericPostId(rawId: string, usedIds: Set<string>): string {
  const input = String(rawId || 'movie');
  // 53-bit deterministic hash across two 32-bit accumulators to produce a 15-digit numeric Blogger post ID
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
  // Keep in classic Blogger numeric post ID range (16–18 digits, always positive)
  let candidate = 1000000000000000n + (base % 8999999999999999n);
  let idStr = candidate.toString();
  while (usedIds.has(idStr)) {
    candidate += 1n;
    idStr = candidate.toString();
  }
  usedIds.add(idStr);
  return idStr;
}

function resolveDirectEmbedUrl(item: MediaItem): string | null {
  if (item.bunnyLibraryId && item.bunnyVideoId) {
    return `https://iframe.mediadelivery.net/embed/${encodeURIComponent(
      item.bunnyLibraryId
    )}/${encodeURIComponent(item.bunnyVideoId)}`;
  }
  const raw = (item.streamUrl || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${encodeURIComponent(v)}?rel=0`;
      if (pathLower.startsWith('/embed/') || pathLower.startsWith('/shorts/')) {
        const vidId = pathLower.split('/').filter(Boolean)[1];
        if (vidId) return `https://www.youtube.com/embed/${encodeURIComponent(vidId)}?rel=0`;
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (id) return `https://www.youtube.com/embed/${encodeURIComponent(id)}?rel=0`;
    }
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      if (id && /^\d+$/.test(id)) return `https://player.vimeo.com/video/${id}`;
    }
    if (host.includes('iframe.mediadelivery.net')) {
      return raw.replace(/^\/play\//, '/embed/');
    }
    if (pathLower.includes('/embed/') || host.includes('player.')) {
      return raw;
    }
  } catch {
    return null;
  }
  return null;
}

function buildEmbedUrl(item: MediaItem, embedMode: EmbedMode, thumbType: '9:16' | '16:9'): string {
  if (embedMode === 'direct_or_neliplay') {
    const direct = resolveDirectEmbedUrl(item);
    if (direct) return direct;
  }
  const token = encodeURIComponent(item.watchId || item.id);
  const thumbParam = thumbType === '16:9' ? '16x9' : '9x16';
  return `${LIVE_APP_URL}/embed/${token}?thumb=${thumbParam}`;
}

function buildPostHtml(
  item: MediaItem,
  options: {
    embedMode: EmbedMode;
    thumbType: '9:16' | '16:9';
    includeDirectLink: boolean;
  }
): string {
  const posterUrl =
    options.thumbType === '16:9'
      ? toAbsoluteUrl(item.backdropImage || item.image || item.providerPoster)
      : toAbsoluteUrl(item.image || item.providerPoster || item.backdropImage);
  const embedUrl = buildEmbedUrl(item, options.embedMode, options.thumbType);
  const watchUrl = `${LIVE_APP_URL}/watch/${encodeURIComponent(item.watchId || item.id)}`;
  const synopsis = (item.synopsisEn || item.synopsisSw || '').trim();
  const genres = Array.from(new Set((item.genres || []).filter(Boolean)));
  const safeTitleAttr = escapeHtmlAttr(item.title);

  const parts: string[] = [];

  if (posterUrl) {
    parts.push(
      `<div class="neliplay-thumb-cover" style="display:none;overflow:hidden;height:0;width:0;max-height:0;max-width:0;opacity:0;"><img src="${escapeHtmlAttr(posterUrl)}" alt="${safeTitleAttr}" style="display:none;width:0;height:0;" /></div>`
    );
  }

  parts.push(
    `<div style="position:relative;display:block;width:100%;padding-bottom:56.25%;height:0;overflow:hidden;background:#000;border-radius:10px;"><iframe src="${escapeHtmlAttr(embedUrl)}" width="100%" height="480" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" frameborder="0" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen="true"></iframe></div>`
  );

  const detailItems: string[] = [];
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

  if (options.includeDirectLink) {
    parts.push(
      `<p><a href="${escapeHtmlAttr(watchUrl)}" target="_blank" rel="noopener noreferrer">Watch on NeliPlay (${LIVE_APP_URL})</a></p>`
    );
  }

  return parts.join('\n');
}

function buildEntryXml(
  item: MediaItem,
  options: {
    embedMode: EmbedMode;
    thumbType: '9:16' | '16:9';
    includeDirectLink: boolean;
  },
  publishedIso: string,
  updatedIso: string,
  numericPostId: string
): string {
  const posterUrl =
    options.thumbType === '16:9'
      ? toAbsoluteUrl(item.backdropImage || item.image || item.providerPoster)
      : toAbsoluteUrl(item.image || item.providerPoster || item.backdropImage);
  const watchUrl = `${LIVE_APP_URL}/watch/${encodeURIComponent(item.watchId || item.id)}`;
  const categoryLabel = resolveCategoryLabel(item);
  const labels = Array.from(
    new Set(
      [categoryLabel, ...(item.genres || []), item.swahiliNarrated ? 'Swahili' : '']
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 12);

  const labelTags = labels
    .map((label) => `    <category scheme='http://www.blogger.com/atom/ns#' term='${escapeXml(label)}'/>`)
    .join('\n');

  const mediaThumbTag = posterUrl
    ? `\n    <media:thumbnail xmlns:media='http://search.yahoo.com/mrss/' url='${escapeXml(posterUrl)}'/>`
    : '';

  const postHtml = buildPostHtml(item, options);

  return `  <entry>
    <id>tag:blogger.com,1999:blog-1.post-${numericPostId}</id>
    <published>${publishedIso}</published>
    <updated>${updatedIso}</updated>
    <app:control>
      <app:draft>no</app:draft>
    </app:control>
    <category scheme='http://schemas.google.com/g/2005#kind' term='http://schemas.google.com/blogger/2008/kind#post'/>
${labelTags}
    <title type='text'>${escapeXml(item.title)}</title>
    <content type='html'>${escapeXml(postHtml)}</content>
    <link rel='alternate' type='text/html' href='${escapeXml(watchUrl)}' title='${escapeXml(item.title)}'/>${mediaThumbTag}
    <author>
      <name>NeliPlay</name>
      <uri>${LIVE_APP_URL}</uri>
    </author>
  </entry>`;
}

function buildBloggerAtomFeed(
  items: MediaItem[],
  options: {
    embedMode: EmbedMode;
    thumbType: '9:16' | '16:9';
    includeDirectLink: boolean;
  }
): string {
  const baseMs = Date.now();
  const feedUpdatedIso = new Date(baseMs).toISOString();
  const usedIds = new Set<string>();
  const usedTimestamps = new Set<number>();

  const entries = items
    .map((item, index) => {
      const numericPostId = toBloggerNumericPostId(
        String(item.id || item.watchId || item.contentId || `movie-${index}`),
        usedIds
      );
      // Guarantee every entry has distinct published & updated timestamps so Blogger never collapses entries during import
      let pubMs =
        typeof item.updatedAt === 'number' && item.updatedAt > 0
          ? item.updatedAt - index * 1000
          : item.year >= 1900 && item.year <= 2100
          ? Date.UTC(Math.min(item.year, new Date().getUTCFullYear()), 0, 1, 12, 0, 0) +
            index * 60_000
          : baseMs - (index + 1) * 60_000;
      if (pubMs > baseMs) {
        pubMs = baseMs - (index + 1) * 60_000;
      }
      while (usedTimestamps.has(pubMs)) {
        pubMs -= 1000;
      }
      usedTimestamps.add(pubMs);
      const updMs = Math.min(baseMs, Math.max(pubMs, baseMs - index * 1000));
      return buildEntryXml(
        item,
        options,
        new Date(pubMs).toISOString(),
        new Date(updMs).toISOString(),
        numericPostId
      );
    })
    .join('\n');

  return `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns='http://www.w3.org/2005/Atom' xmlns:app='http://www.w3.org/2007/app' xmlns:blogger='http://schemas.google.com/blogger/2008' xmlns:gd='http://schemas.google.com/g/2005' xmlns:media='http://search.yahoo.com/mrss/'>
  <id>tag:blogger.com,1999:blog-1</id>
  <updated>${feedUpdatedIso}</updated>
  <title type='text'>NeliPlay</title>
  <author>
    <name>NeliPlay</name>
    <uri>${LIVE_APP_URL}</uri>
  </author>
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

  const [includeDirectLink, setIncludeDirectLink] = useState<boolean>(true);
  const [batchLimit, setBatchLimit] = useState<number>(50);
  const [embedMode, setEmbedMode] = useState<EmbedMode>('neliplay');
  const [thumbType, setThumbType] = useState<'9:16' | '16:9'>('9:16');

  const [previewItem, setPreviewItem] = useState<MediaItem | null>(null);
  const [previewTab, setPreviewTab] = useState<'visual' | 'html' | 'xml'>('visual');
  const [copiedCode, setCopiedCode] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Embeds and Blogger XML exports are restricted to single movies only (no series or short dramas)
  const singleMovieCatalog = useMemo(() => catalog.filter(isSingleMovie), [catalog]);

  const filterOptions = useMemo(() => {
    const genreSet = new Set<string>();
    const yearSet = new Set<number>();
    for (const item of singleMovieCatalog) {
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
  }, [singleMovieCatalog]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = singleMovieCatalog.filter((item) => {
      const cType = item.contentType || 'movie';
      if (categoryFilter === 'anime' && cType !== 'anime') return false;
      if (categoryFilter === 'movie' && cType === 'anime') return false;
      if (
        genreFilter !== 'All' &&
        !(item.genres || []).some((g) => g.toLowerCase() === genreFilter.toLowerCase())
      ) {
        return false;
      }
      if (yearFilter !== 'All' && String(item.year) !== yearFilter) return false;
      if (minRating > 0 && Number(item.rating || 0) < minRating) return false;
      if (q) {
        const hay = `${item.title} ${item.originalTitle || ''} ${item.contentId || ''} ${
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
      // newest
      return b.year - a.year || Number(b.updatedAt || 0) - Number(a.updatedAt || 0);
    });
  }, [categoryFilter, genreFilter, minRating, query, singleMovieCatalog, sortBy, yearFilter]);

  const selectedItems = useMemo(
    () => singleMovieCatalog.filter((item) => selectedIds.has(item.id)),
    [selectedIds, singleMovieCatalog]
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

  const exportOptions = useMemo(
    () => ({ embedMode, thumbType, includeDirectLink }),
    [embedMode, includeDirectLink, thumbType]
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
      setExportNotice({ kind: 'err', text: 'Select at least 1 movie before exporting.' });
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
      text: `Downloaded ${filename} (${chunk.length} ${chunk.length === 1 ? 'movie post' : 'movie posts'}, validated Atom 1.0 XML with unique numeric IDs & timestamps).`,
    });
  };

  const handleOpenPreview = () => {
    const target = selectedItems[0] || filteredItems[0] || null;
    if (!target) {
      setExportNotice({ kind: 'err', text: 'No matching single movie available to preview.' });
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
    return buildEntryXml(previewItem, exportOptions, nowIso, nowIso, numericId);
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
              Single movies only (series &amp; short dramas excluded). Export valid Blogger Atom 1.0
              XML for <span className="text-zinc-200 font-medium">{LIVE_APP_URL}</span> with hidden
              feed-only cover thumbnails (YouTube-style) so posts open straight to the player.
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
              title="Download ready-to-upload Blogger movie template (iQONE homepage + YouTube desktop watch page)"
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

        {/* Multi-Batch Quick Downloads if selection exceeds batch limit */}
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
              className={exportNotice.kind === 'err' ? 'text-rose-300 hover:text-white' : 'text-emerald-300 hover:text-white'}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Export Options Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 border-t border-white/8 pt-4">
          <label className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-[#0C0C12] px-3 py-2.5 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={includeDirectLink}
              onChange={(e) => setIncludeDirectLink(e.target.checked)}
              className="accent-[#F41E83] rounded"
            />
            <span className="leading-snug">
              Include Direct Link to NeliPlay ({LIVE_APP_URL.replace(/^https?:\/\//, '')})
            </span>
          </label>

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
              className="w-20 rounded border border-white/12 bg-[#161620] px-2 py-1 text-right font-mono-tabular text-xs text-white focus:border-[#F41E83] focus:outline-none"
            />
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
            <span className="text-zinc-400 whitespace-nowrap">Iframe:</span>
            <select
              value={embedMode}
              onChange={(e) => setEmbedMode(e.target.value as EmbedMode)}
              aria-label="Embed source mode"
              className="min-w-0 flex-1 rounded border border-white/12 bg-[#161620] px-2 py-1 text-[11px] text-white focus:border-[#F41E83] focus:outline-none"
            >
              <option value="neliplay">NeliPlay Embed</option>
              <option value="direct_or_neliplay">Direct Embed (fallback NeliPlay)</option>
            </select>
          </div>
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
            <option value="all">All Single Movies</option>
            <option value="movie">Movies</option>
            <option value="anime">Animation Movies</option>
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
              single movies of{' '}
              <strong className="text-zinc-200 font-mono-tabular">{singleMovieCatalog.length}</strong>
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
                            aria-label={`Select ${item.title}`}
                            className="h-4 w-4 accent-[#F41E83] rounded cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-11 w-8 shrink-0 overflow-hidden rounded bg-[#1B1B26] ring-1 ring-white/10">
                              {poster ? (
                                <img
                                  src={poster}
                                  alt={item.title}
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
                                {item.title}
                              </p>
                              <p className="text-[10px] text-zinc-400 font-mono-tabular truncate">
                                {item.watchId || item.id}
                                {item.durationLabel ? ` · ${item.durationLabel}` : ''}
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
                  Blogger Entry Preview: {previewItem.title}
                </h3>
                <p className="text-[11px] text-zinc-400">
                  Embed URL: {buildEmbedUrl(previewItem, embedMode, thumbType)}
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
                    { id: 'xml', label: 'Atom XML <entry>' },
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
                      alt={previewItem.title}
                      referrerPolicy="no-referrer"
                      className={`shrink-0 rounded object-cover ring-1 ring-white/15 ${
                        thumbType === '16:9' ? 'w-20 aspect-video' : 'h-16 aspect-[2/3]'
                      }`}
                    />
                    <p className="text-[11px] text-zinc-400 leading-relaxed">
                      <strong className="text-zinc-200">Hidden feed-only thumbnail ({thumbType}):</strong>{' '}
                      Used automatically by Blogger on your homepage/feed card, but hidden inside
                      the opened post page so readers see the video player first (like YouTube).
                    </p>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-black overflow-hidden">
                    <div className="flex items-center justify-between border-b border-white/10 bg-[#14141C] px-3 py-1.5 text-[11px] text-zinc-400">
                      <span>Iframe Embed Preview</span>
                      <a
                        href={buildEmbedUrl(previewItem, embedMode, thumbType)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#F41E83] hover:text-white font-semibold"
                      >
                        <span>Open</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <iframe
                      src={buildEmbedUrl(previewItem, embedMode, thumbType)}
                      title={previewItem.title}
                      className="w-full h-64 border-0 bg-black"
                      allowFullScreen
                    />
                  </div>

                  <div className="space-y-2 text-zinc-300">
                    {(previewItem.synopsisEn || previewItem.synopsisSw) && (
                      <p className="leading-relaxed">
                        <strong className="text-white">Overview:</strong>{' '}
                        {previewItem.synopsisEn || previewItem.synopsisSw}
                      </p>
                    )}
                    <ul className="space-y-1 text-zinc-400">
                      <li>
                        <strong className="text-zinc-200">Release Year:</strong> {previewItem.year}
                      </li>
                      <li>
                        <strong className="text-zinc-200">Rating:</strong>{' '}
                        {Number(previewItem.rating || 0).toFixed(1)} / 10
                      </li>
                      <li>
                        <strong className="text-zinc-200">Genre:</strong>{' '}
                        {(previewItem.genres || []).join(', ') || '—'}
                      </li>
                      {(previewItem.durationLabel || previewItem.durationMinutes > 0) && (
                        <li>
                          <strong className="text-zinc-200">Duration:</strong>{' '}
                          {previewItem.durationLabel || `${previewItem.durationMinutes} min`}
                        </li>
                      )}
                    </ul>
                    {includeDirectLink && (
                      <p className="pt-1">
                        <a
                          href={`${LIVE_APP_URL}/watch/${encodeURIComponent(
                            previewItem.watchId || previewItem.id
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#F41E83] hover:underline font-semibold"
                        >
                          Watch on NeliPlay ({LIVE_APP_URL})
                        </a>
                      </p>
                    )}
                  </div>
                </div>
              )}

              {previewTab === 'html' && (
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-[#09090D] p-3.5 font-mono-tabular text-[11px] text-zinc-200">
                  {previewHtml}
                </pre>
              )}

              {previewTab === 'xml' && (
                <pre className="whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-[#09090D] p-3.5 font-mono-tabular text-[11px] text-zinc-200">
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
