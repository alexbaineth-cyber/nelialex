import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Volume2, VolumeX } from 'lucide-react';
import { useViewerRegion } from '../lib/regionContext';

const ENV_VAST_URL =
  typeof import.meta !== 'undefined' &&
  typeof import.meta.env?.VITE_ADSTERRA_VAST_URL === 'string'
    ? import.meta.env.VITE_ADSTERRA_VAST_URL.trim()
    : '';

export const ADSTERRA_UNITS = {
  vastUrl:
    ENV_VAST_URL ||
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
const VAST_COOLDOWN_MS = 3 * 60 * 1000; // Max 1 real VAST pre-roll every 3 minutes
const SOCIAL_BAR_DELAY_MS = 2_500; // Fast calm delay so short visits also load Social Bar

function isSafeHttpUrl(url?: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function normalizeVastUrl(raw: string | null | undefined, base: string): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('//')) return `https:${cleaned}`;
  try {
    return new URL(cleaned, base).toString();
  } catch {
    return cleaned;
  }
}

function fireTrackingPixel(url: string): void {
  if (!isSafeHttpUrl(url) || typeof Image === 'undefined') return;
  try {
    const img = new Image();
    img.referrerPolicy = 'no-referrer-when-downgrade';
    img.src = url;
  } catch {
    // Ignore beacon errors
  }
}

function buildBannerHtml(opts: {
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

/**
 * Mounts an Adsterra banner inside a same-origin blank iframe via contentDocument.write
 * (no loading="lazy") so window.location.href keeps the real site domain instead of about:srcdoc.
 */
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
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const writtenKeyRef = useRef<string>('');
  const [fallbackSrcDoc, setFallbackSrcDoc] = useState<string | undefined>(undefined);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    if (writtenKeyRef.current === unit.key) return;
    const html = buildBannerHtml(unit);
    try {
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
        writtenKeyRef.current = unit.key;
        return;
      }
    } catch {
      // Fall back to srcDoc if browser restricts contentDocument access
    }
    writtenKeyRef.current = unit.key;
    setFallbackSrcDoc(html);
  }, [unit]);

  return (
    <iframe
      ref={iframeRef}
      title={title}
      width={width}
      height={height}
      srcDoc={fallbackSrcDoc}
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
 * Single 300x250 Adsterra medium rectangle (ideal for Movie Details & mid-page breaks).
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
 * Dual Adsterra 300x250 row on desktop / single centered on mobile for higher viewability.
 */
export const AdsterraDualRectangle: React.FC<{
  hidden?: boolean;
  label?: string;
  className?: string;
}> = ({ hidden = false, label = 'Sponsored', className = '' }) => {
  const { showAdsterraAds } = useViewerRegion();

  if (hidden || !showAdsterraAds) return null;

  return (
    <section
      aria-label="Sponsored advertisements"
      className={`w-full flex flex-col items-center gap-1.5 ${className}`}
    >
      <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <div className="flex items-center justify-center rounded-xl border border-white/8 bg-[#101017]/80 p-2 overflow-hidden">
          <AdsterraIframeUnit
            title="Advertisement 300x250 A"
            width={ADSTERRA_UNITS.banner300x250.width}
            height={ADSTERRA_UNITS.banner300x250.height}
            unit={ADSTERRA_UNITS.banner300x250}
          />
        </div>
        <div className="hidden md:flex items-center justify-center rounded-xl border border-white/8 bg-[#101017]/80 p-2 overflow-hidden">
          <AdsterraIframeUnit
            title="Advertisement 300x250 B"
            width={ADSTERRA_UNITS.banner300x250.width}
            height={ADSTERRA_UNITS.banner300x250.height}
            unit={ADSTERRA_UNITS.banner300x250}
          />
        </div>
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
  trackingEvents?: Record<string, string[]>;
  clickTrackingUrls?: string[];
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

async function fetchXmlWithCookieFallback(
  url: string,
  signal: AbortSignal
): Promise<Response | null> {
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'include',
      referrerPolicy: 'no-referrer-when-downgrade',
      headers: { Accept: 'application/xml, text/xml, */*' },
      signal,
    });
    if (res.ok) return res;
  } catch {
    // Retry without credentials if CORS disallows credentialed wildcard origin
  }
  const res = await fetch(url, {
    mode: 'cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer-when-downgrade',
    headers: { Accept: 'application/xml, text/xml, */*' },
    signal,
  });
  return res.ok ? res : null;
}

async function fetchVastDirectlyInBrowser(signal: AbortSignal): Promise<VastAdPayload | null> {
  if (typeof DOMParser === 'undefined') return null;

  let targetUrl: string = ADSTERRA_UNITS.vastUrl;
  const impressionUrls: string[] = [];
  const trackingEvents: Record<string, string[]> = {};
  const clickTrackingUrls: string[] = [];

  for (let hop = 0; hop < 3; hop += 1) {
    if (!isSafeHttpUrl(targetUrl)) return null;
    const res = await fetchXmlWithCookieFallback(targetUrl, signal);
    if (!res) return null;
    const xmlText = await res.text();
    if (!xmlText || xmlText.length > 350_000) return null;

    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    const impNodes = Array.from(doc.querySelectorAll('Impression'));
    for (const node of impNodes) {
      const impUrl = normalizeVastUrl(node.textContent, targetUrl);
      if (isSafeHttpUrl(impUrl) && impressionUrls.length < 10) {
        impressionUrls.push(impUrl);
      }
    }

    const trkNodes = Array.from(doc.querySelectorAll('Tracking'));
    for (const node of trkNodes) {
      const ev = (node.getAttribute('event') || '').trim().toLowerCase();
      const trkUrl = normalizeVastUrl(node.textContent, targetUrl);
      if (ev && isSafeHttpUrl(trkUrl)) {
        if (!trackingEvents[ev]) trackingEvents[ev] = [];
        if (trackingEvents[ev].length < 5) trackingEvents[ev].push(trkUrl);
      }
    }

    const clickTrkNodes = Array.from(doc.querySelectorAll('ClickTracking'));
    for (const node of clickTrkNodes) {
      const cUrl = normalizeVastUrl(node.textContent, targetUrl);
      if (isSafeHttpUrl(cUrl) && clickTrackingUrls.length < 5) {
        clickTrackingUrls.push(cUrl);
      }
    }

    const wrapperUri = normalizeVastUrl(doc.querySelector('VASTAdTagURI')?.textContent, targetUrl);
    if (wrapperUri && hop < 2 && isSafeHttpUrl(wrapperUri)) {
      targetUrl = wrapperUri.replace(/^http:\/\//i, 'https://');
      continue;
    }

    const mediaNodes = Array.from(doc.querySelectorAll('MediaFile'));
    const candidates: Array<{ url: string; score: number }> = [];
    for (const n of mediaNodes) {
      const type = (n.getAttribute('type') || '').toLowerCase();
      const url = normalizeVastUrl(n.textContent, targetUrl);
      if (!isSafeHttpUrl(url)) continue;
      const isMp4 = type.includes('mp4') || /\.mp4(\?|$)/i.test(url);
      const isWebm = type.includes('webm') || /\.webm(\?|$)/i.test(url);
      const isVideo = isMp4 || isWebm || type.includes('video/');
      if (!isVideo) continue;
      const bitrate = Number(n.getAttribute('bitrate') || '900');
      const score =
        (isMp4 ? 1000 : isWebm ? 500 : 100) -
        Math.min(400, Math.abs((Number.isFinite(bitrate) ? bitrate : 900) - 700) / 5);
      candidates.push({ url: url.replace(/^http:\/\//i, 'https://'), score });
    }
    candidates.sort((a, b) => b.score - a.score);
    const mediaUrl = candidates[0]?.url || '';
    if (!isSafeHttpUrl(mediaUrl)) return null;

    const clickRaw = normalizeVastUrl(doc.querySelector('ClickThrough')?.textContent, targetUrl);
    const linearNode = doc.querySelector('Linear');
    const skipAfterSeconds = Math.min(
      8,
      Math.max(3, parseSkipOffsetToSeconds(linearNode?.getAttribute('skipoffset')))
    );

    return {
      mediaUrl,
      clickThroughUrl: isSafeHttpUrl(clickRaw) ? clickRaw : null,
      impressionUrls,
      trackingEvents,
      clickTrackingUrls,
      skipAfterSeconds,
    };
  }

  return null;
}

/**
 * Skippable real VAST ad break (pre-roll at start & mid-roll every 25% of video duration).
 * Fetches directly from the visitor's browser FIRST (with cookies + 3 wrapper hops) so Adsterra
 * sees real IP/region/referrer, then falls back to /api/vast-ad if CORS blocks direct fetch.
 * If VAST returns no fill (empty XML), seamlessly displays a skippable Sponsored Ad Break card
 * powered by the real Adsterra 300x250 banner unit so every ad break works cleanly.
 */
export const AdsterraVastPreRoll: React.FC<{
  enabled: boolean;
  ignoreCooldown?: boolean;
  fallbackToBanner?: boolean;
  breakLabel?: string;
  onComplete: () => void;
}> = ({
  enabled,
  ignoreCooldown = false,
  fallbackToBanner = true,
  breakLabel,
  onComplete,
}) => {
  const [ad, setAd] = useState<VastAdPayload | null>(null);
  const [showBannerFallback, setShowBannerFallback] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [skipCountdown, setSkipCountdown] = useState<number>(5);
  const [startedPlaying, setStartedPlaying] = useState<boolean>(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const completedRef = useRef(false);
  const impressionFiredRef = useRef(false);
  const firedEventsRef = useRef<Set<string>>(new Set());

  const fireEvent = (payload: VastAdPayload | null, eventName: string) => {
    if (!payload?.trackingEvents) return;
    const key = eventName.toLowerCase();
    if (firedEventsRef.current.has(key)) return;
    const urls = payload.trackingEvents[key];
    if (!urls || urls.length === 0) return;
    firedEventsRef.current.add(key);
    urls.forEach(fireTrackingPixel);
  };

  const finish = (reason: 'ended' | 'skip' | 'error' = 'ended') => {
    if (completedRef.current) return;
    if (ad && reason === 'ended') fireEvent(ad, 'complete');
    if (ad && reason === 'skip') fireEvent(ad, 'skip');
    completedRef.current = true;
    onComplete();
  };

  const enterBannerFallbackOrFinish = () => {
    if (fallbackToBanner) {
      setAd(null);
      setSkipCountdown(5);
      setStartedPlaying(true);
      setShowBannerFallback(true);
    } else {
      finish('error');
    }
  };

  useEffect(() => {
    if (!enabled) {
      finish('error');
      return;
    }
    if (!ignoreCooldown && !canShowVastPreRollNow()) {
      enterBannerFallbackOrFinish();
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
        const res = await fetch('/api/vast-ad', {
          cache: 'no-store',
          signal: controller.signal,
        });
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
          setSkipCountdown(
            typeof nextAd.skipAfterSeconds === 'number' && nextAd.skipAfterSeconds > 0
              ? Math.min(8, Math.max(3, Math.round(nextAd.skipAfterSeconds)))
              : 5
          );
          setAd(nextAd);
        } else {
          enterBannerFallbackOrFinish();
        }
      })
      .catch(() => {
        window.clearTimeout(timeout);
        if (!cancelled) enterBannerFallbackOrFinish();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ignoreCooldown]);

  useEffect(() => {
    if (!ad) return;
    const v = videoRef.current;
    if (v) {
      v.play().catch(() => {
        // Browser blocked unmuted autoplay — retry muted so the real ad actually plays
        setMuted(true);
        v.muted = true;
        v.play().catch(() => enterBannerFallbackOrFinish());
      });
    }
    // Safety timeout: never freeze the user's movie if an ad MediaFile stalls before playing
    const stallTimer = window.setTimeout(() => {
      if (!videoRef.current || videoRef.current.readyState < 2 || videoRef.current.paused) {
        enterBannerFallbackOrFinish();
      }
    }, 6500);
    return () => window.clearTimeout(stallTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ad]);

  useEffect(() => {
    if ((!ad && !showBannerFallback) || !startedPlaying) return;
    if (skipCountdown <= 0) return;
    const t = window.setTimeout(() => {
      setSkipCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [ad, showBannerFallback, startedPlaying, skipCountdown]);

  if (showBannerFallback) {
    return (
      <div
        className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#09090D]/95 backdrop-blur-md p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center gap-4 max-w-md w-full text-center">
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Sponsored Ad Break
            </span>
            {breakLabel && (
              <span className="text-[11px] font-mono-tabular text-zinc-400">
                {breakLabel}
              </span>
            )}
          </div>

          <div className="flex items-center justify-center rounded-xl border border-white/12 bg-[#111119] p-3 shadow-2xl min-h-[266px] min-w-[316px] max-w-full overflow-hidden">
            <AdsterraIframeUnit
              title="Ad Break 300x250"
              width={ADSTERRA_UNITS.banner300x250.width}
              height={ADSTERRA_UNITS.banner300x250.height}
              unit={ADSTERRA_UNITS.banner300x250}
            />
          </div>

          <p className="text-xs text-zinc-400">
            {skipCountdown > 0
              ? `Your video resumes after this quick break · Skip in ${skipCountdown}s`
              : 'Ready to continue watching'}
          </p>

          <button
            type="button"
            disabled={skipCountdown > 0}
            onClick={() => finish('skip')}
            className="rounded-lg bg-[#F41E83] hover:bg-[#e01977] disabled:bg-white/10 disabled:text-zinc-300 disabled:border-white/15 border border-transparent px-6 py-2.5 text-sm font-bold text-white transition-colors disabled:cursor-not-allowed min-w-[168px]"
          >
            {skipCountdown > 0 ? `Skip Ad in ${skipCountdown}s` : 'Skip Ad →'}
          </button>
        </div>
      </div>
    );
  }

  if (!ad) return null;

  const safeClickUrl = isSafeHttpUrl(ad.clickThroughUrl) ? ad.clickThroughUrl : null;

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black"
      onClick={(e) => e.stopPropagation()}
    >
      <video
        ref={videoRef}
        src={ad.mediaUrl}
        autoPlay
        playsInline
        preload="auto"
        muted={muted}
        onPlaying={() => {
          if (!startedPlaying) {
            setStartedPlaying(true);
            markVastPreRollShown();
          }
          if (!impressionFiredRef.current && Array.isArray(ad.impressionUrls)) {
            impressionFiredRef.current = true;
            ad.impressionUrls.slice(0, 8).forEach(fireTrackingPixel);
          }
          fireEvent(ad, 'start');
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (!el.duration || !Number.isFinite(el.duration) || el.duration <= 0) return;
          const pct = el.currentTime / el.duration;
          if (pct >= 0.25) fireEvent(ad, 'firstquartile');
          if (pct >= 0.5) fireEvent(ad, 'midpoint');
          if (pct >= 0.75) fireEvent(ad, 'thirdquartile');
        }}
        onEnded={() => finish('ended')}
        onError={() => enterBannerFallbackOrFinish()}
        className="h-full w-full object-contain bg-black"
      />

      <div className="absolute top-3 left-3 flex items-center gap-2">
        <span className="rounded bg-black/75 border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-zinc-200">
          Ad{breakLabel ? ` · ${breakLabel}` : ''}
        </span>
        {safeClickUrl && (
          <a
            href={safeClickUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (Array.isArray(ad.clickTrackingUrls)) {
                ad.clickTrackingUrls.forEach(fireTrackingPixel);
              }
            }}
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
          onClick={() => finish('skip')}
          className="rounded-lg bg-black/85 hover:bg-black border border-white/25 px-3.5 py-2 text-xs font-bold text-white transition-colors disabled:opacity-80 disabled:cursor-not-allowed"
        >
          {skipCountdown > 0 ? `Skip Ad in ${skipCountdown}s` : 'Skip Ad →'}
        </button>
      </div>
    </div>
  );
};
