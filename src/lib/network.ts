import Hls, { HlsConfig } from 'hls.js';

export type NetworkTier = 'slow' | 'medium' | 'fast';

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  saveData?: boolean;
}

export function getNetworkTier(): NetworkTier {
  if (typeof navigator === 'undefined') return 'medium';
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  const conn = nav.connection;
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

export function getAdaptiveHlsConfig(isLive: boolean): Partial<HlsConfig> {
  const tier = getNetworkTier();
  const isSlow = tier === 'slow';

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
