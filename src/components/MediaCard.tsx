import React from 'react';
import { Bookmark, Check, Lock, Play, Star, X } from 'lucide-react';
import { LanguageCode, MediaItem, WatchProgressEntry } from '../types/media';
import { resolveAudioOptionsForItem } from '../data/catalog';
import { isAdultThemeItem, useAgeVerification } from '../lib/ageVerification';
import { useViewerRegion } from '../lib/regionContext';
import { isAppOnlyItem } from '../lib/appOnly';
import { PosterVisual } from './BrandMark';

interface MediaCardProps {
  item: MediaItem;
  catalog?: MediaItem[];
  language: LanguageCode;
  isSaved: boolean;
  progress?: WatchProgressEntry;
  rankNumber?: number;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem, episodeId?: string) => void;
  onToggleSave: (mediaId: string) => void;
  onRemoveProgress?: (mediaId: string) => void;
}

export function getVideoAudioBadge(
  item: MediaItem,
  catalog?: MediaItem[],
  isSwahiliPriorityRegion = false
): {
  label: string;
  tone: 'sw' | 'dub' | 'eng' | 'other';
  isDual?: boolean;
} {
  const opts = resolveAudioOptionsForItem(item, catalog || []);
  const hasSw =
    Boolean(item.swahiliNarrated) ||
    opts.some(
      (o) =>
        (o.isSwahiliNarrated || o.id === 'sw') &&
        Boolean(o.streamUrl || o.bunnyVideoId || o.episodes?.length)
    );
  const hasMain = opts.some(
    (o) =>
      !o.isSwahiliNarrated &&
      Boolean(o.streamUrl || o.bunnyVideoId || o.episodes?.length)
  );
  if (hasSw && hasMain) {
    return isSwahiliPriorityRegion
      ? { label: 'SWAHILI', tone: 'sw', isDual: true }
      : { label: 'DUAL AUDIO', tone: 'dub', isDual: true };
  }
  const langUpper = (item.language || '').trim().toUpperCase();
  if (hasSw || item.swahiliNarrated || langUpper === 'SWAHILI' || langUpper === 'SW') {
    return { label: 'SW ONLY', tone: 'sw', isDual: false };
  }
  if (langUpper === 'ENGLISH' || langUpper === 'EN') {
    return { label: 'ENG ONLY', tone: 'eng' };
  }
  if (langUpper === 'ITALIAN' || langUpper === 'IT') {
    return { label: 'IT ONLY', tone: 'other' };
  }
  return { label: `${langUpper.slice(0, 3) || 'ORIG'} ONLY`, tone: 'other' };
}

export const MediaCard: React.FC<MediaCardProps> = ({
  item,
  catalog,
  language,
  isSaved,
  progress,
  rankNumber,
  onOpenDetails,
  onPlay,
  onToggleSave,
  onRemoveProgress,
}) => {
  const percent = progress
    ? Math.min(96, Math.max(6, Math.round((progress.currentTimeSec / progress.durationSec) * 100)))
    : 0;

  const episodeLabel = progress?.episodeId
    ? item.episodes?.find((ep) => ep.id === progress.episodeId)
    : undefined;

  const remainingMin = progress
    ? Math.max(1, Math.round((progress.durationSec - progress.currentTimeSec) / 60))
    : 0;

  const { isSwahiliPriorityRegion, isSuperVip } = useViewerRegion();
  const audioBadge = getVideoAudioBadge(item, catalog, isSwahiliPriorityRegion);
  const showAudioTag = audioBadge.tone === 'dub' || audioBadge.tone === 'sw';
  const isAdult = isAdultThemeItem(item);
  const { verified: isAgeVerified } = useAgeVerification();
  const isLockedAdult = isAdult && !isAgeVerified;
  const isAppOnly = !isSuperVip && isAppOnlyItem(item);

  const handlePrimaryClick = () => {
    if (progress) {
      onPlay(item, progress.episodeId);
    } else {
      onOpenDetails(item);
    }
  };

  return (
    <article className="group relative flex flex-col select-none">
      <div className="relative flex items-end">
        {rankNumber !== undefined && (
          <span
            aria-hidden="true"
            className="font-display text-[60px] min-[400px]:text-[72px] sm:text-[92px] lg:text-[106px] font-black leading-[0.78] tracking-tighter neli-rank-number select-none -mr-3 min-[400px]:-mr-4 sm:-mr-5 z-0 transition-transform duration-200 group-hover:scale-105"
          >
            {rankNumber}
          </span>
        )}

        {/* Clean Cinema Poster Cover */}
        <div className="relative z-10 aspect-[2/3] w-full overflow-hidden rounded-md bg-[#131318] ring-1 ring-white/8 transition-all duration-200 group-hover:ring-white/30 group-hover:-translate-y-0.5">
          <button
            type="button"
            onClick={handlePrimaryClick}
            className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
            aria-label={item.title}
          >
            <PosterVisual
              item={item}
              variant="poster"
              className={`transition-transform duration-300 group-hover:scale-[1.03] ${
                isLockedAdult ? 'blur-md scale-110 brightness-50' : ''
              }`}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
            {isLockedAdult && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/35 px-2 text-center">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300">
                  <Lock className="h-4 w-4" />
                </span>
                <span className="rounded bg-amber-600/95 px-1.5 py-0.5 text-[10px] font-extrabold text-white tracking-wide">
                  18+
                </span>
              </div>
            )}
          </button>

          {/* Subtle Audio Tag ONLY for Dual Audio / Swahili Narrated titles */}
          {showAudioTag && !isAppOnly && (
            <span
              className={`pointer-events-none absolute top-2 left-2 rounded-sm px-1.5 py-0.5 text-[9px] font-bold tracking-wide uppercase ${
                audioBadge.tone === 'dub'
                  ? 'bg-sky-600/95 text-white'
                  : 'bg-[#F41E83]/95 text-white'
              }`}
            >
              {audioBadge.tone === 'dub' ? 'Dual Audio' : 'Swahili'}
            </span>
          )}

          {isAppOnly && (
            <span className="pointer-events-none absolute top-2 left-2 inline-flex items-center gap-1 rounded-sm bg-emerald-600/95 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-white uppercase shadow-sm">
              <Lock className="h-2.5 w-2.5" />
              <span>App Only</span>
            </span>
          )}

          {isAdult && !isLockedAdult && (
            <span className="pointer-events-none absolute top-2 right-2 rounded-sm bg-amber-600/95 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-white uppercase shadow-sm">
              18+
            </span>
          )}

          {/* Hover Watchlist Toggle or Continue Watching Remove Button */}
          {progress && onRemoveProgress ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveProgress(item.id);
              }}
              aria-label={`Remove ${item.title} from Continue Watching`}
              className="absolute top-2 right-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/80 text-zinc-100 hover:bg-rose-600 hover:text-white opacity-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave(item.id);
              }}
              aria-label={isSaved ? 'Remove from list' : 'Add to list'}
              className={`absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                isSaved
                  ? 'bg-[#F41E83] text-white opacity-100 shadow-md'
                  : 'bg-black/75 text-white opacity-90 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 hover:bg-black/90'
              }`}
            >
              {isSaved ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
            </button>
          )}

          {/* Resume Play Trigger ONLY on Continue Watching cards */}
          {progress && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPlay(item, progress.episodeId);
              }}
              aria-label={`Resume ${item.title}`}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#09090D] shadow-xl transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
            >
              <Play className="h-4 w-4 fill-current ml-0.5" />
            </button>
          )}

          {/* Continue Watching Scrub Progress */}
          {progress && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
              <div
                className="h-full bg-[#F41E83] transition-all"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Clean Unboxed Title & Metadata Below Poster */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          const sel = window.getSelection?.();
          if (sel && !sel.isCollapsed) return;
          handlePrimaryClick();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handlePrimaryClick();
          }
        }}
        className={`mt-2 text-left cursor-pointer focus-visible:outline-none ${rankNumber !== undefined ? 'pl-5 sm:pl-6' : ''}`}
      >
        <h3 className="font-display text-xs sm:text-[13px] font-semibold text-zinc-100 group-hover:text-white truncate leading-snug select-text cursor-text">
          {item.title}
        </h3>
        <p className="mt-0.5 text-[11px] text-zinc-400 truncate flex items-center gap-1 select-none">
          {progress && episodeLabel ? (
            <span>
              S{episodeLabel.season}·E{episodeLabel.number} · {remainingMin}m{' '}
              {language === 'sw' ? 'baki' : 'left'}
            </span>
          ) : progress ? (
            <span>
              {remainingMin}m {language === 'sw' ? 'baki' : 'left'} · {item.year}
            </span>
          ) : (
            <>
              <span>{item.year}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {item.contentType === 'short_drama'
                  ? 'Short Drama'
                  : item.contentType === 'anime'
                  ? 'Anime'
                  : item.genres[0] || item.country}
              </span>
              {item.episodes && item.episodes.length > 0 ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{item.episodes.length} Ep</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono-tabular text-zinc-300">
                    <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                    {item.rating.toFixed(1)}
                  </span>
                </>
              )}
            </>
          )}
        </p>
      </div>
    </article>
  );
};
