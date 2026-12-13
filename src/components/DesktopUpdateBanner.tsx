import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { DesktopUpdateState } from '../types/desktop';

interface DesktopUpdateBannerProps {
  isPlaybackActive: boolean;
}

export const DesktopUpdateBanner: React.FC<DesktopUpdateBannerProps> = ({
  isPlaybackActive,
}) => {
  const [updateState, setUpdateState] = useState<DesktopUpdateState | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    const bridge = window.neliplayDesktop;
    if (!bridge?.isDesktop) return;
    bridge.getUpdateState?.().then(setUpdateState).catch(() => {});
    const unsub = bridge.onUpdateStateChange?.((st) => {
      setUpdateState(st);
    });
    return () => {
      unsub?.();
    };
  }, []);

  if (!window.neliplayDesktop?.isDesktop || !updateState) return null;
  if (updateState.status !== 'downloaded') return null;
  if (dismissedVersion && dismissedVersion === updateState.availableVersion) return null;

  const handleInstallNow = async () => {
    setStatusNote(null);
    const res = await window.neliplayDesktop?.installUpdateNow?.();
    if (res && !res.ok && res.reason) {
      setStatusNote(res.reason);
    }
  };

  return (
    <aside
      aria-label="NeliPlay Desktop Update Ready"
      className="fixed top-16 right-4 z-[60] w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-[#F41E83]/45 bg-[#12121A]/95 p-4 text-zinc-100 shadow-2xl backdrop-blur-xl select-none"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F41E83]/20 text-[#F41E83]">
            <Download className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#F41E83]">
              Desktop Update Ready
            </p>
            <h3 className="text-sm font-bold text-white">
              NeliPlay Desktop v{updateState.availableVersion || 'New'}
            </h3>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissedVersion(updateState.availableVersion || 'dismissed')}
          aria-label="Dismiss update notification"
          className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mt-2 text-xs text-zinc-300 leading-relaxed">
        {isPlaybackActive
          ? 'Downloaded in the background. Active playback will not be interrupted — finish watching or install on next launch.'
          : 'A verified update is downloaded and ready. Restart now or install automatically when you close NeliPlay.'}
      </p>

      {statusNote && (
        <p className="mt-1.5 text-[11px] text-amber-300">{statusNote}</p>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={handleInstallNow}
          disabled={isPlaybackActive}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#F41E83] hover:bg-[#e01977] disabled:opacity-45 px-3 py-2 text-xs font-bold text-white transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{isPlaybackActive ? 'Playing Video...' : 'Restart Now'}</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissedVersion(updateState.availableVersion || 'later')}
          className="rounded-md bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 transition-colors"
        >
          Install on Next Launch
        </button>
      </div>
    </aside>
  );
};
