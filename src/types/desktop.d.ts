export type DesktopUpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  | 'unsupported';

export interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  currentVersion: string;
  availableVersion: string | null;
  progressPercent: number;
  releaseNotes: string | null;
  error: string | null;
  checkedAt: number | null;
  isPackaged?: boolean;
  updateFeedUrl?: string;
  isPlaybackActive?: boolean;
}

export interface DesktopAppInfo {
  isDesktop: boolean;
  appName: string;
  version: string;
  liveUrl: string;
  platform: string;
  arch: string;
  loadedLocalFallback?: boolean;
}

export interface NeliPlayDesktopBridge {
  isDesktop: boolean;
  platform: string;
  arch: string;
  appName: string;
  getAppInfo?: () => Promise<DesktopAppInfo>;
  getUpdateState?: () => Promise<DesktopUpdateState>;
  checkForUpdates?: () => Promise<DesktopUpdateState>;
  installUpdateNow?: () => Promise<{ ok: boolean; deferred?: boolean; reason?: string }>;
  refreshLiveWebsite?: () => Promise<{ ok: boolean; reason?: string }>;
  setPlaybackActive?: (active: boolean) => void;
  onUpdateStateChange?: (listener: (state: DesktopUpdateState) => void) => () => void;
}

declare global {
  interface Window {
    neliplayDesktop?: NeliPlayDesktopBridge;
  }
}

export {};
