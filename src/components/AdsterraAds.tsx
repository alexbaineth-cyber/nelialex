import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Volume2, VolumeX } from 'lucide-react';
import { useViewerRegion } from '../lib/regionContext';

export const ADSTERRA_UNITS = {
  vastUrl:
    'https://www.videosprofitnetwork.com/watch.xml?key=f20966c804af8dbd403cb04a34ba02e1',
  nativeScriptSrc:
    'https://bancadeltempoidea.org/21/fa00d4b93a73cdef94b621d2d6cab65a',
  nativeContainerId: 'container-fa00d4b93a73cdef94b621d2d6cab65a',
  banner728x90: {
    key: '9fb3e5b3218c68210c5a27755da6acbe',
    width: 728,
    height: 90,
    scriptSrc:
      'https://bancadeltempoidea.org/22/9fb3e5b3218c68210c5a27755da6acbe',
  },
  banner320x50: {
    key: '83b3bc4a3ec76c0b48c11456cc5305c9',
    width: 320,
    height: 50,
    scriptSrc:
      'https://bancadeltempoidea.org/22/83b3bc4a3ec76c0b48c11456cc5305c9',
  },
  banner300x250: {
    key: '182a767ff07f94949772eb29b052bc43',
    width: 300,
    height: 250,
    scriptSrc:
      'https://bancadeltempoidea.org/22/182a767ff07f94949772eb29b052bc43',
  },
  socialBarScriptSrc:
    'https://bancadeltempoidea.org/14/47bc2c729f24262ef313f2f525bceee9',
} as const;

const VAST_COOLDOWN_KEY = 'neliplay_vast_last_shown_at';
const VAST_COOLDOWN_MS = 20 * 60 * 1000; // Max 1 pre-roll every 20 minutes
const SOCIAL_BAR_DELAY_MS = 12_000; // Calm delay so new users browse first

function isSafeHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildBannerSrcDoc(opts: {
  key: string;
  width: number;
  height: number;
  scriptSrc: string;
}): string {
  const safeOptions = JSON.stringify({
    key: opts.key,
    format: 'iframe',
    height: opts.height,
    width: opts.width,
    params: {},
  });
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        background: transparent;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
      }
    </style>
  </head>
  <body>
    <script>atOptions = ${safeOptions};</script>
    <script data-cfasync="false" src="${opts.scriptSrc}"></script>
  </body>
</html>`;
}

function buildNativeSrcDoc(): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        background: transparent;
        color: #e4e4e7;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        overflow: hidden;
      }
      a { color: #e4e4e7; text-decoration: none; }
    </style>
  </head>
  <body>
    <script async fetchpriority="high" data-cfasync="false" src="${ADSTERRA_UNITS.nativeScriptSrc}"></script>
    <div id="${ADSTERRA_UNITS.nativeContainerId}"></div>
  </body>
</html>`;
}

const AdsterraIframeUnit: React.FC<{
  title: string;
  width: number;
  height: number;
  srcDoc: string;
  className?: string;
}> = ({ title, width, height, srcDoc, className = '' }) => {
  return (
    <iframe
      title={title}
      srcDoc={srcDoc}
      width={width}
      height={height}
      loading="lazy"
      scrolling="no"
      referrerPolicy="no-referrer-when-downgrade"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-top-navigation-by-user-activation"
      className={`border-0 bg-transparent overflow-hidden ${className}`}
      style={{ width: `${width}px`, height: `${height}px`, maxWidth: '100%' }}
    />
  );
};

/**
 * Paired responsive Adsterra leaderboard: 728x90 on desktop, 320x50 on mobile.
 * Shown ONLY outside Tanzania so it never interferes with Classic Brand TZ direct ads.
 */
export const AdsterraResponsiveLeaderboard: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();

  const srcDocDesktop = useMemo(
    () => buildBannerSrcDoc(ADSTERRA_UNITS.banner728x90),
    []
  );
  const srcDocMobile = useMemo(
    () => buildBannerSrcDoc(ADSTERRA_UNITS.banner320x50),
    []
  );

  if (hidden || !showAdsterraAds) return null;

  return (
    <section
      aria-label="Sponsored advertisement"
      className={`w-full flex flex-col items-center gap-1.5 ${className}`}
    >
      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <div className="hidden md:flex items-center justify-center rounded-lg border border-white/8 bg-[#101017]/80 p-1.5 overflow-hidden">
        <AdsterraIframeUnit
          title="Advertisement 728x90"
          width={ADSTERRA_UNITS.banner728x90.width}
          height={ADSTERRA_UNITS.banner728x90.height}
          srcDoc={srcDocDesktop}
        />
      </div>
      <div className="flex md:hidden items-center justify-center rounded-lg border border-white/8 bg-[#101017]/80 p-1 overflow-hidden max-w-full">
        <AdsterraIframeUnit
          title="Advertisement 320x50"
          width={ADSTERRA_UNITS.banner320x50.width}
          height={ADSTERRA_UNITS.banner320x50.height}
          srcDoc={srcDocMobile}
        />
      </div>
    </section>
  );
};

/**
 * Single 300x250 Adsterra medium rectangle (ideal for Movie Details).
 * Shown ONLY outside Tanzania so it never collides with direct ads.
 */
export const AdsterraRectangle300x250: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();
  const srcDoc = useMemo(
    () => buildBannerSrcDoc(ADSTERRA_UNITS.banner300x250),
    []
  );

  if (hidden || !showAdsterraAds) return null;

  return (
    <section
      aria-label="Sponsored advertisement"
      className={`w-full flex flex-col items-center gap-1.5 ${className}`}
    >
      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <div className="flex items-center justify-center rounded-xl border border-white/8 bg-[#101017]/80 p-2 overflow-hidden">
        <AdsterraIframeUnit
          title="Advertisement 300x250"
          width={ADSTERRA_UNITS.banner300x250.width}
          height={ADSTERRA_UNITS.banner300x250.height}
          srcDoc={srcDoc}
        />
      </div>
    </section>
  );
};

/**
 * Adsterra Native Banner isolated inside a clean dark card container.
 * Shown ONLY outside Tanzania so it never collides with direct ads.
 */
export const AdsterraNativeBanner: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();
  const srcDoc = useMemo(() => buildNativeSrcDoc(), []);

  if (hidden || !showAdsterraAds) return null;

  return (
    <section
      aria-label="Sponsored native recommendation"
      className={`w-full ${className}`}
    >
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>{label}</span>
      </div>
      <div className="w-full overflow-hidden rounded-xl border border-white/8 bg-[#111119] p-2">
        <iframe
          title="Sponsored native banner"
          srcDoc={srcDoc}
          loading="lazy"
          scrolling="no"
          referrerPolicy="no-referrer-when-downgrade"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-top-navigation-by-user-activation"
          className="w-full border-0 bg-transparent overflow-hidden"
          style={{ minHeight: '160px', height: '220px' }}
        />
      </div>
    </section>
  );
};

/**
 * Delayed Social Bar loader — NEVER loads in Tanzania (TZ), NEVER loads on admin/embed routes,
 * and waits 12 seconds after landing so visitors have a smooth initial browsing experience.
 */
export const AdsterraSocialBarLoader: React.FC<{
  disabled?: boolean;
}> = ({ disabled = false }) => {
  const { showAdsterraAds } = useViewerRegion();
  const injectedRef = useRef(false);

  useEffect(() => {
    if (disabled || !showAdsterraAds || injectedRef.current) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const path = window.location.pathname || '';
    if (path.startsWith('/123/admin') || path.startsWith('/embed')) return;

    const timer = window.setTimeout(() => {
      if (injectedRef.current) return;
      if (document.querySelector('script[data-neliplay-adsterra-social="1"]')) {
        injectedRef.current = true;
        return;
      }
      const script = document.createElement('script');
      script.async = true;
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('data-neliplay-adsterra-social', '1');
      script.src = ADSTERRA_UNITS.socialBarScriptSrc;
      document.body.appendChild(script);
      injectedRef.current = true;
    }, SOCIAL_BAR_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [disabled, showAdsterraAds]);

  return null;
};

interface VastAdPayload {
  mediaUrl: string;
  clickThroughUrl?: string | null;
  impressionUrls?: string[];
  skipAfterSeconds?: number;
}

export function canShowVastPreRollNow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(VAST_COOLDOWN_KEY);
    if (!raw) return true;
    const last = Number(raw);
    return !Number.isFinite(last) || Date.now() - last >= VAST_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markVastPreRollShown(): void {
  try {
    window.localStorage.setItem(VAST_COOLDOWN_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Optional, skippable, frequency-capped (max 1 per 20 min) VAST pre-roll video ad.
 * Shown ONLY outside Tanzania. If empty, blocked, or slow (>3.5s), calls onComplete() immediately.
 */
export const AdsterraVastPreRoll: React.FC<{
  enabled: boolean;
  onComplete: () => void;
}> = ({ enabled, onComplete }) => {
  const [ad, setAd] = useState<VastAdPayload | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [skipCountdown, setSkipCountdown] = useState<number>(5);
  const completedRef = useRef(false);
  const impressionFiredRef = useRef(false);

  const finish = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  };

  useEffect(() => {
    if (!enabled || !canShowVastPreRollNow()) {
      finish();
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3500);

    fetch('/api/vast-ad', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ad?: VastAdPayload | null } | null) => {
        window.clearTimeout(timeout);
        if (cancelled) return;
        const nextAd = json?.ad;
        if (nextAd && isSafeHttpUrl(nextAd.mediaUrl)) {
          markVastPreRollShown();
          setSkipCountdown(
            typeof nextAd.skipAfterSeconds === 'number' && nextAd.skipAfterSeconds > 0
              ? Math.min(8, Math.round(nextAd.skipAfterSeconds))
              : 5
          );
          setAd(nextAd);
        } else {
          finish();
        }
      })
      .catch(() => {
        window.clearTimeout(timeout);
        if (!cancelled) finish();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  useEffect(() => {
    if (!ad) return;
    if (!impressionFiredRef.current && Array.isArray(ad.impressionUrls)) {
      impressionFiredRef.current = true;
      for (const impUrl of ad.impressionUrls.slice(0, 5)) {
        if (isSafeHttpUrl(impUrl)) {
          const img = new Image();
          img.referrerPolicy = 'no-referrer';
          img.src = impUrl;
        }
      }
    }
    if (skipCountdown <= 0) return;
    const t = window.setTimeout(() => {
      setSkipCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [ad, skipCountdown]);

  if (!ad) return null;

  const safeClickUrl = isSafeHttpUrl(ad.clickThroughUrl) ? ad.clickThroughUrl : null;

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black">
      <video
        src={ad.mediaUrl}
        autoPlay
        playsInline
        muted={muted}
        onEnded={finish}
        onError={finish}
        className="h-full w-full object-contain bg-black"
      />

      <div className="absolute top-3 left-3 flex items-center gap-2">
        <span className="rounded bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-zinc-200">
          Ad
        </span>
        {safeClickUrl && (
          <a
            href={safeClickUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded bg-[#F41E83]/90 hover:bg-[#F41E83] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
          >
            <span>Learn More</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      <div className="absolute bottom-4 right-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Unmute ad' : 'Mute ad'}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-black/75 border border-white/20 text-white hover:bg-black/90 transition-colors"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          disabled={skipCountdown > 0}
          onClick={finish}
          className="rounded-lg bg-black/85 hover:bg-black border border-white/25 px-3.5 py-2 text-xs font-bold text-white transition-colors disabled:opacity-80 disabled:cursor-not-allowed"
        >
          {skipCountdown > 0 ? `Skip Ad in ${skipCountdown}s` : 'Skip Ad →'}
        </button>
      </div>
    </div>
  );
};
