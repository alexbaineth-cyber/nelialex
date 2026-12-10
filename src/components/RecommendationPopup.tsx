import React from 'react';
import { Play, Star, X } from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { UI_COPY } from '../data/translations';
import { NeliLogoMark, PosterVisual } from './BrandMark';

interface RecommendationPopupProps {
  item: MediaItem;
  language: LanguageCode;
  onOpenDetails: (item: MediaItem) => void;
  onPlay: (item: MediaItem) => void;
  onDismiss: () => void;
}

export const RecommendationPopup: React.FC<RecommendationPopupProps> = ({
  item,
  language,
  onOpenDetails,
  onPlay,
  onDismiss,
}) => {
  const t = UI_COPY[language].hero;

  return (
    <aside
      aria-label={language === 'sw' ? 'Pendekezo la Leo' : 'Recommended Pick'}
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-3 right-3 sm:left-auto sm:right-6 z-40 sm:w-[380px] overflow-hidden rounded-xl bg-[#13131A]/95 backdrop-blur-xl border border-white/15 shadow-2xl select-none"
    >
      <div className="flex gap-3 sm:gap-3.5 p-3 sm:p-3.5">
        <button
          type="button"
          onClick={() => {
            onDismiss();
            onOpenDetails(item);
          }}
          className="relative aspect-[9/16] w-16 sm:w-20 shrink-0 overflow-hidden rounded-lg bg-[#191922] ring-1 ring-white/15"
        >
          <PosterVisual item={item} variant="poster" />
          <div className="pointer-events-none absolute bottom-1.5 left-1.5">
            <NeliLogoMark size={16} className="rounded" />
          </div>
        </button>

        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#F41E83]">
                {language === 'sw' ? 'Pendekezo la Leo' : 'Featured Pick'}
              </span>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close recommendation"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/8 text-zinc-400 hover:bg-white/15 hover:text-white transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onDismiss();
                onOpenDetails(item);
              }}
              className="mt-0.5 text-left font-display text-sm sm:text-base font-bold text-white hover:text-[#F41E83] transition-colors truncate block w-full"
            >
              {item.title}
            </button>

            <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400 font-mono-tabular">
              <span className="inline-flex items-center gap-1 text-white font-semibold">
                <Star className="h-3 w-3 fill-[#FF7A1A] text-[#FF7A1A]" />
                {item.rating.toFixed(1)}
              </span>
              <span>·</span>
              <span>{item.year}</span>
              <span>·</span>
              <span>{item.country}</span>
            </div>

            <p className="mt-1.5 text-xs text-zinc-300 line-clamp-2 leading-relaxed">
              {language === 'sw' ? item.synopsisSw : item.synopsisEn}
            </p>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onPlay(item);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#F41E83] hover:bg-[#e01977] px-3 py-2 text-xs font-bold text-white transition-colors"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>{t.watchNow}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onOpenDetails(item);
              }}
              className="rounded-md bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-semibold text-white transition-colors"
            >
              {t.details}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
