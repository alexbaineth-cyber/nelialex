import React, { useEffect, useRef, useState } from 'react';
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
const VAST_COOLDOWN_MS = 10 * 60 * 1000; // Max 1 pre-roll every 10 minutes
const SOCIAL_BAR_DELAY_MS = 4_000; // Short calm delay before loading Social Bar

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

const AdsterraIframeUnit: React.FC<{
  title: string;
  width: number;
  height: number;
  unit: {
    key: string;
    width: number;
    height: number;
    scriptSrc: string;
  };
  className?: string;
}> = ({ title, width, height, unit, className = '' }) => {
  const srcDoc = buildBannerSrcDoc(unit);

  return (
    <iframe
      title={title}
      width={width}
      height={height}
      srcDoc={srcDoc}
      scrolling="no"
      referrerPolicy="no-referrer-when-downgrade"
      className={`border-0 bg-transparent overflow-hidden ${className}`}
      style={{ width: `${width}px`, height: `${height}px`, maxWidth: '100%' }}
    />
  );
};

/**
 * Paired responsive Adsterra leaderboard: 728x90 on desktop, 320x50 on mobile.
 * Placed in its own separate slot so it never collides with Classic Brand TZ direct ads.
 */
export const AdsterraResponsiveLeaderboard: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();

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
          unit={ADSTERRA_UNITS.banner728x90}
        />
      </div>
      <div className="flex md:hidden items-center justify-center rounded-lg border border-white/8 bg-[#101017]/80 p-1 overflow-hidden max-w-full">
        <AdsterraIframeUnit
          title="Advertisement 320x50"
          width={ADSTERRA_UNITS.banner320x50.width}
          height={ADSTERRA_UNITS.banner320x50.height}
          unit={ADSTERRA_UNITS.banner320x50}
        />
      </div>
    </section>
  );
};

/**
 * Single 300x250 Adsterra medium rectangle (ideal for Movie Details).
 * Placed in its own separate slot so it never collides with direct ads.
 */
export const AdsterraRectangle300x250: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();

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
          unit={ADSTERRA_UNITS.banner300x250}
        />
      </div>
    </section>
  );
};

/**
 * Adsterra Native Banner mounted directly with its official container ID and async script
 * so Adsterra's domain/referrer validation works reliably.
 */
export const AdsterraNativeBanner: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hidden || !showAdsterraAds) return;
    const host = wrapperRef.current;
    if (!host) return;
    if (host.querySelector('script[data-neliplay-adsterra-native="1"]')) return;

    const script = document.createElement('script');
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.setAttribute('data-neliplay-adsterra-native', '1');
    script.src = ADSTERRA_UNITS.nativeScriptSrc;
    host.appendChild(script);
  }, [hidden, showAdsterraAds]);

  if (hidden || !showAdsterraAds) return null;

  return (
    <section
      aria-label="Sponsored native recommendation"
      className={`w-full ${className}`}
    >
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        <span>{label}</span>
      </div>
      <div
        ref={wrapperRef}
        className="w-full overflow-hidden rounded-xl border border-white/8 bg-[#111119] p-3 min-h-[100px]"
      >
        <div id={ADSTERRA_UNITS.nativeContainerId} />
      </div>
    </section>
  );
};

/**
 * Delayed Social Bar loader — disabled on admin/embed routes and during active video playback.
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

function parseSkipOffsetToSeconds(raw: string | null | undefined): number {
  if (!raw) return 5;
  const clean = raw.trim();
  const hms = clean.match(/^(\d{2}):(\d{2}):(\d{2})/);
  if (hms) {
    return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  }
  const num = Number(clean.replace(/[^\d.]/g, ''));
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 5;
}

async function fetchVastDirectlyInBrowser(signal: AbortSignal): Promise<VastAdPayload | null> {
  if (typeof DOMParser === 'undefined') return null;

  let targetUrl: string = ADSTERRA_UNITS.vastUrl;
  const impressionUrls: string[] = [];

  for (let hop = 0; hop < 2; hop += 1) {
    if (!isSafeHttpUrl(targetUrl)) return null;
    const res = await fetch(targetUrl, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer-when-downgrade',
      signal,
    });
    if (!res.ok) return null;
    const xmlText = await res.text();
    if (!xmlText || xmlText.length > 300_000) return null;

    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const impNodes = Array.from(doc.querySelectorAll('Impression'));
    for (const node of impNodes) {
      const impUrl = (node.textContent || '').trim();
      if (isSafeHttpUrl(impUrl) && impressionUrls.length < 6) {
        impressionUrls.push(impUrl);
      }
    }

    const wrapperUri = (doc.querySelector('VASTAdTagURI')?.textContent || '').trim();
    if (wrapperUri && hop === 0 && isSafeHttpUrl(wrapperUri) && wrapperUri.startsWith('https://')) {
      targetUrl = wrapperUri;
      continue;
    }

    const mediaNodes = Array.from(doc.querySelectorAll('MediaFile'));
    const playable =
      mediaNodes.find((n) => {
        const type = (n.getAttribute('type') || '').toLowerCase();
        const url = (n.textContent || '').trim();
        return isSafeHttpUrl(url) && (type.includes('mp4') || /\.mp4(\?|$)/i.test(url));
      }) ||
      mediaNodes.find((n) => {
        const type = (n.getAttribute('type') || '').toLowerCase();
        const url = (n.textContent || '').trim();
        return isSafeHttpUrl(url) && (type.includes('webm') || /\.webm(\?|$)/i.test(url));
      });

    const mediaUrl = (playable?.textContent || '').trim();
    if (!isSafeHttpUrl(mediaUrl)) return null;

    const clickRaw = (doc.querySelector('ClickThrough')?.textContent || '').trim();
    const linearNode = doc.querySelector('Linear');
    const skipAfterSeconds = Math.min(
      8,
      Math.max(3, parseSkipOffsetToSeconds(linearNode?.getAttribute('skipoffset')))
    );

    return {
      mediaUrl,
      clickThroughUrl: isSafeHttpUrl(clickRaw) ? clickRaw : null,
      impressionUrls,
      skipAfterSeconds,
    };
  }

  return null;
}

/**
 * Optional, skippable, frequency-capped (max 1 per 10 min) VAST pre-roll video ad.
 * Fetches directly from the visitor's browser FIRST so Adsterra sees real IP/region/referrer,
 * then falls back to /api/vast-ad if CORS blocks direct fetch.
 */
export const AdsterraVastPreRoll: React.FC<{
  enabled: boolean;
  onComplete: () => void;
}> = ({ enabled, onComplete }) => {
  const [ad, setAd] = useState<VastAdPayload | null>(null);
  const [muted, setMuted] = useState<boolean>(false);
  const [skipCountdown, setSkipCountdown] = useState<number>(5);
  const videoRef = useRef<HTMLVideoElement>(null);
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
    const timeout = window.setTimeout(() => controller.abort(), 5000);

    const resolveAd = async (): Promise<VastAdPayload | null> => {
      try {
        const directAd = await fetchVastDirectlyInBrowser(controller.signal);
        if (directAd && isSafeHttpUrl(directAd.mediaUrl)) return directAd;
      } catch {
        // Fall through to server proxy if direct fetch fails (e.g. CORS)
      }
      if (cancelled || controller.signal.aborted) return null;
      try {
        const res = await fetch('/api/vast-ad', { signal: controller.signal });
        if (!res.ok) return null;
        const json = (await res.json()) as { ad?: VastAdPayload | null };
        return json?.ad && isSafeHttpUrl(json.ad.mediaUrl) ? json.ad : null;
      } catch {
        return null;
      }
    };

    resolveAd()
      .then((nextAd) => {
        window.clearTimeout(timeout);
        if (cancelled) return;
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
    const v = videoRef.current;
    if (v) {
      v.play().catch(() => {
        // Browser blocked unmuted autoplay — retry muted so the ad actually plays
        setMuted(true);
        v.muted = true;
        v.play().catch(() => finish());
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad]);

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
        ref={videoRef}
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
