import React, { useMemo } from 'react';
import { Languages, Play, X } from 'lucide-react';
import { AudioTrackOption, LanguageCode, MediaItem } from '../types/media';
import { UI_COPY } from '../data/translations';
import { useViewerRegion } from '../lib/regionContext';

interface AudioChoiceModalProps {
  item: MediaItem;
  options: AudioTrackOption[];
  language: LanguageCode;
  onSelect: (track: AudioTrackOption) => void;
  onClose: () => void;
}

export const AudioChoiceModal: React.FC<AudioChoiceModalProps> = ({
  item,
  options,
  language,
  onSelect,
  onClose,
}) => {
  const t = UI_COPY[language].player;
  const { isSwahiliPriorityRegion } = useViewerRegion();

  const orderedOptions = useMemo(() => {
    if (!isSwahiliPriorityRegion || options.length < 2) return options;
    return [...options].sort(
      (a, b) => Number(Boolean(b.isSwahiliNarrated)) - Number(Boolean(a.isSwahiliNarrated))
    );
  }, [isSwahiliPriorityRegion, options]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.chooseAudioTitle}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 select-none"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl bg-[#13131A] border border-white/15 p-4 sm:p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F41E83]/15 text-[#F41E83]">
              <Languages className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white">{t.chooseAudioTitle}</h2>
              <p className="text-xs text-zinc-400 truncate">{item.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-zinc-300 hover:bg-white/20 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm text-zinc-300 leading-relaxed">{t.chooseAudioSubtitle}</p>

        <div className="space-y-2.5">
          {orderedOptions.map((track, idx) => {
            const isSw = track.id === 'sw' || Boolean(track.isSwahiliNarrated);
            const primaryLabel =
              track.versionLabel || (isSw ? t.playSwahiliLanguage : t.playMainLanguage);
            const langDetail =
              track.languageConfirmed === false
                ? 'Language not confirmed'
                : track.audioLanguage || track.languageName || track.label;
            const subtitleNote = track.subtitleLanguage
              ? ` · ${track.subtitleLanguage} Subtitles`
              : '';
            const secondaryLine =
              langDetail && langDetail.toLowerCase() !== primaryLabel.toLowerCase()
                ? `${langDetail}${subtitleNote}`
                : track.subtitleLanguage
                ? `${track.subtitleLanguage} Subtitles`
                : track.providerName || (isSw ? t.playSwahiliLanguage : t.playMainLanguage);

            return (
              <button
                key={`${track.id}-${idx}`}
                type="button"
                onClick={() => onSelect(track)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-4 py-3.5 text-left transition-colors ${
                  isSw
                    ? 'bg-[#F41E83] hover:bg-[#e01977] text-white'
                    : 'bg-[#1D1D26] hover:bg-[#262632] text-white border border-white/10'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold truncate">{primaryLabel}</p>
                  <p className="text-xs opacity-80 mt-0.5 truncate">{secondaryLine}</p>
                </div>
                <Play className="h-4 w-4 fill-current shrink-0" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
