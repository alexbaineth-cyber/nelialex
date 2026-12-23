import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Airplay,
  ArrowLeft,
  Captions,
  Cast,
  ChevronLeft,
  ChevronRight,
  Languages,
  ListVideo,
  Maximize,
  Maximize2,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Tv,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  AudioTrackOption,
  LanguageCode,
  MediaItem,
  SubtitlePref,
  VideoQualityPref,
} from '../types/media';
import { TimelineHoverPreview } from './TimelineHoverPreview';
import { INTERNATIONAL_LANGUAGES, UI_COPY } from '../data/translations';
import { trackContentWatchStart } from '../lib/analytics';
import {
  getAdaptiveHlsConfig,
  getNavigatorConnection,
  getNetworkQualitySnapshot,
  measureNetworkProbe,
  NetworkQualitySnapshot,
  prefetchStreamBoostChunk,
} from '../lib/network';
import { getOfflinePlayableBlobUrl } from '../lib/offlineDownloads';
import {
  ensureGoogleCastInitialized,
  getGoogleCastContext,
  GoogleCastConnectionState,
  loadMediaIntoCastSession,
  RemotePlayerControllerLike,
  RemotePlayerLike,
  WebKitAirPlayEvent,
  WebKitAirPlayVideoElement,
} from '../lib/casting';
import { NeliLogoMark, PosterVisual } from './BrandMark';
import { TanzaniaPlayerOverlayAd } from './TanzaniaSponsorAd';
import { useViewerRegion } from '../lib/regionContext';
import {
  AdBreakSettings,
  AdsterraVastPreRoll,
  fetchPublicAdConfig,
  getSmartAdBreakPercentages,
} from './AdsterraAds';

interface VideoPlayerModalProps {
  item: MediaItem;
  episodeId?: string;
  initialTimeSec?: number;
  selectedAudioTrack?: AudioTrackOption;
  availableAudioTracks?: AudioTrackOption[];
  language: LanguageCode;
  defaultQuality?: VideoQualityPref;
  defaultSubtitle?: SubtitlePref;
  autoplayNext?: boolean;
  isMinimized?: boolean;
  onToggleMinimize?: () => void;
  onSaveProgress: (
    mediaId: string,
    currentTimeSec: number,
    durationSec: number,
    episodeId?: string
  ) => void;
  onClose: () => void;
  showTanzaniaAds?: boolean;
}

const QUALITIES = ['Auto', '1080p', '720p', '480p', '360p'] as const;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

interface TimedCaptionCue {
  startSec: number;
  endSec: number;
  text: string;
}

function formatTimecode(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${pad(m)}:${pad(s)}`;
}

interface ResolvedStream {
  kind: 'hls' | 'video' | 'iframe';
  url: string;
  rawUrl?: string;
  preferProxy?: boolean;
}

function toProxiedStreamUrl(rawUrl: string): string {
  return `/api/stream-proxy?url=${encodeURIComponent(rawUrl)}`;
}

function resolveStreamSource(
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

    // Bunny Stream iframe embed or /play/ URLs
    if (host.includes('mediadelivery.net')) {
      const embedPath = parsed.pathname.replace(/^\/play\//, '/embed/');
      const embedUrl = `https://iframe.mediadelivery.net${embedPath}?autoplay=true&preload=true`;
      return { kind: 'iframe', url: embedUrl };
    }

    // YouTube / YouTube No-Cookie support
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v) {
        return { kind: 'iframe', url: `https://www.youtube.com/embed/${v}?autoplay=1&rel=0` };
      }
      if (pathLower.startsWith('/embed/') || pathLower.startsWith('/shorts/')) {
        const vidId = pathLower.startsWith('/shorts/')
          ? parsed.pathname.split('/')[2]
          : null;
        return {
          kind: 'iframe',
          url: vidId ? `https://www.youtube.com/embed/${vidId}?autoplay=1&rel=0` : cleanUrl,
        };
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1);
      if (id) {
        return { kind: 'iframe', url: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0` };
      }
    }

    // Vimeo support
    if (host.includes('vimeo.com')) {
      const id = parsed.pathname.split('/').filter(Boolean).pop();
      if (id && /^\d+$/.test(id)) {
        return { kind: 'iframe', url: `https://player.vimeo.com/video/${id}?autoplay=1` };
      }
    }

    // Dailymotion support
    if (host.includes('dailymotion.com') || host === 'dai.ly') {
      const id =
        host === 'dai.ly'
          ? parsed.pathname.slice(1)
          : parsed.pathname.split('/video/')[1]?.split('_')[0];
      if (id) {
        return { kind: 'iframe', url: `https://www.dailymotion.com/embed/video/${encodeURIComponent(id)}?autoplay=1` };
      }
    }

    // Archive.org details page embed
    if (host.includes('archive.org') && pathLower.startsWith('/details/')) {
      const itemId = parsed.pathname.slice('/details/'.length).split('/')[0];
      if (itemId) {
        return { kind: 'iframe', url: `https://archive.org/embed/${encodeURIComponent(itemId)}` };
      }
    }

    // Explicit web-embed pages
    if (
      pathLower.includes('/embed/') ||
      pathLower.endsWith('.html') ||
      host.includes('player.')
    ) {
      return { kind: 'iframe', url: cleanUrl };
    }

    // Only proxy insecure HTTP streams (mixed-content restriction) or archive.org raw file URLs.
    // Bunny CDN (.b-cdn.net) MP4s support direct CORS + no-referrer playback, while .b-cdn.net HLS uses XHR and prefers proxy.
    const isBunnyCdn = host.endsWith('.b-cdn.net');
    const needsProxyForHotlinkOrHttp =
      parsed.protocol === 'http:' || host.endsWith('.archive.org');
    const isHlsManifest = pathLower.includes('.m3u8') || parsed.searchParams.get('format') === 'm3u8';

    // Direct-first for HTTPS HLS manifests (proxy-first for Bunny CDN HLS since XHR sends document Referer -> 403)
    if (isHlsManifest) {
      const preferHlsProxy = needsProxyForHotlinkOrHttp || isBunnyCdn;
      return {
        kind: 'hls',
        url: preferHlsProxy ? toProxiedStreamUrl(cleanUrl) : cleanUrl,
        rawUrl: cleanUrl,
        preferProxy: preferHlsProxy,
      };
    }

    // Direct-first for HTTPS mp4/webm/mkv/mov/m4v/ts/ogg video files
    return {
      kind: 'video',
      url: needsProxyForHotlinkOrHttp ? toProxiedStreamUrl(cleanUrl) : cleanUrl,
      rawUrl: cleanUrl,
      preferProxy: needsProxyForHotlinkOrHttp,
    };
  } catch {
    return null;
  }
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  item,
  episodeId,
  initialTimeSec = 0,
  selectedAudioTrack,
  availableAudioTracks = [],
  language,
  defaultQuality = 'Auto',
  defaultSubtitle: _defaultSubtitle,
  autoplayNext = true,
  isMinimized = false,
  onToggleMinimize,
  onSaveProgress,
  onClose,
  showTanzaniaAds = false,
}) => {
  const t = UI_COPY[language].player;
  const { showAdsterraAds } = useViewerRegion();
  const [activeAdBreak, setActiveAdBreak] = useState<{
    quarter: number;
    label: string;
    nonce: number;
  } | null>(() =>
    showAdsterraAds
      ? { quarter: 0, label: language === 'sw' ? 'Mwanzo' : 'Start', nonce: 1 }
      : null
  );
  const [adBreakSettings, setAdBreakSettings] = useState<AdBreakSettings | undefined>(undefined);
  const [upcomingAdBreakCountdown, setUpcomingAdBreakCountdown] = useState<number | null>(null);
  const vastActive = Boolean(activeAdBreak);
  const triggeredQuarterBreaksRef = useRef<Set<number>>(new Set());
  const seededInitialBreaksRef = useRef<boolean>(false);
  const introAutoSkippedRef = useRef<boolean>(false);
  const pendingSeekAfterAdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!showAdsterraAds) return;
    let alive = true;
    fetchPublicAdConfig().then((cfg) => {
      if (alive) setAdBreakSettings(cfg.settings);
    });
    return () => {
      alive = false;
    };
  }, [showAdsterraAds]);
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [activeTrack, setActiveTrack] = useState<AudioTrackOption | undefined>(
    selectedAudioTrack || availableAudioTracks[0]
  );

  const versionEpisodes = useMemo(
    () =>
      activeTrack?.episodes && activeTrack.episodes.length > 0
        ? activeTrack.episodes
        : item.episodes || [],
    [activeTrack?.episodes, item.episodes]
  );

  const [activeEpisodeId, setActiveEpisodeId] = useState<string | undefined>(
    episodeId || versionEpisodes[0]?.id
  );

  const activeEpisodeIndex = useMemo(() => {
    if (versionEpisodes.length === 0) return -1;
    const idx = versionEpisodes.findIndex((ep) => ep.id === activeEpisodeId);
    return idx >= 0 ? idx : 0;
  }, [activeEpisodeId, versionEpisodes]);

  const activeEpisode = useMemo(
    () => (activeEpisodeIndex >= 0 ? versionEpisodes[activeEpisodeIndex] : undefined),
    [activeEpisodeIndex, versionEpisodes]
  );

  const hasPrevEpisode = activeEpisodeIndex > 0;
  const hasNextEpisode = Boolean(
    versionEpisodes.length > 0 &&
      activeEpisodeIndex >= 0 &&
      activeEpisodeIndex < versionEpisodes.length - 1
  );

  const [autoNextEnabled, setAutoNextEnabled] = useState<boolean>(autoplayNext);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setOfflineBlobUrl(null);

    getOfflinePlayableBlobUrl(item.id, activeEpisodeId).then((url) => {
      if (!url) return;
      if (!active) {
        URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setOfflineBlobUrl(url);
    });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [item.id, activeEpisodeId]);

  const resolvedStream = useMemo(() => {
    if (offlineBlobUrl) {
      return {
        kind: 'video' as const,
        url: offlineBlobUrl,
        rawUrl: undefined,
        preferProxy: false,
      };
    }
    const targetUrl = activeEpisode?.streamUrl || activeTrack?.streamUrl || item.streamUrl;
    return resolveStreamSource(
      targetUrl,
      activeTrack?.bunnyLibraryId || item.bunnyLibraryId,
      activeTrack?.bunnyVideoId || item.bunnyVideoId
    );
  }, [activeEpisode?.streamUrl, activeTrack, item.bunnyLibraryId, item.bunnyVideoId, item.streamUrl, offlineBlobUrl]);

  const fallbackDurationSec = (activeEpisode?.durationMinutes || item.durationMinutes) * 60;
  const [videoDurationSec, setVideoDurationSec] = useState<number>(fallbackDurationSec);
  const totalDurationSec =
    (resolvedStream?.kind === 'video' || resolvedStream?.kind === 'hls') && videoDurationSec > 0
      ? videoDurationSec
      : fallbackDurationSec;

  const [currentTime, setCurrentTime] = useState<number>(
    Math.min(initialTimeSec, Math.max(0, fallbackDurationSec - 5))
  );
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(85);
  const [quality, setQuality] = useState<string>(defaultQuality);
  const [hlsLevels, setHlsLevels] = useState<{ label: string; index: number }[]>([]);
  const [playbackSpeed, setPlaybackSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [subtitleLang, setSubtitleLang] = useState<SubtitlePref>('off');
  const [serverCaptions, setServerCaptions] = useState<TimedCaptionCue[]>([]);
  const [shortcutFeedback, setShortcutFeedback] = useState<string | null>(null);

  const [openMenu, setOpenMenu] = useState<'none' | 'cc' | 'settings' | 'episodes' | 'audio'>('none');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [hoverTime, setHoverTime] = useState<{ sec: number; pct: number } | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [fallbackAttempted, setFallbackAttempted] = useState(false);
  const [useHlsSiblingFallback, setUseHlsSiblingFallback] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [isBuffering, setIsBuffering] = useState(true);
  const [bufferPercent, setBufferPercent] = useState(1);
  const [bufferBoostEnabled, setBufferBoostEnabled] = useState(true);
  const [measuredMbps, setMeasuredMbps] = useState<number | null>(null);
  const [measuredRttMs, setMeasuredRttMs] = useState<number | null>(null);
  const [bufferedAheadSec, setBufferedAheadSec] = useState<number>(0);
  const [isBoostPrefetching, setIsBoostPrefetching] = useState(false);
  const [isNativePip, setIsNativePip] = useState(false);
  const [netStatusTick, setNetStatusTick] = useState(0);
  const idleTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const hlsRecoverAttemptsRef = useRef(0);
  const pendingSeekSecRef = useRef<number | null>(null);
  const playReportedRef = useRef<string | null>(null);
  const bufferBoostRef = useRef(bufferBoostEnabled);
  bufferBoostRef.current = bufferBoostEnabled;
  const prefetchedRangesRef = useRef<Set<string>>(new Set());
  const disabledPrefetchUrlsRef = useRef<Set<string>>(new Set());

  // Tanzania-only in-player ad overlay: appears on first play OR pause, disappears immediately on unpause
  const [playerAdVisible, setPlayerAdVisible] = useState(false);
  const hasStartedPlaybackAdRef = useRef(false);
  const wasPausedForAdRef = useRef(false);

  useEffect(() => {
    hasStartedPlaybackAdRef.current = false;
    wasPausedForAdRef.current = false;
    setPlayerAdVisible(false);
  }, [item.id, activeEpisodeId]);

  const handlePlayerAdOnPlay = useCallback(() => {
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

  const handlePlayerAdOnPause = useCallback(() => {
    if (!showTanzaniaAds || videoError) return;
    if (!hasStartedPlaybackAdRef.current) {
      hasStartedPlaybackAdRef.current = true;
    }
    wasPausedForAdRef.current = true;
    setPlayerAdVisible(true);
  }, [showTanzaniaAds, videoError]);

  useEffect(() => {
    if (showTanzaniaAds && resolvedStream?.kind === 'iframe') {
      handlePlayerAdOnPlay();
    }
  }, [handlePlayerAdOnPlay, resolvedStream?.kind, showTanzaniaAds]);

  const smartBreakPercentages = useMemo(
    () => (showAdsterraAds ? getSmartAdBreakPercentages(totalDurationSec, adBreakSettings) : []),
    [showAdsterraAds, totalDurationSec, adBreakSettings]
  );

  // Seed already-passed smart breaks when resuming halfway through a video
  useEffect(() => {
    if (seededInitialBreaksRef.current || smartBreakPercentages.length === 0) return;
    seededInitialBreaksRef.current = true;
    if (initialTimeSec > 0) {
      smartBreakPercentages.forEach((pct) => {
        if (initialTimeSec >= totalDurationSec * (pct / 100)) {
          triggeredQuarterBreaksRef.current.add(pct);
        }
      });
    }
  }, [initialTimeSec, totalDurationSec, smartBreakPercentages]);

  // Reset ad breaks cleanly when switching movie or episode
  const adBreakResetKeyRef = useRef(`${item.id}:${activeEpisodeId || ''}`);
  useEffect(() => {
    const nextKey = `${item.id}:${activeEpisodeId || ''}`;
    if (adBreakResetKeyRef.current === nextKey) return;
    adBreakResetKeyRef.current = nextKey;
    triggeredQuarterBreaksRef.current.clear();
    seededInitialBreaksRef.current = false;
    introAutoSkippedRef.current = false;
    pendingSeekAfterAdRef.current = null;
    setUpcomingAdBreakCountdown(null);
    if (showAdsterraAds) {
      setActiveAdBreak({
        quarter: 0,
        label: language === 'sw' ? 'Mwanzo' : 'Start',
        nonce: Date.now(),
      });
    } else {
      setActiveAdBreak(null);
    }
  }, [item.id, activeEpisodeId, showAdsterraAds, language]);

  const maybeTriggerQuarterAdBreak = useCallback(
    (timeSec: number) => {
      if (!showAdsterraAds || isMinimized || activeAdBreak) {
        setUpcomingAdBreakCountdown((prev) => (prev === null ? prev : null));
        return;
      }
      if (smartBreakPercentages.length === 0 || !Number.isFinite(totalDurationSec)) {
        setUpcomingAdBreakCountdown((prev) => (prev === null ? prev : null));
        return;
      }
      let nextCountdown: number | null = null;
      for (const pct of smartBreakPercentages) {
        if (triggeredQuarterBreaksRef.current.has(pct)) continue;
        const cueSec = totalDurationSec * (pct / 100);
        if (timeSec >= cueSec && timeSec - cueSec <= 25) {
          triggeredQuarterBreaksRef.current.add(pct);
          setUpcomingAdBreakCountdown(null);
          if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
          }
          setIsPlaying(false);
          const mins = Math.floor(cueSec / 60);
          const secs = Math.floor(cueSec % 60);
          setActiveAdBreak({
            quarter: pct,
            label: `${pct}% · ${mins}:${String(secs).padStart(2, '0')}`,
            nonce: Date.now(),
          });
          return;
        }
        const remaining = cueSec - timeSec;
        if (remaining > 0 && remaining <= 5) {
          nextCountdown = Math.ceil(remaining);
        }
      }
      setUpcomingAdBreakCountdown((prev) => (prev === nextCountdown ? prev : nextCountdown));
    },
    [showAdsterraAds, isMinimized, activeAdBreak, totalDurationSec, smartBreakPercentages]
  );

  // Pause main movie while any pre-roll or mid-roll quarter ad break is active
  useEffect(() => {
    if (!vastActive) return;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
  }, [vastActive]);

  const handleVastComplete = useCallback(() => {
    const resumeTarget = pendingSeekAfterAdRef.current;
    pendingSeekAfterAdRef.current = null;
    setActiveAdBreak(null);
    if (resumeTarget !== null && Number.isFinite(resumeTarget)) {
      const clamped = Math.min(totalDurationSec, Math.max(0, resumeTarget));
      setCurrentTime(clamped);
      pendingSeekSecRef.current = clamped;
      const remotePlayer = remotePlayerRef.current;
      const remoteController = remoteControllerRef.current;
      if (remotePlayer?.isConnected && remoteController) {
        remotePlayer.currentTime = clamped;
        remoteController.seek();
      } else if (videoRef.current) {
        try {
          videoRef.current.currentTime = clamped;
        } catch {
          // Ignore if metadata not ready yet (pendingSeekSecRef handles it on loadedmetadata)
        }
      }
    }
    setIsPlaying(true);
    if (videoRef.current && videoRef.current.paused) {
      videoRef.current.play().catch(() => {});
    }
  }, [totalDurationSec]);

  const pipSupported =
    typeof document !== 'undefined' &&
    Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled);

  const networkQuality: NetworkQualitySnapshot = useMemo(() => {
    void netStatusTick;
    return getNetworkQualitySnapshot(measuredMbps, measuredRttMs);
  }, [measuredMbps, measuredRttMs, netStatusTick]);

  // Google Cast & Apple AirPlay TV casting state
  const [castReady, setCastReady] = useState(false);
  const [castState, setCastState] = useState<GoogleCastConnectionState>('UNAVAILABLE');
  const [castDeviceName, setCastDeviceName] = useState<string | null>(null);
  const [isCastingRemote, setIsCastingRemote] = useState(false);
  const [airplayAvailable, setAirplayAvailable] = useState(false);
  const [isAirPlayActive, setIsAirPlayActive] = useState(false);
  const remotePlayerRef = useRef<RemotePlayerLike | null>(null);
  const remoteControllerRef = useRef<RemotePlayerControllerLike | null>(null);
  const lastCastedUrlRef = useRef<string | null>(null);

  // Real aspect-ratio / orientation detection from video metadata + provider fallback
  const fallbackAspect: '16:9' | '9:16' =
    item.videoAspectRatio === '9:16' || item.contentType === 'short_drama' ? '9:16' : '16:9';
  const [detectedDimensions, setDetectedDimensions] = useState<{ w: number; h: number } | null>(null);
  const effectiveOrientation = useMemo<'landscape' | 'portrait' | 'square'>(() => {
    if (detectedDimensions && detectedDimensions.w > 0 && detectedDimensions.h > 0) {
      const ratio = detectedDimensions.w / detectedDimensions.h;
      if (ratio < 0.85) return 'portrait';
      if (ratio <= 1.15) return 'square';
      return 'landscape';
    }
    return fallbackAspect === '9:16' ? 'portrait' : 'landscape';
  }, [detectedDimensions, fallbackAspect]);

  const isPortraitVideo = effectiveOrientation === 'portrait';

  useEffect(() => {
    setDetectedDimensions(null);
  }, [item.id, activeEpisodeId]);

  const reportTelemetry = (type: 'play' | 'playback_error', detail?: string) => {
    try {
      let tz = '';
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {
        tz = '';
      }
      fetch('/api/telemetry/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, mediaId: item.id, detail, timezone: tz }),
      }).catch(() => {});
    } catch {
      // Non-fatal telemetry
    }
  };

  useEffect(() => {
    const key = `${item.id}:${activeEpisodeId || 'main'}`;
    if (playReportedRef.current !== key) {
      playReportedRef.current = key;
      reportTelemetry('play');
      const matchedEp = item.episodes?.find((ep) => ep.id === activeEpisodeId);
      trackContentWatchStart(
        item,
        matchedEp?.titleEn || matchedEp?.titleSw,
        activeTrack?.versionLabel || activeTrack?.languageName || item.language
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, activeEpisodeId]);

  // Embedded intro / ad skip: only show Skip Ad when actually playing Swahili audio;
  // remove Skip Ad completely when playing the English/original main-language track of Swahili content
  const adConfig = item.adConfig;
  const isPlayingSwahiliTrack = activeTrack
    ? Boolean(activeTrack.isSwahiliNarrated || activeTrack.id === 'sw')
    : Boolean(
        item.swahiliNarrated ||
        item.language.toLowerCase() === 'swahili' ||
        /swahili/i.test(item.categoryLabel || '')
      );
  const isSwahiliContentOnMainAudio =
    Boolean(item.swahiliNarrated || /swahili/i.test(item.categoryLabel || '')) &&
    Boolean(activeTrack && !activeTrack.isSwahiliNarrated && activeTrack.id !== 'sw');
  const isSwahiliMovie = item.kind === 'movie' && isPlayingSwahiliTrack;
  const hasCustomAdConfig = Boolean(adConfig?.hasEmbeddedAd);
  const hasEmbeddedAd =
    !isSwahiliContentOnMainAudio && (hasCustomAdConfig || isSwahiliMovie);
  const adSkipTargetSec =
    adConfig?.skipTargetSeconds && adConfig.skipTargetSeconds > 0 ? adConfig.skipTargetSeconds : 330;
  const adSkipWindowSec =
    hasCustomAdConfig && adConfig?.skipWindowSeconds && adConfig.skipWindowSeconds > 0
      ? adConfig.skipWindowSeconds
      : adSkipTargetSec;
  const hasEnoughDurationToSkip =
    videoDurationSec > 0
      ? videoDurationSec > adSkipTargetSec + 5
      : fallbackDurationSec === 0 || fallbackDurationSec > adSkipTargetSec + 5;
  const showSkipAd =
    hasEmbeddedAd &&
    resolvedStream?.kind !== 'iframe' &&
    !videoError &&
    currentTime >= 0 &&
    currentTime <= adSkipWindowSec &&
    hasEnoughDurationToSkip;

  const showShortcutBadge = (label: string) => {
    setShortcutFeedback(label);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setShortcutFeedback(null), 1100);
  };

  const handleSkipEmbeddedAd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const targetSec = adSkipTargetSec;
    pendingSeekSecRef.current = targetSec;
    setCurrentTime(targetSec);
    setIsPlaying(true);
    const video = videoRef.current;
    if (video && isHtmlVideo) {
      if (video.readyState >= 1) {
        video.currentTime = targetSec;
        pendingSeekSecRef.current = null;
      }
      video.play().catch(() => {});
    }
    showShortcutBadge(
      language === 'sw'
        ? `Imeruka hadi ${formatTimecode(targetSec)}`
        : `Skipped Ad to ${formatTimecode(targetSec)}`
    );
  };

  const switchEpisodeByIndex = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= versionEpisodes.length) return;
    const ep = versionEpisodes[nextIdx];
    pendingSeekSecRef.current = 0;
    setActiveEpisodeId(ep.id);
    setCurrentTime(0);
    setIsPlaying(true);
    setOpenMenu('none');
  };

  useEffect(() => {
    setVideoError(false);
    setUseProxyFallback(Boolean(resolvedStream?.preferProxy));
    setFallbackAttempted(false);
    setUseHlsSiblingFallback(false);
    hlsRecoverAttemptsRef.current = 0;
    setHlsLevels([]);
    const isMediaStream = resolvedStream?.kind === 'hls' || resolvedStream?.kind === 'video';
    setIsBuffering(Boolean(isMediaStream));
    if (!resolvedStream) setIsPlaying(false);
    setBufferPercent(4);
  }, [resolvedStream]);

  // Smooth progressive feedback (1% -> 95%) while waiting for network packets so user sees active loading
  useEffect(() => {
    if (!isBuffering || videoError || resolvedStream?.kind === 'iframe') return;
    const timer = window.setInterval(() => {
      setBufferPercent((prev) => {
        if (prev >= 94) return prev;
        const step = prev < 35 ? 6 : prev < 70 ? 4 : 2;
        return Math.min(94, prev + step);
      });
    }, 280);
    return () => window.clearInterval(timer);
  }, [isBuffering, videoError, resolvedStream?.kind]);

  const effectiveStreamKind = useMemo(() => {
    if (!resolvedStream) return undefined;
    if (useHlsSiblingFallback) return 'hls' as const;
    return resolvedStream.kind;
  }, [resolvedStream, useHlsSiblingFallback]);

  const bunnySiblingM3u8 = useMemo(() => {
    const raw = resolvedStream?.rawUrl;
    if (!raw || !raw.includes('b-cdn.net')) return undefined;
    if (/\/play_\d+p\.mp4(\?.*)?$/i.test(raw)) {
      return raw.replace(/\/play_\d+p\.mp4(\?.*)?$/i, '/playlist.m3u8$1');
    }
    return undefined;
  }, [resolvedStream?.rawUrl]);

  const effectiveMediaUrl = useMemo(() => {
    if (!resolvedStream) return undefined;
    if (resolvedStream.kind === 'iframe') return resolvedStream.url;
    if (useHlsSiblingFallback && bunnySiblingM3u8) {
      return useProxyFallback ? toProxiedStreamUrl(bunnySiblingM3u8) : bunnySiblingM3u8;
    }
    if (resolvedStream.rawUrl) {
      return useProxyFallback ? toProxiedStreamUrl(resolvedStream.rawUrl) : resolvedStream.rawUrl;
    }
    return resolvedStream.url;
  }, [bunnySiblingM3u8, resolvedStream, useHlsSiblingFallback, useProxyFallback]);

  const updateBufferFromVideo = (v: HTMLVideoElement) => {
    if (v.buffered && v.buffered.length > 0) {
      const now = v.currentTime || 0;
      let maxAhead = 0;
      for (let i = 0; i < v.buffered.length; i += 1) {
        if (v.buffered.end(i) >= now) {
          const ahead = v.buffered.end(i) - now;
          if (ahead > maxAhead) maxAhead = ahead;
          const pct = Math.min(99, Math.max(12, Math.round((ahead / 4) * 100)));
          setBufferPercent((prev) => Math.max(prev, pct));
          break;
        }
      }
      setBufferedAheadSec(Math.max(0, Math.round(maxAhead)));
    } else {
      setBufferedAheadSec(0);
    }
  };

  // Fetch server-generated Auto-Caption track in any of the 10 supported international languages
  useEffect(() => {
    if (subtitleLang === 'off') {
      setServerCaptions([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/captions/track/${encodeURIComponent(item.id)}/${encodeURIComponent(subtitleLang)}`)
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
  }, [item.id, subtitleLang]);

  // Attach HLS.js for direct-first .m3u8 playback with fast prefetch and automatic proxy fallback
  useEffect(() => {
    const video = videoRef.current;
    if (!video || effectiveStreamKind !== 'hls' || !effectiveMediaUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setIsBuffering(true);
    setBufferPercent((p) => Math.max(p, 8));

    if (Hls.isSupported()) {
      const hls = new Hls(getAdaptiveHlsConfig(false, bufferBoostRef.current));
      hlsRef.current = hls;
      hls.loadSource(effectiveMediaUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_LOADING, () => {
        setIsBuffering(true);
        setBufferPercent((p) => Math.max(p, 15));
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        hlsRecoverAttemptsRef.current = 0;
        setBufferPercent((p) => Math.max(p, 42));
        if (data.levels?.length) {
          const firstLvl = data.levels[0];
          if (firstLvl?.width && firstLvl?.height) {
            setDetectedDimensions({ w: firstLvl.width, h: firstLvl.height });
          }
          const parsedLevels = data.levels
            .map((lvl, index) => ({
              label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)}k`,
              index,
              height: lvl.height || 0,
            }))
            .sort((a, b) => b.height - a.height)
            .map(({ label, index }) => ({ label, index }));
          setHlsLevels([{ label: 'Auto', index: -1 }, ...parsedLevels]);
        }
        const autoIntroSkipSec =
          item.adConfig?.hasEmbeddedAd &&
          (item.adConfig.skipTargetSeconds || 0) > 0 &&
          (item.adConfig.skipTargetSeconds || 0) <= 45
            ? item.adConfig.skipTargetSeconds
            : 0;
        const resumeTarget =
          pendingSeekSecRef.current !== null
            ? pendingSeekSecRef.current
            : initialTimeSec > 0
            ? initialTimeSec
            : autoIntroSkipSec;
        if (resumeTarget > 0) {
          video.currentTime = resumeTarget;
          pendingSeekSecRef.current = null;
          if (
            autoIntroSkipSec > 0 &&
            resumeTarget === autoIntroSkipSec &&
            !introAutoSkippedRef.current
          ) {
            introAutoSkippedRef.current = true;
            showShortcutBadge(
              language === 'sw'
                ? `Intro imerukwa hadi 0:${String(Math.round(autoIntroSkipSec)).padStart(2, '0')}`
                : `Skipped intro to 0:${String(Math.round(autoIntroSkipSec)).padStart(2, '0')}`
            );
          }
        }
        video.play().catch(() => {
          setIsPlaying(false);
        });
      });

      hls.on(Hls.Events.FRAG_LOADING, () => {
        setBufferPercent((p) => Math.max(p, 60));
      });

      hls.on(Hls.Events.FRAG_LOADED, (_evt, data) => {
        hlsRecoverAttemptsRef.current = 0;
        setBufferPercent((p) => Math.max(p, 88));
        const stats = data?.frag?.stats;
        const loaded = stats?.loaded || 0;
        const loadingStart = stats?.loading?.start || 0;
        const loadingEnd = stats?.loading?.end || 0;
        const elapsedMs = loadingEnd > loadingStart ? loadingEnd - loadingStart : 0;
        if (loaded > 16 * 1024 && elapsedMs >= 8) {
          const fragMbps = (loaded * 8) / (elapsedMs * 1000);
          if (Number.isFinite(fragMbps) && fragMbps > 0.05) {
            setMeasuredMbps((prev) =>
              prev !== null ? Number((prev * 0.55 + fragMbps * 0.45).toFixed(1)) : Number(fragMbps.toFixed(1))
            );
          }
        }
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          setDetectedDimensions({ w: video.videoWidth, h: video.videoHeight });
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          const httpStatus = data.response?.code;
          if (httpStatus === 401 || httpStatus === 403) {
            if (!fallbackAttempted && resolvedStream?.rawUrl) {
              hls.destroy();
              hlsRef.current = null;
              hlsRecoverAttemptsRef.current = 0;
              setBufferPercent(20);
              setFallbackAttempted(true);
              setUseProxyFallback(true);
              setIsPlaying(true);
              return;
            }
          }
          if (hlsRecoverAttemptsRef.current < 2) {
            hlsRecoverAttemptsRef.current += 1;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              setIsBuffering(true);
              hls.startLoad();
              return;
            }
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              setIsBuffering(true);
              hls.recoverMediaError();
              return;
            }
          }
          if (!fallbackAttempted && resolvedStream?.rawUrl) {
            hls.destroy();
            hlsRef.current = null;
            hlsRecoverAttemptsRef.current = 0;
            setBufferPercent(20);
            setFallbackAttempted(true);
            setUseProxyFallback((prev) => !prev);
            setIsPlaying(true);
            return;
          }
          setIsBuffering(false);
          setVideoError(true);
        }
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = effectiveMediaUrl;
      video.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      setIsBuffering(false);
      setVideoError(true);
    }
    return undefined;
  }, [effectiveMediaUrl, effectiveStreamKind, fallbackAttempted, initialTimeSec, resolvedStream, retryNonce]);

  const runNetworkProbe = useCallback(async () => {
    const sample = await measureNetworkProbe();
    if (sample) {
      setMeasuredMbps((prev) =>
        prev !== null ? Number((prev * 0.5 + sample.mbps * 0.5).toFixed(1)) : sample.mbps
      );
      setMeasuredRttMs(sample.rttMs);
    }
    setNetStatusTick((t) => t + 1);
  }, []);

  // Real-time Network Quality monitoring via browser NetworkInformation + live probe
  useEffect(() => {
    runNetworkProbe();
    const interval = window.setInterval(() => {
      if (navigator.onLine) runNetworkProbe();
    }, 25000);

    const onNetChange = () => {
      setNetStatusTick((t) => t + 1);
      if (navigator.onLine) runNetworkProbe();
    };

    window.addEventListener('online', onNetChange);
    window.addEventListener('offline', onNetChange);
    const conn = getNavigatorConnection();
    conn?.addEventListener?.('change', onNetChange);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onNetChange);
      window.removeEventListener('offline', onNetChange);
      conn?.removeEventListener?.('change', onNetChange);
    };
  }, [runNetworkProbe]);

  // Apply Buffer Speed Booster dynamically to active HLS.js instance
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls) return;
    const cfg = getAdaptiveHlsConfig(false, bufferBoostEnabled);
    Object.assign(hls.config, cfg);
    if (bufferBoostEnabled) {
      try {
        hls.startLoad();
      } catch {
        // Ignore if not attached
      }
    }
  }, [bufferBoostEnabled]);

  // Reset MP4 boost prefetch tracking on source switch
  useEffect(() => {
    prefetchedRangesRef.current.clear();
    setBufferedAheadSec(0);
  }, [effectiveMediaUrl]);

  // MP4 Range Pre-warming Buffer Booster (downloads upcoming 1.25 MB chunks ahead of playhead)
  useEffect(() => {
    if (
      !bufferBoostEnabled ||
      effectiveStreamKind !== 'video' ||
      !effectiveMediaUrl ||
      Boolean(offlineBlobUrl) ||
      videoError ||
      isCastingRemote
    ) {
      setIsBoostPrefetching(false);
      return undefined;
    }

    if (disabledPrefetchUrlsRef.current.has(effectiveMediaUrl)) {
      return undefined;
    }

    const controller = new AbortController();
    let active = true;

    const tickPrefetch = async () => {
      const video = videoRef.current;
      if (!active || !video || video.readyState < 1 || !Number.isFinite(video.duration) || video.duration <= 5) {
        return;
      }
      if (disabledPrefetchUrlsRef.current.has(effectiveMediaUrl)) return;

      const now = video.currentTime || 0;
      let bufEnd = now;
      for (let i = 0; i < video.buffered.length; i += 1) {
        if (video.buffered.start(i) <= now + 1 && video.buffered.end(i) > bufEnd) {
          bufEnd = video.buffered.end(i);
        }
      }
      const ahead = bufEnd - now;
      if (ahead >= 24) {
        if (active) setIsBoostPrefetching(false);
        return;
      }

      const estimatedBitrateBps =
        measuredMbps && measuredMbps > 0.5
          ? Math.min(3_200_000, Math.max(450_000, measuredMbps * 200_000))
          : 900_000;
      const bytesPerSec = estimatedBitrateBps / 8;
      const chunkSize = 1024 * 1024;
      const approxStartByte = Math.floor((bufEnd * bytesPerSec) / chunkSize) * chunkSize;
      const rangeKey = `${effectiveMediaUrl}:${approxStartByte}`;
      if (prefetchedRangesRef.current.has(rangeKey) || prefetchedRangesRef.current.size > 24) {
        return;
      }
      prefetchedRangesRef.current.add(rangeKey);
      if (active) setIsBoostPrefetching(true);
      const result = await prefetchStreamBoostChunk(
        effectiveMediaUrl,
        approxStartByte,
        chunkSize,
        controller.signal
      );
      if (!active) return;
      setIsBoostPrefetching(false);
      if (result.ok && typeof result.mbps === 'number') {
        setMeasuredMbps((prev) =>
          prev !== null ? Number((prev * 0.55 + result.mbps! * 0.45).toFixed(1)) : result.mbps!
        );
      } else if (!result.ok) {
        disabledPrefetchUrlsRef.current.add(effectiveMediaUrl);
      }
    };

    const timer = window.setInterval(tickPrefetch, 3500);
    const warmupTimer = window.setTimeout(tickPrefetch, 900);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.clearTimeout(warmupTimer);
      setIsBoostPrefetching(false);
    };
  }, [
    bufferBoostEnabled,
    effectiveMediaUrl,
    effectiveStreamKind,
    isCastingRemote,
    measuredMbps,
    offlineBlobUrl,
    videoError,
  ]);

  // Monitor native browser Picture-in-Picture events
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    const onEnterPip = () => setIsNativePip(true);
    const onLeavePip = () => setIsNativePip(false);
    video.addEventListener('enterpictureinpicture', onEnterPip);
    video.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnterPip);
      video.removeEventListener('leavepictureinpicture', onLeavePip);
    };
  }, [effectiveMediaUrl, effectiveStreamKind, retryNonce]);

  const handleToggleBufferBoost = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setBufferBoostEnabled((prev) => {
      const next = !prev;
      showShortcutBadge(
        next
          ? language === 'sw'
            ? 'Kasi ya Buffer: IMEWASHWA (60s)'
            : 'Buffer Boost ON · 60s Prefetch'
          : language === 'sw'
          ? 'Kasi ya Buffer: Kawaida'
          : 'Standard Buffering'
      );
      return next;
    });
  };

  const handleTogglePiP = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setOpenMenu('none');

    if (isMinimized) {
      if (document.pictureInPictureElement) {
        try {
          await document.exitPictureInPicture();
        } catch {
          // Ignore
        }
      }
      onToggleMinimize?.();
      return;
    }

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore
      }
    }

    // Activate floating in-app PiP mini-player so users can browse AND scrub the interactive timeline
    onToggleMinimize?.();
  };

  const handleTriggerNativePipOnly = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!pipSupported || !video) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else if (video.readyState >= 1) {
        await video.requestPictureInPicture();
      }
    } catch {
      showShortcutBadge(
        language === 'sw' ? 'PiP ya dirisha haikubaliwi hapa' : 'Browser PiP blocked — using mini-player'
      );
    }
  };

  const revealHud = () => {
    setHudVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (isPlaying && openMenu === 'none') {
        setHudVisible(false);
      }
    }, 3000);
  };

  useEffect(() => {
    revealHud();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, openMenu]);

  const isHtmlVideo = effectiveStreamKind === 'video' || effectiveStreamKind === 'hls';

  // Resolve public HTTPS URL suitable for external Chromecast / AirPlay receivers
  const castableMediaUrl = useMemo(() => {
    if (resolvedStream?.kind === 'iframe') return undefined;
    if (useHlsSiblingFallback && bunnySiblingM3u8) return bunnySiblingM3u8;
    if (resolvedStream?.rawUrl) return resolvedStream.rawUrl;
    if (effectiveMediaUrl && !effectiveMediaUrl.startsWith('blob:')) return effectiveMediaUrl;
    return undefined;
  }, [bunnySiblingM3u8, effectiveMediaUrl, resolvedStream, useHlsSiblingFallback]);

  const castMediaTitle = useMemo(
    () =>
      activeEpisode
        ? `${item.title} — S${activeEpisode.season}·E${activeEpisode.number}: ${
            language === 'sw' ? activeEpisode.titleSw : activeEpisode.titleEn
          }`
        : item.title,
    [activeEpisode, item.title, language]
  );

  // Google Cast SDK lifecycle + RemotePlayer state sync
  useEffect(() => {
    return ensureGoogleCastInitialized((ready) => {
      setCastReady(ready);
    });
  }, []);

  useEffect(() => {
    if (!castReady) return undefined;
    const ctx = getGoogleCastContext();
    const framework = window.cast?.framework;
    const eventTypes = framework?.CastContextEventType;
    if (!ctx || !eventTypes) return undefined;

    const syncCastState = () => {
      const raw = String(ctx.getCastState() || 'NO_DEVICES_AVAILABLE') as GoogleCastConnectionState;
      setCastState(raw);
      const session = ctx.getCurrentSession();
      if (raw === 'CONNECTED' && session) {
        setIsCastingRemote(true);
        setCastDeviceName(session.getCastDevice?.()?.friendlyName || 'Chromecast TV');
      } else if (raw !== 'CONNECTED') {
        setIsCastingRemote(false);
        setCastDeviceName(null);
        lastCastedUrlRef.current = null;
      }
    };

    syncCastState();
    ctx.addEventListener(eventTypes.CAST_STATE_CHANGED, syncCastState);
    ctx.addEventListener(eventTypes.SESSION_STATE_CHANGED, syncCastState);

    let cleanupController: (() => void) | undefined;
    if (framework?.RemotePlayer && framework?.RemotePlayerController && framework?.RemotePlayerEventType) {
      const player = new framework.RemotePlayer();
      const controller = new framework.RemotePlayerController(player);
      remotePlayerRef.current = player;
      remoteControllerRef.current = controller;

      const ev = framework.RemotePlayerEventType;
      const onRemoteConnected = () => {
        if (player.isConnected) {
          setIsCastingRemote(true);
          const s = ctx.getCurrentSession();
          setCastDeviceName(s?.getCastDevice?.()?.friendlyName || 'Chromecast TV');
          videoRef.current?.pause();
        } else {
          setIsCastingRemote(false);
          setCastDeviceName(null);
          lastCastedUrlRef.current = null;
        }
      };
      const onRemotePaused = () => {
        if (player.isConnected) setIsPlaying(!player.isPaused);
      };
      const onRemoteTime = () => {
        if (player.isConnected && Number.isFinite(player.currentTime)) {
          setCurrentTime(player.currentTime);
        }
      };
      const onRemoteDuration = () => {
        if (player.isConnected && Number.isFinite(player.duration) && player.duration > 0) {
          setVideoDurationSec(player.duration);
        }
      };
      const onRemoteVol = () => {
        if (player.isConnected) {
          setIsMuted(Boolean(player.isMuted));
          if (typeof player.volumeLevel === 'number') {
            setVolume(Math.round(player.volumeLevel * 100));
          }
        }
      };

      controller.addEventListener(ev.IS_CONNECTED_CHANGED, onRemoteConnected);
      controller.addEventListener(ev.IS_PAUSED_CHANGED, onRemotePaused);
      controller.addEventListener(ev.CURRENT_TIME_CHANGED, onRemoteTime);
      controller.addEventListener(ev.DURATION_CHANGED, onRemoteDuration);
      controller.addEventListener(ev.VOLUME_LEVEL_CHANGED, onRemoteVol);
      controller.addEventListener(ev.IS_MUTED_CHANGED, onRemoteVol);

      if (player.isConnected) {
        onRemoteConnected();
      }

      cleanupController = () => {
        controller.removeEventListener(ev.IS_CONNECTED_CHANGED, onRemoteConnected);
        controller.removeEventListener(ev.IS_PAUSED_CHANGED, onRemotePaused);
        controller.removeEventListener(ev.CURRENT_TIME_CHANGED, onRemoteTime);
        controller.removeEventListener(ev.DURATION_CHANGED, onRemoteDuration);
        controller.removeEventListener(ev.VOLUME_LEVEL_CHANGED, onRemoteVol);
        controller.removeEventListener(ev.IS_MUTED_CHANGED, onRemoteVol);
        remotePlayerRef.current = null;
        remoteControllerRef.current = null;
      };
    }

    return () => {
      ctx.removeEventListener(eventTypes.CAST_STATE_CHANGED, syncCastState);
      ctx.removeEventListener(eventTypes.SESSION_STATE_CHANGED, syncCastState);
      cleanupController?.();
    };
  }, [castReady]);

  // Automatically load/update media onto active Google Cast session (including episode switches)
  useEffect(() => {
    if (!isCastingRemote || !castableMediaUrl) return;
    if (lastCastedUrlRef.current === castableMediaUrl) return;
    const ctx = getGoogleCastContext();
    const session = ctx?.getCurrentSession();
    if (!session) return;

    lastCastedUrlRef.current = castableMediaUrl;
    videoRef.current?.pause();
    loadMediaIntoCastSession(session, {
      url: castableMediaUrl,
      contentType: effectiveStreamKind === 'hls' ? 'application/x-mpegurl' : 'video/mp4',
      title: castMediaTitle,
      subtitle: language === 'sw' ? item.synopsisSw : item.synopsisEn,
      posterUrl: item.image || item.backdropImage,
      currentTimeSec: currentTime,
      autoplay: true,
    })
      .then(() => {
        setIsPlaying(true);
        setIsBuffering(false);
        showShortcutBadge(
          language === 'sw' ? `Inacheza kwenye ${castDeviceName || 'TV'}` : `Casting to ${castDeviceName || 'TV'}`
        );
      })
      .catch(() => {
        lastCastedUrlRef.current = null;
        showShortcutBadge(
          language === 'sw' ? 'Imeshindwa kutuma kwenye TV' : 'Cast stream unsupported on receiver'
        );
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCastingRemote, castableMediaUrl, castMediaTitle, effectiveStreamKind]);

  // Apple AirPlay & W3C Remote Playback availability monitoring
  useEffect(() => {
    const video = videoRef.current as WebKitAirPlayVideoElement | null;
    if (!video || !isHtmlVideo) {
      setAirplayAvailable(false);
      setIsAirPlayActive(false);
      return undefined;
    }

    video.setAttribute('x-webkit-airplay', 'allow');
    video.disableRemotePlayback = false;

    const hasWebKitAirPlay = typeof video.webkitShowPlaybackTargetPicker === 'function';
    if (hasWebKitAirPlay) {
      setAirplayAvailable(true);
      setIsAirPlayActive(Boolean(video.webkitCurrentPlaybackTargetIsWireless));
    }

    const onAvailabilityChanged = (evt: Event) => {
      const airEvt = evt as WebKitAirPlayEvent;
      if (airEvt.availability) {
        setAirplayAvailable(airEvt.availability === 'available');
      }
    };
    const onWirelessChanged = () => {
      const wireless = Boolean(video.webkitCurrentPlaybackTargetIsWireless);
      setIsAirPlayActive(wireless);
      showShortcutBadge(
        wireless
          ? language === 'sw'
            ? 'Imeunganishwa na AirPlay TV'
            : 'Playing on AirPlay TV'
          : language === 'sw'
          ? 'Imekata AirPlay'
          : 'AirPlay Disconnected'
      );
    };

    video.addEventListener('webkitplaybacktargetavailabilitychanged', onAvailabilityChanged);
    video.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChanged);

    return () => {
      video.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvailabilityChanged);
      video.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWirelessChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHtmlVideo, effectiveMediaUrl, retryNonce]);

  const handleTriggerAirPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current as WebKitAirPlayVideoElement | null;
    if (!video) return;
    if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
      video.webkitShowPlaybackTargetPicker();
      return;
    }
    if (video.remote?.prompt) {
      video.remote.prompt().catch(() => {
        showShortcutBadge(
          language === 'sw' ? 'Hakuna kifaa cha TV kilichopatikana' : 'No wireless TV target found'
        );
      });
    }
  };

  const handleTriggerGoogleCast = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!castableMediaUrl) {
      showShortcutBadge(
        language === 'sw' ? 'Video ya offline haiwezi kutumwa kwenye TV' : 'Offline cache cannot cast; stream online'
      );
      return;
    }

    const ctx = getGoogleCastContext();
    if (castReady && ctx) {
      try {
        await ctx.requestSession();
        const session = ctx.getCurrentSession();
        if (session) {
          setIsCastingRemote(true);
          setCastDeviceName(session.getCastDevice?.()?.friendlyName || 'Chromecast TV');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || '');
        if (!msg.toLowerCase().includes('cancel')) {
          showShortcutBadge(
            language === 'sw'
              ? 'Hakuna Chromecast iliyopatikana kwenye Wi-Fi'
              : 'No Chromecast / Google TV found on Wi-Fi'
          );
        }
      }
      return;
    }

    const video = videoRef.current as WebKitAirPlayVideoElement | null;
    if (video?.remote?.prompt) {
      video.remote.prompt().catch(() => {
        showShortcutBadge(
          language === 'sw'
            ? 'Tumia Chrome au Edge kwenye Wi-Fi kwa Google Cast'
            : 'Use Chrome or Edge on Wi-Fi for Google Cast'
        );
      });
      return;
    }

    showShortcutBadge(
      language === 'sw'
        ? 'Tumia Chrome au Edge kwenye Wi-Fi kwa Google Cast'
        : 'Open in Chrome or Edge on Wi-Fi to use Google Cast'
    );
  };

  const handleDisconnectGoogleCast = (e: React.MouseEvent) => {
    e.stopPropagation();
    const ctx = getGoogleCastContext();
    const session = ctx?.getCurrentSession();
    if (session?.endSession) {
      session.endSession(true);
    } else if (remoteControllerRef.current) {
      remoteControllerRef.current.stop();
    }
    setIsCastingRemote(false);
    setCastDeviceName(null);
    lastCastedUrlRef.current = null;
  };

  const togglePlayPause = () => {
    if (isCastingRemote && remoteControllerRef.current && remotePlayerRef.current?.isConnected) {
      remoteControllerRef.current.playOrPause();
      return;
    }
    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        handlePlayerAdOnPlay();
      } else {
        handlePlayerAdOnPause();
      }
      return next;
    });
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHtmlVideo) return;
    if (isCastingRemote) {
      video.pause();
      return;
    }
    if (isPlaying) {
      video.play().catch((err: unknown) => {
        const errName = err instanceof DOMException ? err.name : '';
        if (errName === 'NotAllowedError') {
          setIsPlaying(false);
        }
      });
    } else {
      video.pause();
    }
  }, [isPlaying, isHtmlVideo, isCastingRemote, effectiveMediaUrl, retryNonce]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHtmlVideo) return;
    video.playbackRate = playbackSpeed;
  }, [playbackSpeed, isHtmlVideo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHtmlVideo) return;
    video.muted = isMuted;
    video.volume = volume / 100;
  }, [isMuted, volume, isHtmlVideo]);

  useEffect(() => {
    if (!isPlaying || isHtmlVideo || resolvedStream?.kind === 'iframe' || isCastingRemote) return;
    const intervalMs = 250;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + (intervalMs / 1000) * playbackSpeed;
        if (next >= totalDurationSec) {
          setIsPlaying(false);
          return totalDurationSec;
        }
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, playbackSpeed, isHtmlVideo, resolvedStream?.kind, totalDurationSec, isCastingRemote]);

  const latestProgressRef = useRef({ currentTime, activeEpisodeId });
  latestProgressRef.current = { currentTime, activeEpisodeId };

  useEffect(() => {
    const saveTimer = window.setInterval(() => {
      const { currentTime: time, activeEpisodeId: epId } = latestProgressRef.current;
      onSaveProgress(item.id, time, totalDurationSec, epId);
    }, 3000);
    return () => {
      window.clearInterval(saveTimer);
      const { currentTime: time, activeEpisodeId: epId } = latestProgressRef.current;
      onSaveProgress(item.id, time, totalDurationSec, epId);
    };
  }, [item.id, onSaveProgress, totalDurationSec]);

  const seekTo = useCallback((targetSec: number) => {
    if (vastActive) return;
    const clamped = Math.min(totalDurationSec, Math.max(0, targetSec));

    // If viewer tries to jump past an unplayed mid-roll ad break, play the ad FIRST
    // and then automatically seek to their intended timestamp when the ad completes.
    if (
      showAdsterraAds &&
      !isMinimized &&
      smartBreakPercentages.length > 0 &&
      Number.isFinite(totalDurationSec) &&
      totalDurationSec > 0
    ) {
      const fromSec = videoRef.current?.currentTime ?? latestProgressRef.current.currentTime ?? 0;
      if (clamped > fromSec + 1) {
        const crossedBreaks = smartBreakPercentages
          .filter((pct) => {
            if (triggeredQuarterBreaksRef.current.has(pct)) return false;
            const cueSec = totalDurationSec * (pct / 100);
            return fromSec < cueSec && clamped >= cueSec;
          })
          .sort((a, b) => a - b);

        if (crossedBreaks.length > 0) {
          const triggerPct = crossedBreaks[0];
          const cueSec = totalDurationSec * (triggerPct / 100);
          // Mark all crossed breaks <= clamped so one single seek never stacks back-to-back ads
          crossedBreaks.forEach((pct) => triggeredQuarterBreaksRef.current.add(pct));
          pendingSeekAfterAdRef.current = clamped;
          setUpcomingAdBreakCountdown(null);
          if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
          }
          setIsPlaying(false);
          const mins = Math.floor(cueSec / 60);
          const secs = Math.floor(cueSec % 60);
          setActiveAdBreak({
            quarter: triggerPct,
            label: `${triggerPct}% · ${mins}:${String(secs).padStart(2, '0')}`,
            nonce: Date.now(),
          });
          return;
        }
      }
    }

    setCurrentTime(clamped);
    if (isCastingRemote && remotePlayerRef.current && remoteControllerRef.current) {
      remotePlayerRef.current.currentTime = clamped;
      remoteControllerRef.current.seek();
      return;
    }
    if (videoRef.current && isHtmlVideo) {
      videoRef.current.currentTime = clamped;
    }
  }, [
    isCastingRemote,
    isHtmlVideo,
    isMinimized,
    showAdsterraAds,
    smartBreakPercentages,
    totalDurationSec,
    vastActive,
  ]);

  // Register MediaSession seek & playback handlers so OS / browser pop-out PiP can scrub timeline too
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return undefined;
    const ms = navigator.mediaSession;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: item.title,
          artist: activeEpisode
            ? `S${activeEpisode.season}·E${activeEpisode.number} · ${
                language === 'sw' ? activeEpisode.titleSw : activeEpisode.titleEn
              }`
            : item.genres.slice(0, 2).join(' · '),
          album: 'NeliPlay',
          artwork: item.image ? [{ src: item.image, sizes: '512x512', type: 'image/jpeg' }] : [],
        });
      }
      ms.setActionHandler('play', () => setIsPlaying(true));
      ms.setActionHandler('pause', () => setIsPlaying(false));
      ms.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset || 10;
        seekTo((videoRef.current?.currentTime ?? latestProgressRef.current.currentTime) - offset);
      });
      ms.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset || 10;
        seekTo((videoRef.current?.currentTime ?? latestProgressRef.current.currentTime) + offset);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekTo(details.seekTime);
        }
      });
    } catch {
      // Ignore MediaSession partial support
    }
    return () => {
      try {
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('seekbackward', null);
        ms.setActionHandler('seekforward', null);
        ms.setActionHandler('seekto', null);
      } catch {
        // Ignore
      }
    };
  }, [activeEpisode, item.genres, item.image, item.title, language, seekTo]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState === 'function' && totalDurationSec > 0) {
      try {
        ms.setPositionState({
          duration: totalDurationSec,
          playbackRate: playbackSpeed,
          position: Math.min(totalDurationSec, Math.max(0, currentTime)),
        });
      } catch {
        // Ignore invalid position state
      }
    }
  }, [currentTime, playbackSpeed, totalDurationSec]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((p) => !p);
    }
  };

  // All Standard YouTube Keyboard Shortcuts (disabled while minimized so search/catalog typing works)
  useEffect(() => {
    if (isMinimized) return undefined;

    const isInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isInput(e.target)) return;
      revealHud();
      const key = e.key;
      const lower = key.toLowerCase();

      if (key === 'Escape') {
        if (openMenu !== 'none') {
          setOpenMenu('none');
        } else {
          onClose();
        }
        return;
      }

      // Block playback/seek shortcuts while a mandatory ad break is active
      if (vastActive) return;

      if (lower === 'i' || lower === 'p') {
        e.preventDefault();
        handleTogglePiP();
        return;
      }

      if (key === ' ' || lower === 'k') {
        e.preventDefault();
        if (isCastingRemote && remoteControllerRef.current && remotePlayerRef.current?.isConnected) {
          remoteControllerRef.current.playOrPause();
          showShortcutBadge(remotePlayerRef.current.isPaused ? 'Play' : 'Pause');
        } else {
          setIsPlaying((prev) => {
            showShortcutBadge(!prev ? 'Play' : 'Pause');
            return !prev;
          });
        }
        return;
      }

      if (lower === 'j') {
        e.preventDefault();
        seekTo(currentTime - 10);
        showShortcutBadge('-10s');
        return;
      }

      if (lower === 'l') {
        e.preventDefault();
        seekTo(currentTime + 10);
        showShortcutBadge('+10s');
        return;
      }

      if (key === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - 5);
        showShortcutBadge('-5s');
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + 5);
        showShortcutBadge('+5s');
        return;
      }

      if (key === 'ArrowUp') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.min(100, v + 5);
          setIsMuted(false);
          showShortcutBadge(`Volume ${next}%`);
          return next;
        });
        return;
      }

      if (key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, v - 5);
          showShortcutBadge(`Volume ${next}%`);
          return next;
        });
        return;
      }

      if (lower === 'm') {
        e.preventDefault();
        setIsMuted((m) => {
          showShortcutBadge(!m ? 'Muted' : 'Unmuted');
          return !m;
        });
        return;
      }

      if (lower === 'f') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      if (lower === 'c') {
        e.preventDefault();
        setSubtitleLang((prev) => {
          const next = prev === 'off' ? language : 'off';
          const meta = INTERNATIONAL_LANGUAGES.find((l) => l.code === next);
          showShortcutBadge(next === 'off' ? 'CC Off' : `CC: ${meta?.nativeName || next}`);
          return next;
        });
        return;
      }

      if (key === 'Home') {
        e.preventDefault();
        seekTo(0);
        showShortcutBadge('0:00');
        return;
      }

      if (key === 'End') {
        e.preventDefault();
        seekTo(totalDurationSec - 1);
        return;
      }

      if (key === '<' || (e.shiftKey && key === ',')) {
        e.preventDefault();
        const idx = SPEEDS.indexOf(playbackSpeed);
        const nextIdx = Math.max(0, idx - 1);
        setPlaybackSpeed(SPEEDS[nextIdx]);
        showShortcutBadge(`${SPEEDS[nextIdx]}x`);
        return;
      }

      if (key === '>' || (e.shiftKey && key === '.')) {
        e.preventDefault();
        const idx = SPEEDS.indexOf(playbackSpeed);
        const nextIdx = Math.min(SPEEDS.length - 1, idx + 1);
        setPlaybackSpeed(SPEEDS[nextIdx]);
        showShortcutBadge(`${SPEEDS[nextIdx]}x`);
        return;
      }

      if (/^[0-9]$/.test(key)) {
        e.preventDefault();
        const pct = Number(key) / 10;
        seekTo(totalDurationSec * pct);
        showShortcutBadge(`${Number(key) * 10}%`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, isMinimized, language, onClose, openMenu, playbackSpeed, seekTo, totalDurationSec, vastActive]);

  const activeSubtitle = useMemo(() => {
    if (subtitleLang === 'off') return null;
    if (serverCaptions.length > 0) {
      const cycleDuration = Math.max(21, serverCaptions.length * 7);
      const modTime = currentTime % cycleDuration;
      const found = serverCaptions.find((c) => modTime >= c.startSec && modTime <= c.endSec);
      if (found) return found.text;
    }
    if (item.subtitles.length > 0) {
      const cycleDuration = 42;
      const modTime = currentTime % cycleDuration;
      const cue = item.subtitles.find((c) => modTime >= c.startSec && modTime <= c.endSec);
      if (cue) return subtitleLang === 'sw' ? cue.sw : cue.en;
    }
    return null;
  }, [currentTime, item.subtitles, serverCaptions, subtitleLang]);

  const progressPercent = Math.min(100, Math.max(0, (currentTime / totalDurationSec) * 100));
  const showControls = hudVisible || !isPlaying || openMenu !== 'none';
  const clampedBufferPct = Math.min(100, Math.max(1, Math.round(bufferPercent)));
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - clampedBufferPct / 100);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal={!isMinimized}
      aria-label={`Playing ${item.title}`}
      onMouseMove={!isMinimized ? revealHud : undefined}
      className={
        isMinimized
          ? isPortraitVideo
            ? 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-5 right-3 sm:right-5 z-40 w-[236px] sm:w-[264px] md:w-[288px] aspect-[9/16] max-h-[72dvh] rounded-xl border border-white/20 bg-black text-white shadow-[0_24px_60px_rgba(0,0,0,0.92)] flex flex-col select-none overflow-hidden transition-all duration-200'
            : 'fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-5 right-3 sm:right-5 z-40 w-[296px] sm:w-[368px] md:w-[410px] aspect-video rounded-xl border border-white/20 bg-black text-white shadow-[0_24px_60px_rgba(0,0,0,0.92)] flex flex-col select-none overflow-hidden transition-all duration-200'
          : 'fixed inset-0 h-[100dvh] z-50 flex flex-col bg-black text-white select-none overflow-hidden'
      }
    >
      {/* Main Media Stage — Adaptive 16:9 Full Widescreen vs Centered 9:16 Portrait Cinematic Stage on Desktop */}
      <div
        className={`relative flex-1 overflow-hidden bg-black ${
          isPortraitVideo && !isMinimized
            ? 'flex items-center justify-center lg:px-6 xl:px-10'
            : ''
        }`}
        onClick={() => {
          if (isMinimized) {
            if (resolvedStream?.kind !== 'iframe') togglePlayPause();
            return;
          }
          if (resolvedStream?.kind === 'iframe') return;
          revealHud();
          if (openMenu !== 'none') {
            setOpenMenu('none');
          } else {
            togglePlayPause();
          }
        }}
        onDoubleClick={() => {
          if (isMinimized) {
            handleTogglePiP();
            return;
          }
          if (resolvedStream?.kind !== 'iframe') toggleFullscreen();
        }}
      >
        {/* Centered 9:16 Desktop Side Panels (Left Info Panel + Right Episode Panel) */}
        {isPortraitVideo && (
          <div
            className={
              isMinimized
                ? 'relative z-10 flex h-full w-full items-center justify-center'
                : 'relative z-10 flex h-full w-full items-center justify-center gap-6 xl:gap-10 max-w-[1440px] mx-auto'
            }
          >
            {/* Desktop Left Context Panel (non-distracting NeliPlay TV-style stage framing) */}
            {!isMinimized && (
            <aside
              onClick={(e) => e.stopPropagation()}
              className="hidden lg:flex w-72 xl:w-80 shrink-0 flex-col justify-between rounded-2xl border border-white/10 bg-[#111118]/85 p-5 backdrop-blur-md space-y-4 max-h-[80vh]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <NeliLogoMark size={24} className="rounded-md" />
                    <span className="font-display text-xs font-extrabold tracking-wide text-white">
                      NELIPLAY CINEMA
                    </span>
                  </div>
                  <span className="rounded bg-[#F41E83]/20 border border-[#F41E83]/40 px-2 py-0.5 text-[10px] font-bold text-[#F41E83]">
                    9:16 VERTICAL
                  </span>
                </div>

                <div>
                  <h2 className="font-display text-base font-bold text-white leading-snug select-text cursor-text">
                    {item.title}
                  </h2>
                  {item.originalTitle && item.originalTitle !== item.title && (
                    <p className="mt-0.5 text-[11px] text-zinc-400 truncate select-text cursor-text">
                      {item.originalTitle}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-zinc-400">
                    {item.year} · {item.country} · {item.genres.slice(0, 2).join(', ')}
                  </p>
                </div>

                <p className="text-xs leading-relaxed text-zinc-300 line-clamp-5 select-text cursor-text">
                  {language === 'sw' ? item.synopsisSw : item.synopsisEn}
                </p>
              </div>

              {versionEpisodes.length > 0 && (
                <div className="pt-3 border-t border-white/10 flex items-center justify-between text-xs text-zinc-300">
                  <span>
                    {activeEpisode
                      ? `Ep ${activeEpisode.number} / ${versionEpisodes.length}`
                      : `${versionEpisodes.length} Episodes`}
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoNextEnabled}
                      onChange={(e) => setAutoNextEnabled(e.target.checked)}
                      className="accent-[#F41E83]"
                    />
                    <span className="text-[11px]">Auto-next</span>
                  </label>
                </div>
              )}
            </aside>
            )}

            {/* Strictly Centered 9:16 Portrait Video Frame */}
            <div
              className={
                isMinimized
                  ? 'relative h-full w-full overflow-hidden bg-black'
                  : 'relative h-full w-full sm:w-auto sm:aspect-[9/16] sm:max-h-[calc(100dvh-148px)] lg:max-h-[calc(100dvh-132px)] shrink-0 overflow-hidden sm:rounded-2xl bg-black sm:ring-1 sm:ring-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.85)]'
              }
            >
              {resolvedStream?.kind === 'iframe' ? (
                <iframe
                  src={effectiveMediaUrl}
                  title={item.title}
                  allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              ) : isHtmlVideo && !videoError ? (
                <video
                  key={`${effectiveMediaUrl || 'none'}-${retryNonce}`}
                  ref={videoRef}
                  src={effectiveStreamKind === 'video' ? effectiveMediaUrl : undefined}
                  {...({ referrerPolicy: 'no-referrer' } as Record<string, string>)}
                  autoPlay
                  playsInline
                  preload="auto"
                  onLoadStart={() => {
                    setIsBuffering(true);
                    setBufferPercent((p) => Math.max(p, 5));
                  }}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth > 0 && v.videoHeight > 0) {
                      setDetectedDimensions({ w: v.videoWidth, h: v.videoHeight });
                    }
                    setBufferPercent((p) => Math.max(p, 65));
                    if (Number.isFinite(v.duration) && v.duration > 0) {
                      setVideoDurationSec(v.duration);
                      const target =
                        pendingSeekSecRef.current !== null ? pendingSeekSecRef.current : initialTimeSec;
                      if (target > 0 && target < v.duration - 2) {
                        v.currentTime = target;
                        pendingSeekSecRef.current = null;
                      }
                    }
                  }}
                  onResize={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth > 0 && v.videoHeight > 0) {
                      setDetectedDimensions({ w: v.videoWidth, h: v.videoHeight });
                    }
                  }}
                  onProgress={(e) => updateBufferFromVideo(e.currentTarget)}
                  onWaiting={() => {
                    setIsBuffering(true);
                    setBufferPercent((p) => (p >= 100 ? 35 : Math.max(8, p)));
                  }}
                  onStalled={() => setIsBuffering(true)}
                  onCanPlay={() => {
                    setBufferPercent(100);
                    setIsBuffering(false);
                  }}
                  onPlay={() => {
                    setIsPlaying(true);
                    handlePlayerAdOnPlay();
                  }}
                  onPause={() => {
                    setIsPlaying(false);
                    handlePlayerAdOnPause();
                  }}
                  onPlaying={() => {
                    setBufferPercent(100);
                    setIsBuffering(false);
                    setIsPlaying(true);
                    handlePlayerAdOnPlay();
                  }}
                  onTimeUpdate={(e) => {
                    const nextSec = e.currentTarget.currentTime;
                    setCurrentTime(nextSec);
                    updateBufferFromVideo(e.currentTarget);
                    maybeTriggerQuarterAdBreak(nextSec);
                    if (e.currentTarget.readyState >= 3 && isBuffering) {
                      setBufferPercent(100);
                      setIsBuffering(false);
                    }
                  }}
                  onEnded={() => {
                    if (autoNextEnabled && hasNextEpisode) {
                      switchEpisodeByIndex(activeEpisodeIndex + 1);
                    } else {
                      setIsPlaying(false);
                    }
                  }}
                  onError={() => {
                    if (!useHlsSiblingFallback && bunnySiblingM3u8 && !useProxyFallback) {
                      setIsBuffering(true);
                      setBufferPercent(24);
                      setUseHlsSiblingFallback(true);
                      setUseProxyFallback(true);
                      setFallbackAttempted(false);
                      setIsPlaying(true);
                      return;
                    }
                    if (!fallbackAttempted && resolvedStream?.rawUrl) {
                      setIsBuffering(true);
                      setBufferPercent(22);
                      setFallbackAttempted(true);
                      setUseProxyFallback((prev) => !prev);
                      setIsPlaying(true);
                      return;
                    }
                    if (!useHlsSiblingFallback && bunnySiblingM3u8) {
                      setIsBuffering(true);
                      setBufferPercent(28);
                      setUseHlsSiblingFallback(true);
                      setUseProxyFallback(true);
                      setFallbackAttempted(false);
                      setIsPlaying(true);
                      return;
                    }
                    setIsBuffering(false);
                    setVideoError(true);
                    reportTelemetry('playback_error', effectiveMediaUrl);
                  }}
                  className="h-full w-full object-contain bg-black"
                />
              ) : (
                <div className="relative h-full w-full bg-black flex items-center justify-center">
                  <PosterVisual item={item} variant="poster" priority />
                  {!resolvedStream && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/80 px-5 text-center backdrop-blur-sm">
                      <p className="font-display text-sm font-bold text-white">
                        {language === 'sw' ? 'Chanzo cha video hakipatikani kwa sasa' : 'Streaming source unavailable'}
                      </p>
                      <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs font-bold text-white transition-colors"
                      >
                        {t.close}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Desktop Right Episodes / Quick Next Panel */}
            {!isMinimized && (
            <aside
              onClick={(e) => e.stopPropagation()}
              className="hidden lg:flex w-72 xl:w-80 shrink-0 flex-col rounded-2xl border border-white/10 bg-[#111118]/85 p-4 backdrop-blur-md space-y-3 max-h-[80vh]"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
                  {versionEpisodes.length > 0 ? t.episodes : 'Now Playing'}
                </p>
                {versionEpisodes.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!hasPrevEpisode}
                      onClick={() => switchEpisodeByIndex(activeEpisodeIndex - 1)}
                      className="rounded p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      aria-label="Previous episode"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={!hasNextEpisode}
                      onClick={() => switchEpisodeByIndex(activeEpisodeIndex + 1)}
                      className="rounded p-1 text-zinc-300 hover:bg-white/10 disabled:opacity-30"
                      aria-label="Next episode"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {versionEpisodes.length > 0 ? (
                <div className="overflow-y-auto space-y-1.5 pr-1 max-h-[60vh]">
                  {versionEpisodes.map((ep, idx) => {
                    const isCurrent = ep.id === activeEpisode?.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => switchEpisodeByIndex(idx)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                          isCurrent
                            ? 'bg-[#F41E83] text-white font-semibold'
                            : 'bg-[#191922] text-zinc-300 hover:bg-[#232330]'
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-mono-tabular opacity-80">E{ep.number}</span> · {ep.titleEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">
                  Centered vertical playback active for 9:16 portrait stream.
                </p>
              )}
            </aside>
            )}
          </div>
        )}

        {/* Standard 16:9 Landscape / Responsive Player */}
        {!isPortraitVideo && (
          resolvedStream?.kind === 'iframe' ? (
          <iframe
            src={effectiveMediaUrl}
            title={item.title}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : isHtmlVideo && !videoError ? (
          <video
            key={`${effectiveMediaUrl || 'none'}-${retryNonce}`}
            ref={videoRef}
            src={effectiveStreamKind === 'video' ? effectiveMediaUrl : undefined}
            {...({ referrerPolicy: 'no-referrer' } as Record<string, string>)}
            autoPlay
            playsInline
            preload="auto"
            onLoadStart={() => {
              setIsBuffering(true);
              setBufferPercent((p) => Math.max(p, 5));
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDetectedDimensions({ w: v.videoWidth, h: v.videoHeight });
              }
              setBufferPercent((p) => Math.max(p, 65));
              if (Number.isFinite(v.duration) && v.duration > 0) {
                setVideoDurationSec(v.duration);
                const target =
                  pendingSeekSecRef.current !== null ? pendingSeekSecRef.current : initialTimeSec;
                if (target > 0 && target < v.duration - 2) {
                  v.currentTime = target;
                  pendingSeekSecRef.current = null;
                }
              }
            }}
            onResize={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setDetectedDimensions({ w: v.videoWidth, h: v.videoHeight });
              }
            }}
            onProgress={(e) => updateBufferFromVideo(e.currentTarget)}
            onWaiting={() => {
              setIsBuffering(true);
              setBufferPercent((p) => (p >= 100 ? 35 : Math.max(8, p)));
            }}
            onStalled={() => {
              setIsBuffering(true);
            }}
            onCanPlay={() => {
              setBufferPercent(100);
              setIsBuffering(false);
            }}
            onPlay={() => {
              setIsPlaying(true);
              handlePlayerAdOnPlay();
            }}
            onPause={() => {
              setIsPlaying(false);
              handlePlayerAdOnPause();
            }}
            onPlaying={() => {
              setBufferPercent(100);
              setIsBuffering(false);
              setIsPlaying(true);
              handlePlayerAdOnPlay();
            }}
            onTimeUpdate={(e) => {
              const nextSec = e.currentTarget.currentTime;
              setCurrentTime(nextSec);
              updateBufferFromVideo(e.currentTarget);
              maybeTriggerQuarterAdBreak(nextSec);
              if (e.currentTarget.readyState >= 3 && isBuffering) {
                setBufferPercent(100);
                setIsBuffering(false);
              }
            }}
            onEnded={() => {
              if (autoNextEnabled && hasNextEpisode) {
                switchEpisodeByIndex(activeEpisodeIndex + 1);
              } else {
                setIsPlaying(false);
              }
            }}
            onError={() => {
              if (!useHlsSiblingFallback && bunnySiblingM3u8 && !useProxyFallback) {
                setIsBuffering(true);
                setBufferPercent(24);
                setUseHlsSiblingFallback(true);
                setUseProxyFallback(true);
                setFallbackAttempted(false);
                setIsPlaying(true);
                return;
              }
              if (!fallbackAttempted && resolvedStream?.rawUrl) {
                setIsBuffering(true);
                setBufferPercent(22);
                setFallbackAttempted(true);
                setUseProxyFallback((prev) => !prev);
                setIsPlaying(true);
                return;
              }
              if (!useHlsSiblingFallback && bunnySiblingM3u8) {
                setIsBuffering(true);
                setBufferPercent(28);
                setUseHlsSiblingFallback(true);
                setUseProxyFallback(true);
                setFallbackAttempted(false);
                setIsPlaying(true);
                return;
              }
              setIsBuffering(false);
              setVideoError(true);
              reportTelemetry('playback_error', effectiveMediaUrl);
            }}
            className="h-full w-full object-contain bg-black"
          />
        ) : (
          <>
            <div className={`absolute inset-0 ${isPlaying ? 'animate-cinema-pan' : ''}`}>
              <PosterVisual item={item} variant="backdrop" priority />
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/55" />
            {!resolvedStream && !isMinimized && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="font-display text-base sm:text-lg font-bold text-white">
                  {language === 'sw'
                    ? 'Chanzo cha video hakipatikani kwa sasa'
                    : 'Streaming source unavailable for this title'}
                </p>
                <p className="max-w-md text-xs sm:text-sm text-zinc-300">
                  {language === 'sw'
                    ? 'Tafadhali jaribu toleo jingine la lugha au rudi kwenye orodha kuchagua filamu nyingine.'
                    : 'Try another available audio version or return to the catalogue to choose another title.'}
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-xs sm:text-sm font-bold text-white transition-colors"
                >
                  {t.close}
                </button>
              </div>
            )}
          </>
        )
        )}

        {/* Compact Floating PiP Mini-Player HUD (Allows browsing catalog while watching) */}
        {isMinimized && (
          <>
            {isBuffering && resolvedStream?.kind !== 'iframe' && !videoError && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/35">
                <div className="flex items-center gap-1.5 rounded-full bg-black/80 px-2.5 py-1 text-[11px] font-bold text-white border border-white/15">
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#F41E83] border-t-transparent" />
                  <span className="font-mono-tabular">{clampedBufferPct}%</span>
                </div>
              </div>
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-1.5 px-2.5 py-1.5 bg-gradient-to-b from-black/95 via-black/70 to-transparent"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    !networkQuality.isOnline
                      ? 'bg-rose-500'
                      : networkQuality.bars >= 3
                      ? 'bg-emerald-400'
                      : networkQuality.bars === 2
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                  }`}
                />
                <p className="text-[11px] font-semibold text-white truncate">
                  {item.title}
                  {activeEpisode ? ` · E${activeEpisode.number}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {pipSupported && isHtmlVideo && resolvedStream?.kind !== 'iframe' && !videoError && (
                  <button
                    type="button"
                    onClick={handleTriggerNativePipOnly}
                    aria-label="Pop out browser Picture-in-Picture"
                    title="Pop-out window"
                    className={`flex h-6 w-6 items-center justify-center rounded bg-black/65 hover:bg-white/20 transition-colors ${
                      isNativePip ? 'text-[#F41E83]' : 'text-zinc-200'
                    }`}
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleTogglePiP}
                  aria-label="Expand player"
                  title="Expand"
                  className="flex h-6 w-6 items-center justify-center rounded bg-black/65 hover:bg-white/20 text-white transition-colors"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                  }}
                  aria-label={t.close}
                  title={t.close}
                  className="flex h-6 w-6 items-center justify-center rounded bg-black/65 hover:bg-rose-600 text-white transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {resolvedStream?.kind !== 'iframe' && activeSubtitle && (
              <div className="pointer-events-none absolute bottom-[78px] inset-x-2 z-10 flex justify-center">
                <p className="max-w-full rounded bg-black/85 px-2 py-0.5 text-center text-[10px] font-medium text-white line-clamp-2">
                  {activeSubtitle}
                </p>
              </div>
            )}

            {resolvedStream?.kind !== 'iframe' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/95 via-black/85 to-transparent px-2.5 pt-6 pb-2 space-y-1.5"
              >
                {/* PiP Interactive Scrubbable Timeline */}
                <div
                  className="group/pipseek relative flex items-center py-1"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                    setHoverTime({ sec: pct * totalDurationSec, pct: pct * 100 });
                  }}
                  onMouseLeave={() => setHoverTime(null)}
                >
                  {hoverTime && (
                    <div
                      className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/95 px-1.5 py-0.5 text-[10px] font-mono-tabular text-white border border-white/15 shadow"
                      style={{ left: `${hoverTime.pct}%` }}
                    >
                      {formatTimecode(hoverTime.sec)}
                    </div>
                  )}
                  <div className="relative h-1.5 group-hover/pipseek:h-2 w-full rounded-full bg-white/30 transition-[height] overflow-visible">
                    <div
                      className="h-full rounded-full bg-[#F41E83]"
                      style={{ width: `${progressPercent}%` }}
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-white shadow ring-2 ring-[#F41E83] transition-transform scale-95 group-hover/pipseek:scale-115"
                      style={{ left: `${progressPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, totalDurationSec)}
                    step={0.5}
                    value={Math.min(Math.max(0, currentTime), Math.max(1, totalDurationSec))}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    onInput={(e) => seekTo(Number((e.target as HTMLInputElement).value))}
                    aria-label="PiP Seek timeline"
                    className="absolute inset-x-0 -top-2.5 -bottom-2.5 h-8 w-full opacity-0 cursor-pointer z-10"
                  />
                </div>

                {/* Primary Controls Row: Play/Pause, -10s, +10s, Prev/Next Episode, Mute, Timecode */}
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-0.5 min-w-0">
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="flex h-6.5 w-6.5 items-center justify-center rounded text-white hover:bg-white/20 transition-colors shrink-0"
                    >
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-white" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-white" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTo(currentTime - 10)}
                      aria-label="Rewind 10 seconds"
                      title="-10s"
                      className="flex h-6.5 w-6.5 items-center justify-center rounded text-zinc-200 hover:bg-white/20 hover:text-white transition-colors shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTo(currentTime + 10)}
                      aria-label="Forward 10 seconds"
                      title="+10s"
                      className="flex h-6.5 w-6.5 items-center justify-center rounded text-zinc-200 hover:bg-white/20 hover:text-white transition-colors shrink-0"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>

                    {versionEpisodes.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={!hasPrevEpisode}
                          onClick={() => switchEpisodeByIndex(activeEpisodeIndex - 1)}
                          aria-label="Previous episode"
                          title="Previous episode"
                          className="flex h-6.5 w-6.5 items-center justify-center rounded text-zinc-200 hover:bg-white/20 disabled:opacity-30 transition-colors shrink-0"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasNextEpisode}
                          onClick={() => switchEpisodeByIndex(activeEpisodeIndex + 1)}
                          aria-label="Next episode"
                          title="Next episode"
                          className="flex h-6.5 w-6.5 items-center justify-center rounded text-zinc-200 hover:bg-white/20 disabled:opacity-30 transition-colors shrink-0"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      aria-label={isMuted ? 'Unmute' : 'Mute'}
                      className="flex h-6.5 w-6.5 items-center justify-center rounded text-white hover:bg-white/20 transition-colors shrink-0"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <span className="text-[10px] font-mono-tabular text-zinc-200 shrink-0">
                    {formatTimecode(currentTime)}/{formatTimecode(totalDurationSec)}
                  </span>
                </div>

                {/* Secondary Quick-Tool Row: Skip Ad, CC, Audio, Speed, Fullscreen, Boost */}
                <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                  <div className="flex items-center gap-1 flex-wrap">
                    {showSkipAd && (
                      <button
                        type="button"
                        onClick={handleSkipEmbeddedAd}
                        className="inline-flex items-center gap-1 rounded bg-[#F41E83] hover:bg-[#e01977] px-1.5 py-0.5 text-[10px] font-bold text-white transition-colors"
                      >
                        <SkipForward className="h-2.5 w-2.5" />
                        <span>Skip</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setSubtitleLang((prev) => (prev === 'off' ? language : 'off'))
                      }
                      aria-label="Toggle captions"
                      title="Subtitles / CC"
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                        subtitleLang !== 'off'
                          ? 'bg-[#F41E83]/25 text-white border border-[#F41E83]/50'
                          : 'bg-white/10 text-zinc-300 hover:bg-white/20'
                      }`}
                    >
                      <Captions className="h-2.5 w-2.5" />
                      <span>CC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const idx = SPEEDS.indexOf(playbackSpeed);
                        setPlaybackSpeed(SPEEDS[(idx + 1) % SPEEDS.length]);
                      }}
                      aria-label="Playback speed"
                      title="Playback Speed"
                      className="rounded bg-white/10 hover:bg-white/20 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold text-zinc-200 transition-colors"
                    >
                      {playbackSpeed}x
                    </button>

                    {availableAudioTracks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const idx = availableAudioTracks.findIndex(
                            (tr) => tr.streamUrl === activeTrack?.streamUrl && tr.id === activeTrack?.id
                          );
                          const nextTrack =
                            availableAudioTracks[(Math.max(0, idx) + 1) % availableAudioTracks.length];
                          if (nextTrack) {
                            setActiveTrack(nextTrack);
                            if (nextTrack.episodes && nextTrack.episodes.length > 0) {
                              const currNum = activeEpisode?.number;
                              const matching =
                                (currNum ? nextTrack.episodes.find((e) => e.number === currNum) : undefined) ||
                                nextTrack.episodes[0];
                              if (matching) setActiveEpisodeId(matching.id);
                            }
                          }
                        }}
                        aria-label="Switch audio track"
                        title="Switch Audio"
                        className="inline-flex items-center gap-1 rounded bg-white/10 hover:bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200 transition-colors"
                      >
                        <Languages className="h-2.5 w-2.5" />
                        <span>{activeTrack?.isSwahiliNarrated ? 'SW' : activeTrack?.audioLanguage || 'Audio'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleBufferBoost}
                      aria-label="Toggle buffer boost"
                      title="Buffer Speed Booster"
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                        bufferBoostEnabled
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                          : 'bg-white/10 text-zinc-300'
                      }`}
                    >
                      <Zap className="h-2.5 w-2.5" />
                      <span>{bufferBoostEnabled ? 'Boost' : 'Std'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      aria-label="Fullscreen"
                      title="Fullscreen"
                      className="flex h-5.5 w-5.5 items-center justify-center rounded bg-white/10 hover:bg-white/20 text-zinc-200 transition-colors"
                    >
                      <Maximize className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Stream Error Retry Overlay (both landscape and portrait) */}
        {videoError && !isMinimized && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-4 sm:p-6 text-center bg-black/55">
                <div className="max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl border border-white/15 bg-black/85 p-5 sm:p-6 backdrop-blur-md space-y-3 shadow-2xl">
                  <p className="font-display text-base font-bold text-white">
                    {language === 'sw' ? 'Mtandao unakwama kidogo' : 'Connection interrupted'}
                  </p>
                  <p className="text-xs text-zinc-300">
                    {language === 'sw'
                      ? 'Jaribu kupakia video tena au badili ubora/mtandao.'
                      : 'Tap retry to reconnect over your current WiFi or mobile data.'}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setVideoError(false);
                      setFallbackAttempted(false);
                      setUseHlsSiblingFallback(false);
                      setUseProxyFallback(Boolean(resolvedStream?.preferProxy));
                      hlsRecoverAttemptsRef.current = 0;
                      setIsPlaying(true);
                      setIsBuffering(true);
                      setBufferPercent(8);
                      setRetryNonce((n) => n + 1);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-xs font-bold text-white transition-colors"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>{language === 'sw' ? 'Jaribu Tena' : 'Retry Stream'}</span>
                  </button>
                </div>
              </div>
            )}

        {/* YouTube Shortcut Feedback Badge */}
        {shortcutFeedback && !isMinimized && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-black/80 px-4 py-2 text-sm font-bold text-white backdrop-blur-md border border-white/15 shadow-xl">
            {shortcutFeedback}
          </div>
        )}

        {/* Active TV Casting Stage Card (Google Cast or AirPlay) */}
        {(isCastingRemote || isAirPlayActive) && !isMinimized && resolvedStream?.kind !== 'iframe' && (
          <div className="absolute inset-0 z-15 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm p-4 sm:p-6 text-center pointer-events-none">
            <div className="pointer-events-auto max-w-sm max-h-[90dvh] overflow-y-auto w-full rounded-2xl border border-[#F41E83]/45 bg-[#12121A]/95 p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F41E83]/20 border border-[#F41E83]/40 text-[#F41E83]">
                <Tv className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-base font-extrabold text-white">
                  {isAirPlayActive
                    ? language === 'sw'
                      ? 'Inacheza kwenye AirPlay TV'
                      : 'Playing on AirPlay TV'
                    : language === 'sw'
                    ? `Inacheza kwenye ${castDeviceName || 'TV'}`
                    : `Casting to ${castDeviceName || 'TV'}`}
                </p>
                <p className="text-xs text-zinc-400 truncate">{castMediaTitle}</p>
              </div>
              {isCastingRemote && (
                <button
                  type="button"
                  onClick={handleDisconnectGoogleCast}
                  className="inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-rose-600/85 px-4 py-2 text-xs font-bold text-white transition-colors"
                >
                  {language === 'sw' ? 'Kata TV Cast' : 'Stop Casting'}
                </button>
              )}
              {isAirPlayActive && (
                <button
                  type="button"
                  onClick={handleTriggerAirPlay}
                  className="inline-flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold text-white transition-colors"
                >
                  {language === 'sw' ? 'Badili Kifaa cha AirPlay' : 'Switch AirPlay Device'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Dead-Center NeliPlay Logo Medallion & 1%–100% Buffering Progress Ring */}
        {!isMinimized && resolvedStream && resolvedStream.kind !== 'iframe' && !isCastingRemote && !isAirPlayActive && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            {isBuffering && !videoError ? (
              <div className="scale-75 sm:scale-100 flex flex-col items-center gap-3 rounded-2xl bg-black/75 px-6 py-5 backdrop-blur-md border border-white/15 shadow-2xl">
                <div className="relative flex h-24 w-24 items-center justify-center">
                  <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                    <circle
                      cx="48"
                      cy="48"
                      r={ringRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="48"
                      cy="48"
                      r={ringRadius}
                      fill="none"
                      stroke="#F41E83"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      className="transition-[stroke-dashoffset] duration-200 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <NeliLogoMark size={48} className="rounded-xl shadow-lg" />
                  </div>
                </div>
                <div className="text-center">
                  <p className="font-mono-tabular text-base font-bold text-white">
                    {clampedBufferPct}%
                  </p>
                  <p className="text-[11px] font-medium text-zinc-300">
                    {language === 'sw' ? 'Inapakia video...' : 'Loading stream...'}
                  </p>
                </div>
              </div>
            ) : !isPlaying ? (
              !(showTanzaniaAds && playerAdVisible) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlayPause();
                  }}
                  aria-label="Play"
                  className="pointer-events-auto flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full bg-black/75 backdrop-blur-md border border-white/25 shadow-2xl transition-transform hover:scale-105"
                >
                  <NeliLogoMark size={44} className="rounded-xl sm:scale-110" />
                </button>
              )
            ) : (
              <div className="opacity-15">
                <NeliLogoMark size={56} className="rounded-xl" />
              </div>
            )}
          </div>
        )}

        {/* 5-second countdown indicator before an upcoming mid-roll ad break */}
        {!isMinimized && showAdsterraAds && !activeAdBreak && upcomingAdBreakCountdown !== null && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute top-16 sm:top-20 right-3 sm:right-6 z-40 inline-flex items-center gap-2 rounded-full border border-amber-400/45 bg-black/82 px-3.5 py-1.5 text-xs font-semibold text-amber-200 shadow-xl backdrop-blur-md"
          >
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <span className="font-mono-tabular">
              {language === 'sw'
                ? `Tangazo baada ya ${upcomingAdBreakCountdown}s`
                : `Ad break in ${upcomingAdBreakCountdown}s`}
            </span>
          </div>
        )}

        {/* Auto ad breaks at Start (0%) and every quarter (25%, 50%, 75%) with Skip button */}
        {!isMinimized && showAdsterraAds && activeAdBreak && (
          <AdsterraVastPreRoll
            key={activeAdBreak.nonce}
            enabled={Boolean(activeAdBreak) && showAdsterraAds}
            ignoreCooldown={activeAdBreak.quarter > 0}
            fallbackToBanner={true}
            breakLabel={activeAdBreak.label}
            onComplete={handleVastComplete}
          />
        )}

        {/* Tanzania-Only In-Player Showcase Ad: waits until VAST finishes so ads never collide */}
        {!isMinimized && showTanzaniaAds && !vastActive && playerAdVisible && (
          !isPlaying ? (
            <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-4">
              <TanzaniaPlayerOverlayAd
                visible={playerAdVisible}
                centered
                language={language}
                placement="video_player_modal"
                mediaTitle={item.title}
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
                  togglePlayPause();
                }}
                aria-label={language === 'sw' ? 'Endelea Kutazama' : 'Resume Video'}
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs font-bold text-white shadow-xl ring-2 ring-white/20 transition-transform active:scale-95"
              >
                <Play className="h-3.5 w-3.5 fill-white" />
                <span>{language === 'sw' ? 'Endelea Kutazama' : 'Resume Video'}</span>
              </button>
            </div>
          ) : (
            <TanzaniaPlayerOverlayAd
              visible={playerAdVisible}
              language={language}
              placement="video_player_modal"
              mediaTitle={item.title}
              onClose={() => setPlayerAdVisible(false)}
              onTapAd={() => {
                if (videoRef.current && !videoRef.current.paused) {
                  videoRef.current.pause();
                }
                wasPausedForAdRef.current = true;
                setIsPlaying(false);
              }}
              className="absolute bottom-24 sm:bottom-28 left-3 sm:left-6 z-30"
            />
          )
        )}

        {/* Configurable Per-Movie Embedded Ad Skip Button (Visible ONLY during first skipWindowSeconds) */}
        {showSkipAd && !isMinimized && (
          <div className="absolute bottom-[max(5.75rem,calc(5rem+env(safe-area-inset-bottom)))] sm:bottom-28 right-[max(1rem,env(safe-area-inset-right))] sm:right-8 z-30">
            <button
              type="button"
              onClick={handleSkipEmbeddedAd}
              className="group flex items-center gap-2 sm:gap-2.5 rounded-xl border border-white/25 bg-black/85 hover:bg-white text-white hover:text-black px-3 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm font-bold shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#F41E83] text-white shrink-0">
                <SkipForward className="h-3.5 w-3.5" />
              </span>
              <span className="text-left leading-tight">
                <span className="block font-display">
                  {language === 'sw'
                    ? `Ruka Tangazo (${formatTimecode(adSkipTargetSec)})`
                    : `Skip Ad · ${formatTimecode(adSkipTargetSec)}`}
                </span>
                <span className="block text-[10px] font-medium opacity-80 font-mono-tabular">
                  {language === 'sw'
                    ? `Inapatikana kwa ${formatTimecode(Math.max(1, Math.ceil(adSkipWindowSec - currentTime)))}`
                    : `Available for ${formatTimecode(Math.max(1, Math.ceil(adSkipWindowSec - currentTime)))}`}
                </span>
              </span>
            </button>
          </div>
        )}

        {/* Captions Overlay (10 Languages) */}
        {!isMinimized && resolvedStream?.kind !== 'iframe' && activeSubtitle && (
          <div
            className={`pointer-events-none absolute inset-x-4 z-10 flex justify-center transition-all duration-200 ${
              showControls ? 'bottom-24 sm:bottom-28' : 'bottom-8 sm:bottom-10'
            }`}
          >
            <p className="max-w-2xl rounded bg-black/85 px-3 sm:px-4 py-1 sm:py-1.5 text-center text-xs sm:text-lg font-medium text-white shadow-lg border border-white/10">
              {activeSubtitle}
            </p>
          </div>
        )}
      </div>

      {/* Top Bar */}
      {!isMinimized && (
      <div
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-2 sm:gap-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-6 sm:py-4 bg-gradient-to-b from-black/85 to-transparent transition-opacity duration-300 ${
          showControls || resolvedStream?.kind === 'iframe'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 transition-colors shrink-0"
          >
            <ArrowLeft className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xs sm:text-base font-bold text-white truncate">
              {item.title}
              {activeEpisode
                ? ` — S${activeEpisode.season}·E${activeEpisode.number}: ${
                    language === 'sw' ? activeEpisode.titleSw : activeEpisode.titleEn
                  }`
                : ''}
            </h1>
            <p className="text-[10px] sm:text-[11px] text-zinc-300 truncate">
              {activeTrack ? activeTrack.label : item.language} · {quality} · {item.watchId}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Live Network Quality Indicator */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              runNetworkProbe();
              showShortcutBadge(
                networkQuality.downlinkMbps !== null
                  ? `${networkQuality.label} · ${networkQuality.downlinkMbps} Mbps`
                  : networkQuality.label
              );
            }}
            title={
              networkQuality.rttMs !== null
                ? `${networkQuality.label} (${networkQuality.rttMs}ms)`
                : networkQuality.label
            }
            aria-label={`Network quality ${networkQuality.label}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 hover:bg-black/85 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md transition-colors"
          >
            {!networkQuality.isOnline ? (
              <WifiOff className="h-3.5 w-3.5 text-rose-400 shrink-0" />
            ) : (
              <span className="inline-flex items-end gap-[2px] h-3.5" aria-hidden="true">
                {[1, 2, 3, 4].map((bar) => {
                  const active = networkQuality.bars >= bar;
                  const barColor =
                    networkQuality.bars >= 3
                      ? 'bg-emerald-400'
                      : networkQuality.bars === 2
                      ? 'bg-amber-400'
                      : 'bg-rose-400';
                  return (
                    <span
                      key={bar}
                      className={`w-[3px] rounded-xs transition-colors ${
                        active ? barColor : 'bg-white/25'
                      }`}
                      style={{ height: `${bar * 25}%` }}
                    />
                  );
                })}
              </span>
            )}
            <span className="hidden xs:inline sm:inline">
              {language === 'sw'
                ? networkQuality.tier === 'excellent'
                  ? 'Kasi Kubwa'
                  : networkQuality.tier === 'good'
                  ? 'Nzuri'
                  : networkQuality.tier === 'fair'
                  ? 'Wastani'
                  : networkQuality.tier === 'poor'
                  ? 'Polepole'
                  : 'Hakuna Mtandao'
                : networkQuality.label}
            </span>
            {networkQuality.downlinkMbps !== null && networkQuality.isOnline && (
              <span className="hidden md:inline font-mono-tabular text-zinc-300">
                · {networkQuality.downlinkMbps} Mbps
              </span>
            )}
          </button>

          {/* Interactive Video Buffer Speed Booster */}
          {resolvedStream?.kind !== 'iframe' && (
            <button
              type="button"
              onClick={handleToggleBufferBoost}
              aria-label="Toggle Video Buffer Speed Booster"
              title={
                bufferBoostEnabled
                  ? language === 'sw'
                    ? 'Kasi ya Buffer Imewashwa (60s)'
                    : 'Buffer Speed Booster ON (60s ahead prefetch)'
                  : language === 'sw'
                  ? 'Washa Kasi ya Buffer'
                  : 'Enable Buffer Speed Booster'
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-bold backdrop-blur-md transition-colors ${
                bufferBoostEnabled
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'border-white/15 bg-black/65 text-zinc-300 hover:bg-black/85'
              }`}
            >
              <Zap
                className={`h-3.5 w-3.5 shrink-0 ${
                  isBoostPrefetching ? 'animate-pulse text-amber-300' : ''
                }`}
              />
              <span className="hidden sm:inline">
                {bufferBoostEnabled
                  ? bufferedAheadSec > 0
                    ? `Boost +${bufferedAheadSec}s`
                    : 'Boost ON'
                  : 'Boost OFF'}
              </span>
            </button>
          )}

          {/* Picture-in-Picture (Browse catalog while watching) */}
          {onToggleMinimize && (
            <button
              type="button"
              onClick={handleTogglePiP}
              aria-label="Picture-in-Picture mode"
              title={
                language === 'sw'
                  ? 'Picha Ndogo (Endelea kuvinjari filamu)'
                  : 'Picture-in-Picture (Browse while watching)'
              }
              className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 text-zinc-100 transition-colors shrink-0"
            >
              <PictureInPicture2 className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 transition-colors shrink-0"
          >
            <X className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
          </button>
        </div>
      </div>
      )}

      {/* Popover Panels */}
      {openMenu !== 'none' && !isMinimized && (
        <div
          className="absolute bottom-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom)))] sm:bottom-24 left-3 right-3 sm:left-auto sm:right-8 z-30 sm:w-80 max-h-[calc(100dvh-9.5rem)] overflow-y-auto rounded-xl border border-white/12 bg-[#141418]/95 p-4 shadow-2xl backdrop-blur-xl"
          onClick={(e) => e.stopPropagation()}
        >
          {openMenu === 'audio' && availableAudioTracks.length > 0 && (
            <div className="space-y-3">
              <p className="font-display text-sm font-bold text-white">{t.audioVersion}</p>
              <div className="space-y-1">
                {availableAudioTracks.map((track, idx) => (
                  <button
                    key={`${track.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveTrack(track);
                      if (track.episodes && track.episodes.length > 0) {
                        const currNum = activeEpisode?.number;
                        const matching =
                          (currNum ? track.episodes.find((e) => e.number === currNum) : undefined) ||
                          track.episodes[0];
                        if (matching) setActiveEpisodeId(matching.id);
                      }
                      setOpenMenu('none');
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs sm:text-sm transition-colors ${
                      activeTrack?.streamUrl === track.streamUrl && activeTrack?.id === track.id
                        ? 'bg-[#F41E83] text-white font-semibold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <span>{track.versionLabel || track.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {openMenu === 'cc' && (
            <div className="space-y-3">
              <p className="font-display text-sm font-bold text-white">{t.subtitles}</p>
              <div className="max-h-60 overflow-y-auto space-y-1 pr-1">
                <button
                  type="button"
                  onClick={() => {
                    setSubtitleLang('off');
                    setOpenMenu('none');
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs sm:text-sm transition-colors ${
                    subtitleLang === 'off'
                      ? 'bg-[#F41E83] text-white font-semibold'
                      : 'text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <span>{t.off}</span>
                </button>
                {INTERNATIONAL_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      setSubtitleLang(lang.code);
                      setOpenMenu('none');
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs sm:text-sm transition-colors ${
                      subtitleLang === lang.code
                        ? 'bg-[#F41E83] text-white font-semibold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <span>
                      {lang.nativeName} · {lang.englishName}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {openMenu === 'settings' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="font-display text-xs font-bold text-zinc-400">{t.quality}</p>
                  <div className="space-y-1">
                    {(hlsLevels.length > 0
                      ? hlsLevels
                      : QUALITIES.map((q) => ({ label: q, index: -1 }))
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          setQuality(opt.label);
                          if (hlsRef.current && opt.index >= -1) {
                            hlsRef.current.currentLevel = opt.index;
                          }
                        }}
                        className={`block w-full rounded px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                          quality === opt.label
                            ? 'bg-[#F41E83] text-white font-semibold'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="font-display text-xs font-bold text-zinc-400">{t.speed}</p>
                  <div className="space-y-1">
                    {SPEEDS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackSpeed(spd)}
                        className={`block w-full rounded px-2.5 py-1.5 text-left text-xs font-medium font-mono-tabular transition-colors ${
                          playbackSpeed === spd
                            ? 'bg-[#F41E83] text-white font-semibold'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="border-t border-white/10 pt-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-semibold">
                    {language === 'sw' ? 'Kasi ya Mtandao' : 'Network Quality'}
                  </span>
                  <span className="font-mono-tabular text-zinc-200">
                    {networkQuality.label}
                    {networkQuality.downlinkMbps !== null ? ` · ${networkQuality.downlinkMbps} Mbps` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleToggleBufferBoost}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    bufferBoostEnabled
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                      : 'bg-white/5 border border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5" />
                    <span>{language === 'sw' ? 'Kuza Kasi ya Buffer' : 'Buffer Speed Booster'}</span>
                  </span>
                  <span className="font-mono-tabular">
                    {bufferBoostEnabled
                      ? bufferedAheadSec > 0
                        ? `ON (+${bufferedAheadSec}s)`
                        : 'ON'
                      : 'OFF'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {openMenu === 'episodes' && versionEpisodes.length > 0 && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              <p className="font-display text-sm font-bold text-white">{t.episodes}</p>
              {versionEpisodes.map((ep) => {
                const active = ep.id === activeEpisode?.id;
                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      setActiveEpisodeId(ep.id);
                      seekTo(0);
                      setIsPlaying(true);
                      setOpenMenu('none');
                    }}
                    className={`block w-full rounded-md px-3 py-2 text-left text-xs transition-colors ${
                      active
                        ? 'bg-[#F41E83] text-white font-semibold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <span className="font-mono-tabular opacity-80">
                      S{ep.season}·E{ep.number}
                    </span>{' '}
                    — {language === 'sw' ? ep.titleSw : ep.titleEn}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bottom Controls */}
      {!isMinimized && resolvedStream?.kind !== 'iframe' && (
        <div
          className={`absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4 pt-6 sm:pt-8 space-y-2 sm:space-y-3 transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div
            className="group/timeline relative flex items-center py-2"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setHoverTime({ sec: pct * totalDurationSec, pct: pct * 100 });
            }}
            onMouseLeave={() => setHoverTime(null)}
          >
            <TimelineHoverPreview
              hoverTime={hoverTime}
              mediaUrl={effectiveMediaUrl}
              isHtmlVideo={isHtmlVideo}
              isHls={effectiveStreamKind === 'hls'}
              fallbackImage={item.backdropImage || item.image}
              smartBreakPercentages={smartBreakPercentages}
              formatTimecode={formatTimecode}
              language={language}
              prewarm={showControls && !vastActive}
            />
            <div className="relative h-1.5 group-hover/timeline:h-2 w-full rounded-full bg-white/25 overflow-hidden transition-[height] duration-100">
              {hoverTime && (
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 bg-white/30"
                  style={{ width: `${hoverTime.pct}%` }}
                />
              )}
              <div className="relative h-full bg-[#F41E83]" style={{ width: `${progressPercent}%` }} />
              {smartBreakPercentages.map((pct) => (
                <span
                  key={pct}
                  title={`Ad break (${pct}%)`}
                  className="pointer-events-none absolute top-0 h-full w-[3px] -translate-x-1/2 bg-amber-400/95"
                  style={{ left: `${pct}%` }}
                />
              ))}
            </div>
            {/* Scrubber thumb dot */}
            <div
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F41E83] ring-2 ring-white/90 shadow-md opacity-0 scale-75 group-hover/timeline:opacity-100 group-hover/timeline:scale-100 transition-all duration-100"
              style={{ left: `${progressPercent}%` }}
            />
            <input
              type="range"
              min={0}
              max={totalDurationSec}
              value={currentTime}
              disabled={vastActive}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek timeline"
              className="absolute inset-x-0 -top-2 -bottom-2 h-8 w-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:gap-3">
            <div className="flex items-center gap-0.5 sm:gap-2.5">
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                {isPlaying ? (
                  <Pause className="h-4.5 w-4.5 sm:h-5 sm:w-5 fill-white" />
                ) : (
                  <Play className="h-4.5 w-4.5 sm:h-5 sm:w-5 fill-white" />
                )}
              </button>

              <button
                type="button"
                onClick={() => seekTo(currentTime - 10)}
                aria-label="Rewind 10 seconds"
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                <RotateCcw className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              <button
                type="button"
                onClick={() => seekTo(currentTime + 10)}
                aria-label="Forward 10 seconds"
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                <RotateCw className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isCastingRemote && remoteControllerRef.current && remotePlayerRef.current?.isConnected) {
                    remoteControllerRef.current.muteOrUnmute();
                  } else {
                    setIsMuted((m) => !m);
                  }
                }}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                ) : (
                  <Volume2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                )}
              </button>

              <input
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (isCastingRemote && remotePlayerRef.current && remoteControllerRef.current) {
                    remotePlayerRef.current.volumeLevel = Math.min(1, Math.max(0, v / 100));
                    remoteControllerRef.current.setVolumeLevel();
                  }
                  if (v > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Volume"
                className="hidden sm:block w-24 accent-white cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-0.5 sm:gap-2">
              <span className="mr-1 sm:mr-2 text-[11px] sm:text-sm text-zinc-300 font-mono-tabular whitespace-nowrap">
                {formatTimecode(currentTime)} / {formatTimecode(totalDurationSec)}
              </span>

              {availableAudioTracks.length > 1 && (
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'audio' ? 'none' : 'audio'))}
                  aria-label={t.audioVersion}
                  className={`flex h-9 sm:h-10 items-center gap-1.5 px-2 sm:px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    openMenu === 'audio'
                      ? 'bg-white/20 text-white'
                      : 'text-zinc-200 hover:bg-white/15'
                  }`}
                >
                  <Languages className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {activeTrack?.isSwahiliNarrated ? 'SW' : activeTrack?.audioLanguage || 'Audio'}
                  </span>
                </button>
              )}

              {versionEpisodes.length > 0 && (
                <>
                  {hasPrevEpisode && (
                    <button
                      type="button"
                      onClick={() => switchEpisodeByIndex(activeEpisodeIndex - 1)}
                      aria-label="Previous episode"
                      className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-zinc-200 hover:bg-white/15 transition-colors"
                    >
                      <ChevronLeft className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    </button>
                  )}
                  {hasNextEpisode && (
                    <button
                      type="button"
                      onClick={() => switchEpisodeByIndex(activeEpisodeIndex + 1)}
                      aria-label="Next episode"
                      className="flex h-9 sm:h-10 items-center gap-1 px-2 sm:px-2.5 rounded-md text-xs font-semibold text-zinc-200 hover:bg-white/15 transition-colors"
                    >
                      <span className="hidden sm:inline">Next Ep</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenMenu((m) => (m === 'episodes' ? 'none' : 'episodes'))}
                    aria-label={t.episodes}
                    className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md transition-colors ${
                      openMenu === 'episodes'
                        ? 'bg-white/20 text-white'
                        : 'text-zinc-200 hover:bg-white/15'
                    }`}
                  >
                    <ListVideo className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'cc' ? 'none' : 'cc'))}
                aria-label={t.subtitles}
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md transition-colors ${
                  openMenu === 'cc' || subtitleLang !== 'off'
                    ? 'text-white bg-white/15'
                    : 'text-zinc-300 hover:bg-white/15'
                }`}
              >
                <Captions className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              {airplayAvailable && (
                <button
                  type="button"
                  onClick={handleTriggerAirPlay}
                  aria-label="AirPlay to TV"
                  title="AirPlay"
                  className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md transition-colors ${
                    isAirPlayActive
                      ? 'bg-[#F41E83] text-white'
                      : 'text-zinc-200 hover:bg-white/15'
                  }`}
                >
                  <Airplay className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={handleTriggerGoogleCast}
                aria-label={isCastingRemote ? `Casting to ${castDeviceName || 'TV'}` : 'Cast to TV'}
                title={
                  isCastingRemote
                    ? `Connected: ${castDeviceName || 'Chromecast'}`
                    : castState === 'CONNECTING'
                    ? 'Connecting to Chromecast...'
                    : 'Google Cast'
                }
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md transition-colors ${
                  isCastingRemote
                    ? 'bg-[#F41E83] text-white'
                    : castState === 'CONNECTING'
                    ? 'bg-white/20 text-[#F41E83] animate-pulse'
                    : 'text-zinc-200 hover:bg-white/15'
                }`}
              >
                <Cast className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'settings' ? 'none' : 'settings'))}
                aria-label="Settings"
                className={`flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md transition-colors ${
                  openMenu === 'settings'
                    ? 'bg-white/20 text-white'
                    : 'text-zinc-200 hover:bg-white/15'
                }`}
              >
                <Settings className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              {onToggleMinimize && (
                <button
                  type="button"
                  onClick={handleTogglePiP}
                  aria-label="Picture-in-Picture"
                  title="Picture-in-Picture (i)"
                  className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-zinc-200 hover:bg-white/15 transition-colors"
                >
                  <PictureInPicture2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Toggle fullscreen"
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-md text-zinc-200 hover:bg-white/15 transition-colors"
              >
                {isFullscreen ? <Minimize className="h-4.5 w-4.5 sm:h-5 sm:w-5" /> : <Maximize className="h-4.5 w-4.5 sm:h-5 sm:w-5" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
