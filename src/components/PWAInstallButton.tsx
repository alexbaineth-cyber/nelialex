import React, { useState } from 'react';
import { Download, MonitorSmartphone, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { LanguageCode } from '../types/media';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
  language?: LanguageCode;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
  language = 'en',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState<'ios' | 'browser' | null>(null);
  const isSw = language === 'sw';

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setShowGuide('ios');
      return;
    }
    setShowGuide('browser');
  };

  return (
    <>
      {variant === 'card' ? (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F41E83] hover:bg-[#e01977] px-4 py-2.5 text-sm font-bold text-white transition-colors min-h-[42px]"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>{isSw ? 'Pakua App (PWA)' : 'Get NeliPlay App'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          aria-label={isSw ? 'Pakua App ya NeliPlay' : 'Get NeliPlay App'}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F41E83]/18 hover:bg-[#F41E83]/28 border border-[#F41E83]/45 h-9 px-2.5 sm:px-3 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F41E83]"
        >
          <Download className="h-3.5 w-3.5 text-[#F41E83] shrink-0" />
          <span className="hidden min-[360px]:inline">{isSw ? 'Pakua App' : 'Get App'}</span>
        </button>
      )}

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowGuide(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#14141C] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {showGuide === 'ios' ? (
                  <Smartphone className="h-5 w-5 text-[#F41E83]" />
                ) : (
                  <MonitorSmartphone className="h-5 w-5 text-[#F41E83]" />
                )}
                <h3 className="font-display text-base font-bold text-white">
                  {showGuide === 'ios'
                    ? isSw
                      ? 'Weka NeliPlay kwenye iPhone / iPad'
                      : 'Install NeliPlay on iPhone / iPad'
                    : isSw
                    ? 'Weka NeliPlay App (PWA)'
                    : 'Install NeliPlay App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(null)}
                aria-label="Close"
                className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {showGuide === 'ios' ? (
              <ol className="space-y-2.5 text-sm text-zinc-300">
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    {isSw ? 'Bonyeza alama ya ' : 'Tap the '}
                    <strong className="text-white inline-flex items-center gap-1">
                      <Share className="h-3.5 w-3.5" /> Share
                    </strong>{' '}
                    {isSw ? 'kwenye Safari.' : 'icon in Safari.'}
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    {isSw ? 'Chagua ' : 'Scroll down and select '}
                    <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-zinc-300">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>
                    {isSw
                      ? 'Angalia sehemu ya juu ya browser (upande wa kulia wa link bar) kisha bonyeza alama ya '
                      : 'Look at the top address bar of your browser and click the '}
                    <strong className="text-white">Install NeliPlay</strong>{' '}
                    {isSw ? 'au menu ya browser.' : 'icon (or open the browser menu ⋮).'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F41E83] text-[11px] font-bold text-white">
                    2
                  </span>
                  <span>
                    {isSw ? 'Chagua ' : 'Select '}
                    <strong className="text-white">Install app / Add to Home screen</strong>{' '}
                    {isSw ? 'kuweka app kamili.' : 'to add NeliPlay as a standalone app.'}
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(null)}
              className="w-full rounded-lg bg-[#F41E83] hover:bg-[#e01977] py-2.5 text-sm font-bold text-white transition-colors"
            >
              {isSw ? 'Sawa' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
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
