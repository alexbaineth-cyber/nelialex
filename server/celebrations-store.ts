import fs from 'fs';
import path from 'path';
import {
  BUILT_IN_CELEBRATIONS,
  DEFAULT_CELEBRATIONS_CONFIG,
  sanitizeExternalAssetUrl,
  type CelebrationDefinition,
  type CelebrationThemeKey,
  type CelebrationsStoreConfig,
  type HolidayRuleType,
} from '../src/lib/celebrations';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'celebrations-config.json');

const ALLOWED_THEMES = new Set<CelebrationThemeKey>([
  'christmas',
  'new_year',
  'eid_fitr',
  'eid_adha',
  'easter',
  'valentines',
  'tz_independence',
  'tz_union',
  'ke_madaraka',
  'ke_jamhuri',
  'ug_independence',
  'diwali',
  'chinese_new_year',
  'thanksgiving',
  'africa_day',
  'national_day',
  'appreciation',
]);

const ALLOWED_RULES = new Set<HolidayRuleType>([
  'fixed',
  'date_range',
  'easter',
  'eid_fitr',
  'eid_adha',
  'us_thanksgiving',
  'ca_thanksgiving',
  'diwali',
  'chinese_new_year',
]);

const BUILT_IN_IDS = new Set(BUILT_IN_CELEBRATIONS.map((b) => b.id));

let cache: CelebrationsStoreConfig | null = null;

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function cleanHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function cleanIso(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined;
}

function cleanCountries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['GLOBAL'];
  const list = raw
    .map((c) => String(c || '').trim().toUpperCase())
    .filter((c) => c === 'GLOBAL' || /^[A-Z]{2}$/.test(c));
  return list.length > 0 ? Array.from(new Set(list)).slice(0, 60) : ['GLOBAL'];
}

function cleanHolidayDef(raw: unknown): CelebrationDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CelebrationDefinition>;
  const id = String(obj.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .slice(0, 64);
  if (!id) return null;
  const name = cleanText(obj.name, 80);
  if (!name) return null;
  const theme = obj.theme && ALLOWED_THEMES.has(obj.theme) ? obj.theme : 'national_day';
  const ruleType = obj.ruleType && ALLOWED_RULES.has(obj.ruleType) ? obj.ruleType : 'fixed';
  return {
    id,
    name,
    theme,
    enabled: obj.enabled !== false,
    priority: Math.max(1, Math.min(200, Math.round(Number(obj.priority ?? 80) || 80))),
    countries: cleanCountries(obj.countries),
    ruleType,
    month: obj.month ? Math.max(1, Math.min(12, Math.round(Number(obj.month)))) : undefined,
    day: obj.day ? Math.max(1, Math.min(31, Math.round(Number(obj.day)))) : undefined,
    startDate: cleanIso(obj.startDate),
    endDate: cleanIso(obj.endDate),
    daysBefore: Math.max(0, Math.min(14, Math.round(Number(obj.daysBefore ?? 0) || 0))),
    daysAfter: Math.max(0, Math.min(14, Math.round(Number(obj.daysAfter ?? 0) || 0))),
    greetingEn: cleanText(obj.greetingEn, 120, `Happy ${name}, {name}!`),
    greetingSw: cleanText(obj.greetingSw, 120, `Heri ya ${name}, {name}!`),
    messageEn: cleanText(obj.messageEn, 240, 'Celebrating special moments together on NeliPlay.'),
    messageSw: cleanText(obj.messageSw, 240, 'Tukisherehekea pamoja kwenye NeliPlay.'),
    taglineEn: cleanText(obj.taglineEn, 90, 'Your Home of Swahili Entertainment'),
    taglineSw: cleanText(obj.taglineSw, 90, 'Nyumbani Kwako kwa Burudani ya Kiswahili'),
    ctaEn: cleanText(obj.ctaEn, 40, 'Thank You!'),
    ctaSw: cleanText(obj.ctaSw, 40, 'Asante!'),
    accentColor: cleanHex(obj.accentColor, '#F41E83'),
    secondaryColor: cleanHex(obj.secondaryColor, '#F59E0B'),
    customLogoUrl: sanitizeExternalAssetUrl(obj.customLogoUrl),
    customBackgroundUrl: sanitizeExternalAssetUrl(obj.customBackgroundUrl),
    isBuiltIn: false,
  };
}

function cleanBuiltInOverrides(raw: unknown): Record<string, Partial<CelebrationDefinition>> {
  const out: Record<string, Partial<CelebrationDefinition>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!BUILT_IN_IDS.has(id) || !val || typeof val !== 'object') continue;
    const obj = val as Partial<CelebrationDefinition>;
    const patch: Partial<CelebrationDefinition> = {};
    if (typeof obj.enabled === 'boolean') patch.enabled = obj.enabled;
    if (obj.priority !== undefined) patch.priority = Math.max(1, Math.min(200, Math.round(Number(obj.priority) || 80)));
    if (Array.isArray(obj.countries)) patch.countries = cleanCountries(obj.countries);
    if (obj.daysBefore !== undefined) patch.daysBefore = Math.max(0, Math.min(14, Math.round(Number(obj.daysBefore) || 0)));
    if (obj.daysAfter !== undefined) patch.daysAfter = Math.max(0, Math.min(14, Math.round(Number(obj.daysAfter) || 0)));
    if (obj.month !== undefined) patch.month = Math.max(1, Math.min(12, Math.round(Number(obj.month) || 1)));
    if (obj.day !== undefined) patch.day = Math.max(1, Math.min(31, Math.round(Number(obj.day) || 1)));
    if (obj.greetingEn !== undefined) patch.greetingEn = cleanText(obj.greetingEn, 120);
    if (obj.greetingSw !== undefined) patch.greetingSw = cleanText(obj.greetingSw, 120);
    if (obj.messageEn !== undefined) patch.messageEn = cleanText(obj.messageEn, 240);
    if (obj.messageSw !== undefined) patch.messageSw = cleanText(obj.messageSw, 240);
    if (obj.accentColor !== undefined) patch.accentColor = cleanHex(obj.accentColor, '#F41E83');
    if (obj.secondaryColor !== undefined) patch.secondaryColor = cleanHex(obj.secondaryColor, '#F59E0B');
    if (obj.customLogoUrl !== undefined) patch.customLogoUrl = sanitizeExternalAssetUrl(obj.customLogoUrl);
    if (obj.customBackgroundUrl !== undefined) patch.customBackgroundUrl = sanitizeExternalAssetUrl(obj.customBackgroundUrl);
    if (Object.keys(patch).length > 0) out[id] = patch;
  }
  return out;
}

function normalizeConfig(
  input: Partial<CelebrationsStoreConfig>,
  base: CelebrationsStoreConfig
): CelebrationsStoreConfig {
  const forceRaw = input.forceOverrideId;
  const forceOverrideId =
    forceRaw === null || forceRaw === ''
      ? null
      : typeof forceRaw === 'string'
      ? forceRaw.trim().slice(0, 64)
      : base.forceOverrideId;

  const customHolidays = Array.isArray(input.customHolidays)
    ? input.customHolidays
        .map(cleanHolidayDef)
        .filter((x): x is CelebrationDefinition => Boolean(x))
        .slice(0, 100)
    : base.customHolidays;

  const disabledBuiltInIds = Array.isArray(input.disabledBuiltInIds)
    ? Array.from(
        new Set(
          input.disabledBuiltInIds
            .map((id) => String(id || '').trim())
            .filter((id) => BUILT_IN_IDS.has(id))
        )
      )
    : base.disabledBuiltInIds;

  const appreciationRaw = input.appreciation;
  const appreciation = appreciationRaw && typeof appreciationRaw === 'object'
    ? {
        enabled: Boolean(appreciationRaw.enabled),
        id: cleanText(appreciationRaw.id, 64, base.appreciation.id) || base.appreciation.id,
        titleEn: cleanText(appreciationRaw.titleEn, 120, base.appreciation.titleEn),
        titleSw: cleanText(appreciationRaw.titleSw, 120, base.appreciation.titleSw),
        messageEn: cleanText(appreciationRaw.messageEn, 260, base.appreciation.messageEn),
        messageSw: cleanText(appreciationRaw.messageSw, 260, base.appreciation.messageSw),
        ctaEn: cleanText(appreciationRaw.ctaEn, 40, base.appreciation.ctaEn),
        ctaSw: cleanText(appreciationRaw.ctaSw, 40, base.appreciation.ctaSw),
      }
    : base.appreciation;

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : base.enabled,
    forceOverrideId,
    islamicDayOffset:
      input.islamicDayOffset !== undefined
        ? Math.max(-2, Math.min(2, Math.round(Number(input.islamicDayOffset) || 0)))
        : base.islamicDayOffset,
    customHolidays,
    disabledBuiltInIds,
    builtInOverrides:
      input.builtInOverrides !== undefined
        ? cleanBuiltInOverrides(input.builtInOverrides)
        : base.builtInOverrides,
    appreciation,
    updatedAt:
      typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt)
        ? input.updatedAt
        : Date.now(),
  };
}

export function loadCelebrationsConfig(): CelebrationsStoreConfig {
  if (cache) return cache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<CelebrationsStoreConfig>;
      cache = normalizeConfig(raw, DEFAULT_CELEBRATIONS_CONFIG);
      return cache;
    }
  } catch {
    // Fall back cleanly to defaults
  }
  cache = { ...DEFAULT_CELEBRATIONS_CONFIG };
  return cache;
}

export function saveCelebrationsConfig(
  patch: Partial<CelebrationsStoreConfig>
): CelebrationsStoreConfig {
  const current = loadCelebrationsConfig();
  const next = normalizeConfig({ ...patch, updatedAt: Date.now() }, current);
  cache = next;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Retain updated configuration in memory if filesystem is read-only
  }
  return next;
}
