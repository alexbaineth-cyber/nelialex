import { AudioTrackOption, Episode, MediaItem } from '../types/media';

const OFFLINE_CACHE_NAME = 'neliplay-offline-media-v1';
const OFFLINE_POSTERS_CACHE = 'neliplay-offline-posters-v1';
const OFFLINE_RECORDS_KEY = 'neliplay_offline_records_v1';

export interface OfflineMediaRecord {
  recordKey: string;
  item: MediaItem;
  episodeId?: string;
  episodeNumber?: number;
  episodeTitle?: string;
  cachedAt: number;
  sizeBytes: number;
  hasPlayableVideo: boolean;
  mimeType?: string;
}

export type DownloadTaskStatus =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadTask {
  key: string;
  mediaId: string;
  episodeId?: string;
  title: string;
  episodeLabel?: string;
  streamUrl: string;
  item: MediaItem;
  episode?: Episode;
  status: DownloadTaskStatus;
  progressPct: number;
  downloadedBytes: number;
  errorMessage?: string;
  createdAt: number;
}

type QueueListener = (tasks: DownloadTask[], records: OfflineMediaRecord[]) => void;

const queueTasks = new Map<string, DownloadTask>();
const activeControllers = new Map<string, AbortController>();
const listeners = new Set<QueueListener>();
let activeWorkerCount = 0;
const MAX_CONCURRENT_DOWNLOADS = 2;

export function makeOfflineRecordKey(mediaId: string, episodeId?: string): string {
  return episodeId ? `${mediaId}::${episodeId}` : mediaId;
}

function getCacheKeyForMedia(mediaId: string, episodeId?: string): string {
  return episodeId
    ? `/offline-media/${encodeURIComponent(mediaId)}/${encodeURIComponent(episodeId)}`
    : `/offline-media/${encodeURIComponent(mediaId)}`;
}

export function loadOfflineRecords(): OfflineMediaRecord[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_RECORDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((rec: OfflineMediaRecord) => ({
      ...rec,
      recordKey: rec.recordKey || makeOfflineRecordKey(rec.item?.id || '', rec.episodeId),
    }));
  } catch {
    return [];
  }
}

function saveOfflineRecords(records: OfflineMediaRecord[]): void {
  try {
    window.localStorage.setItem(OFFLINE_RECORDS_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

function notifyListeners(): void {
  const snapshotTasks = Array.from(queueTasks.values()).sort((a, b) => a.createdAt - b.createdAt);
  const snapshotRecords = loadOfflineRecords();
  listeners.forEach((cb) => {
    try {
      cb(snapshotTasks, snapshotRecords);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function subscribeDownloadQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  listener(
    Array.from(queueTasks.values()).sort((a, b) => a.createdAt - b.createdAt),
    loadOfflineRecords()
  );
  return () => {
    listeners.delete(listener);
  };
}

export function getDownloadQueueSnapshot(): DownloadTask[] {
  return Array.from(queueTasks.values()).sort((a, b) => a.createdAt - b.createdAt);
}

async function reportTelemetry(
  type: 'download_success' | 'download_error',
  mediaId: string,
  detail?: string
): Promise<void> {
  try {
    await fetch('/api/telemetry/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, mediaId, detail }),
    });
  } catch {
    // Non-blocking telemetry
  }
}

async function cachePosterBestEffort(url?: string): Promise<void> {
  if (!url || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(OFFLINE_POSTERS_CACHE);
    await cache.add(url);
  } catch {
    // Best-effort poster caching
  }
}

export async function getOfflinePlayableBlobUrl(
  mediaId: string,
  episodeId?: string
): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const match = await cache.match(getCacheKeyForMedia(mediaId, episodeId));
    if (!match) return null;
    const blob = await match.blob();
    if (!blob || blob.size === 0) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function resolveFetchCandidates(rawUrl: string): string[] {
  const proxied = `/api/stream-proxy?url=${encodeURIComponent(rawUrl)}`;
  if (rawUrl.startsWith('http://')) return [proxied];
  return [proxied, rawUrl];
}

function unwrapProxyUrl(maybeProxied: string): string {
  try {
    if (maybeProxied.startsWith('/api/stream-proxy?url=')) {
      const inner = new URLSearchParams(maybeProxied.split('?')[1] || '').get('url');
      if (inner) return inner;
    }
  } catch {
    // Ignore
  }
  return maybeProxied;
}

async function fetchTextWithFallback(
  rawUrl: string,
  signal: AbortSignal
): Promise<{ text: string; baseUrl: string }> {
  const candidates = resolveFetchCandidates(rawUrl);
  let lastError = 'Network request failed';
  for (const candidate of candidates) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const res = await fetch(candidate, { signal });
      if (!res.ok) {
        lastError = `Upstream HTTP ${res.status}`;
        continue;
      }
      const text = await res.text();
      return {
        text,
        baseUrl: candidate.startsWith('/api/stream-proxy') ? unwrapProxyUrl(candidate) : res.url || rawUrl,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      lastError = err instanceof Error ? err.message : 'CORS or network failure';
    }
  }
  throw new Error(lastError);
}

function parsePlaylistLines(playlistText: string, baseUrl: string) {
  const lines = playlistText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let hasDrmKey = false;
  const variantUrls: { bandwidth: number; url: string }[] = [];
  const segmentUrls: string[] = [];
  let initSegmentUrl: string | null = null;
  let pendingBandwidth = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith('#EXT-X-KEY')) {
      const methodMatch = line.match(/METHOD=([^,\s]+)/i);
      const method = (methodMatch?.[1] || '').toUpperCase();
      if (method && method !== 'NONE') {
        hasDrmKey = true;
      }
      continue;
    }
    if (line.startsWith('#EXT-X-MAP')) {
      const uriMatch = line.match(/URI="([^"]+)"/i);
      if (uriMatch?.[1]) {
        const resolved = uriMatch[1].startsWith('/api/stream-proxy')
          ? unwrapProxyUrl(uriMatch[1])
          : new URL(uriMatch[1], baseUrl).href;
        initSegmentUrl = resolved;
      }
      continue;
    }
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
      pendingBandwidth = bwMatch ? Number(bwMatch[1]) : 0;
      continue;
    }
    if (line.startsWith('#')) continue;

    const resolvedUrl = line.startsWith('/api/stream-proxy')
      ? unwrapProxyUrl(line)
      : new URL(line, baseUrl).href;

    if (pendingBandwidth > 0 || line.toLowerCase().includes('.m3u8')) {
      variantUrls.push({ bandwidth: pendingBandwidth || 1, url: resolvedUrl });
      pendingBandwidth = 0;
    } else {
      segmentUrls.push(resolvedUrl);
    }
  }

  return { hasDrmKey, variantUrls, segmentUrls, initSegmentUrl };
}

async function downloadHlsToBlob(
  playlistUrl: string,
  signal: AbortSignal,
  onProgress: (pct: number, bytes: number) => void
): Promise<{ blob: Blob; mimeType: string }> {
  onProgress(2, 0);
  const first = await fetchTextWithFallback(playlistUrl, signal);
  let parsed = parsePlaylistLines(first.text, first.baseUrl);

  if (parsed.hasDrmKey) {
    throw new Error('Encrypted DRM HLS streams cannot be decrypted for offline download');
  }

  if (parsed.segmentUrls.length === 0 && parsed.variantUrls.length > 0) {
    parsed.variantUrls.sort((a, b) => b.bandwidth - a.bandwidth);
    const chosen = parsed.variantUrls[0];
    const mediaPl = await fetchTextWithFallback(chosen.url, signal);
    parsed = parsePlaylistLines(mediaPl.text, mediaPl.baseUrl);
    if (parsed.hasDrmKey) {
      throw new Error('Encrypted DRM HLS streams cannot be decrypted for offline download');
    }
  }

  const allSegments = [
    ...(parsed.initSegmentUrl ? [parsed.initSegmentUrl] : []),
    ...parsed.segmentUrls,
  ];
  if (allSegments.length === 0) {
    throw new Error('No downloadable HLS media segments found in stream');
  }

  const MAX_OFFLINE_BYTES = 700 * 1024 * 1024;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let mimeType = parsed.initSegmentUrl ? 'video/mp4' : 'video/mp2t';

  for (let i = 0; i < allSegments.length; i += 1) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const segUrl = allSegments[i];
    let fetchedBuf: ArrayBuffer | null = null;
    let lastErr = '';

    for (const candidate of resolveFetchCandidates(segUrl)) {
      try {
        const res = await fetch(candidate, { signal });
        if (!res.ok) {
          lastErr = `Segment HTTP ${res.status}`;
          continue;
        }
        const ct = res.headers.get('content-type');
        if (i === 0 && ct && ct.includes('video/')) {
          mimeType = ct.split(';')[0];
        }
        fetchedBuf = await res.arrayBuffer();
        break;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        lastErr = err instanceof Error ? err.message : 'Segment blocked';
      }
    }

    if (!fetchedBuf || fetchedBuf.byteLength === 0) {
      throw new Error(`Segment ${i + 1}/${allSegments.length} failed (${lastErr || 'blocked'})`);
    }

    totalBytes += fetchedBuf.byteLength;
    if (totalBytes > MAX_OFFLINE_BYTES) {
      throw new Error('File exceeds 700 MB browser offline cache limit');
    }
    chunks.push(new Uint8Array(fetchedBuf));
    const pct = Math.min(97, Math.max(4, Math.round(((i + 1) / allSegments.length) * 96)));
    onProgress(pct, totalBytes);
  }

  const blob = new Blob(chunks as BlobPart[], { type: mimeType });
  return { blob, mimeType };
}

async function downloadDirectVideoToBlob(
  rawUrl: string,
  signal: AbortSignal,
  onProgress: (pct: number, bytes: number) => void
): Promise<{ blob: Blob; mimeType: string }> {
  const candidates = resolveFetchCandidates(rawUrl);
  let lastError = 'Stream download failed';

  for (const candidate of candidates) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      onProgress(4, 0);
      const res = await fetch(candidate, { signal });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }

      const mimeType = (res.headers.get('content-type') || 'video/mp4').split(';')[0];
      if (!res.body) {
        const buf = await res.arrayBuffer();
        if (buf.byteLength === 0) continue;
        return { blob: new Blob([buf], { type: mimeType }), mimeType };
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        if (signal.aborted) {
          await reader.cancel().catch(() => {});
          throw new DOMException('Aborted', 'AbortError');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (received > 700 * 1024 * 1024) {
            await reader.cancel().catch(() => {});
            throw new Error('Video exceeds 700 MB offline storage cap');
          }
          const pct =
            contentLength > 0
              ? Math.min(97, Math.max(6, Math.round((received / contentLength) * 96)))
              : Math.min(92, 12 + Math.round(received / (2 * 1024 * 1024)));
          onProgress(pct, received);
        }
      }

      if (received > 0) {
        return { blob: new Blob(chunks as BlobPart[], { type: mimeType }), mimeType };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      lastError = err instanceof Error ? err.message : 'Network error';
    }
  }

  throw new Error(lastError);
}

async function executeDownloadTask(task: DownloadTask): Promise<void> {
  if (typeof caches === 'undefined') {
    task.status = 'failed';
    task.errorMessage = 'Offline CacheStorage is not available in this browser context';
    notifyListeners();
    return;
  }

  const streamUrl = (task.streamUrl || '').trim();
  if (!streamUrl) {
    task.status = 'failed';
    task.errorMessage = 'No downloadable video URL available';
    await reportTelemetry('download_error', task.mediaId, 'No stream URL');
    notifyListeners();
    return;
  }

  if (/youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|mediadelivery\.net|archive\.org\/details/i.test(streamUrl)) {
    task.status = 'failed';
    task.errorMessage = 'Embedded third-party player streams do not expose raw files for offline download';
    await reportTelemetry('download_error', task.mediaId, 'Unsupported embedded iframe host');
    notifyListeners();
    return;
  }

  const controller = new AbortController();
  activeControllers.set(task.key, controller);
  task.status = 'downloading';
  task.errorMessage = undefined;
  notifyListeners();

  try {
    await Promise.all([
      cachePosterBestEffort(task.item.image),
      cachePosterBestEffort(task.item.backdropImage),
    ]);

    const isHls = streamUrl.toLowerCase().includes('.m3u8');
    const result = isHls
      ? await downloadHlsToBlob(streamUrl, controller.signal, (pct, bytes) => {
          task.progressPct = pct;
          task.downloadedBytes = bytes;
          notifyListeners();
        })
      : await downloadDirectVideoToBlob(streamUrl, controller.signal, (pct, bytes) => {
          task.progressPct = pct;
          task.downloadedBytes = bytes;
          notifyListeners();
        });

    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const cacheResp = new Response(result.blob, {
      status: 200,
      headers: {
        'Content-Type': result.mimeType,
        'Content-Length': String(result.blob.size),
      },
    });
    await cache.put(getCacheKeyForMedia(task.mediaId, task.episodeId), cacheResp);

    const record: OfflineMediaRecord = {
      recordKey: makeOfflineRecordKey(task.mediaId, task.episodeId),
      item: task.item,
      episodeId: task.episodeId,
      episodeNumber: task.episode?.number,
      episodeTitle: task.episode?.titleEn,
      cachedAt: Date.now(),
      sizeBytes: result.blob.size,
      hasPlayableVideo: true,
      mimeType: result.mimeType,
    };

    const existing = loadOfflineRecords().filter((r) => r.recordKey !== record.recordKey);
    saveOfflineRecords([record, ...existing]);

    task.progressPct = 100;
    task.downloadedBytes = result.blob.size;
    task.status = 'completed';
    await reportTelemetry('download_success', task.mediaId, task.episodeLabel);
    notifyListeners();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      const currentStatus = task.status as DownloadTaskStatus;
      if (currentStatus !== 'paused' && currentStatus !== 'cancelled') {
        task.status = 'paused';
      }
      notifyListeners();
      return;
    }
    task.status = 'failed';
    task.errorMessage = err instanceof Error ? err.message : 'Download failed';
    await reportTelemetry('download_error', task.mediaId, task.errorMessage);
    notifyListeners();
  } finally {
    activeControllers.delete(task.key);
  }
}

function pumpDownloadQueue(): void {
  while (activeWorkerCount < MAX_CONCURRENT_DOWNLOADS) {
    const next = Array.from(queueTasks.values())
      .sort((a, b) => a.createdAt - b.createdAt)
      .find((t) => t.status === 'queued');
    if (!next) break;

    activeWorkerCount += 1;
    executeDownloadTask(next).finally(() => {
      activeWorkerCount = Math.max(0, activeWorkerCount - 1);
      pumpDownloadQueue();
    });
  }
}

export function enqueueBatchEpisodeDownloads(
  item: MediaItem,
  episodes: Episode[],
  preferredStreamUrl?: string
): { queuedCount: number; skippedDuplicates: number } {
  const existingRecords = loadOfflineRecords();
  let queuedCount = 0;
  let skippedDuplicates = 0;

  episodes.forEach((ep, idx) => {
    const key = makeOfflineRecordKey(item.id, ep.id);
    const alreadySaved = existingRecords.some((r) => r.recordKey === key && r.hasPlayableVideo);
    const existingTask = queueTasks.get(key);
    if (
      alreadySaved ||
      (existingTask &&
        (existingTask.status === 'queued' ||
          existingTask.status === 'downloading' ||
          existingTask.status === 'completed'))
    ) {
      skippedDuplicates += 1;
      return;
    }

    const streamUrl = (ep.streamUrl || preferredStreamUrl || item.streamUrl || '').trim();
    queueTasks.set(key, {
      key,
      mediaId: item.id,
      episodeId: ep.id,
      title: item.title,
      episodeLabel: `S${ep.season}·E${ep.number} ${ep.titleEn}`,
      streamUrl,
      item,
      episode: ep,
      status: 'queued',
      progressPct: 0,
      downloadedBytes: 0,
      createdAt: Date.now() + idx,
    });
    queuedCount += 1;
  });

  notifyListeners();
  pumpDownloadQueue();
  return { queuedCount, skippedDuplicates };
}

export function pauseDownloadTask(key: string): void {
  const task = queueTasks.get(key);
  if (!task) return;
  if (task.status === 'queued' || task.status === 'downloading') {
    task.status = 'paused';
    activeControllers.get(key)?.abort();
    notifyListeners();
  }
}

export function resumeDownloadTask(key: string): void {
  const task = queueTasks.get(key);
  if (!task) return;
  if (task.status === 'paused' || task.status === 'failed') {
    task.status = 'queued';
    task.errorMessage = undefined;
    notifyListeners();
    pumpDownloadQueue();
  }
}

export function retryDownloadTask(key: string): void {
  resumeDownloadTask(key);
}

export function cancelDownloadTask(key: string): void {
  const task = queueTasks.get(key);
  if (!task) return;
  task.status = 'cancelled';
  activeControllers.get(key)?.abort();
  queueTasks.delete(key);
  notifyListeners();
}

export function clearFinishedDownloadTasks(): void {
  for (const [k, task] of queueTasks.entries()) {
    if (task.status === 'completed' || task.status === 'cancelled') {
      queueTasks.delete(k);
    }
  }
  notifyListeners();
}

export async function downloadMediaForOffline(
  item: MediaItem,
  options: AudioTrackOption[],
  onProgress?: (percent: number) => void,
  episode?: Episode
): Promise<{
  record: OfflineMediaRecord;
  fileDownloadTriggered: boolean;
}> {
  const preferredUrl = (episode?.streamUrl || options[0]?.streamUrl || item.streamUrl || '').trim();
  const key = makeOfflineRecordKey(item.id, episode?.id);

  const task: DownloadTask = {
    key,
    mediaId: item.id,
    episodeId: episode?.id,
    title: item.title,
    episodeLabel: episode ? `S${episode.season}·E${episode.number}` : undefined,
    streamUrl: preferredUrl,
    item,
    episode,
    status: 'queued',
    progressPct: 0,
    downloadedBytes: 0,
    createdAt: Date.now(),
  };

  queueTasks.set(key, task);

  const unsub = onProgress
    ? subscribeDownloadQueue((tasks) => {
        const found = tasks.find((t) => t.key === key);
        if (found) onProgress(found.progressPct);
      })
    : () => {};

  try {
    await executeDownloadTask(task);
  } finally {
    unsub();
  }

  if (task.status === 'failed') {
    throw new Error(task.errorMessage || 'Download failed');
  }

  const record = loadOfflineRecords().find((r) => r.recordKey === key) || {
    recordKey: key,
    item,
    episodeId: episode?.id,
    episodeNumber: episode?.number,
    episodeTitle: episode?.titleEn,
    cachedAt: Date.now(),
    sizeBytes: task.downloadedBytes,
    hasPlayableVideo: task.status === 'completed' && task.downloadedBytes > 0,
    mimeType: 'video/mp4',
  };

  return {
    record,
    fileDownloadTriggered: false,
  };
}

export async function removeOfflineMedia(mediaId: string, episodeId?: string): Promise<void> {
  const targetKey = makeOfflineRecordKey(mediaId, episodeId);
  const existing = loadOfflineRecords().filter((r) => {
    if (episodeId) return r.recordKey !== targetKey;
    return r.item.id !== mediaId;
  });
  saveOfflineRecords(existing);

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      if (episodeId) {
        await cache.delete(getCacheKeyForMedia(mediaId, episodeId));
      } else {
        const keys = await cache.keys();
        const prefix = `/offline-media/${encodeURIComponent(mediaId)}`;
        await Promise.all(
          keys
            .filter((req) => new URL(req.url).pathname.startsWith(prefix))
            .map((req) => cache.delete(req))
        );
      }
    } catch {
      // Ignore cache delete failure
    }
  }
  notifyListeners();
}

export async function triggerDeviceFileSave(
  item: MediaItem,
  streamUrl?: string,
  episodeId?: string
): Promise<boolean> {
  const cachedBlobUrl = await getOfflinePlayableBlobUrl(item.id, episodeId);
  const ext = cachedBlobUrl ? 'mp4' : 'mp4';
  const epSuffix = episodeId ? `_${episodeId}` : '';
  const safeName = `${item.title.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || item.id}${epSuffix}.${ext}`;

  if (cachedBlobUrl) {
    const a = document.createElement('a');
    a.href = cachedBlobUrl;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(cachedBlobUrl), 15000);
    return true;
  }

  if (streamUrl && !streamUrl.toLowerCase().includes('.m3u8')) {
    const a = document.createElement('a');
    a.href = `/api/stream-proxy?url=${encodeURIComponent(streamUrl)}`;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  }

  return false;
}
