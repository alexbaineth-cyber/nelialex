import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Pause,
  Play,
  Radio,
  Search,
  Settings2,
  Share2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LanguageCode, LiveChannel } from '../types/media';
import { UI_COPY } from '../data/translations';
import { getAdaptiveHlsConfig } from '../lib/network';
import { NeliLogoMark } from './BrandMark';
import { TanzaniaBannerAdStrip } from './TanzaniaSponsorAd';
import { AdsterraResponsiveLeaderboard } from './AdsterraAds';

interface LiveTVViewProps {
  channels: LiveChannel[];
  activeWatchChannel: LiveChannel | null;
  language: LanguageCode;
  onSelectChannel: (channel: LiveChannel) => void;
  onBackToGrid: () => void;
  onShareChannel: (channel: LiveChannel) => void;
  showTanzaniaAds?: boolean;
}

type ChannelFilter = 'all' | 'news' | 'kids' | 'cinema' | 'general';

interface QualityOption {
  label: string;
  levelIndex: number; // -1 = Auto
}

export const LiveTVView: React.FC<LiveTVViewProps> = ({
  channels,
  activeWatchChannel,
  language,
  onSelectChannel,
  onBackToGrid,
  onShareChannel,
  showTanzaniaAds = false,
}) => {
  const t = UI_COPY[language].live;

  const [filter, setFilter] = useState<ChannelFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(85);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [streamFailed, setStreamFailed] = useState(false);

  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [qualityOptions, setQualityOptions] = useState<QualityOption[]>([
    { label: 'Auto', levelIndex: -1 },
    { label: '1080p', levelIndex: 0 },
    { label: '720p', levelIndex: 1 },
    { label: '480p', levelIndex: 2 },
  ]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [selectedQualityLabel, setSelectedQualityLabel] = useState<string>('Auto');

  const [isBuffering, setIsBuffering] = useState(true);
  const [bufferPercent, setBufferPercent] = useState(1);
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [fallbackAttempted, setFallbackAttempted] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);

  const idleTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<{ reset: () => void } | null>(null);
  const hlsRecoverAttemptsRef = useRef(0);

  const showNotice = (msg: string) => {
    setShortcutNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setShortcutNotice(null), 1100);
  };

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return channels.filter((ch) => {
      if (filter !== 'all') {
        if (filter === 'general') {
          if (ch.streamTag !== 'general' && ch.streamTag !== 'music') return false;
        } else if (ch.streamTag !== filter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.contentId.toLowerCase().includes(q) ||
        ch.watchId.toLowerCase().includes(q) ||
        ch.shareId.toLowerCase().includes(q) ||
        (ch.country && ch.country.toLowerCase().includes(q)) ||
        ch.categorySw.toLowerCase().includes(q) ||
        ch.categoryEn.toLowerCase().includes(q)
      );
    });
  }, [channels, filter, searchQuery]);

  // Reset play & buffering state when switching active watch channel
  useEffect(() => {
    if (activeWatchChannel) {
      const isHttp = activeWatchChannel.streamUrl.trim().toLowerCase().startsWith('http://');
      setIsPlaying(true);
      setQualityMenuOpen(false);
      setUseProxyFallback(isHttp);
      setFallbackAttempted(false);
      hlsRecoverAttemptsRef.current = 0;
      setIsBuffering(true);
      setBufferPercent(5);
      setStreamFailed(false);
    }
  }, [activeWatchChannel]);

  // Smooth progressive 1% -> 95% buffering feedback while waiting for live packets
  useEffect(() => {
    if (!activeWatchChannel || !isBuffering || streamFailed) return;
    const timer = window.setInterval(() => {
      setBufferPercent((prev) => {
        if (prev >= 94) return prev;
        const step = prev < 35 ? 7 : prev < 70 ? 4 : 2;
        return Math.min(94, prev + step);
      });
    }, 260);
    return () => window.clearInterval(timer);
  }, [activeWatchChannel, isBuffering, streamFailed]);

  // Attach HLS Live Stream direct-first for fast start, automatically falling back to hardened stream proxy
  useEffect(() => {
    const video = videoRef.current;
    if (!activeWatchChannel || !video || !activeWatchChannel.streamUrl) return;

    setStreamFailed(false);
    setSelectedLevel(-1);
    setSelectedQualityLabel('Auto');
    setQualityMenuOpen(false);
    setIsBuffering(true);
    setBufferPercent((p) => Math.max(p, 8));

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      try {
        dashRef.current.reset();
      } catch {
        // Ignore reset error
      }
      dashRef.current = null;
    }

    const rawUrl = activeWatchChannel.streamUrl.trim();
    const lowerPath = (() => {
      try {
        return new URL(rawUrl).pathname.toLowerCase();
      } catch {
        return rawUrl.toLowerCase();
      }
    })();
    const effectiveType =
      activeWatchChannel.streamType && activeWatchChannel.streamType !== 'auto'
        ? activeWatchChannel.streamType
        : lowerPath.includes('.mpd')
        ? 'dash'
        : lowerPath.includes('.mp4') || lowerPath.includes('.webm')
        ? 'mp4'
        : 'hls';

    if (effectiveType === 'dash') {
      let cancelled = false;
      type DashGlobal = {
        MediaPlayer: {
          (): {
            create: () => {
              on: (event: string, cb: () => void) => void;
              initialize: (el: HTMLVideoElement, url: string, autoPlay: boolean) => void;
              reset: () => void;
            };
          };
          events: { STREAM_INITIALIZED: string; ERROR: string };
        };
      };
      const loadDashJs = (): Promise<DashGlobal> =>
        new Promise((resolve, reject) => {
          const w = window as unknown as { dashjs?: DashGlobal };
          if (w.dashjs) {
            resolve(w.dashjs);
            return;
          }
          const existing = document.querySelector<HTMLScriptElement>('script[data-neliplay-dashjs="1"]');
          if (existing) {
            existing.addEventListener('load', () => (w.dashjs ? resolve(w.dashjs) : reject(new Error('dashjs missing'))));
            existing.addEventListener('error', () => reject(new Error('dashjs load failed')));
            return;
          }
          const script = document.createElement('script');
          script.src = 'https://cdn.jsdelivr.net/npm/dashjs@5.3.0/dist/dash.all.min.js';
          script.async = true;
          script.crossOrigin = 'anonymous';
          script.setAttribute('data-neliplay-dashjs', '1');
          script.onload = () => (w.dashjs ? resolve(w.dashjs) : reject(new Error('dashjs missing')));
          script.onerror = () => reject(new Error('dashjs load failed'));
          document.head.appendChild(script);
        });

      void (async () => {
        try {
          const dashjs = await loadDashJs();
          if (cancelled) return;
          const player = dashjs.MediaPlayer().create();
          dashRef.current = player;
          player.on(dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
            setBufferPercent(95);
            setIsBuffering(false);
          });
          player.on(dashjs.MediaPlayer.events.ERROR, () => {
            setIsBuffering(false);
            setStreamFailed(true);
          });
          player.initialize(video, rawUrl, true);
        } catch {
          if (!cancelled) {
            setIsBuffering(false);
            setStreamFailed(true);
          }
        }
      })();
      return () => {
        cancelled = true;
        if (dashRef.current) {
          try {
            dashRef.current.reset();
          } catch {
            // Ignore reset error
          }
          dashRef.current = null;
        }
      };
    }

    if (effectiveType === 'mp4') {
      video.src = rawUrl;
      video.play().catch(() => {});
      return undefined;
    }

    const src = useProxyFallback
      ? `/api/stream-proxy?url=${encodeURIComponent(rawUrl)}`
      : rawUrl;

    if (Hls.isSupported()) {
      const hls = new Hls(getAdaptiveHlsConfig(true));
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_LOADING, () => {
        setIsBuffering(true);
        setBufferPercent((p) => Math.max(p, 16));
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        hlsRecoverAttemptsRef.current = 0;
        setBufferPercent((p) => Math.max(p, 48));
        if (data.levels && data.levels.length > 0) {
          const levels: QualityOption[] = [{ label: 'Auto', levelIndex: -1 }];
          const seen = new Set<string>();
          data.levels
            .map((lvl, idx) => ({
              label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)}k`,
              levelIndex: idx,
              height: lvl.height || 0,
            }))
            .sort((a, b) => b.height - a.height)
            .forEach((opt) => {
              if (!seen.has(opt.label)) {
                seen.add(opt.label);
                levels.push({ label: opt.label, levelIndex: opt.levelIndex });
              }
            });
          if (levels.length > 1) {
            setQualityOptions(levels);
          }
        }
        video.play().catch(() => {});
      });

      hls.on(Hls.Events.FRAG_LOADING, () => {
        setBufferPercent((p) => Math.max(p, 65));
      });

      hls.on(Hls.Events.FRAG_LOADED, () => {
        hlsRecoverAttemptsRef.current = 0;
        setBufferPercent((p) => Math.max(p, 88));
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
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
          if (!fallbackAttempted) {
            hls.destroy();
            hlsRef.current = null;
            hlsRecoverAttemptsRef.current = 0;
            setBufferPercent(22);
            setFallbackAttempted(true);
            setUseProxyFallback((prev) => !prev);
            return;
          }
          setIsBuffering(false);
          setStreamFailed(true);
        }
      });

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.play().catch(() => {});
    } else {
      setIsBuffering(false);
      setStreamFailed(true);
    }

    return undefined;
  }, [activeWatchChannel, fallbackAttempted, retryNonce, useProxyFallback]);

  // Sync play/pause
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeWatchChannel) return;
    if (isPlaying) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isPlaying, activeWatchChannel]);

  // Sync mute & volume
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    video.volume = volume / 100;
  }, [isMuted, volume]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const revealHud = () => {
    setHudVisible(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (isPlaying && !qualityMenuOpen) setHudVisible(false);
    }, 3200);
  };

  useEffect(() => {
    revealHud();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWatchChannel?.id, isPlaying, qualityMenuOpen]);

  const handleSelectQuality = (opt: QualityOption) => {
    setSelectedLevel(opt.levelIndex);
    setSelectedQualityLabel(opt.label);
    setQualityMenuOpen(false);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = opt.levelIndex;
    }
  };

  const toggleFullscreen = async () => {
    if (!playerBoxRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await playerBoxRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  // YouTube-Style Keyboard Shortcuts on Live TV Watch Page
  useEffect(() => {
    if (!activeWatchChannel) return;
    const isInput = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isInput(e.target)) return;
      revealHud();
      const lower = e.key.toLowerCase();
      if (e.key === ' ' || lower === 'k') {
        e.preventDefault();
        setIsPlaying((p) => {
          showNotice(!p ? 'Play' : 'Pause');
          return !p;
        });
      } else if (lower === 'm') {
        e.preventDefault();
        setIsMuted((m) => {
          showNotice(!m ? 'Muted' : 'Unmuted');
          return !m;
        });
      } else if (lower === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.min(100, v + 5);
          setIsMuted(false);
          showNotice(`Volume ${next}%`);
          return next;
        });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => {
          const next = Math.max(0, v - 5);
          showNotice(`Volume ${next}%`);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeWatchChannel]);

  const filterTabs: { id: ChannelFilter; label: string }[] = [
    { id: 'all', label: language === 'sw' ? 'Zote' : 'All' },
    { id: 'news', label: language === 'sw' ? 'Habari' : 'News' },
    { id: 'cinema', label: language === 'sw' ? 'Filamu' : 'Movies' },
    { id: 'kids', label: language === 'sw' ? 'Watoto' : 'Kids' },
    { id: 'general', label: language === 'sw' ? 'Nyingine' : 'Lifestyle' },
  ];

  // MODE 1: Dedicated YouTube-PC Live TV Watch Page (/live/:watchId)
  if (activeWatchChannel) {
    const playlistChannels = filteredChannels.length > 0 ? filteredChannels : channels;
    const clampedBufferPct = Math.min(100, Math.max(1, Math.round(bufferPercent)));
    const ringRadius = 40;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference * (1 - clampedBufferPct / 100);

    return (
      <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-12 space-y-5 select-none">
        {/* Back to Live Directory */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={onBackToGrid}
            className="inline-flex items-center gap-2 rounded-md bg-[#16161B] hover:bg-[#1E1E26] border border-white/10 px-3.5 py-2 text-xs sm:text-sm font-medium text-white transition-colors min-h-[38px]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t.backToChannels}</span>
          </button>

          <span className="text-[11px] sm:text-xs font-mono-tabular text-zinc-400 truncate max-w-full">
            ID: {activeWatchChannel.contentId} · Watch: {activeWatchChannel.watchId}
          </span>
        </div>

        {/* YouTube-Style Desktop 2-Column Watch Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6 items-start">
          {/* Left Primary Watch Column */}
          <div className="min-w-0 space-y-4">
            {/* 16:9 Live Video Player (Strictly NO timeline — Quality + Simple Live Controls Only) */}
            <div
              ref={playerBoxRef}
              onMouseMove={revealHud}
              onClick={() => {
                revealHud();
                setQualityMenuOpen(false);
              }}
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-black border border-white/10 shadow-2xl"
            >
              {!streamFailed ? (
                <video
                  key={`${activeWatchChannel.id}-${useProxyFallback ? 'proxy' : 'direct'}-${retryNonce}`}
                  ref={videoRef}
                  playsInline
                  autoPlay
                  preload="metadata"
                  poster={activeWatchChannel.previewImage}
                  onLoadStart={() => {
                    setIsBuffering(true);
                    setBufferPercent((p) => Math.max(p, 6));
                  }}
                  onWaiting={() => {
                    setIsBuffering(true);
                    setBufferPercent((p) => (p >= 100 ? 35 : Math.max(10, p)));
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
                  onError={() => {
                    if (!fallbackAttempted) {
                      setIsBuffering(true);
                      setBufferPercent(24);
                      setFallbackAttempted(true);
                      setUseProxyFallback((prev) => !prev);
                      return;
                    }
                    setIsBuffering(false);
                    setStreamFailed(true);
                  }}
                  className="h-full w-full object-contain bg-black"
                />
              ) : (
                <div className="relative h-full w-full">
                  <img
                    src={activeWatchChannel.previewImage}
                    alt={activeWatchChannel.name}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className={`h-full w-full object-contain bg-[#121218] p-10 ${isPlaying ? 'animate-cinema-pan' : ''}`}
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setStreamFailed(false);
                        setFallbackAttempted(false);
                        hlsRecoverAttemptsRef.current = 0;
                        setIsBuffering(true);
                        setBufferPercent(8);
                        setRetryNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-xs font-bold text-white shadow-xl"
                    >
                      <Play className="h-3.5 w-3.5 fill-white" />
                      <span>{language === 'sw' ? 'Jaribu Live Tena' : 'Retry Live Feed'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Dead-Center NeliPlay N Logo Medallion & 1%–100% Live Buffering Ring */}
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center scale-75 sm:scale-100">
                {isBuffering && !streamFailed ? (
                  <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-black/75 px-5 py-4 backdrop-blur-md border border-white/15 shadow-2xl">
                    <div className="relative flex h-24 w-24 items-center justify-center">
                      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 92 92" aria-hidden="true">
                        <circle
                          cx="46"
                          cy="46"
                          r={ringRadius}
                          fill="none"
                          stroke="rgba(255,255,255,0.16)"
                          strokeWidth="5"
                        />
                        <circle
                          cx="46"
                          cy="46"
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
                        <NeliLogoMark size={46} className="rounded-xl shadow-lg" />
                      </div>
                    </div>
                    <div className="text-center">
                      <p className="font-mono-tabular text-sm font-bold text-white">
                        {clampedBufferPct}%
                      </p>
                      <p className="text-[11px] font-medium text-zinc-300">
                        {language === 'sw' ? 'Inaunganisha Live...' : 'Buffering live feed...'}
                      </p>
                    </div>
                  </div>
                ) : !isPlaying ? (
                  <NeliLogoMark size={64} className="rounded-2xl shadow-2xl" />
                ) : (
                  <div className="opacity-20">
                    <NeliLogoMark size={52} className="rounded-2xl" />
                  </div>
                )}
              </div>

              {/* Top Live Channel Bug */}
              <div className="absolute top-2.5 sm:top-3.5 left-2.5 sm:left-3.5 right-3 z-10 flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded bg-rose-600 px-2 sm:px-2.5 py-0.5 text-[10px] sm:text-[11px] font-bold tracking-wider text-white shadow shrink-0">
                  <Radio className="h-3 w-3 animate-pulse" />
                  {t.liveBadge}
                </span>
                <span className="rounded bg-black/75 px-2 sm:px-2.5 py-0.5 text-[11px] sm:text-xs font-semibold text-white backdrop-blur-sm truncate max-w-[55vw] sm:max-w-xs">
                  {activeWatchChannel.name}
                </span>
              </div>

              {shortcutNotice && (
                <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 rounded-lg bg-black/80 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur-md border border-white/15">
                  {shortcutNotice}
                </div>
              )}

              {/* Quality Selector Popover */}
              {qualityMenuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute bottom-16 right-4 z-30 w-40 rounded-xl border border-white/15 bg-[#141418]/95 p-2 shadow-2xl backdrop-blur-xl"
                >
                  <p className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    {UI_COPY[language].player.quality}
                  </p>
                  <div className="mt-1 space-y-1">
                    {qualityOptions.map((opt) => (
                      <button
                        key={`${opt.label}-${opt.levelIndex}`}
                        type="button"
                        onClick={() => handleSelectQuality(opt)}
                        className={`block w-full rounded-md px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                          selectedLevel === opt.levelIndex
                            ? 'bg-[#F41E83] text-white'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Simple Live Controls Bar (NO timeline / scrub bar) */}
              <div
                className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/95 via-black/65 to-transparent p-2.5 sm:p-5 transition-opacity duration-300 ${
                  hudVisible || !isPlaying || qualityMenuOpen ? 'opacity-100' : 'opacity-0'
                }`}
              >
                <div className="flex items-center justify-between gap-2 sm:gap-4">
                  <div className="flex items-center gap-1.5 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPlaying((p) => !p);
                      }}
                      aria-label={isPlaying ? 'Pause stream' : 'Play stream'}
                      className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-[#F41E83] hover:bg-[#e01977] text-white transition-colors"
                    >
                      {isPlaying ? (
                        <Pause className="h-4 w-4 fill-current" />
                      ) : (
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMuted((m) => !m);
                      }}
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
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setVolume(val);
                        if (val > 0 && isMuted) setIsMuted(false);
                      }}
                      aria-label="Volume"
                      className="hidden sm:block w-24 accent-[#F41E83] cursor-pointer"
                    />

                    <span className="ml-1 inline-flex items-center gap-1.5 text-xs font-bold text-rose-400">
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                      {t.liveBadge}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setQualityMenuOpen((o) => !o);
                      }}
                      aria-label="Video quality"
                      className="inline-flex items-center gap-1.5 rounded-md bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <Settings2 className="h-4 w-4" />
                      <span>{selectedQualityLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFullscreen();
                      }}
                      aria-label="Toggle fullscreen"
                      className="flex h-10 w-10 items-center justify-center rounded-md text-white hover:bg-white/15 transition-colors"
                    >
                      {isFullscreen ? (
                        <Minimize className="h-5 w-5" />
                      ) : (
                        <Maximize className="h-5 w-5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Channel Title & Metadata Row (YouTube PC Watch Page Style) */}
            <div className="space-y-4">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
                {activeWatchChannel.name} —{' '}
                {language === 'sw' ? activeWatchChannel.currentShowSw : activeWatchChannel.currentShowEn}
              </h1>

              <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-full bg-[#191922] border border-white/10 p-1.5 flex items-center justify-center overflow-hidden shrink-0">
                    <img
                      src={activeWatchChannel.previewImage}
                      alt={activeWatchChannel.name}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <div>
                    <p className="font-display text-sm sm:text-base font-bold text-white">
                      {activeWatchChannel.name}
                    </p>
                    <p className="text-xs text-zinc-400">
                      {language === 'sw'
                        ? activeWatchChannel.categorySw
                        : activeWatchChannel.categoryEn}{' '}
                      · {activeWatchChannel.contentId}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#16161D] border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-200 font-mono-tabular">
                    <Users className="h-3.5 w-3.5 text-[#F41E83]" />
                    {activeWatchChannel.viewers} {t.viewersWatching}
                  </span>

                  <button
                    type="button"
                    onClick={() => onShareChannel(activeWatchChannel)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#16161D] hover:bg-[#22222C] border border-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t.shareChannel}</span>
                  </button>
                </div>
              </div>

              {/* Channel Description Box */}
              <div className="rounded-xl bg-[#13131A] border border-white/8 p-4 space-y-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-zinc-300 font-mono-tabular">
                  <span>Content ID: {activeWatchChannel.contentId}</span>
                  <span>Watch ID: {activeWatchChannel.watchId}</span>
                  <span>Share ID: {activeWatchChannel.shareId}</span>
                </div>
                <p className="text-zinc-200 leading-relaxed">
                  {language === 'sw'
                    ? activeWatchChannel.descriptionSw
                    : activeWatchChannel.descriptionEn}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/8 text-xs">
                  <div>
                    <span className="text-zinc-400">{t.nowPlaying}: </span>
                    <span className="font-semibold text-white">
                      {language === 'sw'
                        ? activeWatchChannel.currentShowSw
                        : activeWatchChannel.currentShowEn}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-400">{t.upNext}: </span>
                    <span className="font-semibold text-white">
                      {language === 'sw'
                        ? activeWatchChannel.nextShowSw
                        : activeWatchChannel.nextShowEn}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: Scrollable Live Channels Playlist */}
          <aside className="space-y-3 lg:sticky lg:top-20">
            <div className="rounded-xl bg-[#111117] border border-white/8 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-white">{t.moreChannels}</h2>
                <span className="text-xs font-mono-tabular text-zinc-400">
                  {playlistChannels.length}
                </span>
              </div>

              {/* Compact Filter Row */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {filterTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      filter === tab.id
                        ? 'bg-white text-[#0A0A0F] font-semibold'
                        : 'bg-[#1A1A22] text-zinc-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Scrollable Channel Rows */}
              <div className="max-h-[360px] lg:max-h-[580px] overflow-y-auto space-y-2 pr-1">
                {playlistChannels.map((ch) => {
                  const isCurrent = ch.id === activeWatchChannel.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => onSelectChannel(ch)}
                      className={`flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors ${
                        isCurrent
                          ? 'bg-[#F41E83]/15 border border-[#F41E83]/45'
                          : 'hover:bg-[#191922] border border-transparent'
                      }`}
                    >
                      <div className="relative w-28 aspect-video shrink-0 overflow-hidden rounded-md bg-[#181822]">
                        <img
                          src={ch.previewImage}
                          alt={ch.name}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-1.5"
                        />
                        <span className="absolute bottom-1 right-1 rounded bg-rose-600 px-1 py-0.5 text-[9px] font-bold text-white leading-none">
                          LIVE
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`font-display text-xs sm:text-sm font-semibold truncate ${
                            isCurrent ? 'text-[#F41E83]' : 'text-white'
                          }`}
                        >
                          {ch.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-400 truncate">
                          {language === 'sw' ? ch.currentShowSw : ch.currentShowEn}
                        </p>
                        <p className="mt-0.5 text-[10px] font-mono-tabular text-zinc-500">
                          {ch.contentId} · {ch.viewers}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      </section>
    );
  }

  // MODE 2: Live TV Directory Grid (/live)
  return (
    <section className="mx-auto max-w-[1440px] px-3 sm:px-6 lg:px-10 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-24 pb-12 space-y-7 select-none">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {t.title}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-zinc-400">
            {channels.length} {t.channelsHeader} — {t.subtitle}
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search channel, category, or Content ID (e.g. LV120)..."
            className="w-full rounded-lg border border-white/10 bg-[#141418] py-2.5 pl-9 pr-8 text-sm text-white placeholder:text-zinc-500 focus:border-[#F41E83] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div role="tablist" className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {filterTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                active
                  ? 'bg-[#F41E83] text-white font-semibold'
                  : 'bg-[#16161B] text-zinc-300 hover:text-white hover:bg-[#1E1E24]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto"
      />

      {/* Live TV Directory Grid — Clicking a Channel Navigates to its Dedicated Watch Page */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
        {filteredChannels.map((channel) => (
          <button
            key={channel.id}
            type="button"
            onClick={() => onSelectChannel(channel)}
            className="group flex flex-col overflow-hidden rounded-xl bg-[#13131A] text-left border border-white/8 hover:border-white/25 transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
          >
            <div className="relative aspect-video w-full overflow-hidden bg-[#191922] flex items-center justify-center">
              <img
                src={channel.previewImage}
                alt={channel.name}
                draggable={false}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain bg-[#181820] p-4 transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent" />

              <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white shadow">
                <Radio className="h-3 w-3" />
                {t.liveBadge}
              </span>

              <span className="absolute top-3 right-3 rounded bg-black/75 px-2 py-0.5 text-[10px] font-mono-tabular text-zinc-200">
                {channel.contentId}
              </span>

              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F41E83] text-white shadow-xl">
                  <Play className="h-5 w-5 fill-white ml-0.5" />
                </span>
              </div>

              <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
                <span className="font-display text-sm sm:text-base font-bold text-white truncate">
                  {channel.name}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-200 font-mono-tabular shrink-0">
                  <Users className="h-3 w-3 text-[#FF7A1A]" />
                  {channel.viewers}
                </span>
              </div>
            </div>

            <div className="p-3.5 space-y-1 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-[11px] font-semibold text-zinc-400">
                  {language === 'sw' ? channel.categorySw : channel.categoryEn} · {channel.watchId}
                </p>
                <p className="mt-0.5 font-display text-xs sm:text-sm font-semibold text-white line-clamp-1">
                  {language === 'sw' ? channel.currentShowSw : channel.currentShowEn}
                </p>
              </div>
            </div>
          </button>
        ))}
      </div>

      <TanzaniaBannerAdStrip
        visible={showTanzaniaAds}
        language={language}
        placement="livetv_directory"
        initialBannerIndex={2}
        className="max-w-5xl mx-auto pt-2"
      />
      <AdsterraResponsiveLeaderboard
        className="max-w-5xl mx-auto pt-4"
      />
    </section>
  );
};
