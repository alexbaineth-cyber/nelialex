import React from 'react';
import { Bookmark, Check, Play, Star, X } from 'lucide-react';
import { LanguageCode, MediaItem, WatchProgressEntry } from '../types/media';
import { resolveAudioOptionsForItem } from '../data/catalog';
import { NeliLogoMark, PosterVisual } from './BrandMark';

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

export function getVideoAudioBadge(item: MediaItem, catalog?: MediaItem[]): {
  label: string;
  tone: 'sw' | 'dub' | 'eng' | 'other';
} {
  if (catalog && catalog.length > 0) {
    const opts = resolveAudioOptionsForItem(item, catalog);
    const hasSw = opts.some((o) => o.isSwahiliNarrated || o.id === 'sw');
    const hasMain = opts.some((o) => !o.isSwahiliNarrated && o.id === 'main');
    if (hasSw && hasMain) {
      return { label: 'DUBBING', tone: 'dub' };
    }
  }
  const langUpper = (item.language || '').trim().toUpperCase();
  if (item.swahiliNarrated || langUpper === 'SWAHILI' || langUpper === 'SW') {
    return { label: 'SW ONLY', tone: 'sw' };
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

  const audioBadge = getVideoAudioBadge(item, catalog);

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

        {/* 9:16 Portrait Poster Cover: Audio Badge TOP, NeliPlay N Logo BOTTOM */}
        <div className="relative z-10 aspect-[9/16] w-full overflow-hidden rounded-lg bg-[#14141A] ring-1 ring-white/10 transition-all duration-200 group-hover:ring-white/30">
          <button
            type="button"
            onClick={handlePrimaryClick}
            className="block h-full w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
            aria-label={item.title}
          >
            <PosterVisual
              item={item}
              variant="poster"
              className="transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35" />
          </button>

          {/* Top-Left Clean Rating */}
          <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white font-mono-tabular">
            <Star className="h-2.5 w-2.5 fill-[#FF7A1A] text-[#FF7A1A]" />
            <span>{item.rating.toFixed(1)}</span>
          </div>

          {/* Top-Right Video Audio Language Badge (SW ONLY / DUBBING / ENG ONLY) */}
          <div
            className={`pointer-events-none absolute top-1.5 right-1.5 rounded px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide uppercase shadow ${
              audioBadge.tone === 'dub'
                ? 'bg-[#0099FF] text-white'
                : audioBadge.tone === 'sw'
                ? 'bg-[#F41E83] text-white'
                : 'bg-black/80 text-zinc-100 border border-white/15'
            }`}
          >
            {audioBadge.label}
          </div>

          {/* Bottom-Left Embedded NeliPlay N Logo Mark */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 left-2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
          >
            <NeliLogoMark size={19} className="rounded" />
          </div>

          {/* Bottom-Right Watchlist Toggle or Continue Watching Remove Button */}
          {progress && onRemoveProgress ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemoveProgress(item.id);
              }}
              aria-label={`Remove ${item.title} from Continue Watching`}
              className="absolute bottom-2 right-2 z-20 flex h-7 w-7 items-center justify-center rounded-full bg-black/85 text-zinc-100 hover:bg-rose-600 hover:text-white opacity-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-all duration-150 shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-[#F41E83] text-white shadow-xl transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="h-4 w-4 fill-white ml-0.5" />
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

      {/* MovieBox-Style Clean Title & Metadata Below Poster */}
      <button
        type="button"
        onClick={handlePrimaryClick}
        className={`mt-1.5 text-left focus-visible:outline-none ${rankNumber !== undefined ? 'pl-5 sm:pl-6' : ''}`}
      >
        <h3 className="font-display text-xs sm:text-sm font-semibold text-zinc-100 group-hover:text-white truncate">
          {item.title}
        </h3>
        <p className="mt-0.5 text-[10px] sm:text-[11px] text-zinc-400 truncate">
          {progress && episodeLabel
            ? `S${episodeLabel.season}·E${episodeLabel.number} · ${remainingMin}m ${
                language === 'sw' ? 'baki' : 'left'
              }`
            : progress
            ? `${remainingMin}m ${language === 'sw' ? 'baki' : 'left'} · ${item.year}`
            : `${item.year} · ${
                item.contentType === 'short_drama'
                  ? 'Short Drama'
                  : item.contentType === 'anime'
                  ? 'Anime'
                  : item.genres[0] || item.country
              }${
                item.episodes && item.episodes.length > 0
                  ? ` · ${item.episodes.length} Ep`
                  : ` · ${item.contentId}`
              }`}
        </p>
      </button>
    </article>
  );
};
