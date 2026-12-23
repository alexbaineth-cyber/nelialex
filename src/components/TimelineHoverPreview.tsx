import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';

interface TimelineHoverPreviewProps {
  hoverTime: { sec: number; pct: number } | null;
  mediaUrl?: string;
  isHtmlVideo: boolean;
  isHls: boolean;
  fallbackImage?: string;
  smartBreakPercentages: number[];
  formatTimecode: (sec: number) => string;
  language?: string;
  prewarm?: boolean;
}

const MAX_CACHED_FRAMES = 140;
const BUCKET_SECONDS = 2;
const SEEK_THROTTLE_MS = 28;

export const TimelineHoverPreview: React.FC<TimelineHoverPreviewProps> = ({
  hoverTime,
  mediaUrl,
  isHtmlVideo,
  isHls,
  fallbackImage,
  smartBreakPercentages,
  formatTimecode,
  language,
  prewarm = false,
}) => {
  const [activated, setActivated] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [cachedFrameUrl, setCachedFrameUrl] = useState<string | null>(null);
  const [hasSeekedFrame, setHasSeekedFrame] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameCacheRef = useRef<Map<number, string>>(new Map());
  const hlsRef = useRef<Hls | null>(null);
  const seekTimerRef = useRef<number | null>(null);
  const pendingBucketRef = useRef<number | null>(null);
  const queuedSeekRef = useRef<{ sec: number; bucket: number } | null>(null);
  const lastSeekDispatchedAtRef = useRef<number>(0);
  const activeUrlRef = useRef<string | undefined>(undefined);
  const canvasBlockedRef = useRef(false);

  // Activate as soon as the controls bar warms up or user hovers the timeline
  useEffect(() => {
    if ((hoverTime || prewarm) && !activated && isHtmlVideo && mediaUrl) {
      setActivated(true);
    }
  }, [hoverTime, prewarm, activated, isHtmlVideo, mediaUrl]);

  // Reset cache & flags whenever the stream source changes
  useEffect(() => {
    if (activeUrlRef.current === mediaUrl) return;
    activeUrlRef.current = mediaUrl;
    frameCacheRef.current.clear();
    canvasBlockedRef.current = false;
    queuedSeekRef.current = null;
    pendingBucketRef.current = null;
    setCachedFrameUrl(null);
    setHasSeekedFrame(false);
    setVideoReady(false);
    setPreviewFailed(false);
  }, [mediaUrl]);

  const executeSeek = (video: HTMLVideoElement, targetSec: number, bucket: number) => {
    const dur =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetSec + 1;
    const clampedTarget = Math.min(Math.max(0, dur - 0.25), Math.max(0, targetSec));
    pendingBucketRef.current = bucket;
    lastSeekDispatchedAtRef.current = performance.now();

    try {
      if (Math.abs(video.currentTime - clampedTarget) < 0.35) {
        setHasSeekedFrame(true);
        return;
      }
      const fastSeekVideo = video as HTMLVideoElement & { fastSeek?: (time: number) => void };
      if (typeof fastSeekVideo.fastSeek === 'function') {
        fastSeekVideo.fastSeek(clampedTarget);
      } else {
        video.currentTime = clampedTarget;
      }
    } catch {
      // Ignore seek errors before media metadata is ready
    }
  };

  // Attach preview video or lightweight low-resolution HLS instance once activated
  useEffect(() => {
    if (!activated || !isHtmlVideo || !mediaUrl) return;
    const video = previewVideoRef.current;
    if (!video) return;

    setVideoReady(false);
    setPreviewFailed(false);
    setHasSeekedFrame(false);
    queuedSeekRef.current = null;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const onLoadedMeta = () => {
      setVideoReady(true);
      const queued = queuedSeekRef.current;
      if (queued && !video.seeking) {
        queuedSeekRef.current = null;
        executeSeek(video, queued.sec, queued.bucket);
      }
    };

    const onSeeked = () => {
      setHasSeekedFrame(true);
      const bucket = pendingBucketRef.current;
      if (bucket !== null && !canvasBlockedRef.current) {
        const canvas = previewCanvasRef.current;
        if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
          try {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
              if (dataUrl && dataUrl.startsWith('data:image/')) {
                const cache = frameCacheRef.current;
                if (cache.size >= MAX_CACHED_FRAMES) {
                  const oldestKey = cache.keys().next().value;
                  if (typeof oldestKey === 'number') cache.delete(oldestKey);
                }
                cache.set(bucket, dataUrl);
                setCachedFrameUrl(dataUrl);
              }
            }
          } catch {
            // Stream blocks CORS canvas reads; display live <video> frame directly
            canvasBlockedRef.current = true;
          }
        }
      }

      // Immediately drain the latest queued cursor target while dragging smoothly
      const next = queuedSeekRef.current;
      if (next && next.bucket !== bucket) {
        queuedSeekRef.current = null;
        executeSeek(video, next.sec, next.bucket);
      }
    };

    const onError = () => {
      setPreviewFailed(true);
    };

    video.addEventListener('loadedmetadata', onLoadedMeta);
    video.addEventListener('loadeddata', onLoadedMeta);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startLevel: 0,
        startFragPrefetch: true,
        capLevelToPlayerSize: true,
        maxBufferLength: 1,
        maxMaxBufferLength: 2,
        maxBufferSize: 2 * 1000 * 1000,
        maxLoadingDelay: 1,
        backBufferLength: 1,
      });
      hlsRef.current = hls;
      hls.loadSource(mediaUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setPreviewFailed(true);
          hls.destroy();
          if (hlsRef.current === hls) hlsRef.current = null;
        }
      });
    } else {
      video.src = mediaUrl;
      video.load();
    }

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMeta);
      video.removeEventListener('loadeddata', onLoadedMeta);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activated, isHtmlVideo, isHls, mediaUrl]);

  // Instant coalesced seek on cursor move (keeps previous frame visible while next frame decodes)
  useEffect(() => {
    if (!hoverTime || !isHtmlVideo || !mediaUrl) return;
    const bucket = Math.floor(Math.max(0, hoverTime.sec) / BUCKET_SECONDS) * BUCKET_SECONDS;
    const hit = frameCacheRef.current.get(bucket);
    if (hit) {
      queuedSeekRef.current = null;
      setCachedFrameUrl(hit);
      return;
    }

    const video = previewVideoRef.current;
    if (!video || !videoReady) {
      queuedSeekRef.current = { sec: hoverTime.sec, bucket };
      return;
    }

    // If a seek is already in flight, queue only the newest target so dragging stays silky smooth
    if (video.seeking) {
      queuedSeekRef.current = { sec: hoverTime.sec, bucket };
      return;
    }

    const elapsed = performance.now() - lastSeekDispatchedAtRef.current;
    if (elapsed >= SEEK_THROTTLE_MS) {
      if (seekTimerRef.current) {
        window.clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
      executeSeek(video, hoverTime.sec, bucket);
      return;
    }

    queuedSeekRef.current = { sec: hoverTime.sec, bucket };
    if (!seekTimerRef.current) {
      seekTimerRef.current = window.setTimeout(() => {
        seekTimerRef.current = null;
        const v = previewVideoRef.current;
        const queued = queuedSeekRef.current;
        if (!v || !queued || v.seeking) return;
        queuedSeekRef.current = null;
        executeSeek(v, queued.sec, queued.bucket);
      }, Math.max(8, SEEK_THROTTLE_MS - elapsed));
    }
  }, [hoverTime, isHtmlVideo, mediaUrl, videoReady]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (seekTimerRef.current) window.clearTimeout(seekTimerRef.current);
    };
  }, []);

  const nearAdBreak = useMemo(() => {
    if (!hoverTime || smartBreakPercentages.length === 0) return false;
    return smartBreakPercentages.some((pct) => Math.abs(hoverTime.pct - pct) <= 1.5);
  }, [hoverTime, smartBreakPercentages]);

  const isVisible = Boolean(hoverTime);
  const clampedLeft = hoverTime
    ? `clamp(92px, ${hoverTime.pct}%, calc(100% - 92px))`
    : '50%';

  if (!activated && !hoverTime) return null;

  const showLiveVideo =
    isHtmlVideo && !previewFailed && Boolean(mediaUrl) && (videoReady || hasSeekedFrame);
  const showCachedImg = Boolean(cachedFrameUrl);

  return (
    <div
      className={`pointer-events-none absolute bottom-full mb-3 -translate-x-1/2 flex flex-col items-center transition-opacity duration-75 ${
        isVisible ? 'opacity-100' : 'opacity-0 invisible'
      }`}
      style={{ left: clampedLeft }}
    >
      <div className="relative h-[99px] w-[176px] overflow-hidden rounded-lg border border-white/25 bg-[#09090D] shadow-[0_10px_28px_rgba(0,0,0,0.85)]">
        {/* Graceful fallback backdrop/poster behind live frame */}
        {fallbackImage && (
          <img
            src={fallbackImage}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-55 brightness-75"
          />
        )}

        {/* Hidden canvas for fast JPEG frame caching when CORS allows */}
        <canvas ref={previewCanvasRef} width={160} height={90} className="hidden" />

        {/* Live muted preview video (works even when CORS blocks canvas extraction) */}
        {isHtmlVideo && mediaUrl && !previewFailed && (
          <video
            ref={previewVideoRef}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            tabIndex={-1}
            aria-hidden="true"
            className={`absolute inset-0 h-full w-full object-cover ${
              showLiveVideo && !showCachedImg ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Instant cached frame overlay (kept visible during seek to avoid flashing) */}
        {showCachedImg && cachedFrameUrl && (
          <img
            src={cachedFrameUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}

        {/* Subtle loading shimmer before first frame arrives */}
        {isHtmlVideo && !previewFailed && !showLiveVideo && !showCachedImg && (
          <div className="absolute inset-0 animate-pulse bg-white/10" />
        )}

        {/* Amber indicator when hovering right on an ad break marker */}
        {nearAdBreak && (
          <div className="absolute top-1.5 right-1.5 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-black shadow">
            {language === 'sw' ? 'Tangazo' : 'Ad break'}
          </div>
        )}

        {/* Crisp bottom gradient for timecode readability */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/90 to-transparent" />
        <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-black/85 px-2 py-0.5 text-[11px] font-semibold font-mono-tabular text-white shadow">
          {hoverTime ? formatTimecode(hoverTime.sec) : '0:00'}
        </div>
      </div>

      {/* Tiny pointer notch connecting card to timeline cursor */}
      <div className="h-0 w-0 border-x-[6px] border-t-[6px] border-x-transparent border-t-white/25" />
    </div>
  );
};
