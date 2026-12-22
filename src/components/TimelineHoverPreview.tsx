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
}

const MAX_CACHED_FRAMES = 120;
const BUCKET_SECONDS = 2;
const SEEK_DEBOUNCE_MS = 120;

export const TimelineHoverPreview: React.FC<TimelineHoverPreviewProps> = ({
  hoverTime,
  mediaUrl,
  isHtmlVideo,
  isHls,
  fallbackImage,
  smartBreakPercentages,
  formatTimecode,
  language,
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
  const activeUrlRef = useRef<string | undefined>(undefined);
  const canvasBlockedRef = useRef(false);

  // Lazy activation: zero preview bandwidth until viewer actually hovers the timeline
  useEffect(() => {
    if (hoverTime && !activated) {
      setActivated(true);
    }
  }, [hoverTime, activated]);

  // Reset cache & flags whenever the stream source changes
  useEffect(() => {
    if (activeUrlRef.current === mediaUrl) return;
    activeUrlRef.current = mediaUrl;
    frameCacheRef.current.clear();
    canvasBlockedRef.current = false;
    setCachedFrameUrl(null);
    setHasSeekedFrame(false);
    setVideoReady(false);
    setPreviewFailed(false);
  }, [mediaUrl]);

  // Attach preview video or lightweight low-resolution HLS instance once activated
  useEffect(() => {
    if (!activated || !isHtmlVideo || !mediaUrl) return;
    const video = previewVideoRef.current;
    if (!video) return;

    setVideoReady(false);
    setPreviewFailed(false);
    setHasSeekedFrame(false);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const onLoadedMeta = () => {
      setVideoReady(true);
    };

    const onSeeked = () => {
      setHasSeekedFrame(true);
      const bucket = pendingBucketRef.current;
      if (bucket === null || canvasBlockedRef.current) return;
      const canvas = previewCanvasRef.current;
      if (!canvas || video.videoWidth <= 0 || video.videoHeight <= 0) return;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          const cache = frameCacheRef.current;
          if (cache.size >= MAX_CACHED_FRAMES) {
            const oldestKey = cache.keys().next().value;
            if (typeof oldestKey === 'number') cache.delete(oldestKey);
          }
          cache.set(bucket, dataUrl);
          setCachedFrameUrl(dataUrl);
        }
      } catch {
        // Stream doesn't allow CORS canvas reads; fall back seamlessly to displaying live <video>
        canvasBlockedRef.current = true;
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
        capLevelToPlayerSize: true,
        maxBufferLength: 2,
        maxMaxBufferLength: 4,
        maxBufferSize: 4 * 1000 * 1000,
        backBufferLength: 2,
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

  // Debounced seek + instant cached frame lookup on cursor move
  useEffect(() => {
    if (!hoverTime || !isHtmlVideo || !mediaUrl) return;
    const bucket = Math.floor(Math.max(0, hoverTime.sec) / BUCKET_SECONDS) * BUCKET_SECONDS;
    const hit = frameCacheRef.current.get(bucket);
    if (hit) {
      setCachedFrameUrl(hit);
      return;
    }
    setCachedFrameUrl(null);

    if (seekTimerRef.current) window.clearTimeout(seekTimerRef.current);
    seekTimerRef.current = window.setTimeout(() => {
      const video = previewVideoRef.current;
      if (!video || !videoReady) return;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : hoverTime.sec + 1;
      const clampedTarget = Math.min(Math.max(0, dur - 0.25), Math.max(0, hoverTime.sec));
      pendingBucketRef.current = bucket;
      try {
        if (Math.abs(video.currentTime - clampedTarget) >= 0.4) {
          video.currentTime = clampedTarget;
        } else {
          setHasSeekedFrame(true);
        }
      } catch {
        // Ignore seek errors before media is ready
      }
    }, SEEK_DEBOUNCE_MS);

    return () => {
      if (seekTimerRef.current) {
        window.clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
    };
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

  // Do not mount DOM until user has hovered at least once
  if (!activated && !hoverTime) return null;

  const showLiveVideo = isHtmlVideo && !previewFailed && Boolean(mediaUrl) && (videoReady || hasSeekedFrame);
  const showCachedImg = Boolean(cachedFrameUrl);

  return (
    <div
      className={`pointer-events-none absolute bottom-full mb-3 -translate-x-1/2 flex flex-col items-center transition-opacity duration-100 ${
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

        {/* Hidden canvas for optional CORS-allowed thumbnail caching */}
        <canvas ref={previewCanvasRef} width={176} height={99} className="hidden" />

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
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-100 ${
              showLiveVideo && !showCachedImg ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Instant cached frame overlay */}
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
