import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Film,
  Info,
  Loader2,
  Play,
  SkipForward,
  Star,
  X,
} from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { PosterVisual } from './BrandMark';

interface TrailerModalProps {
  item: MediaItem;
  language: LanguageCode;
  onPlayMovie: (item: MediaItem) => void;
  onOpenDetails: (item: MediaItem) => void;
  onClose: () => void;
}

interface TrailerApiResponse {
  configured?: boolean;
  available?: boolean;
  youtubeKey?: string | null;
  youtubeKeys?: string[];
  videoName?: string | null;
  videoType?: string | null;
  source?: 'tmdb' | 'youtube-direct' | 'none';
}

export const TrailerModal: React.FC<TrailerModalProps> = ({
  item,
  language,
  onPlayMovie,
  onOpenDetails,
  onClose,
}) => {
  const isSw = language === 'sw';
  const [loading, setLoading] = useState(true);
  const [trailerData, setTrailerData] = useState<TrailerApiResponse | null>(null);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setCandidateIndex(0);

    const params = new URLSearchParams({
      kind: item.kind,
      title: item.title,
      year: String(item.year),
    });
    if (item.tmdbId) params.set('tmdbId', String(item.tmdbId));

    fetch(`/api/tmdb/trailer?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: TrailerApiResponse | null) => {
        if (!cancelled) {
          setTrailerData(data);
        }
      })
      .catch(() => {
        if (!cancelled) setTrailerData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item.id, item.kind, item.title, item.tmdbId, item.year]);

  const youtubeKeys = useMemo(() => {
    const list = trailerData?.youtubeKeys?.filter(Boolean) || [];
    if (list.length > 0) return list;
    return trailerData?.youtubeKey ? [trailerData.youtubeKey] : [];
  }, [trailerData]);

  const activeYoutubeKey = youtubeKeys[candidateIndex] || null;

  // Auto-advance to the next YouTube trailer candidate if YouTube embed reports disabled playback (101/150/100)
  useEffect(() => {
    if (!activeYoutubeKey || youtubeKeys.length <= 1) return;

    const handleYtMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube.com')) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onError' && (data.info === 100 || data.info === 101 || data.info === 150)) {
          setCandidateIndex((prev) => (prev + 1 < youtubeKeys.length ? prev + 1 : prev));
        }
      } catch {
        // Ignore non-JSON YouTube postMessages
      }
    };

    window.addEventListener('message', handleYtMessage);
    return () => window.removeEventListener('message', handleYtMessage);
  }, [activeYoutubeKey, youtubeKeys.length]);

  const ytEmbedUrl = activeYoutubeKey
    ? `https://www.youtube.com/embed/${encodeURIComponent(activeYoutubeKey)}?autoplay=1&rel=0&playsinline=1&modestbranding=1&enablejsapi=1`
    : null;

  const ytWatchUrl = activeYoutubeKey
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(activeYoutubeKey)}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.title} ${item.year} official trailer`)}`;

  const handleCycleTrailer = () => {
    if (youtubeKeys.length <= 1) return;
    setCandidateIndex((prev) => (prev + 1) % youtubeKeys.length);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} YouTube Trailer`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-3 sm:p-6 backdrop-blur-md select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-[#0F0F16] shadow-[0_30px_90px_rgba(0,0,0,0.9)]"
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Film className="h-4 w-4 text-[#F41E83] shrink-0" />
            <div className="min-w-0">
              <p className="truncate font-display text-sm sm:text-base font-bold text-white">
                {item.title}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                {activeYoutubeKey
                  ? trailerData?.videoName ||
                    (isSw ? 'YouTube Trailer Rasmi' : `YouTube ${trailerData?.videoType || 'Trailer'}`)
                  : isSw
                  ? 'Inatafuta trailer kwenye YouTube...'
                  : 'YouTube Trailer Player'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {youtubeKeys.length > 1 && (
              <button
                type="button"
                onClick={handleCycleTrailer}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition-colors"
                title={isSw ? 'Badili trailer nyingine' : 'Try next YouTube trailer'}
              >
                <SkipForward className="h-3.5 w-3.5 text-[#FF7A1A]" />
                <span>
                  {candidateIndex + 1}/{youtubeKeys.length}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close trailer"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-zinc-300 hover:bg-white/20 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 16:9 Official Embedded YouTube Player Stage */}
        <div className="relative aspect-video w-full bg-black">
          {loading ? (
            <div className="relative h-full w-full">
              <PosterVisual item={item} variant="backdrop" className="opacity-40" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55">
                <Loader2 className="h-8 w-8 animate-spin text-[#F41E83]" />
                <span className="text-xs font-medium text-zinc-300">
                  {isSw ? 'Inatafuta trailer kwenye YouTube...' : 'Loading YouTube trailer...'}
                </span>
              </div>
            </div>
          ) : ytEmbedUrl ? (
            <iframe
              ref={iframeRef}
              key={activeYoutubeKey}
              title={`${item.title} YouTube Trailer`}
              src={ytEmbedUrl}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              className="h-full w-full border-0"
            />
          ) : (
            <div className="relative h-full w-full">
              <PosterVisual item={item} variant="backdrop" className="opacity-55" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/65 p-6 text-center">
                <p className="font-display text-sm sm:text-base font-bold text-white">
                  {isSw
                    ? 'Hatukuweza kupata trailer ya YouTube moja kwa moja — fungua YouTube au tazama filamu.'
                    : 'No embedded YouTube trailer matched — search on YouTube or stream the full movie.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={ytWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 hover:bg-red-500 px-4 py-2.5 text-sm font-bold text-white transition-colors"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>{isSw ? 'Tafuta YouTube' : 'Search on YouTube'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onPlayMovie(item);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-5 py-2.5 text-sm font-bold text-white transition-colors"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>{isSw ? 'Cheza Sasa' : 'Watch Full Title'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/10 bg-[#12121B] px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-300">
            <span className="inline-flex items-center gap-1 font-mono-tabular font-bold text-white">
              <Star className="h-3.5 w-3.5 fill-[#FF7A1A] text-[#FF7A1A]" />
              {item.rating.toFixed(1)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{item.year}</span>
            <span aria-hidden="true">·</span>
            <span>{item.genres[0]}</span>
            <span aria-hidden="true">·</span>
            <span>{item.country}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeYoutubeKey && (
              <a
                href={ytWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 min-h-[38px] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5 text-red-500" />
                <span>YouTube</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDetails(item);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/18 px-3.5 py-2 text-xs font-semibold text-white min-h-[38px] transition-colors"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{isSw ? 'Maelezo' : 'Full Details'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onPlayMovie(item);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2 text-xs font-bold text-white min-h-[38px] transition-colors"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>{isSw ? 'Tazama Filamu' : 'Watch Movie'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
