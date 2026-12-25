import fs from 'fs';
import path from 'path';

export interface EmbedRemoteConfig {
  autoplay: boolean;
  shortsAutoAdvance: boolean;
  showIntro: boolean;
  showTitleBar: boolean;
  showControls: boolean;
  showEpisodesButton: boolean;
  showAudioMenu: boolean;
  showSubtitles: boolean;
  forceAppOnly: boolean;
  accentColor: string;
  watermarkLabel: string;
  customNoticeText: string;
  updatedAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'embed-config.json');

export const DEFAULT_EMBED_CONFIG: EmbedRemoteConfig = {
  autoplay: true,
  shortsAutoAdvance: true,
  showIntro: true,
  showTitleBar: true,
  showControls: true,
  showEpisodesButton: true,
  showAudioMenu: true,
  showSubtitles: true,
  forceAppOnly: false,
  accentColor: '#F41E83',
  watermarkLabel: '',
  customNoticeText: '',
  updatedAt: Date.now(),
};

let cache: EmbedRemoteConfig | null = null;

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

function sanitizeShortText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function normalizeConfig(input: Partial<EmbedRemoteConfig>, base: EmbedRemoteConfig): EmbedRemoteConfig {
  return {
    autoplay: typeof input.autoplay === 'boolean' ? input.autoplay : base.autoplay,
    shortsAutoAdvance:
      typeof input.shortsAutoAdvance === 'boolean'
        ? input.shortsAutoAdvance
        : base.shortsAutoAdvance,
    showIntro: typeof input.showIntro === 'boolean' ? input.showIntro : base.showIntro,
    showTitleBar:
      typeof input.showTitleBar === 'boolean' ? input.showTitleBar : base.showTitleBar,
    showControls:
      typeof input.showControls === 'boolean' ? input.showControls : base.showControls,
    showEpisodesButton:
      typeof input.showEpisodesButton === 'boolean'
        ? input.showEpisodesButton
        : base.showEpisodesButton,
    showAudioMenu:
      typeof input.showAudioMenu === 'boolean' ? input.showAudioMenu : base.showAudioMenu,
    showSubtitles:
      typeof input.showSubtitles === 'boolean' ? input.showSubtitles : base.showSubtitles,
    forceAppOnly:
      typeof input.forceAppOnly === 'boolean' ? input.forceAppOnly : base.forceAppOnly,
    accentColor:
      input.accentColor !== undefined
        ? sanitizeHexColor(input.accentColor, base.accentColor)
        : base.accentColor,
    watermarkLabel:
      input.watermarkLabel !== undefined
        ? sanitizeShortText(input.watermarkLabel, 24)
        : base.watermarkLabel,
    customNoticeText:
      input.customNoticeText !== undefined
        ? sanitizeShortText(input.customNoticeText, 120)
        : base.customNoticeText,
    updatedAt: typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt)
      ? input.updatedAt
      : Date.now(),
  };
}

export function loadEmbedConfig(): EmbedRemoteConfig {
  if (cache) return cache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as Partial<EmbedRemoteConfig>;
      cache = normalizeConfig(raw, DEFAULT_EMBED_CONFIG);
      return cache;
    }
  } catch {
    // Fall back cleanly to defaults
  }
  cache = { ...DEFAULT_EMBED_CONFIG };
  return cache;
}

export function saveEmbedConfig(patch: Partial<EmbedRemoteConfig>): EmbedRemoteConfig {
  const current = loadEmbedConfig();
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
    // Keep updated config in memory even if filesystem is read-only
  }
  return next;
}
