import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Captions,
  Languages,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AudioTrackOption,
  LanguageCode,
  MediaItem,
  SubtitlePref,
  VideoQualityPref,
} from '../types/media';
import { INTERNATIONAL_LANGUAGES, UI_COPY } from '../data/translations';
import { NeliLogoMark, PosterVisual } from './BrandMark';

interface VideoPlayerModalProps {
  item: MediaItem;
  episodeId?: string;
  initialTimeSec?: number;
  selectedAudioTrack?: AudioTrackOption;
  availableAudioTracks?: AudioTrackOption[];
  language: LanguageCode;
  defaultQuality?: VideoQualityPref;
  defaultSubtitle?: SubtitlePref;
  onSaveProgress: (
    mediaId: string,
    currentTimeSec: number,
    durationSec: number,
    episodeId?: string
  ) => void;
  onClose: () => void;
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

    const needsProxyForHotlinkOrHttp =
      parsed.protocol === 'http:' ||
      host.endsWith('.b-cdn.net') ||
      host.endsWith('.archive.org');

    // Direct-first for HTTPS HLS manifests (fast startup without double-hop), auto-fallback to proxy on error
    if (pathLower.includes('.m3u8') || parsed.searchParams.get('format') === 'm3u8') {
      return {
        kind: 'hls',
        url: needsProxyForHotlinkOrHttp ? toProxiedStreamUrl(cleanUrl) : cleanUrl,
        rawUrl: cleanUrl,
        preferProxy: needsProxyForHotlinkOrHttp,
      };
    }

    // Direct-first for HTTPS mp4/webm/mkv/mov/m4v/ts/ogg video files, proxying hotlink/http hosts cleanly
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
  defaultSubtitle,
  onSaveProgress,
  onClose,
}) => {
  const t = UI_COPY[language].player;
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [activeTrack, setActiveTrack] = useState<AudioTrackOption | undefined>(
    selectedAudioTrack || availableAudioTracks[0]
  );

  const [activeEpisodeId, setActiveEpisodeId] = useState<string | undefined>(
    episodeId || item.episodes?.[0]?.id
  );

  const activeEpisode = useMemo(
    () => item.episodes?.find((ep) => ep.id === activeEpisodeId),
    [activeEpisodeId, item.episodes]
  );

  const resolvedStream = useMemo(
    () =>
      resolveStreamSource(
        activeTrack?.streamUrl || item.streamUrl,
        activeTrack?.bunnyLibraryId || item.bunnyLibraryId,
        activeTrack?.bunnyVideoId || item.bunnyVideoId
      ),
    [activeTrack, item.bunnyLibraryId, item.bunnyVideoId, item.streamUrl]
  );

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
  const [subtitleLang, setSubtitleLang] = useState<SubtitlePref>(
    defaultSubtitle !== undefined ? defaultSubtitle : language
  );
  const [serverCaptions, setServerCaptions] = useState<TimedCaptionCue[]>([]);
  const [shortcutFeedback, setShortcutFeedback] = useState<string | null>(null);

  const [openMenu, setOpenMenu] = useState<'none' | 'cc' | 'settings' | 'episodes' | 'audio'>('none');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [hoverTime, setHoverTime] = useState<{ sec: number; pct: number } | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [bufferPercent, setBufferPercent] = useState(1);
  const idleTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const showShortcutBadge = (label: string) => {
    setShortcutFeedback(label);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setShortcutFeedback(null), 1100);
  };

  useEffect(() => {
    setVideoError(false);
    setUseProxyFallback(Boolean(resolvedStream?.preferProxy));
    setHlsLevels([]);
    setIsBuffering(resolvedStream?.kind === 'hls' || resolvedStream?.kind === 'video');
    setBufferPercent(4);
  }, [resolvedStream?.preferProxy, resolvedStream?.rawUrl, resolvedStream?.url, resolvedStream?.kind]);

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

  const effectiveMediaUrl = useMemo(() => {
    if (!resolvedStream) return undefined;
    if (resolvedStream.kind === 'iframe') return resolvedStream.url;
    if (useProxyFallback && resolvedStream.rawUrl) {
      return toProxiedStreamUrl(resolvedStream.rawUrl);
    }
    return resolvedStream.url;
  }, [resolvedStream, useProxyFallback]);

  const updateBufferFromVideo = (v: HTMLVideoElement) => {
    if (v.buffered && v.buffered.length > 0) {
      const now = v.currentTime || 0;
      for (let i = 0; i < v.buffered.length; i += 1) {
        if (v.buffered.end(i) >= now) {
          const ahead = v.buffered.end(i) - now;
          const pct = Math.min(99, Math.max(12, Math.round((ahead / 4) * 100)));
          setBufferPercent((prev) => Math.max(prev, pct));
          break;
        }
      }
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
    if (!video || resolvedStream?.kind !== 'hls' || !effectiveMediaUrl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setIsBuffering(true);
    setBufferPercent((p) => Math.max(p, 8));

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        startFragPrefetch: true,
        maxBufferLength: 18,
        maxMaxBufferLength: 45,
        manifestLoadingTimeOut: 9000,
        fragLoadingTimeOut: 14000,
      });
      hlsRef.current = hls;
      hls.loadSource(effectiveMediaUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_LOADING, () => {
        setIsBuffering(true);
        setBufferPercent((p) => Math.max(p, 15));
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        setBufferPercent((p) => Math.max(p, 42));
        if (data.levels?.length) {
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
        if (initialTimeSec > 0) {
          video.currentTime = initialTimeSec;
        }
        video.play().catch(() => {});
      });

      hls.on(Hls.Events.FRAG_LOADING, () => {
        setBufferPercent((p) => Math.max(p, 60));
      });

      hls.on(Hls.Events.FRAG_LOADED, () => {
        setBufferPercent((p) => Math.max(p, 88));
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          if (!useProxyFallback && resolvedStream.rawUrl) {
            hls.destroy();
            hlsRef.current = null;
            setBufferPercent(20);
            setUseProxyFallback(true);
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
      video.play().catch(() => {});
    } else {
      setIsBuffering(false);
      setVideoError(true);
    }
    return undefined;
  }, [effectiveMediaUrl, initialTimeSec, resolvedStream, useProxyFallback]);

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

  const isHtmlVideo = resolvedStream?.kind === 'video' || resolvedStream?.kind === 'hls';

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isHtmlVideo) return;
    if (isPlaying) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isPlaying, isHtmlVideo]);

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
    if (!isPlaying || isHtmlVideo || resolvedStream?.kind === 'iframe') return;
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
  }, [isPlaying, playbackSpeed, isHtmlVideo, resolvedStream?.kind, totalDurationSec]);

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

  const seekTo = (targetSec: number) => {
    const clamped = Math.min(totalDurationSec, Math.max(0, targetSec));
    setCurrentTime(clamped);
    if (videoRef.current && isHtmlVideo) {
      videoRef.current.currentTime = clamped;
    }
  };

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

  // All Standard YouTube Keyboard Shortcuts
  useEffect(() => {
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

      if (key === ' ' || lower === 'k') {
        e.preventDefault();
        setIsPlaying((prev) => {
          showShortcutBadge(!prev ? 'Play' : 'Pause');
          return !prev;
        });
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
  }, [currentTime, language, onClose, openMenu, playbackSpeed, totalDurationSec]);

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
      aria-modal="true"
      aria-label={`Playing ${item.title}`}
      onMouseMove={revealHud}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none overflow-hidden"
    >
      {/* Main Media Stage */}
      <div
        className="relative flex-1 overflow-hidden bg-black"
        onClick={() => {
          if (resolvedStream?.kind === 'iframe') return;
          revealHud();
          if (openMenu !== 'none') {
            setOpenMenu('none');
          } else {
            setIsPlaying((p) => !p);
          }
        }}
        onDoubleClick={() => {
          if (resolvedStream?.kind !== 'iframe') toggleFullscreen();
        }}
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
            ref={videoRef}
            src={resolvedStream?.kind === 'video' ? effectiveMediaUrl : undefined}
            autoPlay
            playsInline
            preload="auto"
            onLoadStart={() => {
              setIsBuffering(true);
              setBufferPercent((p) => Math.max(p, 5));
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setBufferPercent((p) => Math.max(p, 65));
              if (Number.isFinite(v.duration) && v.duration > 0) {
                setVideoDurationSec(v.duration);
                if (initialTimeSec > 0 && initialTimeSec < v.duration - 3) {
                  v.currentTime = initialTimeSec;
                }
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
            onPlaying={() => {
              setBufferPercent(100);
              setIsBuffering(false);
            }}
            onTimeUpdate={(e) => {
              setCurrentTime(e.currentTarget.currentTime);
              if (e.currentTarget.readyState >= 3 && isBuffering) {
                setBufferPercent(100);
                setIsBuffering(false);
              }
            }}
            onEnded={() => setIsPlaying(false)}
            onError={() => {
              if (!useProxyFallback && resolvedStream?.rawUrl) {
                setIsBuffering(true);
                setBufferPercent(22);
                setUseProxyFallback(true);
                return;
              }
              setIsBuffering(false);
              setVideoError(true);
            }}
            className="h-full w-full object-contain bg-black"
          />
        ) : (
          <>
            <div className={`absolute inset-0 ${isPlaying ? 'animate-cinema-pan' : ''}`}>
              <PosterVisual item={item} variant="backdrop" />
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/45" />
          </>
        )}

        {/* YouTube Shortcut Feedback Badge */}
        {shortcutFeedback && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-black/80 px-4 py-2 text-sm font-bold text-white backdrop-blur-md border border-white/15 shadow-xl">
            {shortcutFeedback}
          </div>
        )}

        {/* Dead-Center NeliPlay Logo Medallion & 1%–100% Buffering Progress Ring */}
        {resolvedStream?.kind !== 'iframe' && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            {isBuffering && !videoError ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl bg-black/75 px-6 py-5 backdrop-blur-md border border-white/15 shadow-2xl">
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
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPlaying(true);
                }}
                aria-label="Play"
                className="pointer-events-auto flex h-20 w-20 items-center justify-center rounded-full bg-black/75 backdrop-blur-md border border-white/25 shadow-2xl transition-transform hover:scale-105"
              >
                <NeliLogoMark size={52} className="rounded-xl" />
              </button>
            ) : (
              <div className="opacity-15">
                <NeliLogoMark size={56} className="rounded-xl" />
              </div>
            )}
          </div>
        )}

        {/* Captions Overlay (10 Languages) */}
        {resolvedStream?.kind !== 'iframe' && activeSubtitle && (
          <div
            className={`pointer-events-none absolute inset-x-4 z-10 flex justify-center transition-all duration-200 ${
              showControls ? 'bottom-28' : 'bottom-10'
            }`}
          >
            <p className="max-w-2xl rounded bg-black/85 px-4 py-1.5 text-center text-sm sm:text-lg font-medium text-white shadow-lg border border-white/10">
              {activeSubtitle}
            </p>
          </div>
        )}
      </div>

      {/* Top Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between gap-4 px-4 sm:px-6 py-4 bg-gradient-to-b from-black/85 to-transparent transition-opacity duration-300 ${
          showControls || resolvedStream?.kind === 'iframe'
            ? 'opacity-100'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 transition-colors shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-sm sm:text-base font-bold text-white truncate">
              {item.title}
              {activeEpisode
                ? ` — S${activeEpisode.season}·E${activeEpisode.number}: ${
                    language === 'sw' ? activeEpisode.titleSw : activeEpisode.titleEn
                  }`
                : ''}
            </h1>
            <p className="text-[11px] text-zinc-300">
              {activeTrack ? activeTrack.label : item.language} · {quality} · {item.watchId}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 transition-colors shrink-0"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Popover Panels */}
      {openMenu !== 'none' && (
        <div
          className="absolute bottom-24 right-4 sm:right-8 z-30 w-72 sm:w-80 rounded-xl border border-white/12 bg-[#141418]/95 p-4 shadow-2xl backdrop-blur-xl"
          onClick={(e) => e.stopPropagation()}
        >
          {openMenu === 'audio' && availableAudioTracks.length > 0 && (
            <div className="space-y-3">
              <p className="font-display text-sm font-bold text-white">{t.audioVersion}</p>
              <div className="space-y-1">
                {availableAudioTracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      setActiveTrack(track);
                      setOpenMenu('none');
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-xs sm:text-sm transition-colors ${
                      activeTrack?.id === track.id
                        ? 'bg-[#F41E83] text-white font-semibold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <span>{track.label}</span>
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
          )}

          {openMenu === 'episodes' && item.episodes && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              <p className="font-display text-sm font-bold text-white">{t.episodes}</p>
              {item.episodes.map((ep) => {
                const active = ep.id === activeEpisodeId;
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
      {resolvedStream?.kind !== 'iframe' && (
        <div
          className={`absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 sm:px-6 pb-4 pt-8 space-y-3 transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div
            className="relative flex items-center py-1"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setHoverTime({ sec: pct * totalDurationSec, pct: pct * 100 });
            }}
            onMouseLeave={() => setHoverTime(null)}
          >
            {hoverTime && (
              <div
                className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/90 px-2 py-0.5 text-[11px] font-mono-tabular text-white"
                style={{ left: `${hoverTime.pct}%` }}
              >
                {formatTimecode(hoverTime.sec)}
              </div>
            )}
            <div className="relative h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
              <div className="h-full bg-[#F41E83]" style={{ width: `${progressPercent}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={totalDurationSec}
              value={currentTime}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek timeline"
              className="absolute inset-0 h-5 w-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-10 w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-white" />
                ) : (
                  <Play className="h-5 w-5 fill-white" />
                )}
              </button>

              <button
                type="button"
                onClick={() => seekTo(currentTime - 10)}
                aria-label="Rewind 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                <RotateCcw className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => seekTo(currentTime + 10)}
                aria-label="Forward 10 seconds"
                className="flex h-10 w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                <RotateCw className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                className="flex h-10 w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-5 w-5" />
                ) : (
                  <Volume2 className="h-5 w-5" />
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
                  if (v > 0 && isMuted) setIsMuted(false);
                }}
                aria-label="Volume"
                className="hidden sm:block w-24 accent-white cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="mr-2 text-xs sm:text-sm text-zinc-300 font-mono-tabular">
                {formatTimecode(currentTime)} / {formatTimecode(totalDurationSec)}
              </span>

              {availableAudioTracks.length > 1 && (
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'audio' ? 'none' : 'audio'))}
                  aria-label={t.audioVersion}
                  className={`flex h-10 items-center gap-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                    openMenu === 'audio'
                      ? 'bg-white/20 text-white'
                      : 'text-zinc-200 hover:bg-white/15'
                  }`}
                >
                  <Languages className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {activeTrack?.isSwahiliNarrated ? 'SW' : 'Main'}
                  </span>
                </button>
              )}

              {item.kind === 'series' && item.episodes && item.episodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'episodes' ? 'none' : 'episodes'))}
                  aria-label={t.episodes}
                  className={`flex h-10 w-10 items-center justify-center rounded-md transition-colors ${
                    openMenu === 'episodes'
                      ? 'bg-white/20 text-white'
                      : 'text-zinc-200 hover:bg-white/15'
                  }`}
                >
                  <ListVideo className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'cc' ? 'none' : 'cc'))}
                aria-label={t.subtitles}
                className={`flex h-10 w-10 items-center justify-center rounded-md transition-colors ${
                  openMenu === 'cc' || subtitleLang !== 'off'
                    ? 'text-white bg-white/15'
                    : 'text-zinc-300 hover:bg-white/15'
                }`}
              >
                <Captions className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'settings' ? 'none' : 'settings'))}
                aria-label="Settings"
                className={`flex h-10 w-10 items-center justify-center rounded-md transition-colors ${
                  openMenu === 'settings'
                    ? 'bg-white/20 text-white'
                    : 'text-zinc-200 hover:bg-white/15'
                }`}
              >
                <Settings className="h-5 w-5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Toggle fullscreen"
                className="flex h-10 w-10 items-center justify-center rounded-md text-zinc-200 hover:bg-white/15 transition-colors"
              >
                {isFullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
