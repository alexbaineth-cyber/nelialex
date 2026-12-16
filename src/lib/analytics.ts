import { LiveChannel, MediaItem } from '../types/media';
import { isInstalledAppContext } from './deepLink';

export const DEFAULT_GA_MEASUREMENT_ID = 'G-TQ78YJDMHW';

export function getGaMeasurementId(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env !== 'undefined' &&
    typeof import.meta.env.VITE_GA_MEASUREMENT_ID === 'string'
      ? import.meta.env.VITE_GA_MEASUREMENT_ID.trim()
      : '';
  return configured || DEFAULT_GA_MEASUREMENT_ID;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    __neliGaInitializedId?: string;
  }
}

const VISITOR_STORAGE_KEY = 'neliplay_visitor_id_v1';
let lastTrackedPagePath = '';
let lastTrackedEmbedKey = '';
let lastTrackedSearchTerm = '';
let cachedVisitorId: string | null = null;

export function getOrCreateVisitorId(): string {
  if (typeof window === 'undefined') return 'ssr';
  if (cachedVisitorId) return cachedVisitorId;
  try {
    const existing = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    if (existing && existing.length >= 8) {
      cachedVisitorId = existing;
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `np_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VISITOR_STORAGE_KEY, generated);
    cachedVisitorId = generated;
    return generated;
  } catch {
    cachedVisitorId = `ephemeral_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return cachedVisitorId;
  }
}

export function ensureGoogleAnalyticsInitialized(): string {
  const measurementId = getGaMeasurementId();
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return measurementId;
  }

  if (window.__neliGaInitializedId === measurementId) {
    return measurementId;
  }

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer?.push(args);
    };
    window.gtag('js', new Date());
  }

  if (!document.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${measurementId}"]`)) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.appendChild(script);
  }

  window.gtag('config', measurementId, {
    send_page_view: false,
    anonymize_ip: true,
  });
  window.__neliGaInitializedId = measurementId;
  return measurementId;
}

function sendGtagEvent(eventName: string, params: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try {
    ensureGoogleAnalyticsInitialized();
    window.gtag?.('event', eventName, params);
  } catch {
    // Analytics must never interrupt UI or playback
  }
}

function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
}

function getClientReferrerLabel(): string {
  try {
    const rawRef = document.referrer || '';
    if (!rawRef) return 'direct';
    const parsed = new URL(rawRef);
    if (parsed.origin === window.location.origin) return 'same-origin';
    return parsed.hostname.slice(0, 80);
  } catch {
    return 'direct';
  }
}

function getClientAppMode(): string {
  if (typeof window === 'undefined') return 'browser';
  if (window.neliplayDesktop?.isDesktop) return 'electron';
  if (isInstalledAppContext()) return 'installed_app';
  return 'browser';
}

export function trackPageView(pagePath: string, pageTitle: string): void {
  if (typeof window === 'undefined') return;
  const cleanPath = pagePath || '/';
  if (lastTrackedPagePath === cleanPath) return;
  lastTrackedPagePath = cleanPath;

  sendGtagEvent('page_view', {
    page_title: pageTitle,
    page_path: cleanPath,
    page_location: window.location.href,
  });

  try {
    fetch('/api/telemetry/pageview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: getOrCreateVisitorId(),
        path: cleanPath.slice(0, 140),
        title: pageTitle.slice(0, 120),
        referrer: getClientReferrerLabel(),
        appMode: getClientAppMode(),
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackContentDetailsView(item: MediaItem): void {
  sendGtagEvent('view_item', {
    item_id: item.id,
    item_name: item.title,
    content_type: item.contentType || item.kind,
    item_category: item.genres[0] || 'Movie',
    year: item.year,
    language_version: item.language,
  });
}

export function trackContentWatchStart(
  item: MediaItem,
  episodeTitle?: string,
  languageLabel?: string
): void {
  const cType = item.contentType || item.kind;
  sendGtagEvent('watch_content', {
    item_id: item.id,
    item_name: item.title,
    content_type: cType,
    item_category: item.genres[0] || 'Movie',
    episode_title: episodeTitle || 'Full Feature',
    language_version: languageLabel || item.language || 'Unknown',
    year: item.year,
  });
  sendGtagEvent('select_content', {
    content_type: cType,
    item_id: item.id,
  });
}

export function trackLiveChannelWatch(channel: LiveChannel): void {
  sendGtagEvent('live_tv_watch', {
    channel_id: channel.id,
    channel_name: channel.name,
    category: channel.categoryEn || channel.categorySw,
  });

  try {
    fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'play',
        mediaId: channel.id,
        detail: `Live TV: ${channel.name}`,
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackTrailerView(item: MediaItem): void {
  sendGtagEvent('trailer_view', {
    item_id: item.id,
    item_name: item.title,
    content_type: item.contentType || item.kind,
  });
}

export function trackSearchQuery(query: string, resultCount?: number): void {
  const clean = query.trim().slice(0, 80);
  if (clean.length < 2 || clean.toLowerCase() === lastTrackedSearchTerm) return;
  lastTrackedSearchTerm = clean.toLowerCase();

  sendGtagEvent('search', {
    search_term: clean,
    ...(typeof resultCount === 'number' ? { result_count: resultCount } : {}),
  });

  try {
    fetch('/api/telemetry/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: clean,
        resultCount: typeof resultCount === 'number' ? resultCount : 0,
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackShareTelemetry(
  mediaId: string,
  method: 'whatsapp' | 'facebook' | 'copy' | 'native' | 'app' | 'embed',
  title?: string
): void {
  sendGtagEvent('share', {
    method,
    content_type: mediaId.startsWith('live-') ? 'live' : 'video',
    item_id: mediaId,
  });

  try {
    fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'share',
        mediaId,
        detail: `${method}${title ? `: ${title}` : ''}`.slice(0, 180),
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackEmbedView(params: {
  path: string;
  title: string;
  mediaId: string;
  contentType: string;
  category?: string;
  year?: number;
  language?: string;
  isLive?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const cleanPath = params.path || window.location.pathname + window.location.search;
  const key = `${cleanPath}:${params.mediaId}`;
  if (lastTrackedEmbedKey === key) return;
  lastTrackedEmbedKey = key;

  const refLabel = getClientReferrerLabel();
  sendGtagEvent('page_view', {
    page_title: params.title,
    page_path: cleanPath,
    page_location: window.location.href,
    embed_player: true,
    embed_host: refLabel,
    item_id: params.mediaId,
  });

  sendGtagEvent('view_item', {
    item_id: params.mediaId,
    item_name: params.title,
    content_type: params.isLive ? 'live' : params.contentType,
    item_category: params.category || (params.isLive ? 'Live TV' : 'Movie'),
    year: params.year,
    language_version: params.language,
    embed_player: true,
    embed_host: refLabel,
  });

  try {
    fetch('/api/telemetry/pageview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: getOrCreateVisitorId(),
        path: cleanPath.slice(0, 140),
        title: params.title.slice(0, 120),
        referrer: refLabel,
        appMode: 'embed',
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackEmbedPlay(params: {
  mediaId: string;
  title: string;
  contentType: string;
  category?: string;
  episodeTitle?: string;
  languageLabel?: string;
  year?: number;
  isLive?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const refLabel = getClientReferrerLabel();

  if (params.isLive) {
    sendGtagEvent('live_tv_watch', {
      channel_id: params.mediaId,
      channel_name: params.title,
      category: params.category || 'Live TV',
      embed_player: true,
      embed_host: refLabel,
    });
  } else {
    sendGtagEvent('watch_content', {
      item_id: params.mediaId,
      item_name: params.title,
      content_type: params.contentType,
      item_category: params.category || 'Movie',
      episode_title: params.episodeTitle || 'Full Feature',
      language_version: params.languageLabel || 'Unknown',
      year: params.year,
      embed_player: true,
      embed_host: refLabel,
    });
  }

  sendGtagEvent('embed_play', {
    item_id: params.mediaId,
    item_name: params.title,
    content_type: params.isLive ? 'live' : params.contentType,
    embed_host: refLabel,
  });

  try {
    fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'play',
        mediaId: params.mediaId,
        detail: `Embed (${refLabel}): ${params.title}${params.episodeTitle ? ` · ${params.episodeTitle}` : ''}`.slice(
          0,
          180
        ),
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackEmbedPlaybackError(mediaId: string, detail: string): void {
  try {
    fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'playback_error',
        mediaId,
        detail: detail.slice(0, 180),
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

export function trackSponsorAdClick(adId: string, placement: string): void {
  sendGtagEvent('sponsor_ad_click', {
    ad_id: adId,
    placement,
    target: 'whatsapp_255789287889',
    country: 'TZ',
  });

  if (typeof window === 'undefined') return;
  try {
    fetch('/api/telemetry/ad-tap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: getOrCreateVisitorId(),
        adId: String(adId || '').slice(0, 80),
        placement: String(placement || '').slice(0, 80),
        country: 'TZ',
        timezone: getClientTimezone(),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal
  }
}

