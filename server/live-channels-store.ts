import fs from 'fs';
import net from 'net';
import path from 'path';

export type ManagedStreamType = 'auto' | 'hls' | 'dash' | 'mp4';
export type ManagedChannelCategory =
  | 'sports'
  | 'news'
  | 'cinema'
  | 'kids'
  | 'music'
  | 'general';

export interface ManagedLiveChannel {
  id: string;
  code: string;
  name: string;
  category: ManagedChannelCategory;
  country: string;
  description: string;
  currentShow: string;
  nextShow: string;
  logoUrl: string;
  streamUrl: string;
  streamType: ManagedStreamType;
  isActive: boolean;
  sortOrder: number;
  isDemo?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ManagedChannelsStoreFile {
  version: number;
  updatedAt: number;
  channels: ManagedLiveChannel[];
}

export interface ManagedChannelInput {
  code?: unknown;
  name?: unknown;
  category?: unknown;
  country?: unknown;
  description?: unknown;
  currentShow?: unknown;
  nextShow?: unknown;
  logoUrl?: unknown;
  streamUrl?: unknown;
  streamType?: unknown;
  isActive?: unknown;
  sortOrder?: unknown;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'live-channels.json');
const MAX_CHANNELS = 200;

const ALLOWED_CATEGORIES = new Set<ManagedChannelCategory>([
  'sports',
  'news',
  'cinema',
  'kids',
  'music',
  'general',
]);

const ALLOWED_STREAM_TYPES = new Set<ManagedStreamType>([
  'auto',
  'hls',
  'dash',
  'mp4',
]);

const DEFAULT_DEMO_CHANNELS: ManagedLiveChannel[] = [
  {
    id: 'demo-hls-live',
    code: 'DEMO-HLS',
    name: 'Demo HLS Stream',
    category: 'general',
    country: 'GLOBAL',
    description:
      'Sample open-source HLS (.m3u8) test stream for verifying live playback. Replace or remove it once you add your own authorized channels.',
    currentShow: 'Big Buck Bunny (HLS Adaptive Test)',
    nextShow: 'Replace with your own live schedule',
    logoUrl: '',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    streamType: 'hls',
    isActive: true,
    sortOrder: 1,
    isDemo: true,
    createdAt: 1735128000000,
    updatedAt: 1735128000000,
  },
  {
    id: 'demo-dash-live',
    code: 'DEMO-DASH',
    name: 'Demo DASH Stream',
    category: 'general',
    country: 'GLOBAL',
    description:
      'Sample open-source MPEG-DASH (.mpd) test stream with no DRM keys for verifying adaptive DASH playback before adding your own authorized streams.',
    currentShow: 'Envivio Sample (MPEG-DASH Test)',
    nextShow: 'Replace with your own live schedule',
    logoUrl: '',
    streamUrl: 'https://dash.akamaized.net/envivio/EnvivioDash3/manifest.mpd',
    streamType: 'dash',
    isActive: true,
    sortOrder: 2,
    isDemo: true,
    createdAt: 1735128000000,
    updatedAt: 1735128000000,
  },
];

let storeCache: ManagedChannelsStoreFile | null = null;

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function isDisallowedIp(addr: string): boolean {
  const lower = addr.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(lower)) {
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80') || lower.startsWith('ff')) return true;
    if (lower.startsWith('::ffff:')) {
      return isDisallowedIp(lower.slice(7));
    }
    return false;
  }
  return false;
}

export function detectManagedStreamType(rawUrl: string): Exclude<ManagedStreamType, 'auto'> {
  try {
    const parsed = new URL(rawUrl);
    const p = parsed.pathname.toLowerCase();
    if (p.includes('.mpd')) return 'dash';
    if (p.includes('.m3u8')) return 'hls';
    if (p.includes('.mp4') || p.includes('.webm') || p.includes('.m4v')) return 'mp4';
  } catch {
    // Fallback below
  }
  const lower = rawUrl.toLowerCase();
  if (lower.includes('.mpd')) return 'dash';
  if (lower.includes('.mp4') || lower.includes('.webm')) return 'mp4';
  return 'hls';
}

export function sanitizeChannelStreamUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return null;
  }
  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost) && isDisallowedIp(bareHost)) {
    return null;
  }
  return parsed.href;
}

export function sanitizeChannelLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return sanitizeChannelStreamUrl(trimmed) || '';
}

function normalizeCategory(raw: unknown): ManagedChannelCategory {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return ALLOWED_CATEGORIES.has(val as ManagedChannelCategory)
    ? (val as ManagedChannelCategory)
    : 'general';
}

function normalizeStreamType(raw: unknown, streamUrl: string): ManagedStreamType {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : 'auto';
  if (val === 'auto' || !ALLOWED_STREAM_TYPES.has(val as ManagedStreamType)) {
    return detectManagedStreamType(streamUrl);
  }
  return val as ManagedStreamType;
}

function normalizeCountry(raw: unknown): string {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (val === 'GLOBAL' || /^[A-Z]{2}$/.test(val)) return val;
  return 'GLOBAL';
}

function normalizeCode(raw: unknown, fallbackName: string): string {
  const cleaned = cleanText(raw, 24)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (cleaned) return cleaned;
  const fromName = fallbackName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16);
  return fromName || `CH-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

function sanitizeStoredChannel(raw: unknown): ManagedLiveChannel | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = cleanText(obj.name, 80);
  const streamUrl = sanitizeChannelStreamUrl(obj.streamUrl);
  const id = slugifyId(typeof obj.id === 'string' ? obj.id : name);
  if (!id || !name || !streamUrl) return null;
  const now = Date.now();
  return {
    id,
    code: normalizeCode(obj.code, name),
    name,
    category: normalizeCategory(obj.category),
    country: normalizeCountry(obj.country),
    description: cleanText(obj.description, 400),
    currentShow: cleanText(obj.currentShow, 120),
    nextShow: cleanText(obj.nextShow, 120),
    logoUrl: sanitizeChannelLogoUrl(obj.logoUrl),
    streamUrl,
    streamType: normalizeStreamType(obj.streamType, streamUrl),
    isActive: obj.isActive !== false,
    sortOrder: Math.max(0, Math.min(9999, Math.round(Number(obj.sortOrder ?? 100) || 100))),
    isDemo: obj.isDemo === true,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : now,
  };
}

function persistStore(next: ManagedChannelsStoreFile): void {
  storeCache = next;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Keep updated channels in memory if filesystem is read-only
  }
}

function loadStore(): ManagedChannelsStoreFile {
  if (storeCache) return storeCache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<ManagedChannelsStoreFile>;
      const channels = Array.isArray(parsed.channels)
        ? parsed.channels
            .map(sanitizeStoredChannel)
            .filter((x): x is ManagedLiveChannel => Boolean(x))
            .slice(0, MAX_CHANNELS)
        : [];
      storeCache = {
        version: 1,
        updatedAt:
          typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
            ? parsed.updatedAt
            : Date.now(),
        channels,
      };
      return storeCache;
    }
  } catch {
    // Fall back to default demo seed
  }
  storeCache = {
    version: 1,
    updatedAt: Date.now(),
    channels: DEFAULT_DEMO_CHANNELS.map((c) => ({ ...c })),
  };
  return storeCache;
}

function sortChannels(list: ManagedLiveChannel[]): ManagedLiveChannel[] {
  return [...list].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });
}

export function loadManagedChannelsStore(): ManagedChannelsStoreFile {
  const store = loadStore();
  return {
    version: store.version,
    updatedAt: store.updatedAt,
    channels: sortChannels(store.channels),
  };
}

export function loadManagedChannels(): ManagedLiveChannel[] {
  return sortChannels(loadStore().channels);
}

export function getPublicManagedChannels(options?: {
  category?: string;
  q?: string;
}): ManagedLiveChannel[] {
  const cat = (options?.category || '').trim().toLowerCase();
  const q = (options?.q || '').trim().toLowerCase();
  return sortChannels(
    loadStore().channels.filter((ch) => {
      if (!ch.isActive) return false;
      if (cat && cat !== 'all' && ch.category !== cat) return false;
      if (q) {
        const hay = `${ch.name} ${ch.code} ${ch.category} ${ch.description} ${ch.currentShow}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
  );
}

export function getManagedChannelByIdOrCode(token: string): ManagedLiveChannel | null {
  const normalized = token.trim().toLowerCase();
  if (!normalized) return null;
  const found = loadStore().channels.find(
    (ch) =>
      ch.isActive &&
      (ch.id.toLowerCase() === normalized || ch.code.toLowerCase() === normalized)
  );
  return found || null;
}

export function createManagedChannel(
  input: ManagedChannelInput
): { ok: true; channel: ManagedLiveChannel } | { ok: false; error: string } {
  const store = loadStore();
  if (store.channels.length >= MAX_CHANNELS) {
    return { ok: false, error: `Maximum limit of ${MAX_CHANNELS} channels reached.` };
  }

  const name = cleanText(input.name, 80);
  if (!name) {
    return { ok: false, error: 'Channel name is required.' };
  }

  const streamUrl = sanitizeChannelStreamUrl(input.streamUrl);
  if (!streamUrl) {
    return {
      ok: false,
      error: 'Stream URL must be a valid public http:// or https:// URL without embedded credentials.',
    };
  }

  const code = normalizeCode(input.code, name);
  const baseId = slugifyId(code || name) || `ch-${Date.now().toString(36)}`;
  let id = baseId;
  let counter = 2;
  const existingIds = new Set(store.channels.map((c) => c.id));
  while (existingIds.has(id)) {
    id = `${baseId}-${counter}`;
    counter += 1;
  }

  const now = Date.now();
  const nextSortOrder =
    input.sortOrder !== undefined && Number.isFinite(Number(input.sortOrder))
      ? Math.max(0, Math.min(9999, Math.round(Number(input.sortOrder))))
      : store.channels.length + 1;

  const channel: ManagedLiveChannel = {
    id,
    code,
    name,
    category: normalizeCategory(input.category),
    country: normalizeCountry(input.country),
    description: cleanText(input.description, 400),
    currentShow: cleanText(input.currentShow, 120),
    nextShow: cleanText(input.nextShow, 120),
    logoUrl: sanitizeChannelLogoUrl(input.logoUrl),
    streamUrl,
    streamType: normalizeStreamType(input.streamType, streamUrl),
    isActive: input.isActive !== false,
    sortOrder: nextSortOrder,
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  };

  persistStore({
    version: store.version,
    updatedAt: now,
    channels: sortChannels([...store.channels, channel]),
  });

  return { ok: true, channel };
}

export function updateManagedChannel(
  id: string,
  patch: ManagedChannelInput
): { ok: true; channel: ManagedLiveChannel } | { ok: false; error: string; notFound?: boolean } {
  const store = loadStore();
  const idx = store.channels.findIndex((c) => c.id === id);
  if (idx === -1) {
    return { ok: false, error: 'Channel not found.', notFound: true };
  }

  const current = store.channels[idx];
  const nextName = patch.name !== undefined ? cleanText(patch.name, 80) : current.name;
  if (!nextName) {
    return { ok: false, error: 'Channel name cannot be empty.' };
  }

  let nextStreamUrl = current.streamUrl;
  if (patch.streamUrl !== undefined) {
    const validated = sanitizeChannelStreamUrl(patch.streamUrl);
    if (!validated) {
      return {
        ok: false,
        error: 'Stream URL must be a valid public http:// or https:// URL without embedded credentials.',
      };
    }
    nextStreamUrl = validated;
  }

  const now = Date.now();
  const updated: ManagedLiveChannel = {
    ...current,
    code: patch.code !== undefined ? normalizeCode(patch.code, nextName) : current.code,
    name: nextName,
    category: patch.category !== undefined ? normalizeCategory(patch.category) : current.category,
    country: patch.country !== undefined ? normalizeCountry(patch.country) : current.country,
    description:
      patch.description !== undefined ? cleanText(patch.description, 400) : current.description,
    currentShow:
      patch.currentShow !== undefined ? cleanText(patch.currentShow, 120) : current.currentShow,
    nextShow: patch.nextShow !== undefined ? cleanText(patch.nextShow, 120) : current.nextShow,
    logoUrl:
      patch.logoUrl !== undefined ? sanitizeChannelLogoUrl(patch.logoUrl) : current.logoUrl,
    streamUrl: nextStreamUrl,
    streamType:
      patch.streamType !== undefined
        ? normalizeStreamType(patch.streamType, nextStreamUrl)
        : normalizeStreamType(current.streamType, nextStreamUrl),
    isActive: typeof patch.isActive === 'boolean' ? patch.isActive : current.isActive,
    sortOrder:
      patch.sortOrder !== undefined && Number.isFinite(Number(patch.sortOrder))
        ? Math.max(0, Math.min(9999, Math.round(Number(patch.sortOrder))))
        : current.sortOrder,
    isDemo: false,
    updatedAt: now,
  };

  const nextList = [...store.channels];
  nextList[idx] = updated;

  persistStore({
    version: store.version,
    updatedAt: now,
    channels: sortChannels(nextList),
  });

  return { ok: true, channel: updated };
}

export function deleteManagedChannel(id: string): boolean {
  const store = loadStore();
  const nextList = store.channels.filter((c) => c.id !== id);
  if (nextList.length === store.channels.length) {
    return false;
  }
  persistStore({
    version: store.version,
    updatedAt: Date.now(),
    channels: nextList,
  });
  return true;
}

export function buildChannelsM3uPlaylist(channels: ManagedLiveChannel[]): string {
  const sanitizeM3uAttr = (val: string) => val.replace(/["\r\n,]+/g, ' ').trim();
  const lines = ['#EXTM3U'];
  for (const ch of channels) {
    const logoAttr = ch.logoUrl ? ` tvg-logo="${sanitizeM3uAttr(ch.logoUrl)}"` : '';
    const groupAttr = ` group-title="${sanitizeM3uAttr(ch.category.toUpperCase())}"`;
    const idAttr = ` tvg-id="${sanitizeM3uAttr(ch.code)}"`;
    lines.push(`#EXTINF:-1${idAttr}${logoAttr}${groupAttr},${sanitizeM3uAttr(ch.name)}`);
    lines.push(ch.streamUrl);
  }
  return `${lines.join('\n')}\n`;
}
