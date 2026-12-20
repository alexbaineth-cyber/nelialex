import Hls, { HlsConfig } from 'hls.js';

export type NetworkTier = 'slow' | 'medium' | 'fast';
export type NetworkQualityTier = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';

export interface NetworkQualitySnapshot {
  tier: NetworkQualityTier;
  label: string;
  bars: 0 | 1 | 2 | 3 | 4;
  downlinkMbps: number | null;
  rttMs: number | null;
  effectiveType: string | null;
  isOnline: boolean;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export function getNavigatorConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

export function getNetworkTier(): NetworkTier {
  if (typeof navigator === 'undefined') return 'medium';
  const conn = getNavigatorConnection();
  if (!conn) return 'medium';

  const type = (conn.effectiveType || '').toLowerCase();
  if (conn.saveData || type === 'slow-2g' || type === '2g' || type === '3g') {
    return 'slow';
  }
  if (typeof conn.downlink === 'number') {
    if (conn.downlink < 2.2) return 'slow';
    if (conn.downlink < 6) return 'medium';
    return 'fast';
  }
  return type === '4g' ? 'fast' : 'medium';
}

export function getNetworkQualitySnapshot(
  measuredMbps?: number | null,
  measuredRttMs?: number | null
): NetworkQualitySnapshot {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!isOnline) {
    return {
      tier: 'offline',
      label: 'Offline',
      bars: 0,
      downlinkMbps: 0,
      rttMs: null,
      effectiveType: null,
      isOnline: false,
    };
  }

  const conn = getNavigatorConnection();
  const effectiveType = conn?.effectiveType ? String(conn.effectiveType).toUpperCase() : null;
  const connMbps = typeof conn?.downlink === 'number' && conn.downlink > 0 ? conn.downlink : null;
  const connRtt = typeof conn?.rtt === 'number' && conn.rtt > 0 ? conn.rtt : null;

  const resolvedMbps =
    typeof measuredMbps === 'number' && Number.isFinite(measuredMbps) && measuredMbps > 0
      ? Number(measuredMbps.toFixed(1))
      : connMbps !== null
      ? Number(connMbps.toFixed(1))
      : null;

  const resolvedRtt =
    typeof measuredRttMs === 'number' && Number.isFinite(measuredRttMs) && measuredRttMs > 0
      ? Math.round(measuredRttMs)
      : connRtt;

  const typeLower = (conn?.effectiveType || '').toLowerCase();

  if (
    conn?.saveData ||
    typeLower === 'slow-2g' ||
    typeLower === '2g' ||
    (resolvedMbps !== null && resolvedMbps < 1.5) ||
    (resolvedRtt !== null && resolvedRtt > 550 && (resolvedMbps === null || resolvedMbps < 4.5))
  ) {
    return {
      tier: 'poor',
      label: 'Slow',
      bars: 1,
      downlinkMbps: resolvedMbps,
      rttMs: resolvedRtt,
      effectiveType,
      isOnline: true,
    };
  }

  if (
    typeLower === '3g' ||
    (resolvedMbps !== null && resolvedMbps < 4.5) ||
    (resolvedRtt !== null && resolvedRtt > 260 && (resolvedMbps === null || resolvedMbps < 6))
  ) {
    return {
      tier: 'fair',
      label: 'Fair',
      bars: 2,
      downlinkMbps: resolvedMbps,
      rttMs: resolvedRtt,
      effectiveType,
      isOnline: true,
    };
  }

  if (
    (resolvedMbps !== null && resolvedMbps < 10) ||
    (resolvedRtt !== null && resolvedRtt > 130 && (resolvedMbps === null || resolvedMbps < 12))
  ) {
    return {
      tier: 'good',
      label: 'Good',
      bars: 3,
      downlinkMbps: resolvedMbps,
      rttMs: resolvedRtt,
      effectiveType,
      isOnline: true,
    };
  }

  return {
    tier: resolvedMbps !== null || effectiveType ? 'excellent' : 'good',
    label: resolvedMbps !== null || effectiveType ? 'Fast' : 'Good',
    bars: resolvedMbps !== null || effectiveType ? 4 : 3,
    downlinkMbps: resolvedMbps,
    rttMs: resolvedRtt,
    effectiveType,
    isOnline: true,
  };
}

export async function measureNetworkProbe(): Promise<{ mbps: number; rttMs: number } | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const start = performance.now();
    const res = await fetch(`/api/network-probe?_t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const headersAt = performance.now();
    const buf = await res.arrayBuffer();
    const finishedAt = performance.now();

    const rttMs = Math.max(1, Math.round(headersAt - start));
    const downloadMs = Math.max(8, finishedAt - start);
    const mbps = Number(((buf.byteLength * 8) / (downloadMs * 1000)).toFixed(1));
    return {
      mbps: Math.min(250, Math.max(0.1, mbps)),
      rttMs,
    };
  } catch {
    return null;
  }
}

export function getAdaptiveHlsConfig(
  isLive: boolean,
  bufferBoostEnabled = true
): Partial<HlsConfig> {
  const tier = getNetworkTier();
  const isSlow = tier === 'slow';

  if (bufferBoostEnabled) {
    return {
      enableWorker: typeof Hls !== 'undefined' && Hls.isSupported(),
      lowLatencyMode: false,
      startFragPrefetch: true,
      capLevelToPlayerSize: true,
      startLevel: isSlow ? 0 : -1,
      abrEwmaDefaultEstimate: isSlow ? 900_000 : tier === 'medium' ? 2_400_000 : 4_800_000,
      maxBufferLength: isLive ? 24 : 60,
      maxMaxBufferLength: isLive ? 48 : 120,
      maxBufferSize: 120 * 1000 * 1000,
      backBufferLength: isLive ? 12 : 45,
      manifestLoadingTimeOut: 16000,
      manifestLoadingMaxRetry: 5,
      manifestLoadingRetryDelay: 450,
      levelLoadingTimeOut: 16000,
      levelLoadingMaxRetry: 5,
      levelLoadingRetryDelay: 450,
      fragLoadingTimeOut: 24000,
      fragLoadingMaxRetry: 8,
      fragLoadingRetryDelay: 350,
    };
  }

  return {
    enableWorker: typeof Hls !== 'undefined' && Hls.isSupported(),
    lowLatencyMode: isLive && tier !== 'slow',
    startFragPrefetch: true,
    capLevelToPlayerSize: true,
    startLevel: isSlow ? 0 : -1,
    abrEwmaDefaultEstimate: isSlow ? 450_000 : tier === 'medium' ? 1_200_000 : 2_800_000,
    maxBufferLength: isSlow ? (isLive ? 10 : 12) : isLive ? 14 : 20,
    maxMaxBufferLength: isSlow ? (isLive ? 22 : 28) : isLive ? 30 : 48,
    backBufferLength: isLive ? 8 : 30,
    manifestLoadingTimeOut: 16000,
    manifestLoadingMaxRetry: 4,
    manifestLoadingRetryDelay: 800,
    levelLoadingTimeOut: 16000,
    levelLoadingMaxRetry: 4,
    levelLoadingRetryDelay: 800,
    fragLoadingTimeOut: 22000,
    fragLoadingMaxRetry: 6,
    fragLoadingRetryDelay: 900,
  };
}

export async function prefetchStreamBoostChunk(
  url: string,
  startByte: number,
  sizeBytes = 1024 * 1024,
  signal?: AbortSignal
): Promise<{ ok: boolean; mbps?: number }> {
  if (!url || url.startsWith('blob:')) return { ok: false };
  const endByte = Math.max(startByte + 1024, startByte + sizeBytes - 1);
  try {
    const start = performance.now();
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: `bytes=${startByte}-${endByte}`,
      },
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (!res.ok && res.status !== 206) {
      return { ok: false };
    }
    const buf = await res.arrayBuffer();
    const elapsedMs = Math.max(10, performance.now() - start);
    const mbps = Number(((buf.byteLength * 8) / (elapsedMs * 1000)).toFixed(1));
    return { ok: true, mbps };
  } catch {
    return { ok: false };
  }
}
