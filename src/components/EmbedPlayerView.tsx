import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import QRCode from 'qrcode';
import {
  Captions,
  Check,
  Download,
  ExternalLink,
  Languages,
  ListVideo,
  Loader2,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  SkipForward,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AudioTrackOption,
  Episode,
  LiveChannel,
  MediaItem,
  SubtitlePref,
} from '../types/media';
import { CAST_DIRECTORY, STREAM_DOMAINS, hydrateMediaList, resolveAudioOptionsForItem } from '../data/catalog';
import { useViewerRegion } from '../lib/regionContext';
import { isAppOnlyItem } from '../lib/appOnly';
import { trackEmbedPlay, trackEmbedPlaybackError, trackEmbedView } from '../lib/analytics';
import { NELIPLAY_LOGO_ICON, NeliBrandWordmark, NeliLogoMark } from './BrandMark';

const GITHUB_LATEST_APK_URL = 'https://github.com/baynith1/Nelitv/releases/latest';

interface EmbedApiResponse {
  type: string;
  provider: string;
  item?: Parameters<typeof hydrateMediaList>[0][0];
  channel?: LiveChannel;
  watchUrl: string;
  embedUrl: string;
  metadata: {
    contentId: string;
    watchId: string;
    shareId: string;
    tmdbId?: number | null;
    title: string;
    originalTitle?: string | null;
    year?: number;
    country?: string;
    genres?: string[];
    language?: string;
    originalLanguage?: string | null;
    swahiliNarrated?: boolean;
    rating?: number;
    votes?: string;
    ageRating?: string;
    durationLabel?: string;
    synopsisEn?: string;
    synopsisSw?: string;
    actorNames?: string[];
    poster?: string | null;
    backdrop?: string | null;
    videoAspectRatio?: string;
    totalEpisodes?: number;
    category?: string;
    description?: string;
    currentShow?: string;
    nextShow?: string;
    source: string;
  };
}

interface ResolvedStream {
  kind: 'hls' | 'video' | 'iframe';
  url: string;
  rawUrl?: string;
  preferProxy?: boolean;
}

interface TimedCaptionCue {
  startSec: number;
  endSec: number;
  text: string;
}

function toProxiedStreamUrl(rawUrl: string): string {
  return `/api/stream-proxy?url=${encodeURIComponent(rawUrl)}`;
}

function resolveEmbedStreamSource(
  rawUrl?: string,
  bunnyLibraryId?: string,
  bunnyVideoId?: string
): ResolvedStream | null {
  const cleanUrl = (rawUrl || '').trim();
  if (!cleanUrl && bunnyLibraryId && bunnyVideoId) {
    return {
      kind: 'iframe',
      url: `https://iframe.mediadelivery.net/embed/${encodeURIComponent(bunnyLibraryId)}/${encodeURIComponent(bunnyVideoId)}?autoplay=true&preload=true`,
    };
  }
  if (!cleanUrl) return null;

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();

    if (host.includes('mediadelivery.net')) {
      const embedPath = parsed.pathname.replace(/^\/play\//, '/embed/');
      return {
        kind: 'iframe',
        url: `https://iframe.mediadelivery.net${embedPath}?autoplay=true&preload=true`,
      };
    }

    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return { kind: 'iframe', url: `https://www.youtube.com/embed/${v}?autoplay=1&rel=0` };
      if (pathLower.startsWith('/embed/') || pathLower.startsWith('/shorts/')) {
        const vidId = pathLower.startsWith('/shorts/') ? parsed.pathname.split('/')[2] : null;
        return {
          kind: 'iframe',
          url: vidId ? `https://www.youtube.com/embed/${vidId}?autoplay=1&rel=0` : cleanUrl,
        };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1);
      if (id) return { kind: 'iframe', url: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0` };
    }

    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      if (id && /^\d+$/.test(id)) {
        return { kind: 'iframe', url: `https://player.vimeo.com/video/${id}?autoplay=1` };
      }
    }

    if (pathLower.includes('/embed/') || pathLower.endsWith('.html') || host.includes('player.')) {
      return { kind: 'iframe', url: cleanUrl };
    }

    const isBunnyCdn = host.endsWith('.b-cdn.net');
    const needsProxy = parsed.protocol === 'http:' || host.endsWith('.archive.org');
    const isHlsManifest =
      pathLower.includes('.m3u8') || parsed.searchParams.get('format') === 'm3u8';

    if (isHlsManifest) {
      const preferProxy = needsProxy || isBunnyCdn;
      return {
        kind: 'hls',
        url: preferProxy ? toProxiedStreamUrl(cleanUrl) : cleanUrl,
        rawUrl: cleanUrl,
        preferProxy,
      };
    }

    return {
      kind: 'video',
      url: needsProxy ? toProxiedStreamUrl(cleanUrl) : cleanUrl,
      rawUrl: cleanUrl,
      preferProxy: needsProxy,
    };
  } catch {
    return null;
  }
}

function formatTimecode(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export const EmbedPlayerView: React.FC = () => {
  const routeInfo = useMemo(() => {
    const pathname = window.location.pathname.replace(/\/+$/, '');
    const params = new URLSearchParams(window.location.search);
    const liveMatch = pathname.match(/^\/embed\/live\/([^/]+)$/i);
    const mediaMatch = pathname.match(/^\/embed\/([^/]+)$/i);
    const apParam = params.get('autoplay');
    return {
      isLive: Boolean(liveMatch) || params.get('type') === 'live',
      token: liveMatch?.[1] || mediaMatch?.[1] || params.get('watch') || params.get('id') || '',
      epParam: params.get('ep') || undefined,
      autoplayExplicit: apParam === '0' || apParam === 'false' ? false : apParam === '1' || apParam === 'true' ? true : undefined,
      autoplay: apParam === '0' || apParam === 'false' ? false : true,
    };
  }, []);

  const [remoteConfig, setRemoteConfig] = useState<{
    autoplay: boolean;
    shortsAutoAdvance: boolean;
    showIntro: boolean;
    showTitleBar: boolean;
    showControls: boolean;
    showEpisodesButton: boolean;
    showAudioMenu: boolean;
    showSubtitles: boolean;
    forceAppOnly: boolean;
    accentColor: string;
    watermarkLabel: string;
    customNoticeText: string;
  }>({
    autoplay: true,
    shortsAutoAdvance: true,
    showIntro: true,
    showTitleBar: true,
    showControls: true,
    showEpisodesButton: true,
    showAudioMenu: true,
    showSubtitles: true,
    forceAppOnly: false,
    accentColor: '#F41E83',
    watermarkLabel: '',
    customNoticeText: '',
  });
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  const effectiveAutoplay =
    routeInfo.autoplayExplicit !== undefined ? routeInfo.autoplayExplicit : remoteConfig.autoplay;
  const accentHex = /^#[0-9a-fA-F]{6}$/.test(remoteConfig.accentColor)
    ? remoteConfig.accentColor
    : '#F41E83';

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [payload, setPayload] = useState<EmbedApiResponse | null>(null);
  const [hydratedItem, setHydratedItem] = useState<MediaItem | null>(null);

  const [selectedTrack, setSelectedTrack] = useState<AudioTrackOption | undefined>(undefined);
  const [activeEpisodeId, setActiveEpisodeId] = useState<string | undefined>(routeInfo.epParam);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [isPlaying, setIsPlaying] = useState(routeInfo.autoplay);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [streamError, setStreamError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [embedDrawerSeason, setEmbedDrawerSeason] = useState<number>(0);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [ccMenuOpen, setCcMenuOpen] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState<SubtitlePref>('off');
  const [serverCaptions, setServerCaptions] = useState<TimedCaptionCue[]>([]);
  const idleTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(routeInfo.autoplay);
  const resumeTargetRef = useRef<{ key: string; time: number } | null>(null);
  const playTrackedKeyRef = useRef<string>('');
  const viewTrackedKeyRef = useRef<string>('');
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });
  const [introWordVisible, setIntroWordVisible] = useState(false);
  const [introFading, setIntroFading] = useState(false);
  const [introDone, setIntroDone] = useState(false);

  // Fetch live remote embed settings controlled from Admin Panel (auto-syncs all existing Blogger embeds)
  useEffect(() => {
    let cancelled = false;
    const syncRemoteConfig = () => {
      fetch('/api/embed-config', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data && typeof data === 'object') {
            setRemoteConfig((prev) => ({ ...prev, ...data }));
            if (data.showIntro === false) {
              setIntroDone(true);
            }
          }
        })
        .catch(() => {});
    };
    syncRemoteConfig();
    const timer = window.setInterval(syncRemoteConfig, 60_000);
    window.addEventListener('focus', syncRemoteConfig);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', syncRemoteConfig);
    };
  }, []);

  // Brief Netflix-style NeliPlay Intro sequence (can be toggled live from Admin Panel)
  useEffect(() => {
    if (!remoteConfig.showIntro) {
      setIntroDone(true);
      return;
    }
    const tReveal = window.setTimeout(() => setIntroWordVisible(true), 480);
    const tFade = window.setTimeout(() => setIntroFading(true), 1850);
    const tDone = window.setTimeout(() => setIntroDone(true), 2250);
    return () => {
      window.clearTimeout(tReveal);
      window.clearTimeout(tFade);
      window.clearTimeout(tDone);
    };
  }, [remoteConfig.showIntro]);

  // Size document/body/root cleanly to 100% of any host iframe (avoids mobile WebKit/Chrome position:fixed collapse)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const rootEl = document.getElementById('root');
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlHeight = html.style.height;
    const prevHtmlWidth = html.style.width;
    const prevHtmlMargin = html.style.margin;
    const prevHtmlPadding = html.style.padding;
    const prevHtmlBg = html.style.background;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyMargin = body.style.margin;
    const prevBodyPadding = body.style.padding;
    const prevBodyBg = body.style.background;
    const prevBodyHeight = body.style.height;
    const prevBodyWidth = body.style.width;
    const prevBodyPosition = body.style.position;
    const prevRootHeight = rootEl?.style.height || '';
    const prevRootWidth = rootEl?.style.width || '';
    const prevRootMargin = rootEl?.style.margin || '';
    const prevRootPadding = rootEl?.style.padding || '';
    const prevRootPosition = rootEl?.style.position || '';

    html.style.overflow = 'hidden';
    html.style.height = '100%';
    html.style.width = '100%';
    html.style.margin = '0';
    html.style.padding = '0';
    html.style.background = '#000';
    body.style.overflow = 'hidden';
    body.style.margin = '0';
    body.style.padding = '0';
    body.style.background = '#000';
    body.style.height = '100%';
    body.style.width = '100%';
    body.style.position = 'relative';
    if (rootEl) {
      rootEl.style.height = '100%';
      rootEl.style.width = '100%';
      rootEl.style.margin = '0';
      rootEl.style.padding = '0';
      rootEl.style.position = 'relative';
    }
    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.height = prevHtmlHeight;
      html.style.width = prevHtmlWidth;
      html.style.margin = prevHtmlMargin;
      html.style.padding = prevHtmlPadding;
      html.style.background = prevHtmlBg;
      body.style.overflow = prevBodyOverflow;
      body.style.margin = prevBodyMargin;
      body.style.padding = prevBodyPadding;
      body.style.background = prevBodyBg;
      body.style.height = prevBodyHeight;
      body.style.width = prevBodyWidth;
      body.style.position = prevBodyPosition;
      if (rootEl) {
        rootEl.style.height = prevRootHeight;
        rootEl.style.width = prevRootWidth;
        rootEl.style.margin = prevRootMargin;
        rootEl.style.padding = prevRootPadding;
        rootEl.style.position = prevRootPosition;
      }
    };
  }, []);

  // Live container resize tracking so HUD adapts cleanly inside small/narrow/tall iframes
  useEffect(() => {
    const update = () => {
      const el = containerRef.current;
      const w = el?.clientWidth || window.innerWidth || 1280;
      const h = el?.clientHeight || window.innerHeight || 720;
      setFrameSize({ w, h });
    };
    update();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      observer = new ResizeObserver(update);
      observer.observe(containerRef.current);
    }
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  // Notify host website of player readiness, aspect ratio, and state changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window || !payload) return;
    const aspectRatio = payload.metadata.videoAspectRatio === '9:16' ? '9:16' : '16:9';
    try {
      window.parent.postMessage(
        {
          type: 'neliplay:ready',
          watchId: payload.metadata.watchId,
          contentId: payload.metadata.contentId,
          title: payload.metadata.title,
          aspectRatio,
          recommendedPaddingTop: aspectRatio === '9:16' ? '177.78%' : '56.25%',
        },
        '*'
      );
    } catch {
      // Ignore cross-origin restrictions
    }
  }, [payload]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window || !payload) return;
    try {
      window.parent.postMessage(
        {
          type: 'neliplay:state',
          watchId: payload.metadata.watchId,
          playing: isPlaying,
          currentTime: Math.floor(currentTime),
          duration: Math.floor(durationSec),
        },
        '*'
      );
    } catch {
      // Ignore cross-origin restrictions
    }
  }, [currentTime, durationSec, isPlaying, payload]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    let cancelled = false;
    if (!routeInfo.token) {
      setErrorMsg('Missing NeliPlay embed ID.');
      setLoading(false);
      return;
    }

    const endpoint = `/api/embed/${encodeURIComponent(routeInfo.token)}${
      routeInfo.isLive ? '?type=live' : ''
    }`;

    fetch(endpoint)
      .then(async (res) => {
        if (!res.ok) throw new Error('Embedded title not found on NeliPlay.');
        return (await res.json()) as EmbedApiResponse;
      })
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        if (data.item) {
          const [hydrated] = hydrateMediaList([data.item], CAST_DIRECTORY, STREAM_DOMAINS);
          setHydratedItem(hydrated || null);
          if (hydrated) {
            const tracks = resolveAudioOptionsForItem(hydrated, []);
            setSelectedTrack(tracks[0]);
            const eps = tracks[0]?.episodes?.length ? tracks[0].episodes : hydrated.episodes;
            if (!routeInfo.epParam && eps?.length) {
              setActiveEpisodeId(eps[0].id);
            }
          }
        }
        // Notify parent embed host with full NeliPlay metadata
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(
              {
                source: 'neliplay-embed',
                event: 'metadata',
                payload: data.metadata,
                watchUrl: data.watchUrl,
                embedUrl: data.embedUrl,
              },
              '*'
            );
          }
        } catch {
          // Ignore cross-origin postMessage restriction
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load embedded player.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeInfo.epParam, routeInfo.isLive, routeInfo.token]);

  const { isSuperVip } = useViewerRegion();
  const [hasUserInitiatedPlay, setHasUserInitiatedPlay] = useState<boolean>(routeInfo.autoplay);
  const [apkDownloadUrl, setApkDownloadUrl] = useState<string>(GITHUB_LATEST_APK_URL);
  const [apkVersionLabel, setApkVersionLabel] = useState<string | null>(null);
  const [apkQrDataUrl, setApkQrDataUrl] = useState<string>('');

  const isMobileDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
    const touchOnly =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) &&
      Boolean(window.matchMedia?.('(hover: none)').matches);
    return mobileUa || touchOnly;
  }, []);

  const isAppOnlyEmbed = useMemo(() => {
    if (isSuperVip || !payload || payload.channel) return false;
    if (remoteConfig.forceAppOnly) return true;
    const rawItem = payload.item as { id?: string; appOnly?: boolean } | undefined;
    return (
      isAppOnlyItem(hydratedItem) ||
      isAppOnlyItem({
        id: rawItem?.id,
        title: payload.metadata.title,
        originalTitle: payload.metadata.originalTitle,
        tmdbId: payload.metadata.tmdbId,
        appOnly: Boolean(rawItem?.appOnly),
      })
    );
  }, [hydratedItem, isSuperVip, payload, remoteConfig.forceAppOnly]);

  useEffect(() => {
    if (!isAppOnlyEmbed) return;
    let cancelled = false;
    fetch('/api/app/latest-release')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { apkDownloadUrl?: string; tagName?: string | null; apkSizeBytes?: number | null } | null) => {
        if (cancelled || !data) return;
        if (data.apkDownloadUrl) {
          setApkDownloadUrl(data.apkDownloadUrl);
        }
        const parts: string[] = [];
        if (data.tagName) parts.push(data.tagName);
        if (data.apkSizeBytes && data.apkSizeBytes > 0) {
          parts.push(`${(data.apkSizeBytes / (1024 * 1024)).toFixed(1)} MB`);
        }
        if (parts.length > 0) setApkVersionLabel(parts.join(' · '));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAppOnlyEmbed]);

  useEffect(() => {
    if (!isAppOnlyEmbed || isMobileDevice) return;
    let cancelled = false;
    QRCode.toDataURL(apkDownloadUrl || GITHUB_LATEST_APK_URL, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setApkQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setApkQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [apkDownloadUrl, isAppOnlyEmbed, isMobileDevice]);

  useEffect(() => {
    setHasUserInitiatedPlay(effectiveAutoplay);
  }, [activeEpisodeId, effectiveAutoplay, routeInfo.token]);

  const handleStartFromThumbnail = useCallback(() => {
    setHasUserInitiatedPlay(true);
    const video = videoRef.current;
    if (video && video.paused) {
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  }, []);

  const audioOptions = useMemo(() => {
    if (!hydratedItem) return [];
    return resolveAudioOptionsForItem(hydratedItem, []);
  }, [hydratedItem]);

  const episodes: Episode[] = useMemo(() => {
    if (!hydratedItem) return [];
    return selectedTrack?.episodes?.length
      ? selectedTrack.episodes
      : hydratedItem.episodes || [];
  }, [hydratedItem, selectedTrack]);

  const activeEpisode = useMemo(() => {
    if (!episodes.length) return undefined;
    return episodes.find((ep) => ep.id === activeEpisodeId) || episodes[0];
  }, [activeEpisodeId, episodes]);

  // Push complete episodes list to host Blogger/web page so sidebars stay 100% in sync
  useEffect(() => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window || !payload || !episodes.length) return;
    try {
      const origin = window.location.origin;
      const watchId = payload.metadata.watchId;
      window.parent.postMessage(
        {
          type: 'neliplay:episodes',
          watchId,
          episodes: episodes.map((ep, idx) => ({
            id: ep.id || `s${ep.season || 1}e${ep.number || idx + 1}`,
            season: Number(ep.season || 1),
            num: Number(ep.number || idx + 1),
            title: (ep.titleEn || ep.titleSw || `Episode ${ep.number || idx + 1}`).trim(),
            duration: ep.durationMinutes > 0 ? `${ep.durationMinutes} min` : undefined,
            embedUrl: `${origin}/embed/${encodeURIComponent(watchId)}?autoplay=1&ep=${encodeURIComponent(ep.id)}`,
            poster: ep.posterImage || payload.metadata.backdrop || payload.metadata.poster || undefined,
          })),
        },
        '*'
      );
    } catch {
      // Ignore cross-origin restrictions
    }
  }, [episodes, payload]);

  // Sync currently playing episode back to host page header chip & sidebar highlight
  useEffect(() => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window || !payload || !activeEpisode) return;
    try {
      window.parent.postMessage(
        {
          type: 'neliplay:episode',
          watchId: payload.metadata.watchId,
          episodeId: activeEpisode.id,
          season: Number(activeEpisode.season || 1),
          num: Number(activeEpisode.number || 1),
          title: (activeEpisode.titleEn || activeEpisode.titleSw || `Episode ${activeEpisode.number || 1}`).trim(),
        },
        '*'
      );
    } catch {
      // Ignore cross-origin restrictions
    }
  }, [activeEpisode, payload]);

  // Allow host Blogger sidebar / Prev / Next buttons to switch episodes smoothly without reloading iframe
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onParentMsg = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'neliplay:select-episode' && episodes.length > 0) {
        const targetId = typeof data.episodeId === 'string' ? data.episodeId : '';
        const targetIdx = typeof data.index === 'number' ? data.index : -1;
        const found =
          (targetId && episodes.find((e) => e.id === targetId)) ||
          (targetIdx >= 0 && targetIdx < episodes.length ? episodes[targetIdx] : undefined);
        if (found) {
          resumeTargetRef.current = null;
          setCurrentTime(0);
          setHasUserInitiatedPlay(true);
          setIsPlaying(true);
          isPlayingRef.current = true;
          setActiveEpisodeId(found.id);
          setEpisodesOpen(false);
        }
      }
    };
    window.addEventListener('message', onParentMsg);
    return () => window.removeEventListener('message', onParentMsg);
  }, [episodes]);

  const resolvedStream = useMemo(() => {
    if (payload?.channel) {
      return resolveEmbedStreamSource(payload.channel.streamUrl);
    }
    if (!hydratedItem) return null;
    const raw =
      activeEpisode?.streamUrl || selectedTrack?.streamUrl || hydratedItem.streamUrl;
    return resolveEmbedStreamSource(
      raw,
      selectedTrack?.bunnyLibraryId || hydratedItem.bunnyLibraryId,
      selectedTrack?.bunnyVideoId || hydratedItem.bunnyVideoId
    );
  }, [activeEpisode?.streamUrl, hydratedItem, payload?.channel, selectedTrack]);

  const activePlaybackUrl = useMemo(() => {
    if (!resolvedStream) return '';
    if (resolvedStream.kind === 'iframe') return resolvedStream.url;
    if (useProxyFallback && resolvedStream.rawUrl) {
      return toProxiedStreamUrl(resolvedStream.rawUrl);
    }
    return resolvedStream.url;
  }, [resolvedStream, useProxyFallback]);

  const streamIdentityKey = `${payload?.channel?.id || hydratedItem?.id || routeInfo.token}:${activeEpisode?.id || 'main'}`;

  useEffect(() => {
    setUseProxyFallback(false);
    setStreamError(false);
    setIsBuffering(true);
  }, [activeEpisode?.id, selectedTrack?.id, payload?.embedUrl]);

  // Track Embed View (Unique User + Page View in GA4 & NeliPlay Telemetry)
  useEffect(() => {
    if (!payload) return;
    const mediaId = hydratedItem?.id || payload.channel?.id || payload.metadata.contentId;
    if (!mediaId || viewTrackedKeyRef.current === mediaId) return;
    viewTrackedKeyRef.current = mediaId;

    const title = payload.metadata.title || 'NeliPlay';
    if (typeof document !== 'undefined') {
      document.title = `${title} — NeliPlay Embed`;
    }

    const currentPath =
      typeof window !== 'undefined'
        ? window.location.pathname + window.location.search
        : `/embed/${routeInfo.token}`;

    trackEmbedView({
      path: currentPath,
      title,
      mediaId,
      contentType: hydratedItem?.contentType || hydratedItem?.kind || payload.type || 'movie',
      category: payload.metadata.genres?.[0] || payload.metadata.category,
      year: payload.metadata.year,
      language: payload.metadata.language,
      isLive: Boolean(payload.channel),
    });
  }, [hydratedItem, payload, routeInfo.token]);

  const reportEmbedPlayOnce = useCallback(() => {
    if (!payload) return;
    const mediaId = hydratedItem?.id || payload.channel?.id || payload.metadata.contentId;
    if (!mediaId) return;
    const key = `${mediaId}:${activeEpisode?.id || 'main'}`;
    if (playTrackedKeyRef.current === key) return;
    playTrackedKeyRef.current = key;

    trackEmbedPlay({
      mediaId,
      title: payload.metadata.title || 'NeliPlay',
      contentType: hydratedItem?.contentType || hydratedItem?.kind || payload.type || 'movie',
      category: payload.metadata.genres?.[0] || payload.metadata.category,
      episodeTitle: activeEpisode ? `E${activeEpisode.number} · ${activeEpisode.titleEn}` : undefined,
      languageLabel: selectedTrack?.languageName || payload.metadata.language,
      year: payload.metadata.year,
      isLive: Boolean(payload.channel),
    });
  }, [activeEpisode, hydratedItem, payload, selectedTrack?.languageName]);

  // Track immediate playback for iframe-based embeds once launched
  useEffect(() => {
    if (resolvedStream?.kind === 'iframe' && payload && hasUserInitiatedPlay) {
      reportEmbedPlayOnce();
    }
  }, [hasUserInitiatedPlay, payload, reportEmbedPlayOnce, resolvedStream?.kind]);

  // Attach HLS / Native Video (NEVER depend on isPlaying so pause/resume continues seamlessly)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedStream || resolvedStream.kind === 'iframe') {
      setIsBuffering(false);
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const srcUrl = activePlaybackUrl;
    if (!srcUrl) return;

    const pendingResume =
      !payload?.channel &&
      resumeTargetRef.current &&
      resumeTargetRef.current.key === streamIdentityKey &&
      resumeTargetRef.current.time > 0.5
        ? resumeTargetRef.current.time
        : undefined;

    const tryAutoPlay = () => {
      video.play().then(() => {
        setIsPlaying(true);
      }).catch(() => {
        // Browser blocked unmuted autoplay — retry muted so content always autostarts smoothly
        video.muted = true;
        setIsMuted(true);
        video.play().then(() => {
          setIsPlaying(true);
        }).catch(() => {
          setIsPlaying(false);
        });
      });
    };

    if (resolvedStream.kind === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: Boolean(payload?.channel),
          ...(typeof pendingResume === 'number' ? { startPosition: pendingResume } : {}),
        });
        hlsRef.current = hls;
        hls.loadSource(srcUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setIsBuffering(false);
          if (typeof pendingResume === 'number' && Math.abs(video.currentTime - pendingResume) > 1.5) {
            video.currentTime = pendingResume;
          }
          resumeTargetRef.current = null;
          if (effectiveAutoplay || isPlayingRef.current) {
            tryAutoPlay();
          }
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (!useProxyFallback && resolvedStream.rawUrl) {
              if (!payload?.channel && video.currentTime > 0.5) {
                resumeTargetRef.current = { key: streamIdentityKey, time: video.currentTime };
              }
              setUseProxyFallback(true);
            } else {
              setStreamError(true);
              setIsBuffering(false);
              const mId = hydratedItem?.id || payload?.channel?.id || payload?.metadata.contentId;
              if (mId) {
                trackEmbedPlaybackError(mId, `Embed HLS error: ${data.details || 'fatal'}`);
              }
            }
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = srcUrl;
        if (effectiveAutoplay || isPlayingRef.current) {
          tryAutoPlay();
        }
      }
    } else {
      video.src = srcUrl;
      if (effectiveAutoplay || isPlayingRef.current) {
        tryAutoPlay();
      }
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [
    activePlaybackUrl,
    effectiveAutoplay,
    hydratedItem?.id,
    payload?.channel,
    payload?.metadata.contentId,
    resolvedStream,
    streamIdentityKey,
    useProxyFallback,
  ]);

  // Captions fetch when EN or SW selected
  useEffect(() => {
    if (!hydratedItem || subtitleLang === 'off') {
      setServerCaptions([]);
      return;
    }
    const targetUrl =
      activeEpisode?.streamUrl || selectedTrack?.streamUrl || hydratedItem.streamUrl || '';
    if (!targetUrl) return;
    let cancelled = false;
    fetch(
      `/api/captions/track?streamUrl=${encodeURIComponent(targetUrl)}&lang=${encodeURIComponent(
        subtitleLang
      )}&mediaId=${encodeURIComponent(hydratedItem.id)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { cues?: TimedCaptionCue[] } | null) => {
        if (!cancelled && Array.isArray(data?.cues)) {
          setServerCaptions(data.cues);
        }
      })
      .catch(() => {
        if (!cancelled) setServerCaptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeEpisode?.streamUrl, hydratedItem, selectedTrack?.streamUrl, subtitleLang]);

  const activeCaption = useMemo(() => {
    if (subtitleLang === 'off') return '';
    const srv = serverCaptions.find(
      (c) => currentTime >= c.startSec && currentTime <= c.endSec
    );
    if (srv) return srv.text;
    const builtIn = hydratedItem?.subtitles?.find(
      (c) => currentTime >= c.startSec && currentTime <= c.endSec
    );
    if (!builtIn) return '';
    return subtitleLang === 'sw' ? builtIn.sw : builtIn.en;
  }, [currentTime, hydratedItem?.subtitles, serverCaptions, subtitleLang]);

  const resetIdleTimer = useCallback(() => {
    setHudVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (!episodesOpen && !audioMenuOpen && !ccMenuOpen) {
        setHudVisible(false);
      }
    }, 3400);
  }, [audioMenuOpen, ccMenuOpen, episodesOpen]);

  const togglePlay = useCallback(() => {
    if (!hasUserInitiatedPlay) {
      handleStartFromThumbnail();
      resetIdleTimer();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      video.pause();
      setIsPlaying(false);
    }
    resetIdleTimer();
  }, [handleStartFromThumbnail, hasUserInitiatedPlay, resetIdleTimer]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  const adConfig = hydratedItem?.adConfig;
  const isPlayingSwahiliEmbed = selectedTrack
    ? Boolean(selectedTrack.isSwahiliNarrated || selectedTrack.id === 'sw')
    : Boolean(hydratedItem?.swahiliNarrated);
  const isSwahiliOnMainAudioEmbed =
    Boolean(hydratedItem?.swahiliNarrated) &&
    Boolean(selectedTrack && !selectedTrack.isSwahiliNarrated && selectedTrack.id !== 'sw');
  const hasEmbeddedAdEmbed =
    !isSwahiliOnMainAudioEmbed &&
    (Boolean(adConfig?.hasEmbeddedAd) || (hydratedItem?.kind === 'movie' && isPlayingSwahiliEmbed));
  const embedSkipTargetSec =
    adConfig?.skipTargetSeconds && adConfig.skipTargetSeconds > 0 ? adConfig.skipTargetSeconds : 330;
  const embedSkipWindowStart = adConfig?.hasEmbeddedAd ? adConfig.skipWindowSeconds ?? 5 : 0;
  const showSkipAd =
    hasEmbeddedAdEmbed &&
    currentTime >= embedSkipWindowStart &&
    currentTime < embedSkipTargetSec;

  const isCompactIntro = frameSize.w < 460 || frameSize.h < 270;
  const isTinyIntro = frameSize.w < 320 || frameSize.h < 195;

  const renderNetflixIntro = (isOverlay = false) => (
    <div
      className={`absolute inset-0 z-50 flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#040407] text-white select-none transition-all duration-500 ease-out ${
        isOverlay && introFading ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(244,30,131,0.16)_0%,rgba(4,4,7,0.92)_58%,#040407_100%)]"
      />
      <div className="relative z-10 flex flex-col items-center justify-center px-4 text-center max-w-full">
        <div className="flex items-center justify-center">
          <div className="relative flex items-center justify-center shrink-0 animate-[neliLogoPop_0.85s_cubic-bezier(0.22,1,0.36,1)_forwards] transition-all duration-500">
            <div
              className={`relative overflow-hidden bg-white shadow-2xl ring-1 ring-white/20 transition-all duration-500 ${
                isTinyIntro
                  ? introWordVisible
                    ? 'h-9 w-9 rounded-lg'
                    : 'h-12 w-12 rounded-xl'
                  : isCompactIntro
                  ? introWordVisible
                    ? 'h-12 w-12 rounded-xl'
                    : 'h-16 w-16 rounded-2xl'
                  : introWordVisible
                  ? 'h-16 w-16 sm:h-20 sm:w-20 rounded-2xl'
                  : 'h-20 w-20 sm:h-24 sm:w-24 rounded-2xl'
              }`}
            >
              <img
                src={NELIPLAY_LOGO_ICON}
                alt="NeliPlay"
                draggable={false}
                className="h-full w-full object-cover scale-110"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-[neliSheenSweep_0.95s_ease-in-out_0.2s_forwards]"
              />
            </div>
          </div>

          <div
            className={`overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] flex items-center ${
              introWordVisible
                ? isTinyIntro
                  ? 'max-w-[140px] ml-2 opacity-100'
                  : 'max-w-[260px] sm:max-w-[360px] ml-3 sm:ml-4 opacity-100'
                : 'max-w-0 ml-0 opacity-0'
            }`}
          >
            {introWordVisible && (
              <div className="flex flex-col items-start text-left animate-[neliWordReveal_0.55s_cubic-bezier(0.22,1,0.36,1)_forwards]">
                <NeliBrandWordmark
                  className={
                    isTinyIntro
                      ? 'text-xl font-black leading-none'
                      : isCompactIntro
                      ? 'text-2xl sm:text-3xl font-black leading-none'
                      : 'text-3xl sm:text-5xl font-black leading-none'
                  }
                />
              </div>
            )}
          </div>
        </div>

        <div
          className={`mt-5 h-0.5 overflow-hidden rounded-full bg-white/12 ${
            isTinyIntro ? 'w-20' : isCompactIntro ? 'w-28' : 'w-36 sm:w-44'
          }`}
        >
          <div className="h-full w-full origin-left animate-[neliSplashBar_1.9s_ease-out_forwards] rounded-full bg-[#F41E83]" />
        </div>
      </div>
    </div>
  );

  if (loading) {
    return renderNetflixIntro(false);
  }

  if (errorMsg || !payload) {
    return (
      <div className="absolute inset-0 flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#09090D] p-6 text-center text-white space-y-4">
        <NeliLogoMark size={36} />
        <p className="font-display text-base font-bold">NeliPlay Embed Player</p>
        <p className="text-xs text-zinc-400 max-w-sm">
          {errorMsg || 'Unable to load embedded stream.'}
        </p>
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md bg-[#F41E83] px-4 py-2 text-xs font-bold text-white"
        >
          <span>Open NeliPlay</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    );
  }

  const meta = payload.metadata;
  const isLive = Boolean(payload.channel);
  const playerBackdropThumb = meta.backdrop || meta.poster || undefined;

  const isCompactFrame = frameSize.w < 460 || frameSize.h < 270;
  const isTinyFrame = frameSize.w < 320 || frameSize.h < 195;

  return (
    <div
      ref={containerRef}
      onMouseMove={resetIdleTimer}
      onTouchStart={resetIdleTimer}
      className="absolute inset-0 h-full w-full max-w-full overflow-hidden bg-black text-white select-none touch-manipulation"
    >
      {/* Keep Netflix-style NeliPlay Intro smoothly fading over the loaded stage */}
      {!introDone && remoteConfig.showIntro && renderNetflixIntro(true)}

      {/* Optional live watermark controlled from Admin Panel */}
      {remoteConfig.watermarkLabel && !isAppOnlyEmbed && (
        <span
          className="pointer-events-none absolute top-3 right-3 z-20 rounded bg-black/45 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white/75 backdrop-blur-sm"
          style={{ borderLeft: `2px solid ${accentHex}` }}
        >
          {remoteConfig.watermarkLabel}
        </span>
      )}

      {/* Optional live announcement notice controlled from Admin Panel */}
      {remoteConfig.customNoticeText && !noticeDismissed && !isAppOnlyEmbed && (
        <div className="absolute top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full bg-black/80 border border-white/15 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md shadow-xl max-w-[92%]">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: accentHex }} />
          <span className="truncate">{remoteConfig.customNoticeText}</span>
          <button
            type="button"
            onClick={() => setNoticeDismissed(true)}
            aria-label="Dismiss notice"
            className="text-zinc-400 hover:text-white shrink-0"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Top Title + Episode Header Bar (visible on hover/pause, copyable by highlight) */}
      {remoteConfig.showTitleBar && !isAppOnlyEmbed && resolvedStream && resolvedStream.kind !== 'iframe' && (
        <div
          className={`pointer-events-none absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/85 via-black/45 to-transparent transition-opacity duration-200 ${
            isTinyFrame ? 'px-2.5 pt-2 pb-5' : 'px-4 pt-3 pb-7'
          } ${hudVisible || !isPlaying ? 'opacity-100' : 'opacity-0'}`}
        >
          <p
            className={`pointer-events-auto inline-block max-w-full truncate font-display font-bold text-white drop-shadow select-text cursor-text ${
              isTinyFrame ? 'text-[11px]' : isCompactFrame ? 'text-xs' : 'text-sm sm:text-base'
            }`}
          >
            {meta.title}
            {activeEpisode ? (
              <span className="ml-1.5 font-semibold" style={{ color: accentHex }}>
                · S{activeEpisode.season || 1} E{activeEpisode.number}
                {activeEpisode.titleEn && !/^episode\s+\d+$/i.test(activeEpisode.titleEn.trim())
                  ? ` ${activeEpisode.titleEn}`
                  : ''}
              </span>
            ) : null}
          </p>
        </div>
      )}

      {/* In-App Only Embed Gate: QR code on PC, direct APK install button on mobile */}
      {isAppOnlyEmbed ? (
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black p-3 sm:p-5">
          {playerBackdropThumb && (
            <img
              src={playerBackdropThumb}
              alt={meta.title}
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 blur-[2px] scale-105"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/75 to-black/70" />

          <div className="relative z-10 flex w-full max-w-sm flex-col items-center justify-center text-center gap-2 sm:gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-emerald-200">
              <Lock className="h-3 w-3 shrink-0" />
              <span>NeliPlay App Only</span>
            </span>

            <h2
              className={`font-display font-extrabold text-white line-clamp-2 select-text cursor-text ${
                isTinyFrame ? 'text-xs' : isCompactFrame ? 'text-sm' : 'text-base sm:text-lg'
              }`}
            >
              {meta.title}
            </h2>

            {isMobileDevice ? (
              <>
                {!isTinyFrame && (
                  <p className="text-[11px] sm:text-xs text-zinc-300 max-w-[280px] leading-snug">
                    Install the NeliPlay Android App to watch this exclusive movie in HD.
                  </p>
                )}
                <a
                  href={apkDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] font-bold text-white shadow-xl transition-transform active:scale-95 ${
                    isTinyFrame ? 'px-3 py-1.5 text-[11px]' : 'px-5 py-2.5 text-xs sm:text-sm'
                  }`}
                >
                  <Download className="h-4 w-4 shrink-0" />
                  <span>Download NeliPlay APK</span>
                </a>
                {apkVersionLabel && !isTinyFrame && (
                  <span className="text-[10px] font-mono-tabular text-zinc-400">
                    {apkVersionLabel}
                  </span>
                )}
                {!isTinyFrame && (
                  <a
                    href={`neliplay://watch/${encodeURIComponent(meta.watchId)}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-200 hover:text-white underline underline-offset-2"
                  >
                    <Smartphone className="h-3 w-3 text-[#F41E83]" />
                    <span>Already installed? Open in App</span>
                  </a>
                )}
              </>
            ) : (
              <>
                <div className="rounded-xl bg-white p-1.5 sm:p-2 shadow-2xl ring-4 ring-black/40">
                  {apkQrDataUrl ? (
                    <img
                      src={apkQrDataUrl}
                      alt="Scan QR code to download NeliPlay APK"
                      className={`block object-contain ${
                        isTinyFrame
                          ? 'h-20 w-20'
                          : isCompactFrame
                          ? 'h-28 w-28'
                          : 'h-32 w-32 sm:h-40 sm:w-40'
                      }`}
                    />
                  ) : (
                    <div
                      className={`flex items-center justify-center text-zinc-500 ${
                        isTinyFrame ? 'h-20 w-20' : 'h-28 w-28'
                      }`}
                    >
                      <Loader2 className="h-6 w-6 animate-spin text-[#F41E83]" />
                    </div>
                  )}
                </div>
                <p
                  className={`text-zinc-200 max-w-[290px] leading-snug ${
                    isTinyFrame ? 'text-[10px]' : 'text-[11px] sm:text-xs'
                  }`}
                >
                  Scan this QR code with your phone camera to install NeliPlay APK and watch.
                </p>
                {!isTinyFrame && (
                  <a
                    href={apkDownloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F41E83] hover:text-white transition-colors"
                  >
                    <Download className="h-3 w-3" />
                    <span>Direct APK Download{apkVersionLabel ? ` (${apkVersionLabel})` : ''}</span>
                  </a>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
      {/* Video / Iframe Stage */}
      {resolvedStream?.kind === 'iframe' ? (
        hasUserInitiatedPlay ? (
          <iframe
            src={activePlaybackUrl}
            title={`${meta.title} — NeliPlay Player`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : (
          <div className="h-full w-full bg-black" />
        )
      ) : resolvedStream ? (
        <video
          ref={videoRef}
          poster={playerBackdropThumb}
          playsInline
          muted={isMuted}
          controls={false}
          onClick={togglePlay}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            setDurationSec(vid.duration || 0);
            if (
              !payload?.channel &&
              resumeTargetRef.current &&
              resumeTargetRef.current.key === streamIdentityKey &&
              resumeTargetRef.current.time > 0.5
            ) {
              vid.currentTime = resumeTargetRef.current.time;
              resumeTargetRef.current = null;
            }
            setIsBuffering(false);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onWaiting={() => setIsBuffering(true)}
          onPlaying={() => {
            setIsBuffering(false);
            setIsPlaying(true);
            setHasUserInitiatedPlay(true);
            reportEmbedPlayOnce();
          }}
          onPause={() => {
            setIsPlaying(false);
          }}
          onEnded={() => {
            // Automatic Shorts / Series next-episode playback controlled live via remoteConfig
            if (remoteConfig.shortsAutoAdvance && episodes.length > 1 && activeEpisode) {
              const idx = episodes.findIndex((ep) => ep.id === activeEpisode.id);
              if (idx >= 0 && idx + 1 < episodes.length) {
                resumeTargetRef.current = null;
                setCurrentTime(0);
                setActiveEpisodeId(episodes[idx + 1].id);
                setHasUserInitiatedPlay(true);
                setIsPlaying(true);
                return;
              }
            }
            setIsPlaying(false);
          }}
          onError={() => {
            if (!useProxyFallback && resolvedStream.rawUrl) {
              if (!payload?.channel && videoRef.current && videoRef.current.currentTime > 0.5) {
                resumeTargetRef.current = {
                  key: streamIdentityKey,
                  time: videoRef.current.currentTime,
                };
              }
              setUseProxyFallback(true);
            } else {
              setStreamError(true);
              setIsBuffering(false);
              const mId = hydratedItem?.id || payload?.channel?.id || payload?.metadata.contentId;
              if (mId) {
                trackEmbedPlaybackError(mId, 'Embed native video playback error');
              }
            }
          }}
          className="h-full w-full object-contain bg-black cursor-pointer"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center space-y-3">
          {meta.poster && (
            <a
              href={payload.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Play ${meta.title} on NeliPlay`}
              className="group relative block overflow-hidden rounded-lg ring-1 ring-white/15 shadow-2xl"
            >
              <img
                src={meta.poster}
                alt={meta.title}
                referrerPolicy="no-referrer"
                className="h-44 sm:h-52 aspect-[2/3] object-cover opacity-90 transition-transform duration-200 group-hover:scale-105"
              />
              <span className="pointer-events-none absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors" />
              <span className="pointer-events-none absolute inset-0 m-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F41E83]/95 text-white shadow-2xl ring-4 ring-black/40 transition-transform duration-200 group-hover:scale-105">
                <Play className="h-6 w-6 fill-white translate-x-0.5" />
              </span>
            </a>
          )}
          <p className="text-sm font-semibold text-zinc-200 select-text cursor-text">{meta.title}</p>
          <a
            href={payload.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#F41E83] px-4 py-2 text-xs font-bold text-white"
          >
            <Play className="h-3.5 w-3.5 fill-white" />
            <span>Stream on NeliPlay</span>
          </a>
        </div>
      )}

      {/* Backdrop Thumbnail + Tappable Play Logo Overlay (shown BEFORE played AND WHEN PAUSED) */}
      {resolvedStream &&
        !isPlaying &&
        !streamError &&
        (!hasUserInitiatedPlay || (resolvedStream.kind !== 'iframe' && !isBuffering)) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!hasUserInitiatedPlay) {
                handleStartFromThumbnail();
              } else {
                togglePlay();
              }
            }}
            aria-label={`Play ${meta.title}`}
            className="group absolute inset-0 z-10 h-full w-full cursor-pointer overflow-hidden bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F41E83]"
          >
            {playerBackdropThumb && (
              <img
                src={playerBackdropThumb}
                alt={meta.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            )}
            <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.18)_0%,rgba(0,0,0,0.56)_100%)] group-hover:bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.1)_0%,rgba(0,0,0,0.46)_100%)] transition-colors" />
            <span
              className={`pointer-events-none absolute inset-0 m-auto flex items-center justify-center rounded-full text-white shadow-[0_14px_36px_rgba(0,0,0,0.7)] ring-4 ring-black/40 transition-transform duration-200 group-hover:scale-105 active:scale-95 ${
                isTinyFrame ? 'h-12 w-12' : isCompactFrame ? 'h-14 w-14' : 'h-[72px] w-[72px]'
              }`}
              style={{ backgroundColor: accentHex }}
            >
              <Play
                className={`fill-white translate-x-0.5 ${
                  isTinyFrame ? 'h-5 w-5' : isCompactFrame ? 'h-6 w-6' : 'h-8 w-8'
                }`}
              />
            </span>
          </button>
        )}

      {/* Subtle Unmute Pill when browser required muted autoplay */}
      {resolvedStream &&
        resolvedStream.kind !== 'iframe' &&
        isPlaying &&
        isMuted &&
        !streamError && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMuted(false);
              if (videoRef.current) {
                videoRef.current.muted = false;
                videoRef.current.play().catch(() => {});
              }
            }}
            className="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-full bg-black/75 hover:bg-[#F41E83] border border-white/25 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur-sm transition-colors shadow-lg"
          >
            <VolumeX className="h-3.5 w-3.5" />
            <span>Tap for Sound</span>
          </button>
        )}

      {/* Buffering / Stream Error Overlay */}
      {resolvedStream?.kind !== 'iframe' &&
        hasUserInitiatedPlay &&
        isBuffering &&
        !streamError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
            <Loader2 className="h-10 w-10 animate-spin text-[#F41E83]" />
          </div>
        )}

      {streamError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-6 text-center space-y-3 z-20">
          <p className="text-sm font-semibold text-white">Stream interrupted</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStreamError(false);
                setUseProxyFallback((p) => !p);
              }}
              className="rounded-md bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-semibold text-white"
            >
              Retry Stream
            </button>
            <a
              href={payload.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-[#F41E83] px-4 py-2 text-xs font-bold text-white"
            >
              <span>Open on NeliPlay</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Captions Overlay */}
      {activeCaption && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center px-3 ${
            isTinyFrame ? 'bottom-12' : isCompactFrame ? 'bottom-16' : 'bottom-20'
          }`}
        >
          <p
            className={`max-w-[92%] sm:max-w-xl rounded bg-black/80 px-2.5 sm:px-3 py-1 sm:py-1.5 text-center font-medium text-white shadow ${
              isTinyFrame ? 'text-[10px]' : 'text-xs sm:text-sm'
            }`}
          >
            {activeCaption}
          </p>
        </div>
      )}

      {/* Skip Ad Button (only when playing Swahili movie track) */}
      {showSkipAd && (
        <button
          type="button"
          onClick={() => {
            if (videoRef.current) {
              videoRef.current.currentTime = embedSkipTargetSec;
            }
          }}
          className="absolute bottom-20 right-4 z-20 inline-flex items-center gap-1.5 rounded-md bg-black/85 border border-white/25 px-3.5 py-2 text-xs font-bold text-white hover:bg-[#F41E83] transition-colors"
        >
          <span>Skip Ad</span>
          <SkipForward className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Bottom Controls (for native video/HLS streams, toggled live from Admin Panel) */}
      {remoteConfig.showControls && resolvedStream && resolvedStream.kind !== 'iframe' && (
        <div
          className={`absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent transition-opacity duration-200 ${
            isTinyFrame ? 'px-2 pb-2 pt-5' : isCompactFrame ? 'px-2.5 pb-2.5 pt-7' : 'px-3 sm:px-5 pb-3 pt-10'
          } ${hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        >
          {/* Seek Bar (VOD only) */}
          {!isLive && durationSec > 0 && (
            <input
              type="range"
              min={0}
              max={durationSec}
              value={Math.min(currentTime, durationSec)}
              onChange={(e) => {
                const nextSec = Number(e.target.value);
                if (videoRef.current) videoRef.current.currentTime = nextSec;
                setCurrentTime(nextSec);
              }}
              aria-label="Seek timeline"
              style={{ accentColor: accentHex }}
              className={`w-full cursor-pointer ${
                isTinyFrame ? 'mb-1.5 h-1' : 'mb-2.5 h-1.5'
              }`}
            />
          )}

          <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1 sm:gap-2.5 min-w-0">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className={`flex items-center justify-center rounded-md bg-white/10 hover:bg-white/20 text-white shrink-0 ${
                  isTinyFrame ? 'h-8 w-8' : 'h-9 w-9'
                }`}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-white" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !isMuted;
                  setIsMuted(next);
                  if (videoRef.current) videoRef.current.muted = next;
                }}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className={`flex items-center justify-center rounded-md hover:bg-white/10 text-zinc-200 shrink-0 ${
                  isTinyFrame ? 'h-8 w-8' : 'h-9 w-9'
                }`}
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              {!isLive && (
                <span className="text-[10px] sm:text-[11px] font-mono-tabular text-zinc-300 truncate">
                  {isTinyFrame
                    ? formatTimecode(currentTime)
                    : `${formatTimecode(currentTime)} / ${formatTimecode(durationSec)}`}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {remoteConfig.showAudioMenu && audioOptions.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setAudioMenuOpen((p) => !p);
                      setCcMenuOpen(false);
                      setEpisodesOpen(false);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold ${
                      isTinyFrame ? 'h-7 px-1.5 text-[10px]' : 'px-2 py-1.5 text-[11px]'
                    }`}
                  >
                    <Languages className="h-3.5 w-3.5 text-[#F41E83]" />
                    <span className="hidden sm:inline">
                      {selectedTrack?.languageName || 'Audio'}
                    </span>
                  </button>
                  {audioMenuOpen && (
                    <div className="absolute bottom-11 right-0 w-48 max-w-[80vw] rounded-lg border border-white/15 bg-[#121218] p-1 shadow-2xl">
                      {audioOptions.map((track) => (
                        <button
                          key={track.id}
                          type="button"
                          onClick={() => {
                            if (
                              !payload?.channel &&
                              videoRef.current &&
                              videoRef.current.currentTime > 0.5
                            ) {
                              resumeTargetRef.current = {
                                key: streamIdentityKey,
                                time: videoRef.current.currentTime,
                              };
                            }
                            setSelectedTrack(track);
                            setAudioMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
                        >
                          <span className="truncate">{track.label || track.languageName}</span>
                          {selectedTrack?.id === track.id && (
                            <Check className="h-3.5 w-3.5 text-[#F41E83]" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {remoteConfig.showSubtitles && !isLive && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setCcMenuOpen((p) => !p);
                      setAudioMenuOpen(false);
                      setEpisodesOpen(false);
                    }}
                    className={`flex items-center justify-center rounded-md hover:bg-white/15 shrink-0 ${
                      isTinyFrame ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-9'
                    } ${
                      subtitleLang !== 'off' ? 'text-[#F41E83]' : 'text-zinc-200'
                    }`}
                    aria-label="Subtitles"
                  >
                    <Captions className="h-4 w-4" />
                  </button>
                  {ccMenuOpen && (
                    <div className="absolute bottom-11 right-0 w-36 rounded-lg border border-white/15 bg-[#121218] p-1 shadow-2xl">
                      {(['off', 'en', 'sw'] as const).map((langOpt) => (
                        <button
                          key={langOpt}
                          type="button"
                          onClick={() => {
                            setSubtitleLang(langOpt);
                            setCcMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
                        >
                          <span>
                            {langOpt === 'off' ? 'Off' : langOpt === 'en' ? 'English' : 'Swahili'}
                          </span>
                          {subtitleLang === langOpt && (
                            <Check className="h-3.5 w-3.5 text-[#F41E83]" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {remoteConfig.showEpisodesButton && episodes.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setEpisodesOpen((p) => !p);
                    setAudioMenuOpen(false);
                    setCcMenuOpen(false);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/20 font-semibold shrink-0 ${
                    isTinyFrame ? 'h-7 px-1.5 text-[10px]' : 'px-2 py-1.5 text-[11px]'
                  }`}
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  <span>{isTinyFrame ? activeEpisode?.number || 1 : `Ep ${activeEpisode?.number || 1}`}</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Fullscreen"
                className={`flex items-center justify-center rounded-md hover:bg-white/15 text-zinc-200 shrink-0 ${
                  isTinyFrame ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-9'
                }`}
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Episode Drawer */}
      {episodesOpen && episodes.length > 0 && (() => {
        const seasons = Array.from(
          new Set(episodes.map((e) => Number(e.season || 1)))
        ).sort((a, b) => a - b);
        const currentSeason =
          embedDrawerSeason > 0 && seasons.includes(embedDrawerSeason)
            ? embedDrawerSeason
            : Number(activeEpisode?.season || seasons[0] || 1);
        const visibleEps =
          seasons.length > 1
            ? episodes.filter((e) => Number(e.season || 1) === currentSeason)
            : episodes;
        return (
          <div className="absolute right-0 top-0 bottom-0 z-30 w-72 max-w-full bg-[#101016]/96 backdrop-blur-xl border-l border-white/12 flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 gap-2">
              <p className="font-display text-sm font-bold whitespace-nowrap">
                Episodes ({visibleEps.length})
              </p>
              {seasons.length > 1 && (
                <select
                  value={currentSeason}
                  onChange={(e) => setEmbedDrawerSeason(Number(e.target.value) || seasons[0])}
                  aria-label="Select Season"
                  className="rounded-md border border-white/15 bg-[#1B1B27] px-2 py-1 text-[11px] font-bold text-white outline-none focus:border-[#F41E83]"
                >
                  {seasons.map((sNum) => (
                    <option key={sNum} value={sNum}>
                      Season {sNum}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => setEpisodesOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {visibleEps.map((ep) => {
                const active = ep.id === activeEpisode?.id;
                const sNum = Number(ep.season || 1);
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      resumeTargetRef.current = null;
                      setCurrentTime(0);
                      setHasUserInitiatedPlay(true);
                      setIsPlaying(true);
                      isPlayingRef.current = true;
                      setActiveEpisodeId(ep.id);
                      setEpisodesOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'text-white font-semibold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                    style={active ? { backgroundColor: accentHex } : undefined}
                  >
                    <span className="truncate">
                      {seasons.length > 1 ? `S${sNum}E${ep.number}` : `Ep ${ep.number}`}. {ep.titleEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}
        </>
      )}
    </div>
  );
};
