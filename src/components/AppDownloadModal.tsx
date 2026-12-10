import React, { useState } from 'react';
import { Bookmark, Check, Copy, ExternalLink, Smartphone, X } from 'lucide-react';
import { LanguageCode, MediaItem } from '../types/media';
import { PWAInstallButton } from './PWAInstallButton';

interface AppDownloadModalProps {
  item: MediaItem;
  language: LanguageCode;
  isSaved: boolean;
  onToggleSave: (mediaId: string) => void;
  onClose: () => void;
}

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({
  item,
  language,
  isSaved,
  onToggleSave,
  onClose,
}) => {
  const isSw = language === 'sw';
  const hasEpisodes = Boolean(item.episodes && item.episodes.length > 0);
  const [copied, setCopied] = useState(false);

  const watchUrl = `${window.location.origin}/watch/${encodeURIComponent(item.watchId)}`;
  const appDeepLink = `neliplay://watch/${encodeURIComponent(item.watchId)}`;

  const handleCopyWatchLink = async () => {
    try {
      await navigator.clipboard?.writeText(watchUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleOpenInApp = () => {
    window.location.href = appDeepLink;
    void handleCopyWatchLink();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isSw ? 'Pakua kwenye App ya NeliPlay' : 'Download this movie in our app'}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#12121A] p-4 sm:p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F41E83]/18 border border-[#F41E83]/40 text-[#F41E83]">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                {hasEpisodes
                  ? isSw
                    ? 'Pakua Vipindi Kwenye App Yetu'
                    : 'Download Episodes in Our App'
                  : isSw
                  ? 'Pakua Filamu Hii Kwenye App Yetu'
                  : 'Download This Movie in Our App'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {item.title}
                {hasEpisodes ? ` · ${item.episodes?.length} Episodes` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl bg-[#181822] border border-white/8 p-4 space-y-2 text-xs sm:text-sm text-zinc-300 leading-relaxed">
          <p>
            {isSw
              ? 'Upakuaji wa video za offline (haswa HLS na vipindi vingi) unafanya kazi kwa ubora kamili ndani ya NeliPlay App pekee kutokana na ulinzi wa mtandao wa kivinjari (browser).'
              : 'Offline movie and multi-episode downloads are supported natively inside the NeliPlay App because browser security and encrypted HLS streams prevent full video file caching here.'}
          </p>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleOpenInApp}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F41E83] hover:bg-[#e01977] px-4 py-3 text-sm font-bold text-white transition-colors min-h-[44px]"
          >
            <ExternalLink className="h-4 w-4 shrink-0" />
            <span>{isSw ? 'Fungua Kwenye NeliPlay App' : 'Open in NeliPlay App'}</span>
          </button>

          <PWAInstallButton variant="card" />

          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onToggleSave(item.id)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A24] hover:bg-[#232330] border border-white/10 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition-colors min-h-[42px]"
            >
              {isSaved ? (
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Bookmark className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
              )}
              <span className="truncate">{isSaved ? (isSw ? 'Imehifadhiwa' : 'In My List') : (isSw ? 'Weka My List' : 'Save to My List')}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyWatchLink}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A24] hover:bg-[#232330] border border-white/10 px-3 py-2.5 text-xs font-semibold text-zinc-200 transition-colors min-h-[42px]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[#0099FF] shrink-0" />
              )}
              <span className="truncate">{copied ? (isSw ? 'Imenakiliwa' : 'Link Copied') : (isSw ? 'Nakili Link' : 'Copy Watch Link')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
