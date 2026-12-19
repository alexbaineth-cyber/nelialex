export const DEFAULT_CANONICAL_SITE_URL = 'https://neliplay.online';
export const CONTENT_SIGNAL_POLICY = 'ai-train=yes, search=yes, ai-input=yes';

export interface MarkdownMediaRecord {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  kind: 'movie' | 'series';
  contentType?: string;
  title: string;
  originalTitle?: string;
  year: number;
  country: string;
  genres: string[];
  language: string;
  originalLanguage?: string;
  swahiliNarrated?: boolean;
  isDualAudio?: boolean;
  rating: number;
  durationLabel?: string;
  ageRating?: string;
  synopsisEn: string;
  image?: string;
  castIds?: string[];
  actorNames?: string[];
  audioTracks?: {
    id: string;
    label?: string;
    languageName?: string;
    audioLanguage?: string;
    versionLabel?: string;
    isSwahiliNarrated?: boolean;
  }[];
  playbackVersions?: {
    versionLabel?: string;
    audioLanguage?: string;
    isSwahiliNarrated?: boolean;
  }[];
  episodes?: {
    season: number;
    number: number;
    titleEn?: string;
    titleSw?: string;
  }[];
  totalEpisodes?: number;
  updatedAt?: number;
}

export interface MarkdownLiveChannelRecord {
  id: string;
  contentId: string;
  watchId: string;
  shareId: string;
  name: string;
  country?: string;
  categoryEn: string;
  descriptionEn: string;
  currentShowEn?: string;
  nextShowEn?: string;
}

export interface MarkdownCastRecord {
  id?: string;
  name: string;
  role?: string;
  country?: string;
}

export interface MarkdownCatalogData {
  cast?: Record<string, MarkdownCastRecord>;
  media: MarkdownMediaRecord[];
  liveChannels: MarkdownLiveChannelRecord[];
}

export const AI_CRAWLER_AGENTS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-Web',
  'ClaudeBot',
  'anthropic-ai',
  'Google-Extended',
  'Googlebot',
  'PerplexityBot',
  'Applebot-Extended',
  'CCBot',
  'Bytespider',
  'Amazonbot',
  'Meta-ExternalAgent',
  'cohere-ai',
] as const;

export function getCanonicalSiteUrl(): string {
  const configured = process.env.CANONICAL_SITE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return DEFAULT_CANONICAL_SITE_URL;
}

export function buildRobotsTxt(siteOrigin: string): string {
  const cleanOrigin = siteOrigin.replace(/\/+$/, '');
  const lines: string[] = [
    '# NeliPlay Robots Policy (RFC 9309)',
    '# Full public access for search engines, AI crawlers, and agents.',
    '',
    'User-agent: *',
    `Content-Signal: ${CONTENT_SIGNAL_POLICY}`,
    'Allow: /',
    'Allow: /movies',
    'Allow: /series',
    'Allow: /anime',
    'Allow: /short-dramas',
    'Allow: /live',
    'Allow: /cast',
    'Allow: /search',
    'Allow: /watch/',
    'Allow: /live/',
    'Allow: /country/',
    'Allow: /genre/',
    'Allow: /year/',
    'Allow: /swahili-narrated',
    'Allow: /data.txt',
    'Allow: /llms.txt',
    'Disallow: /api/admin/',
    'Disallow: /123/admin',
    '',
  ];

  for (const agent of AI_CRAWLER_AGENTS) {
    lines.push(
      `User-agent: ${agent}`,
      `Content-Signal: ${CONTENT_SIGNAL_POLICY}`,
      'Allow: /',
      'Disallow: /api/admin/',
      'Disallow: /123/admin',
      ''
    );
  }

  lines.push(`Sitemap: ${cleanOrigin}/sitemap.xml`);
  return lines.join('\n') + '\n';
}

/**
 * RFC 9110 Accept header negotiation for Cloudflare-style Markdown for Agents.
 * Returns true ONLY when the client explicitly asks for text/markdown (or text/x-markdown)
 * with q > 0 and quality >= text/html. Standard browsers and `Accept: *//*` receive HTML.
 */
export function prefersMarkdown(acceptHeader: string | undefined | null): boolean {
  if (!acceptHeader || typeof acceptHeader !== 'string') return false;

  const lower = acceptHeader.toLowerCase();
  if (!lower.includes('text/markdown') && !lower.includes('text/x-markdown')) {
    return false;
  }

  let markdownQ = 0;
  let htmlQ = 0;
  let hasExplicitMarkdown = false;

  const parts = acceptHeader.split(',');
  for (const part of parts) {
    const tokens = part.trim().split(';');
    const mime = (tokens[0] || '').trim().toLowerCase();
    if (!mime) continue;

    let q = 1;
    for (let i = 1; i < tokens.length; i += 1) {
      const param = tokens[i].trim().toLowerCase();
      if (param.startsWith('q=')) {
        const parsed = Number.parseFloat(param.slice(2));
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }

    if (mime === 'text/markdown' || mime === 'text/x-markdown') {
      hasExplicitMarkdown = true;
      markdownQ = Math.max(markdownQ, q);
    } else if (mime === 'text/html' || mime === 'application/xhtml+xml') {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  if (!hasExplicitMarkdown || markdownQ <= 0) return false;
  return markdownQ >= htmlQ;
}

export function estimateMarkdownTokens(markdown: string): number {
  return Math.max(1, Math.ceil(markdown.length / 4));
}

function escapeMdInline(value?: string | null): string {
  return String(value || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyMd(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function yamlScalar(value: string): string {
  return JSON.stringify(escapeMdInline(value));
}

function formatAudioSummary(item: MarkdownMediaRecord): string {
  const tracks = item.audioTracks || item.playbackVersions || [];
  const hasSw =
    Boolean(item.swahiliNarrated) || tracks.some((t) => Boolean(t.isSwahiliNarrated));
  const hasMain = tracks.some((t) => !t.isSwahiliNarrated);
  if (hasSw && hasMain) {
    const orig = item.originalLanguage || item.language || 'Original';
    return `Dual Audio (${orig} + Swahili Narrated)`;
  }
  if (hasSw) return 'Swahili Narrated';
  return item.originalLanguage || item.language || 'Original';
}

function formatItemBullet(item: MarkdownMediaRecord, siteOrigin: string): string {
  const typeLabel =
    item.contentType === 'short_drama'
      ? 'Short Drama'
      : item.contentType === 'anime'
      ? 'Anime'
      : item.kind === 'series'
      ? 'Series'
      : 'Movie';
  const genres = (item.genres || []).slice(0, 3).join(', ') || typeLabel;
  const audio = formatAudioSummary(item);
  const syn = escapeMdInline(item.synopsisEn).slice(0, 180);
  const url = `${siteOrigin}/watch/${encodeURIComponent(item.watchId)}`;
  return `- **[${escapeMdInline(item.title)}](${url})** (${item.year}, ${escapeMdInline(item.country)}) — ${typeLabel} · ${genres} · ${audio} · ★ ${Number(item.rating || 7.5).toFixed(1)}${syn ? `\n  ${syn}` : ''}`;
}

function buildFrontmatter(opts: {
  title: string;
  description: string;
  url: string;
  type?: string;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  return [
    '---',
    `title: ${yamlScalar(opts.title)}`,
    `description: ${yamlScalar(opts.description)}`,
    `url: ${yamlScalar(opts.url)}`,
    `site: "NeliPlay"`,
    `type: ${yamlScalar(opts.type || 'website')}`,
    `updated: ${yamlScalar(today)}`,
    '---',
    '',
  ].join('\n');
}

export function buildLlmsTxt(data: MarkdownCatalogData, siteOrigin: string): string {
  const origin = siteOrigin.replace(/\/+$/, '');
  const moviesCount = data.media.filter((m) => (m.contentType || m.kind) === 'movie').length;
  const seriesCount = data.media.filter((m) => (m.contentType || m.kind) === 'series').length;
  const animeCount = data.media.filter((m) => m.contentType === 'anime').length;
  const shortDramaCount = data.media.filter((m) => m.contentType === 'short_drama').length;
  const swahiliCount = data.media.filter((m) => m.swahiliNarrated).length;
  const dualCount = data.media.filter((m) => {
    const tr = m.audioTracks || m.playbackVersions || [];
    return (Boolean(m.swahiliNarrated) || tr.some((t) => t.isSwahiliNarrated)) && tr.some((t) => !t.isSwahiliNarrated);
  }).length;

  const lines = [
    '# NeliPlay',
    '',
    '> NeliPlay is an HD streaming platform featuring global movies, Swahili narrated cinema (including Dual Audio releases), Chinese movies, Korean dramas, anime, short dramas, and Live TV channels.',
    '',
    `Base URL: ${origin}`,
    'Content negotiation: Send `Accept: text/markdown` on any public page URL to receive clean Markdown instead of HTML.',
    `Content-Signal: ${CONTENT_SIGNAL_POLICY}`,
    '',
    '## Discovery & Feeds',
    `- [XML Sitemap](${origin}/sitemap.xml)`,
    `- [Robots Policy](${origin}/robots.txt)`,
    `- [Plain-Text Catalog Feed](${origin}/data.txt)`,
    '',
    '## Public Sections',
    `- [Home](${origin}/): Featured movies, Swahili narrated cinema, series, anime, short dramas, and Live TV`,
    `- [Movies](${origin}/movies): ${moviesCount} movies`,
    `- [Swahili Narrated](${origin}/swahili-narrated): ${swahiliCount} Swahili narrated titles (${dualCount} Dual Audio)`,
    `- [Series](${origin}/series): ${seriesCount} series`,
    `- [Anime](${origin}/anime): ${animeCount} anime titles`,
    `- [Short Dramas](${origin}/short-dramas): ${shortDramaCount} vertical short dramas`,
    `- [Live TV](${origin}/live): ${data.liveChannels.length} live TV channels`,
    `- [Cast Directory](${origin}/cast): Featured actors and creators`,
    `- [Search](${origin}/search): Search by title, genre, country, or actor (append ?q=keyword)`,
    '',
    '## Highlighted Titles',
    ...data.media.slice(0, 20).map((m) => formatItemBullet(m, origin)),
    '',
  ];

  return lines.join('\n');
}

export interface MarkdownRenderHelpers {
  findMediaByTokens: (tokens: string[]) => MarkdownMediaRecord | undefined;
  extractTokens: () => string[];
  matchesGenre: (item: MarkdownMediaRecord, genreSlugOrName: string) => boolean;
}

export function renderMarkdownForRequest(
  rawPath: string,
  query: Record<string, unknown>,
  data: MarkdownCatalogData,
  siteOrigin: string,
  helpers: MarkdownRenderHelpers
): { status: number; markdown: string } | null {
  const origin = siteOrigin.replace(/\/+$/, '');
  const reqPath = (rawPath || '/').replace(/\/+$/, '') || '/';
  const lowerPath = reqPath.toLowerCase();

  // Never serve Markdown on private admin, API, embed, or asset paths
  if (
    lowerPath.startsWith('/api/') ||
    lowerPath === '/123/admin' ||
    lowerPath.startsWith('/123/admin/') ||
    lowerPath === '/admin' ||
    lowerPath.startsWith('/embed/') ||
    lowerPath.startsWith('/.well-known/')
  ) {
    return null;
  }

  const discoveryFooter = [
    '',
    '---',
    '## Machine-Readable Discovery',
    `- [Home](${origin}/)`,
    `- [XML Sitemap](${origin}/sitemap.xml)`,
    `- [LLMs Index](${origin}/llms.txt)`,
    `- [Catalog Text Feed](${origin}/data.txt)`,
    `- [Robots Policy](${origin}/robots.txt)`,
    '',
  ].join('\n');

  // 1. Live TV Channel Detail (/live/:token)
  if (lowerPath.startsWith('/live/')) {
    const token = decodeURIComponent(lowerPath.slice('/live/'.length)).split('/')[0].trim();
    const ch = data.liveChannels.find(
      (c) =>
        c.id.toLowerCase() === token ||
        c.contentId.toLowerCase() === token ||
        c.watchId.toLowerCase() === token ||
        c.shareId.toLowerCase() === token
    );
    if (!ch) {
      const url = `${origin}${reqPath}`;
      return {
        status: 404,
        markdown:
          buildFrontmatter({
            title: 'Live Channel Not Found | NeliPlay',
            description: 'The requested live TV channel was not found on NeliPlay.',
            url,
            type: 'article',
          }) +
          `# Live Channel Not Found\n\nNo live TV channel matched \`${escapeMdInline(token)}\`. Browse all channels at [Live TV](${origin}/live).\n` +
          discoveryFooter,
      };
    }

    const url = `${origin}/live/${encodeURIComponent(ch.watchId)}`;
    const md =
      buildFrontmatter({
        title: `Watch ${ch.name} Live | NeliPlay Live TV`,
        description: `Stream ${ch.name} (${ch.categoryEn}) live in HD on NeliPlay. ${ch.descriptionEn}`,
        url,
        type: 'BroadcastService',
      }) +
      [
        `# ${escapeMdInline(ch.name)} (Live TV)`,
        '',
        `- **Category**: ${escapeMdInline(ch.categoryEn)}`,
        `- **Country**: ${escapeMdInline(ch.country)}`,
        `- **Channel ID**: ${escapeMdInline(ch.contentId)}`,
        `- **Watch URL**: ${url}`,
        ch.currentShowEn ? `- **Current Program**: ${escapeMdInline(ch.currentShowEn)}` : '',
        ch.nextShowEn ? `- **Up Next**: ${escapeMdInline(ch.nextShowEn)}` : '',
        '',
        escapeMdInline(ch.descriptionEn),
        '',
        `Browse more channels: [All Live TV](${origin}/live)`,
      ]
        .filter((line) => line !== undefined)
        .join('\n') +
      discoveryFooter;
    return { status: 200, markdown: md };
  }

  // 2. Live TV Index (/live)
  if (lowerPath === '/live') {
    const url = `${origin}/live`;
    const list = data.liveChannels.map(
      (ch) =>
        `- **[${escapeMdInline(ch.name)}](${origin}/live/${encodeURIComponent(ch.watchId)})** (${escapeMdInline(ch.country)}) — ${escapeMdInline(ch.categoryEn)}\n  ${escapeMdInline(ch.descriptionEn)}`
    );
    const md =
      buildFrontmatter({
        title: 'Live TV Channels | NeliPlay',
        description: `Stream ${data.liveChannels.length} live TV channels online on NeliPlay.`,
        url,
        type: 'CollectionPage',
      }) +
      `# Live TV Channels (${data.liveChannels.length})\n\n` +
      list.join('\n') +
      discoveryFooter;
    return { status: 200, markdown: md };
  }

  // 3. Single Movie / Series / Anime / Short Drama Detail
  const tokens = helpers.extractTokens();
  const isDetailPrefix =
    lowerPath.startsWith('/watch/') ||
    lowerPath.startsWith('/movie/') ||
    lowerPath.startsWith('/title/') ||
    lowerPath.startsWith('/play/') ||
    lowerPath.startsWith('/v/') ||
    lowerPath.startsWith('/detail/') ||
    lowerPath.startsWith('/details/') ||
    lowerPath.startsWith('/share/');

  if (tokens.length > 0) {
    const item = helpers.findMediaByTokens(tokens);
    if (item) {
      const url = `${origin}/watch/${encodeURIComponent(item.watchId)}`;
      const embedUrl = `${origin}/embed/${encodeURIComponent(item.watchId)}`;
      const tracks = item.audioTracks || item.playbackVersions || [];
      const castNames = Array.from(
        new Set([
          ...(item.actorNames || []),
          ...((item.castIds || []).map((cid) => data.cast?.[cid]?.name).filter(Boolean) as string[]),
        ])
      ).slice(0, 12);

      const related = data.media
        .filter((other) => other.id !== item.id && (other.genres[0] === item.genres[0] || other.country === item.country))
        .slice(0, 6);

      const lines = [
        `# ${escapeMdInline(item.title)} (${item.year})`,
        '',
        item.originalTitle && item.originalTitle !== item.title
          ? `**Original Title**: ${escapeMdInline(item.originalTitle)}\n`
          : '',
        `- **Type**: ${item.contentType === 'short_drama' ? 'Short Drama' : item.contentType === 'anime' ? 'Anime' : item.kind === 'series' ? 'TV Series' : 'Movie'}`,
        `- **Year**: ${item.year}`,
        `- **Country**: ${escapeMdInline(item.country)}`,
        `- **Genres**: ${(item.genres || []).join(', ') || 'Drama'}`,
        `- **Audio**: ${formatAudioSummary(item)}`,
        `- **Rating**: ${Number(item.rating || 7.5).toFixed(1)} / 10`,
        item.durationLabel ? `- **Duration / Format**: ${escapeMdInline(item.durationLabel)}` : '',
        item.ageRating ? `- **Age Rating**: ${escapeMdInline(item.ageRating)}` : '',
        `- **Content ID**: ${escapeMdInline(item.contentId)}`,
        `- **Watch URL**: ${url}`,
        `- **Embed Player**: ${embedUrl}`,
        '',
        '## Synopsis',
        '',
        escapeMdInline(item.synopsisEn) || `${escapeMdInline(item.title)} streaming in HD on NeliPlay.`,
      ];

      if (tracks.length > 0) {
        lines.push('', '## Available Audio Versions', '');
        for (const tr of tracks) {
          const trackLabel = String(
            ('versionLabel' in tr && tr.versionLabel) ||
              ('label' in tr && tr.label) ||
              (tr.isSwahiliNarrated ? 'Swahili Narrated' : tr.audioLanguage || 'Original Audio')
          );
          const lang = String(
            tr.audioLanguage || ('languageName' in tr && tr.languageName ? tr.languageName : '') || ''
          );
          lines.push(
            `- ${escapeMdInline(trackLabel)}${
              lang && !trackLabel.toLowerCase().includes(lang.toLowerCase()) ? ` (${escapeMdInline(lang)})` : ''
            }`
          );
        }
      }

      if (castNames.length > 0) {
        lines.push('', '## Cast', '', castNames.map(escapeMdInline).join(', '));
      }

      if (item.episodes && item.episodes.length > 0) {
        lines.push('', `## Episodes (${item.totalEpisodes || item.episodes.length})`, '');
        for (const ep of item.episodes.slice(0, 30)) {
          lines.push(`- S${ep.season}E${ep.number}: ${escapeMdInline(ep.titleEn || `Episode ${ep.number}`)}`);
        }
        if ((item.totalEpisodes || item.episodes.length) > 30) {
          lines.push(`- ...and ${(item.totalEpisodes || item.episodes.length) - 30} more episodes on NeliPlay.`);
        }
      }

      if (related.length > 0) {
        lines.push('', '## Related Titles', '', ...related.map((r) => formatItemBullet(r, origin)));
      }

      const md =
        buildFrontmatter({
          title: `${item.title} | Watch it on NeliPlay`,
          description: `Watch ${item.title} (${item.year}, ${item.country}) in HD on NeliPlay. ${item.synopsisEn}`,
          url,
          type: item.kind === 'series' ? 'TVSeries' : 'Movie',
        }) +
        lines.filter((l) => l !== undefined).join('\n') +
        discoveryFooter;
      return { status: 200, markdown: md };
    }

    if (isDetailPrefix) {
      const url = `${origin}${reqPath}`;
      return {
        status: 404,
        markdown:
          buildFrontmatter({
            title: 'Title Not Found | NeliPlay',
            description: 'The requested title was not found on NeliPlay.',
            url,
            type: 'article',
          }) +
          `# Title Not Found\n\nNo title matched this URL on NeliPlay. Explore the full catalog at [NeliPlay](${origin}/) or [Sitemap](${origin}/sitemap.xml).\n` +
          discoveryFooter,
      };
    }
  }

  // 4. Category Pages
  const categoryMap: Record<string, { title: string; desc: string; filter: (m: MarkdownMediaRecord) => boolean }> = {
    '/movies': {
      title: 'Movies | NeliPlay',
      desc: 'Browse HD movies on NeliPlay including Hollywood, Chinese, Korean, African, and Swahili narrated films.',
      filter: (m) => (m.contentType || m.kind) === 'movie',
    },
    '/series': {
      title: 'Series & Dramas | NeliPlay',
      desc: 'Watch full-season TV series and dramas online in HD on NeliPlay.',
      filter: (m) => (m.contentType || m.kind) === 'series',
    },
    '/anime': {
      title: 'Anime | NeliPlay',
      desc: 'Stream anime movies and series online in HD on NeliPlay.',
      filter: (m) => m.contentType === 'anime',
    },
    '/short-dramas': {
      title: 'Short Dramas | NeliPlay',
      desc: 'Binge vertical short dramas with English auto-translated titles and synopses on NeliPlay.',
      filter: (m) => m.contentType === 'short_drama',
    },
    '/swahili-narrated': {
      title: 'Swahili Narrated & Dual Audio Movies | NeliPlay',
      desc: 'Watch Swahili narrated movies and Dual Audio releases combining Swahili narration with original language tracks.',
      filter: (m) => Boolean(m.swahiliNarrated),
    },
  };

  if (categoryMap[lowerPath]) {
    const cfg = categoryMap[lowerPath];
    const items = data.media.filter(cfg.filter);
    const url = `${origin}${lowerPath}`;
    const shown = items.slice(0, 60);
    const md =
      buildFrontmatter({
        title: cfg.title,
        description: cfg.desc,
        url,
        type: 'CollectionPage',
      }) +
      [
        `# ${cfg.title.replace(/\s*\|\s*NeliPlay$/, '')}`,
        '',
        cfg.desc,
        '',
        `Showing **${shown.length}** of **${items.length}** public titles.`,
        '',
        ...shown.map((m) => formatItemBullet(m, origin)),
      ].join('\n') +
      discoveryFooter;
    return { status: 200, markdown: md };
  }

  // 5. Country / Genre / Year Routes
  if (lowerPath.startsWith('/country/')) {
    const slug = slugifyMd(decodeURIComponent(lowerPath.slice('/country/'.length)));
    const items = data.media.filter((m) => slugifyMd(m.country) === slug);
    const label = items[0]?.country || slug;
    const url = `${origin}/country/${encodeURIComponent(slug)}`;
    return {
      status: items.length > 0 ? 200 : 404,
      markdown:
        buildFrontmatter({
          title: `${label} Movies & Series | NeliPlay`,
          description: `Stream ${label} movies and series online in HD on NeliPlay.`,
          url,
          type: 'CollectionPage',
        }) +
        `# ${escapeMdInline(label)} Movies & Series (${items.length})\n\n` +
        (items.length
          ? items.slice(0, 60).map((m) => formatItemBullet(m, origin)).join('\n')
          : `No public titles found for country \`${escapeMdInline(slug)}\`.`) +
        discoveryFooter,
    };
  }

  if (lowerPath.startsWith('/genre/')) {
    const slug = slugifyMd(decodeURIComponent(lowerPath.slice('/genre/'.length)));
    const items = data.media.filter((m) => helpers.matchesGenre(m, slug));
    const url = `${origin}/genre/${encodeURIComponent(slug)}`;
    return {
      status: items.length > 0 ? 200 : 404,
      markdown:
        buildFrontmatter({
          title: `${slug} Movies & Series | NeliPlay`,
          description: `Stream ${slug} movies and series in HD on NeliPlay.`,
          url,
          type: 'CollectionPage',
        }) +
        `# Genre: ${escapeMdInline(slug)} (${items.length})\n\n` +
        (items.length
          ? items.slice(0, 60).map((m) => formatItemBullet(m, origin)).join('\n')
          : `No public titles found for genre \`${escapeMdInline(slug)}\`.`) +
        discoveryFooter,
    };
  }

  if (lowerPath.startsWith('/year/')) {
    const yearStr = decodeURIComponent(lowerPath.slice('/year/'.length)).trim();
    const items = data.media.filter((m) => String(m.year) === yearStr);
    const url = `${origin}/year/${encodeURIComponent(yearStr)}`;
    return {
      status: items.length > 0 ? 200 : 404,
      markdown:
        buildFrontmatter({
          title: `${yearStr} Releases | NeliPlay`,
          description: `Browse ${yearStr} movies and series on NeliPlay.`,
          url,
          type: 'CollectionPage',
        }) +
        `# ${escapeMdInline(yearStr)} Releases (${items.length})\n\n` +
        (items.length
          ? items.slice(0, 60).map((m) => formatItemBullet(m, origin)).join('\n')
          : `No public titles found for year \`${escapeMdInline(yearStr)}\`.`) +
        discoveryFooter,
    };
  }

  // 6. Cast Directory (/cast)
  if (lowerPath === '/cast') {
    const people = Object.values(data.cast || {}).slice(0, 80);
    const url = `${origin}/cast`;
    return {
      status: 200,
      markdown:
        buildFrontmatter({
          title: 'Cast Directory | NeliPlay',
          description: 'Explore actors, directors, and creators featured on NeliPlay.',
          url,
          type: 'CollectionPage',
        }) +
        `# Cast Directory (${Object.keys(data.cast || {}).length})\n\n` +
        people
          .map(
            (p) =>
              `- **${escapeMdInline(p.name)}**${p.country ? ` (${escapeMdInline(p.country)})` : ''}${p.role ? ` — ${escapeMdInline(p.role)}` : ''}`
          )
          .join('\n') +
        discoveryFooter,
    };
  }

  // 7. Search (/search)
  if (lowerPath === '/search') {
    const rawQ = typeof query.q === 'string' ? query.q.trim() : '';
    const qLower = rawQ.toLowerCase();
    const matches = rawQ
      ? data.media.filter(
          (m) =>
            m.title.toLowerCase().includes(qLower) ||
            (m.originalTitle || '').toLowerCase().includes(qLower) ||
            m.synopsisEn.toLowerCase().includes(qLower) ||
            m.country.toLowerCase().includes(qLower) ||
            m.genres.some((g) => g.toLowerCase().includes(qLower))
        )
      : data.media.slice(0, 20);
    const url = rawQ ? `${origin}/search?q=${encodeURIComponent(rawQ)}` : `${origin}/search`;
    return {
      status: 200,
      markdown:
        buildFrontmatter({
          title: rawQ ? `Search: ${rawQ} | NeliPlay` : 'Search Catalog | NeliPlay',
          description: 'Search movies, series, anime, short dramas, Swahili narrated titles, and Live TV on NeliPlay.',
          url,
          type: 'SearchResultsPage',
        }) +
        (rawQ
          ? `# Search Results for "${escapeMdInline(rawQ)}" (${matches.length})\n\n`
          : `# Search NeliPlay\n\nAppend \`?q=keyword\` to search across ${data.media.length} titles.\n\n## Trending\n\n`) +
        (matches.length
          ? matches.slice(0, 40).map((m) => formatItemBullet(m, origin)).join('\n')
          : 'No matching titles found.') +
        discoveryFooter,
    };
  }

  // 8. Homepage (/)
  if (lowerPath === '/' || lowerPath === '') {
    const url = `${origin}/`;
    const movies = data.media.filter((m) => (m.contentType || m.kind) === 'movie');
    const swahili = data.media.filter((m) => m.swahiliNarrated);
    const series = data.media.filter((m) => (m.contentType || m.kind) === 'series');
    const anime = data.media.filter((m) => m.contentType === 'anime');
    const shortDramas = data.media.filter((m) => m.contentType === 'short_drama');

    const countries = Array.from(new Set(data.media.map((m) => m.country).filter(Boolean))).slice(0, 20);
    const genres = Array.from(new Set(data.media.flatMap((m) => m.genres).filter(Boolean))).slice(0, 20);

    const md =
      buildFrontmatter({
        title: 'NeliPlay — Watch Movies, Series, Swahili Narrated & Live TV Online',
        description:
          'Watch Chinese movies, Korean dramas, Hollywood films, Swahili narrated movies, Dual Audio releases, anime, short dramas, and Live TV channels online in HD on NeliPlay.',
        url,
        type: 'WebSite',
      }) +
      [
        '# NeliPlay',
        '',
        'Watch Chinese movies, Korean dramas, Hollywood films, Swahili narrated movies, Dual Audio releases, anime, vertical short dramas, and Live TV channels online in HD.',
        '',
        '## Browse Catalog',
        '',
        `- **[Movies](${origin}/movies)** (${movies.length} titles)`,
        `- **[Swahili Narrated & Dual Audio](${origin}/swahili-narrated)** (${swahili.length} titles)`,
        `- **[Series & Dramas](${origin}/series)** (${series.length} titles)`,
        `- **[Anime](${origin}/anime)** (${anime.length} titles)`,
        `- **[Short Dramas](${origin}/short-dramas)** (${shortDramas.length} titles)`,
        `- **[Live TV](${origin}/live)** (${data.liveChannels.length} channels)`,
        `- **[Cast Directory](${origin}/cast)**`,
        `- **[Search](${origin}/search)**`,
        '',
        '## Featured Swahili Narrated & Dual Audio Movies',
        '',
        ...swahili.slice(0, 12).map((m) => formatItemBullet(m, origin)),
        '',
        '## Featured Movies & Series',
        '',
        ...data.media.filter((m) => !m.swahiliNarrated).slice(0, 12).map((m) => formatItemBullet(m, origin)),
        '',
        '## Live TV Channels',
        '',
        ...data.liveChannels.slice(0, 15).map(
          (ch) =>
            `- **[${escapeMdInline(ch.name)}](${origin}/live/${encodeURIComponent(ch.watchId)})** — ${escapeMdInline(ch.categoryEn)}`
        ),
        '',
        '## Browse by Country',
        '',
        countries.map((c) => `[${escapeMdInline(c)}](${origin}/country/${slugifyMd(c)})`).join(' · '),
        '',
        '## Browse by Genre',
        '',
        genres.map((g) => `[${escapeMdInline(g)}](${origin}/genre/${slugifyMd(g)})`).join(' · '),
      ].join('\n') +
      discoveryFooter;
    return { status: 200, markdown: md };
  }

  // Fallback for any other unknown route requested as Markdown
  return {
    status: 404,
    markdown:
      buildFrontmatter({
        title: 'Page Not Found | NeliPlay',
        description: 'The requested page was not found on NeliPlay.',
        url: `${origin}${reqPath}`,
        type: 'article',
      }) +
      `# Page Not Found\n\nNo content exists at \`${escapeMdInline(reqPath)}\`. Start from [NeliPlay Home](${origin}/) or browse the [XML Sitemap](${origin}/sitemap.xml).\n` +
      discoveryFooter,
  };
}
