export interface DeepLinkTarget {
  kind: 'watch' | 'live';
  token: string;
  shareId?: string;
}

const KNOWN_APP_PACKAGES = [
  'com.neliplay.app',
  'com.nelitv.app',
  'com.aistudio.neliplay.qrzm',
  'com.voidtv.app',
  'swahili.neliplay.com',
];

function sanitizeToken(raw: string): string {
  return raw
    .replace(/[\r\n\0<>"]/g, '')
    .replace(/^\/+|\/+$/g, '')
    .trim();
}

export function isInstalledAppContext(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    if (window.neliplayDesktop?.isDesktop) return true;

    const displayStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches;
    if (displayStandalone) return true;

    const navStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (navStandalone) return true;

    const referrer = (document.referrer || '').toLowerCase();
    if (
      referrer.startsWith('android-app://') &&
      KNOWN_APP_PACKAGES.some((pkg) => referrer.startsWith(`android-app://${pkg}`))
    ) {
      return true;
    }

    const ua = window.navigator.userAgent || '';
    if (/\b(NeliPlayApp|NelitvApp|VoidTVApp)\b/i.test(ua)) {
      return true;
    }

    const params = new URLSearchParams(window.location.search);
    const appParam = (params.get('app') || params.get('inapp') || params.get('from') || '').toLowerCase();
    if (appParam === '1' || appParam === 'true' || appParam === 'app' || appParam === 'neliplay') {
      return true;
    }
  } catch {
    // Ignore media/DOM detection issues
  }

  return false;
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function hasAppFallbackFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('appFallback') === '1';
  } catch {
    return false;
  }
}

export function parseCurrentDeepLinkTarget(): DeepLinkTarget | null {
  if (typeof window === 'undefined') return null;
  try {
    let decodedPath = window.location.pathname;
    try {
      decodedPath = decodeURIComponent(window.location.pathname);
    } catch {
      // Keep raw pathname
    }
    const segments = decodedPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const params = new URLSearchParams(window.location.search);
    const shareId = sanitizeToken(params.get('s') || params.get('shareId') || '');

    if (segments.length >= 2) {
      const prefix = segments[0].toLowerCase();
      if (prefix === 'live') {
        const token = sanitizeToken(segments[1]);
        if (token) return { kind: 'live', token, shareId: shareId || undefined };
      }
      if (
        [
          'watch',
          'movie',
          'movies',
          'series',
          'anime',
          'short-drama',
          'short-dramas',
          'title',
          'play',
          'v',
          'detail',
          'details',
          'share',
        ].includes(prefix)
      ) {
        const token = sanitizeToken(segments[segments.length >= 3 ? segments.length - 1 : 1]);
        if (token) return { kind: 'watch', token, shareId: shareId || undefined };
      }
    }

    for (const key of ['watch', 'id', 'v', 'movie', 'series', 'anime', 'watchId', 'contentId']) {
      const val = sanitizeToken(params.get(key) || '');
      if (val) return { kind: 'watch', token: val, shareId: shareId || undefined };
    }
  } catch {
    // Ignore URL parse error
  }
  return null;
}

export function buildAppDeepLinks(target: DeepLinkTarget): {
  customSchemeUrl: string;
  androidIntentUrl: string;
  webFallbackUrl: string;
} {
  const safeToken = encodeURIComponent(sanitizeToken(target.token));
  const routeSegment = target.kind === 'live' ? 'live' : 'watch';
  const safeQuery = target.shareId ? `?s=${encodeURIComponent(sanitizeToken(target.shareId))}` : '';
  const pathWithQuery = `${routeSegment}/${safeToken}${safeQuery}`;
  const customSchemeUrl = `neliplay://${pathWithQuery}`;

  let webFallbackUrl = `/${pathWithQuery}`;
  if (typeof window !== 'undefined') {
    const fallbackUrl = new URL(window.location.href);
    fallbackUrl.searchParams.set('appFallback', '1');
    webFallbackUrl = fallbackUrl.toString();
  }

  // Omitting `package=` allows Android to open whichever installed NeliPlay APK
  // (`com.neliplay.app`, `com.nelitv.app`, etc.) registers `neliplay://`, while
  // cleanly falling back to S.browser_fallback_url if no APK is installed.
  const androidIntentUrl =
    `intent://${pathWithQuery}#Intent;` +
    `scheme=neliplay;` +
    `action=android.intent.action.VIEW;` +
    `category=android.intent.category.BROWSABLE;` +
    `S.browser_fallback_url=${encodeURIComponent(webFallbackUrl)};` +
    `end`;

  return {
    customSchemeUrl,
    androidIntentUrl,
    webFallbackUrl,
  };
}

export function getBestAppLaunchHref(target: DeepLinkTarget): string {
  const { customSchemeUrl, androidIntentUrl } = buildAppDeepLinks(target);
  return isAndroidBrowser() ? androidIntentUrl : customSchemeUrl;
}

export function attemptAutoLaunchNeliPlayApp(target: DeepLinkTarget): boolean {
  if (typeof window === 'undefined') return false;
  if (isInstalledAppContext() || hasAppFallbackFlag()) return false;
  if (!isAndroidBrowser()) return false;

  const attemptKey = `neli_dl_attempt:${target.kind}:${target.token}`;
  try {
    if (window.sessionStorage.getItem(attemptKey) === '1') {
      return false;
    }
    window.sessionStorage.setItem(attemptKey, '1');
  } catch {
    // Proceed even if sessionStorage is restricted
  }

  const { androidIntentUrl } = buildAppDeepLinks(target);
  try {
    window.location.assign(androidIntentUrl);
    return true;
  } catch {
    return false;
  }
}
