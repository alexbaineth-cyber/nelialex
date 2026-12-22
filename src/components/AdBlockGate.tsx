import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { LanguageCode } from '../types/media';
import { useViewerRegion } from '../lib/regionContext';

declare global {
  interface Window {
    __neliplayAdBaitLoaded?: boolean;
  }
}

function checkCosmeticAdBlock(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !document.body) {
      resolve(false);
      return;
    }
    const bait = document.createElement('div');
    bait.className = 'adsbox ad-banner ad-placement pub_300x250 pub_728x90 text-ad textAd';
    bait.setAttribute('aria-hidden', 'true');
    bait.style.position = 'fixed';
    bait.style.top = '-9999px';
    bait.style.left = '-9999px';
    bait.style.width = '300px';
    bait.style.height = '250px';
    bait.style.pointerEvents = 'none';
    bait.innerHTML = '&nbsp;';
    document.body.appendChild(bait);

    window.setTimeout(() => {
      try {
        const style = window.getComputedStyle(bait);
        const hidden =
          !document.body.contains(bait) ||
          bait.offsetParent === null ||
          bait.offsetHeight === 0 ||
          bait.clientHeight === 0 ||
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.opacity === '0';
        resolve(hidden);
      } catch {
        resolve(false);
      } finally {
        bait.remove();
      }
    }, 180);
  });
}

function checkBaitScriptBlocked(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(false);
      return;
    }
    window.__neliplayAdBaitLoaded = false;

    const script = document.createElement('script');
    script.async = true;
    script.src = `/ads.js?cb=${Date.now()}`;

    let settled = false;
    const done = (blocked: boolean) => {
      if (settled) return;
      settled = true;
      script.remove();
      resolve(blocked);
    };

    const timer = window.setTimeout(() => {
      done(!window.__neliplayAdBaitLoaded);
    }, 2500);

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

async function detectAdBlocker(): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.onLine) return false;

  const path = window.location.pathname || '';
  if (path.startsWith('/123/admin') || path.startsWith('/embed')) {
    return false;
  }

  const [cosmeticBlocked, scriptBlocked] = await Promise.all([
    checkCosmeticAdBlock(),
    checkBaitScriptBlocked(),
  ]);

  if (cosmeticBlocked) return true;
  if (!scriptBlocked) return false;

  // Confirm the app server itself is reachable so flaky mobile data never causes false lockouts
  const reachable = await isServerReachable();
  return reachable;
}

export const AdBlockGate: React.FC<{ language: LanguageCode }> = ({ language }) => {
  const isSw = language === 'sw';
  const { isSuperVip } = useViewerRegion();
  const [blocked, setBlocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [stillBlockedHint, setStillBlockedHint] = useState(false);

  const runCheck = useCallback(async (isRetry = false) => {
    if (isSuperVip) {
      setBlocked(false);
      setStillBlockedHint(false);
      return;
    }
    setChecking(true);
    try {
      const detected = await detectAdBlocker();
      setBlocked(detected);
      setStillBlockedHint(Boolean(isRetry && detected));
    } finally {
      setChecking(false);
    }
  }, [isSuperVip]);

  useEffect(() => {
    if (isSuperVip) {
      setBlocked(false);
      setStillBlockedHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheck(false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isSuperVip, runCheck]);

  useEffect(() => {
    if (!blocked || isSuperVip || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [blocked, isSuperVip]);

  if (isSuperVip || !blocked) return null;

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
              ? 'Bonyeza kitufe hapa chini kufungua app.'
              : 'Tap the button below to continue into NeliPlay.'}
          </li>
        </ol>

        {stillBlockedHint && (
          <p className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            {isSw
              ? 'Ad blocker bado imewashwa. Hakikisha umezima kwenye browser/extension kisha jaribu tena.'
              : 'Ad blocker is still active. Please switch it off completely and try again.'}
          </p>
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
