import React, { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    if (variant === 'card') {
      return (
        <button
          type="button"
          onClick={install}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2.5 text-sm font-bold text-white transition-colors min-h-[42px]"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>Install NeliPlay App</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install NeliPlay App"
        className="hidden min-[390px]:inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F41E83]/18 hover:bg-[#F41E83]/28 border border-[#F41E83]/45 h-9 px-2.5 sm:px-3 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
      >
        <Download className="h-4 w-4 text-[#F41E83] shrink-0" />
        <span className="hidden lg:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'card' ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 px-4 py-2.5 text-sm font-semibold text-white transition-colors min-h-[42px]"
          >
            <Smartphone className="h-4 w-4 text-[#F41E83]" />
            <span>Install on iPhone / iPad</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            aria-label="Install on iOS"
            className="hidden min-[390px]:inline-flex items-center justify-center gap-1.5 rounded-md bg-white/10 hover:bg-white/15 border border-white/15 h-9 px-2.5 text-xs font-medium text-zinc-200 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">Install</span>
          </button>
        )}

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#14141C] p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="h-5 w-5 text-[#F41E83]" />
                  <h3 className="font-display text-base font-bold text-white">
                    Install NeliPlay on iPhone / iPad
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-zinc-300">
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    Tap the <strong className="text-white inline-flex items-center gap-1"><Share className="h-3.5 w-3.5" /> Share</strong> icon in Safari.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    Scroll down and select <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-[#F41E83] hover:bg-[#e01977] py-2.5 text-sm font-bold text-white transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-4 right-4 sm:right-auto max-w-[calc(100vw-2rem)] z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-black shadow-xl"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">Offline Mode — Cached NeliPlay shell active</span>
    </div>
  );
};
