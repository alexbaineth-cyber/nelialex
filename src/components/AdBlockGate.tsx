import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { LanguageCode } from '../types/media';
import { useViewerRegion } from '../lib/regionContext';

declare global {
  interface Window {
    __neliplayAdBaitLoaded?: boolean;
  }
}

type BlockReason = 'none' | 'cosmetic' | 'script' | 'both';

function waitForRaf(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      window.setTimeout(resolve, 16);
    }
  });
}

function probeSingleCosmeticBait(className: string, extraAttrs?: Record<string, string>): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !document.body) {
      resolve(false);
      return;
    }

    const baseStyle = (el: HTMLDivElement, topPx: number) => {
      el.style.position = 'absolute';
      el.style.top = `${topPx}px`;
      el.style.left = '-9999px';
      el.style.width = '300px';
      el.style.height = '250px';
      el.style.pointerEvents = 'none';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '&nbsp;';
    };

    const control = document.createElement('div');
    baseStyle(control, -9999);
    control.setAttribute('data-np-layout-check', '1');

    const bait = document.createElement('div');
    bait.className = className;
    baseStyle(bait, -9500);
    if (extraAttrs) {
      Object.entries(extraAttrs).forEach(([k, v]) => bait.setAttribute(k, v));
    }

    document.body.appendChild(control);
    document.body.appendChild(bait);

    void waitForRaf().then(() => {
      window.setTimeout(() => {
        try {
          const controlRect = control.getBoundingClientRect();
          // If even our neutral control div isn't laid out normally (e.g. hidden tab / collapsed frame), do not false-positive
          if (!document.body.contains(control) || controlRect.height < 200 || control.offsetHeight < 200) {
            resolve(false);
            return;
          }

          if (!document.body.contains(bait)) {
            resolve(true);
            return;
          }
          const style = window.getComputedStyle(bait);
          const rect = bait.getBoundingClientRect();
          const hidden =
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            style.opacity === '0' ||
            rect.height === 0 ||
            bait.offsetHeight === 0 ||
            bait.clientHeight === 0;
          resolve(hidden);
        } catch {
          resolve(false);
        } finally {
          control.remove();
          bait.remove();
        }
      }, 240);
    });
  });
}

async function checkCosmeticAdBlock(): Promise<boolean> {
  const firstHidden = await probeSingleCosmeticBait(
    'adsbox ad-banner ad-placement pub_300x250 pub_728x90'
  );
  if (!firstHidden) return false;
  // Require a second independent cosmetic probe to eliminate edge-case false positives
  const secondHidden = await probeSingleCosmeticBait('adsbygoogle ad-unit textAd', {
    'data-ad-slot': '9482716350',
  });
  return secondHidden;
}

function loadBaitScriptOnce(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(false);
      return;
    }
    window.__neliplayAdBaitLoaded = false;

    const script = document.createElement('script');
    script.async = true;
    script.src = `/ads.js?cb=${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    let settled = false;
    const done = (blocked: boolean) => {
      if (settled) return;
      settled = true;
      script.remove();
      resolve(blocked);
    };

    const timer = window.setTimeout(() => {
      done(!window.__neliplayAdBaitLoaded);
    }, 3500);

    script.onload = () => {
      window.clearTimeout(timer);
      done(!window.__neliplayAdBaitLoaded);
    };

    script.onerror = () => {
      window.clearTimeout(timer);
      done(true);
    };

    document.head.appendChild(script);
  });
}

async function isServerReachable(): Promise<boolean> {
  try {
    const res = await fetch(`/version.json?cb=${Date.now()}`, {
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function detectAdBlocker(): Promise<{ blocked: boolean; reason: BlockReason }> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return { blocked: false, reason: 'none' };
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return { blocked: false, reason: 'none' };
  }

  const path = window.location.pathname || '';
  if (path.startsWith('/123/admin') || path.startsWith('/embed')) {
    return { blocked: false, reason: 'none' };
  }

  const [cosmeticBlocked, firstScriptBlocked] = await Promise.all([
    checkCosmeticAdBlock(),
    loadBaitScriptOnce(),
  ]);

  let scriptBlocked = firstScriptBlocked;
  if (scriptBlocked) {
    // Retry once to avoid transient dev-server / mobile network blips
    await new Promise((r) => window.setTimeout(r, 350));
    scriptBlocked = await loadBaitScriptOnce();
    if (scriptBlocked) {
      const reachable = await isServerReachable();
      if (!reachable) scriptBlocked = false;
    }
  }

  if (cosmeticBlocked && scriptBlocked) return { blocked: true, reason: 'both' };
  if (scriptBlocked) return { blocked: true, reason: 'script' };
  if (cosmeticBlocked) return { blocked: true, reason: 'cosmetic' };
  return { blocked: false, reason: 'none' };
}

export const AdBlockGate: React.FC<{
  language: LanguageCode;
  authResolved?: boolean;
}> = ({ language, authResolved = true }) => {
  const isSw = language === 'sw';
  const { isSuperVip } = useViewerRegion();
  const [blocked, setBlocked] = useState(false);
  const [blockReason, setBlockReason] = useState<BlockReason>('none');
  const [checking, setChecking] = useState(false);
  const [stillBlockedHint, setStillBlockedHint] = useState(false);

  const runCheck = useCallback(
    async (isRetry = false) => {
      if (isSuperVip) {
        setBlocked(false);
        setBlockReason('none');
        setStillBlockedHint(false);
        return;
      }
      if (!authResolved && !isRetry) return;
      setChecking(true);
      try {
        const result = await detectAdBlocker();
        setBlocked(result.blocked);
        setBlockReason(result.reason);
        setStillBlockedHint(Boolean(isRetry && result.blocked));
      } finally {
        setChecking(false);
      }
    },
    [authResolved, isSuperVip]
  );

  // Initial check only after auth settles & page finishes loading (prevents VIP startup flash & layout races)
  useEffect(() => {
    if (isSuperVip) {
      setBlocked(false);
      setBlockReason('none');
      setStillBlockedHint(false);
      return;
    }
    if (!authResolved) return;

    let timer: number | undefined;
    const schedule = () => {
      timer = window.setTimeout(() => {
        void runCheck(false);
      }, 900);
    };

    if (typeof document !== 'undefined' && document.readyState !== 'complete') {
      window.addEventListener('load', schedule, { once: true });
      return () => {
        window.removeEventListener('load', schedule);
        if (timer) window.clearTimeout(timer);
      };
    }

    schedule();
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [authResolved, isSuperVip, runCheck]);

  // Auto-recheck when viewer returns from toggling browser shield / extension / Private DNS
  useEffect(() => {
    if (!blocked || isSuperVip) return;
    const recheck = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.removeEventListener('focus', recheck);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [blocked, isSuperVip, runCheck]);

  useEffect(() => {
    if (!blocked || isSuperVip || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [blocked, isSuperVip]);

  if (isSuperVip || !blocked) return null;

  const reasonNote =
    blockReason === 'script'
      ? isSw
        ? 'Faili la matangazo (/ads.js) limezuiwa (extension, Brave/Edge shield, VPN, au Private DNS).'
        : 'The ad script (/ads.js) is being blocked (extension, Brave/Edge shield, VPN, or Private DNS).'
      : blockReason === 'cosmetic'
      ? isSw
        ? 'Kizuia vipengele vya matangazo kwenye browser kimeficha nafasi za matangazo.'
        : 'A browser content/element filter is hiding ad containers on this page.'
      : isSw
      ? 'Kizuia matangazo na kizuia vipengele vyote vimegunduliwa.'
      : 'Both ad script blocking and element hiding were detected.';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={isSw ? 'Kizuia Matangazo Kimegunduliwa' : 'Ad Blocker Detected'}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[#09090D]/98 p-4 backdrop-blur-xl select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/35 bg-[#12121A] p-6 sm:p-7 text-center shadow-2xl space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-400">
          <ShieldAlert className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
            {isSw ? 'Zima Ad Blocker Ili Kuendelea' : 'Please Turn Off Your Ad Blocker'}
          </h2>
          <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
            {isSw
              ? 'Tumegundua unatumia ad blocker. NeliPlay haitafunguka hadi uzime kizuia matangazo — filamu, tamthilia, na Live TV za bure zinaendeshwa na matangazo.'
              : 'We detected an active ad blocker. NeliPlay cannot open until your ad blocker is switched off — free movies, series, and Live TV are supported by ads.'}
          </p>
        </div>

        <ol className="rounded-xl border border-white/10 bg-[#0D0D14] p-4 text-left text-xs text-zinc-300 space-y-2 list-decimal list-inside">
          <li>
            {isSw
              ? 'Bonyeza alama ya ad blocker au shield kwenye browser yako.'
              : 'Tap the ad blocker extension or browser shield icon.'}
          </li>
          <li>
            {isSw
              ? 'Zima au weka "Pause / Allow on this site" kwa NeliPlay.'
              : 'Switch it off or allow ads on this site.'}
          </li>
          <li>
            {isSw
              ? 'Kama unatumia Private DNS (AdGuard/NextDNS) au VPN yenye adblock, izime kisha bonyeza hapa chini.'
              : 'If you use Private DNS (AdGuard/NextDNS) or a VPN with ad blocking, disable it and tap below.'}
          </li>
        </ol>

        {stillBlockedHint && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 space-y-1">
            <p className="font-semibold">
              {isSw ? 'Bado inazuia matangazo:' : 'Still detecting a blocker:'}
            </p>
            <p className="text-amber-100/90">{reasonNote}</p>
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void runCheck(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF7A1A] via-[#F41E83] to-[#0099FF] hover:brightness-110 disabled:opacity-60 px-5 py-3 text-sm font-bold text-white shadow-lg transition-all min-h-[46px]"
          >
            <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
            <span>
              {checking
                ? isSw
                  ? 'Inakagua...'
                  : 'Checking...'
                : isSw
                ? 'Nimezima — Kagua Tena'
                : 'I Turned It Off — Check Again'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition-colors"
          >
            {isSw ? 'Reload Ukurasa' : 'Reload Page'}
          </button>
        </div>
      </div>
    </div>
  );
};
