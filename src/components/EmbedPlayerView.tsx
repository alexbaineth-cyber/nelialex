import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Captions,
  Check,
  ExternalLink,
  Info,
  Languages,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Radio,
  SkipForward,
  Star,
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
import { trackEmbedPlay, trackEmbedPlaybackError, trackEmbedView } from '../lib/analytics';
import { isTanzaniaCountry } from '../data/tanzaniaAds';
import { NeliBrandWordmark, NeliLogoMark } from './BrandMark';
import { TanzaniaPlayerOverlayAd } from './TanzaniaSponsorAd';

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
    return {
      isLive: Boolean(liveMatch) || params.get('type') === 'live',
      token: liveMatch?.[1] || mediaMatch?.[1] || params.get('watch') || params.get('id') || '',
      epParam: params.get('ep') || undefined,
      autoplay: params.get('autoplay') === '1' || params.get('autoplay') === 'true',
      showMetaOnLoad: params.get('meta') !== '0',
    };
  }, []);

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
  const [isMuted, setIsMuted] = useState(routeInfo.autoplay);
  const [currentTime, setCurrentTime] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [streamError, setStreamError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [ccMenuOpen, setCcMenuOpen] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState<SubtitlePref>('off');
  const [serverCaptions, setServerCaptions] = useState<TimedCaptionCue[]>([]);
  const idleTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(routeInfo.autoplay);
  const resumeTargetRef = useRef<{ key: string; time: number } | null>(null);
  const playTrackedKeyRef = useRef<string>('');
  const viewTrackedKeyRef = useRef<string>('');
  const [showTanzaniaAds, setShowTanzaniaAds] = useState<boolean>(() => {
    try {
      const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
      if (tz.includes('dar_es_salaam')) return true;
      const lang = (navigator.language || '').toLowerCase();
      return lang.endsWith('-tz');
    } catch {
      return false;
    }
  });
  const [playerAdVisible, setPlayerAdVisible] = useState(false);
  const hasStartedPlaybackAdRef = useRef(false);
  const wasPausedForAdRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/geo-language')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { country?: string | null; countryCode?: string | null } | null) => {
        if (cancelled || !data) return;
        if (data.countryCode || data.country) {
          setShowTanzaniaAds(isTanzaniaCountry(data.countryCode, data.country));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    hasStartedPlaybackAdRef.current = false;
    wasPausedForAdRef.current = false;
    setPlayerAdVisible(false);
  }, [routeInfo.token, activeEpisodeId]);

  const handleEmbedAdOnPlay = useCallback(() => {
    if (!showTanzaniaAds) return;
    if (!hasStartedPlaybackAdRef.current) {
      hasStartedPlaybackAdRef.current = true;
      wasPausedForAdRef.current = false;
      setPlayerAdVisible(true);
    } else if (wasPausedForAdRef.current) {
      wasPausedForAdRef.current = false;
      setPlayerAdVisible(false);
    }
  }, [showTanzaniaAds]);

  const handleEmbedAdOnPause = useCallback(() => {
    if (!showTanzaniaAds || streamError) return;
    if (!hasStartedPlaybackAdRef.current) {
      hasStartedPlaybackAdRef.current = true;
    }
    wasPausedForAdRef.current = true;
    setPlayerAdVisible(true);
  }, [showTanzaniaAds, streamError]);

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

  const { isSwahiliPriorityRegion, isSuperVip } = useViewerRegion();
  const effectiveShowTanzaniaAds = !isSuperVip && showTanzaniaAds;

  const audioOptions = useMemo(() => {
    if (!hydratedItem) return [];
    const opts = resolveAudioOptionsForItem(hydratedItem, []);
    if (!isSwahiliPriorityRegion || opts.length < 2) return opts;
    return [...opts].sort(
      (a, b) => Number(Boolean(b.isSwahiliNarrated)) - Number(Boolean(a.isSwahiliNarrated))
    );
  }, [hydratedItem, isSwahiliPriorityRegion]);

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

  // Track immediate playback for iframe-based embeds (YouTube / Bunny mediadelivery)
  useEffect(() => {
    if (resolvedStream?.kind === 'iframe' && payload) {
      reportEmbedPlayOnce();
    }
  }, [payload, reportEmbedPlayOnce, resolvedStream?.kind]);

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
          if (routeInfo.autoplay || isPlayingRef.current) {
            video.play().catch(() => {
              setIsPlaying(false);
            });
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
        if (routeInfo.autoplay || isPlayingRef.current) {
          video.play().catch(() => {
            setIsPlaying(false);
          });
        }
      }
    } else {
      video.src = srcUrl;
      if (routeInfo.autoplay || isPlayingRef.current) {
        video.play().catch(() => {
          setIsPlaying(false);
        });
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
    hydratedItem?.id,
    payload?.channel,
    payload?.metadata.contentId,
    resolvedStream,
    routeInfo.autoplay,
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
      if (!infoDrawerOpen && !episodesOpen && !audioMenuOpen && !ccMenuOpen) {
        setHudVisible(false);
      }
    }, 3400);
  }, [audioMenuOpen, ccMenuOpen, episodesOpen, infoDrawerOpen]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      handleEmbedAdOnPlay();
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      video.pause();
      setIsPlaying(false);
      handleEmbedAdOnPause();
    }
    resetIdleTimer();
  }, [handleEmbedAdOnPause, handleEmbedAdOnPlay, resetIdleTimer]);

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

  if (loading) {
    return (
      <div className="flex h-[100dvh] w-screen items-center justify-center bg-black text-white">
        <div className="flex flex-col items-center gap-3">
          <NeliLogoMark size={36} />
          <Loader2 className="h-6 w-6 animate-spin text-[#F41E83]" />
        </div>
      </div>
    );
  }

  if (errorMsg || !payload) {
    return (
      <div className="flex h-[100dvh] w-screen flex-col items-center justify-center bg-[#09090D] p-6 text-center text-white space-y-4">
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
  const metaLine = [
    meta.year,
    meta.country,
    meta.genres?.[0] || meta.category,
    meta.rating ? `★ ${meta.rating.toFixed(1)}` : null,
    meta.ageRating,
    meta.language,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      ref={containerRef}
      onMouseMove={resetIdleTimer}
      onTouchStart={resetIdleTimer}
      className="relative h-[100dvh] w-screen overflow-hidden bg-black text-white select-none"
    >
      {/* Video / Iframe Stage */}
      {resolvedStream?.kind === 'iframe' ? (
        <iframe
          src={activePlaybackUrl}
          title={`${meta.title} — NeliPlay Player`}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          className="h-full w-full border-0"
        />
      ) : resolvedStream ? (
        <video
          ref={videoRef}
          poster={meta.backdrop || meta.poster || undefined}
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
            handleEmbedAdOnPlay();
            reportEmbedPlayOnce();
          }}
          onPause={() => {
            setIsPlaying(false);
            handleEmbedAdOnPause();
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
            <img
              src={meta.poster}
              alt={meta.title}
              referrerPolicy="no-referrer"
              className="h-36 rounded-lg object-cover opacity-80"
            />
          )}
          <p className="text-sm font-semibold text-zinc-200">{meta.title}</p>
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

      {/* Center Play Overlay when Paused (resumes without restarting) */}
      {resolvedStream &&
        resolvedStream.kind !== 'iframe' &&
        !isPlaying &&
        !isBuffering &&
        !streamError &&
        !(effectiveShowTanzaniaAds && playerAdVisible) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label="Play"
            className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#F41E83]/90 hover:bg-[#F41E83] text-white shadow-2xl ring-4 ring-black/40 transition-transform active:scale-95 z-10"
          >
            <Play className="h-7 w-7 fill-white translate-x-0.5" />
          </button>
        )}

      {/* Tanzania-Only In-Player Showcase Ad: centered when paused; corner on initial play */}
      {effectiveShowTanzaniaAds && playerAdVisible && (
        !isPlaying ? (
          <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-4">
            <TanzaniaPlayerOverlayAd
              visible={playerAdVisible}
              centered
              language="en"
              placement="embed_player"
              mediaTitle={meta.title}
              onClose={() => setPlayerAdVisible(false)}
              onTapAd={() => {
                if (videoRef.current && !videoRef.current.paused) {
                  videoRef.current.pause();
                }
                wasPausedForAdRef.current = true;
                setIsPlaying(false);
              }}
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePlay();
              }}
              aria-label="Resume Video"
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs font-bold text-white shadow-xl ring-2 ring-white/20 transition-transform active:scale-95"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>Resume</span>
            </button>
          </div>
        ) : (
          <TanzaniaPlayerOverlayAd
            visible={playerAdVisible}
            language="en"
            placement="embed_player"
            mediaTitle={meta.title}
            onClose={() => setPlayerAdVisible(false)}
            onTapAd={() => {
              if (videoRef.current && !videoRef.current.paused) {
                videoRef.current.pause();
              }
              wasPausedForAdRef.current = true;
              setIsPlaying(false);
            }}
            className="absolute bottom-20 sm:bottom-24 left-3 sm:left-5 z-30"
          />
        )
      )}

      {/* Buffering / Stream Error Overlay */}
      {resolvedStream?.kind !== 'iframe' && isBuffering && !streamError && (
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

      {/* Top Metadata HUD Strip */}
      {routeInfo.showMetaOnLoad && (
        <div
          className={`absolute top-0 inset-x-0 z-20 bg-gradient-to-b from-black/90 via-black/60 to-transparent px-3 sm:px-5 pt-3 pb-8 transition-opacity duration-200 ${
            hudVisible || infoDrawerOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex items-start gap-2.5">
              <a
                href={payload.watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open on NeliPlay"
                className="mt-0.5 flex items-center gap-1.5 shrink-0 hover:opacity-90"
              >
                <NeliLogoMark size={22} />
                <NeliBrandWordmark className="hidden sm:inline text-sm" />
              </a>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-xs sm:text-sm md:text-base font-bold text-white truncate">
                    {meta.title}
                    {activeEpisode ? ` · E${activeEpisode.number}` : ''}
                  </h1>
                  {isLive && (
                    <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shrink-0">
                      <Radio className="h-2.5 w-2.5" />
                      LIVE
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-300 truncate">
                  {metaLine} · ID: {meta.watchId}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setInfoDrawerOpen((prev) => !prev)}
                aria-label="Show full metadata"
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition-colors min-h-[34px] ${
                  infoDrawerOpen
                    ? 'bg-[#F41E83] border-[#F41E83] text-white'
                    : 'bg-black/60 border-white/20 text-zinc-100 hover:bg-black/80'
                }`}
              >
                <Info className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Metadata</span>
              </button>

              <a
                href={payload.watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors min-h-[34px]"
              >
                <span className="hidden sm:inline">NeliPlay</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Captions Overlay */}
      {activeCaption && (
        <div className="pointer-events-none absolute bottom-20 inset-x-0 z-10 flex justify-center px-4">
          <p className="max-w-xl rounded bg-black/80 px-3 py-1.5 text-center text-xs sm:text-sm font-medium text-white shadow">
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

      {/* Bottom Controls (for native video/HLS streams) */}
      {resolvedStream && resolvedStream.kind !== 'iframe' && (
        <div
          className={`absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 sm:px-5 pb-3 pt-10 transition-opacity duration-200 ${
            hudVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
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
              className="mb-2.5 h-1.5 w-full cursor-pointer accent-[#F41E83]"
            />
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-9 w-9 items-center justify-center rounded-md bg-white/10 hover:bg-white/20 text-white"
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
                className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-white/10 text-zinc-200"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              {!isLive && (
                <span className="text-[11px] font-mono-tabular text-zinc-300">
                  {formatTimecode(currentTime)} / {formatTimecode(durationSec)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {audioOptions.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setAudioMenuOpen((p) => !p);
                      setCcMenuOpen(false);
                      setEpisodesOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-semibold"
                  >
                    <Languages className="h-3.5 w-3.5 text-[#F41E83]" />
                    <span className="hidden sm:inline">
                      {selectedTrack?.languageName || 'Audio'}
                    </span>
                  </button>
                  {audioMenuOpen && (
                    <div className="absolute bottom-11 right-0 w-48 rounded-lg border border-white/15 bg-[#121218] p-1 shadow-2xl">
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

              {!isLive && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setCcMenuOpen((p) => !p);
                      setAudioMenuOpen(false);
                      setEpisodesOpen(false);
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-md hover:bg-white/15 ${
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

              {episodes.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setEpisodesOpen((p) => !p);
                    setAudioMenuOpen(false);
                    setCcMenuOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-semibold"
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  <span>Ep {activeEpisode?.number || 1}</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Fullscreen"
                className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-white/15 text-zinc-200"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Episode Drawer */}
      {episodesOpen && episodes.length > 0 && (
        <div className="absolute right-0 top-0 bottom-0 z-30 w-72 max-w-[85vw] bg-[#101016]/96 backdrop-blur-xl border-l border-white/12 flex flex-col">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <p className="font-display text-sm font-bold">Episodes ({episodes.length})</p>
            <button
              type="button"
              onClick={() => setEpisodesOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {episodes.map((ep) => {
              const active = ep.id === activeEpisode?.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    resumeTargetRef.current = null;
                    setCurrentTime(0);
                    setActiveEpisodeId(ep.id);
                    setEpisodesOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    active
                      ? 'bg-[#F41E83] text-white font-semibold'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <span className="truncate">
                    Ep {ep.number}. {ep.titleEn}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Full Metadata Slide-Over Drawer */}
      {infoDrawerOpen && (
        <div className="absolute right-0 top-0 bottom-0 z-30 w-96 max-w-[92vw] bg-[#0E0E14]/98 backdrop-blur-xl border-l border-white/12 flex flex-col">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <NeliLogoMark size={20} />
              <span className="font-display text-sm font-bold text-white">
                NeliPlay Full Metadata
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInfoDrawerOpen(false)}
              aria-label="Close metadata"
              className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            <div className="flex gap-3">
              {meta.poster && (
                <img
                  src={meta.poster}
                  alt={meta.title}
                  referrerPolicy="no-referrer"
                  className="w-20 aspect-[2/3] shrink-0 rounded-md object-cover bg-[#181822]"
                />
              )}
              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-base font-bold text-white leading-tight">
                  {meta.title}
                </h2>
                {meta.originalTitle && meta.originalTitle !== meta.title && (
                  <p className="text-[11px] text-zinc-400">{meta.originalTitle}</p>
                )}
                {typeof meta.rating === 'number' && (
                  <div className="flex items-center gap-1 text-zinc-200 font-mono-tabular">
                    <Star className="h-3.5 w-3.5 fill-[#FF7A1A] text-[#FF7A1A]" />
                    <span className="font-bold">{meta.rating.toFixed(1)}</span>
                    <span className="text-zinc-500">/ 10 · {meta.votes || '1.2k'}</span>
                  </div>
                )}
                <p className="text-[11px] text-zinc-400">{metaLine}</p>
              </div>
            </div>

            {(meta.synopsisEn || meta.description) && (
              <div className="space-y-1">
                <p className="font-semibold uppercase tracking-wider text-[10px] text-zinc-400">
                  Synopsis
                </p>
                <p className="text-zinc-200 leading-relaxed">
                  {meta.synopsisEn || meta.description}
                </p>
              </div>
            )}

            {meta.synopsisSw && meta.synopsisSw !== meta.synopsisEn && (
              <div className="space-y-1">
                <p className="font-semibold uppercase tracking-wider text-[10px] text-zinc-400">
                  Muhtasari (Kiswahili)
                </p>
                <p className="text-zinc-300 leading-relaxed">{meta.synopsisSw}</p>
              </div>
            )}

            {meta.actorNames && meta.actorNames.length > 0 && (
              <div className="space-y-1.5">
                <p className="font-semibold uppercase tracking-wider text-[10px] text-zinc-400">
                  Cast
                </p>
                <p className="text-zinc-200">{meta.actorNames.slice(0, 12).join(', ')}</p>
              </div>
            )}

            <dl className="divide-y divide-white/8 rounded-lg border border-white/10 bg-black/40 px-3">
              <div className="flex justify-between py-2">
                <dt className="text-zinc-400">Provider</dt>
                <dd className="font-semibold text-white">{meta.source}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-zinc-400">Content ID</dt>
                <dd className="font-mono-tabular text-zinc-200">{meta.contentId}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-zinc-400">Watch ID</dt>
                <dd className="font-mono-tabular text-zinc-200">{meta.watchId}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-zinc-400">Share ID</dt>
                <dd className="font-mono-tabular text-zinc-200">{meta.shareId}</dd>
              </div>
              {meta.tmdbId && (
                <div className="flex justify-between py-2">
                  <dt className="text-zinc-400">TMDB ID</dt>
                  <dd className="font-mono-tabular text-zinc-200">{meta.tmdbId}</dd>
                </div>
              )}
              {meta.genres && meta.genres.length > 0 && (
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-zinc-400 shrink-0">Genres</dt>
                  <dd className="text-right text-zinc-200">{meta.genres.join(', ')}</dd>
                </div>
              )}
              {meta.durationLabel && (
                <div className="flex justify-between py-2">
                  <dt className="text-zinc-400">Duration</dt>
                  <dd className="text-zinc-200">{meta.durationLabel}</dd>
                </div>
              )}
              {(meta.swahiliNarrated || audioOptions.length > 1) && (
                <div className="flex justify-between py-2">
                  <dt className="text-zinc-400">Audio Feature</dt>
                  <dd
                    className={`font-semibold ${
                      audioOptions.length > 1 && !isSwahiliPriorityRegion
                        ? 'text-sky-400'
                        : 'text-[#F41E83]'
                    }`}
                  >
                    {audioOptions.length > 1
                      ? isSwahiliPriorityRegion
                        ? 'Swahili'
                        : 'Dual Audio'
                      : 'Swahili Narrated'}
                  </dd>
                </div>
              )}
            </dl>

            <a
              href={payload.watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2.5 text-xs font-bold text-white transition-colors"
            >
              <span>Watch Full Experience on NeliPlay</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
};
