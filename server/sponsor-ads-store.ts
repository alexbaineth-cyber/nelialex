import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type SponsorRegionTarget = 'all' | 'TZ' | 'KE' | 'global';
export type SponsorPlacement = 'break' | 'banner' | 'both';

export interface SponsorAdRecord {
  id: string;
  title: string;
  sponsorName: string;
  imageUrl: string;
  clickUrl: string;
  ctaLabel: string;
  region: SponsorRegionTarget;
  placement: SponsorPlacement;
  active: boolean;
  impressions: number;
  clicks: number;
  createdAt: number;
  updatedAt: number;
}

export interface AdBreakSettings {
  enableSmartBreaks: boolean;
  quarterMinMinutes: number; // Default 30m => 0/25/50/75%
  midpointMinMinutes: number; // Default 10m => 0/50%
  skipAfterSeconds: number; // Default 5s (clamped 3..10)
}

export interface SponsorAdsStoreData {
  ads: SponsorAdRecord[];
  backupVastUrls: string[];
  settings: AdBreakSettings;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'sponsor-ads.json');

const DEFAULT_SETTINGS: AdBreakSettings = {
  enableSmartBreaks: true,
  quarterMinMinutes: 30,
  midpointMinMinutes: 10,
  skipAfterSeconds: 5,
};

const DEFAULT_STORE: SponsorAdsStoreData = {
  ads: [],
  backupVastUrls: [],
  settings: { ...DEFAULT_SETTINGS },
};

let cache: SponsorAdsStoreData | null = null;

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizePublicUrl(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || value.length > 1000) return null;
  if (!isSafeHttpUrl(value)) return null;
  return value;
}

export function sanitizeImageOrAssetUrl(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || value.length > 1000) return null;
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('..')) {
    return value;
  }
  return isSafeHttpUrl(value) ? value : null;
}

export function loadSponsorAdsStore(): SponsorAdsStoreData {
  if (cache) return cache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<SponsorAdsStoreData>;
      cache = {
        ads: Array.isArray(raw.ads) ? raw.ads : [],
        backupVastUrls: Array.isArray(raw.backupVastUrls)
          ? raw.backupVastUrls.filter((u): u is string => typeof u === 'string' && isSafeHttpUrl(u))
          : [],
        settings: {
          enableSmartBreaks:
            typeof raw.settings?.enableSmartBreaks === 'boolean'
              ? raw.settings.enableSmartBreaks
              : DEFAULT_SETTINGS.enableSmartBreaks,
          quarterMinMinutes: clampInt(raw.settings?.quarterMinMinutes, 10, 120, 30),
          midpointMinMinutes: clampInt(raw.settings?.midpointMinMinutes, 3, 60, 10),
          skipAfterSeconds: clampInt(raw.settings?.skipAfterSeconds, 3, 10, 5),
        },
      };
      return cache;
    }
  } catch {
    // Fall back to empty defaults
  }
  cache = {
    ads: [],
    backupVastUrls: [],
    settings: { ...DEFAULT_SETTINGS },
  };
  return cache;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function saveSponsorAdsStore(store: SponsorAdsStoreData): void {
  cache = store;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Non-fatal in read-only runtimes
  }
}

export function getPublicSponsorPayload(): {
  ads: Array<Omit<SponsorAdRecord, 'impressions' | 'clicks' | 'createdAt' | 'updatedAt'>>;
  backupVastUrls: string[];
  settings: AdBreakSettings;
} {
  const store = loadSponsorAdsStore();
  return {
    ads: store.ads
      .filter((a) => a.active)
      .map(({ id, title, sponsorName, imageUrl, clickUrl, ctaLabel, region, placement, active }) => ({
        id,
        title,
        sponsorName,
        imageUrl,
        clickUrl,
        ctaLabel,
        region,
        placement,
        active,
      })),
    backupVastUrls: store.backupVastUrls.slice(0, 10),
    settings: store.settings,
  };
}

export function createSponsorAd(input: Record<string, unknown>): SponsorAdRecord | { error: string } {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '';
  const sponsorName =
    typeof input.sponsorName === 'string' ? input.sponsorName.trim().slice(0, 80) : '';
  const imageUrl = sanitizeImageOrAssetUrl(input.imageUrl);
  const clickUrl = sanitizePublicUrl(input.clickUrl);
  const ctaLabel =
    typeof input.ctaLabel === 'string' && input.ctaLabel.trim()
      ? input.ctaLabel.trim().slice(0, 40)
      : 'Learn More';

  const regionRaw = String(input.region || 'all');
  const region: SponsorRegionTarget =
    regionRaw === 'TZ' || regionRaw === 'KE' || regionRaw === 'global' ? regionRaw : 'all';

  const placementRaw = String(input.placement || 'both');
  const placement: SponsorPlacement =
    placementRaw === 'break' || placementRaw === 'banner' ? placementRaw : 'both';

  if (!title || !sponsorName) {
    return { error: 'Title and sponsor name are required.' };
  }
  if (!imageUrl) {
    return { error: 'A valid image URL (https://... or /assets/...) is required.' };
  }
  if (!clickUrl) {
    return { error: 'A valid destination click URL (https://...) is required.' };
  }

  const now = Date.now();
  const record: SponsorAdRecord = {
    id: `sp_${crypto.randomBytes(6).toString('hex')}`,
    title,
    sponsorName,
    imageUrl,
    clickUrl,
    ctaLabel,
    region,
    placement,
    active: input.active !== false,
    impressions: 0,
    clicks: 0,
    createdAt: now,
    updatedAt: now,
  };

  const store = loadSponsorAdsStore();
  store.ads.unshift(record);
  saveSponsorAdsStore(store);
  return record;
}

export function updateSponsorAd(
  id: string,
  patch: Record<string, unknown>
): SponsorAdRecord | { error: string; status?: number } {
  const store = loadSponsorAdsStore();
  const idx = store.ads.findIndex((a) => a.id === id);
  if (idx < 0) return { error: 'Sponsor ad not found.', status: 404 };

  const current = store.ads[idx];
  const nextImage =
    patch.imageUrl !== undefined ? sanitizeImageOrAssetUrl(patch.imageUrl) : current.imageUrl;
  const nextClick =
    patch.clickUrl !== undefined ? sanitizePublicUrl(patch.clickUrl) : current.clickUrl;

  if (!nextImage) return { error: 'Invalid image URL.' };
  if (!nextClick) return { error: 'Invalid click destination URL.' };

  const regionRaw = patch.region !== undefined ? String(patch.region) : current.region;
  const region: SponsorRegionTarget =
    regionRaw === 'TZ' || regionRaw === 'KE' || regionRaw === 'global' ? regionRaw : 'all';

  const placementRaw = patch.placement !== undefined ? String(patch.placement) : current.placement;
  const placement: SponsorPlacement =
    placementRaw === 'break' || placementRaw === 'banner' ? placementRaw : 'both';

  const updated: SponsorAdRecord = {
    ...current,
    title:
      typeof patch.title === 'string' && patch.title.trim()
        ? patch.title.trim().slice(0, 120)
        : current.title,
    sponsorName:
      typeof patch.sponsorName === 'string' && patch.sponsorName.trim()
        ? patch.sponsorName.trim().slice(0, 80)
        : current.sponsorName,
    imageUrl: nextImage,
    clickUrl: nextClick,
    ctaLabel:
      typeof patch.ctaLabel === 'string' && patch.ctaLabel.trim()
        ? patch.ctaLabel.trim().slice(0, 40)
        : current.ctaLabel,
    region,
    placement,
    active: typeof patch.active === 'boolean' ? patch.active : current.active,
    updatedAt: Date.now(),
  };

  store.ads[idx] = updated;
  saveSponsorAdsStore(store);
  return updated;
}

export function deleteSponsorAd(id: string): boolean {
  const store = loadSponsorAdsStore();
  const prevLen = store.ads.length;
  store.ads = store.ads.filter((a) => a.id !== id);
  if (store.ads.length === prevLen) return false;
  saveSponsorAdsStore(store);
  return true;
}

export function recordSponsorAdEvent(id: string, type: 'impression' | 'click'): boolean {
  const store = loadSponsorAdsStore();
  const ad = store.ads.find((a) => a.id === id);
  if (!ad) return false;
  if (type === 'click') ad.clicks += 1;
  else ad.impressions += 1;
  saveSponsorAdsStore(store);
  return true;
}

export function updateAdSettings(patch: {
  backupVastUrls?: unknown;
  settings?: Record<string, unknown>;
}): SponsorAdsStoreData {
  const store = loadSponsorAdsStore();
  if (Array.isArray(patch.backupVastUrls)) {
    const cleaned: string[] = [];
    for (const item of patch.backupVastUrls) {
      const valid = sanitizePublicUrl(item);
      if (valid && !cleaned.includes(valid) && cleaned.length < 10) {
        cleaned.push(valid);
      }
    }
    store.backupVastUrls = cleaned;
  }
  if (patch.settings && typeof patch.settings === 'object') {
    const s = patch.settings;
    store.settings = {
      enableSmartBreaks:
        typeof s.enableSmartBreaks === 'boolean'
          ? s.enableSmartBreaks
          : store.settings.enableSmartBreaks,
      quarterMinMinutes: clampInt(s.quarterMinMinutes, 10, 120, store.settings.quarterMinMinutes),
      midpointMinMinutes: clampInt(s.midpointMinMinutes, 3, 60, store.settings.midpointMinMinutes),
      skipAfterSeconds: clampInt(s.skipAfterSeconds, 3, 10, store.settings.skipAfterSeconds),
    };
  }
  saveSponsorAdsStore(store);
  return store;
}
