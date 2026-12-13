'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, ipcMain, session, shell } = require('electron');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const LIVE_URL = process.env.NELIPLAY_DESKTOP_URL || 'https://neliplay.ai.studio/';
const DEFAULT_UPDATE_FEED_URL = 'https://neliplay.ai.studio/releases/win/';
const APP_NAME = 'NeliPlay Desktop';
const APP_ID = 'com.neliplay.desktop';
const PROTOCOL_SCHEME = 'neliplay';
const REVALIDATE_IDLE_MS = 15 * 60 * 1000;
const AUTO_UPDATE_INTERVAL_MS = 4 * 60 * 60 * 1000;

app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport');

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let pendingDeepLinkUrl = null;
let loadedLocalFallback = false;
let isPlaybackActive = false;
let lastBlurredAt = 0;

let updateState = {
  status: 'idle', // 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error' | 'unsupported'
  currentVersion: app.getVersion(),
  availableVersion: null,
  progressPercent: 0,
  releaseNotes: null,
  error: null,
  checkedAt: null,
  isPackaged: app.isPackaged,
  updateFeedUrl: DEFAULT_UPDATE_FEED_URL,
};

function emitUpdateState(patch = {}) {
  updateState = {
    ...updateState,
    ...patch,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('neliplay:update-state', {
      ...updateState,
      isPlaybackActive,
    });
  }
}

const ALLOWED_AUTH_HOSTS = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
  'neliplay.ai.studio',
]);

function isTrustedAuthOrAppOrigin(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (ALLOWED_AUTH_HOSTS.has(host)) return true;
    if (host.endsWith('.firebaseapp.com') || host.endsWith('.web.app')) return true;
    if (host.endsWith('.ai.studio') || host === 'localhost' || host === '127.0.0.1') return true;
    return false;
  } catch {
    return false;
  }
}

function resolveDeepLinkTarget(argUrl) {
  if (!argUrl || typeof argUrl !== 'string') return null;
  if (!argUrl.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)) return null;
  try {
    const cleanPath = argUrl.slice(`${PROTOCOL_SCHEME}://`.length).replace(/^\/+/, '');
    const base = new URL(LIVE_URL);
    return new URL(cleanPath ? `/${cleanPath}` : '/', base.origin).toString();
  } catch {
    return LIVE_URL;
  }
}

function getLocalFallbackPath() {
  return path.join(__dirname, '../dist/index.html');
}

async function clearStaleWebCaches() {
  try {
    // Remove stale PWA ServiceWorker & CacheStorage entries so desktop always pulls live website updates cleanly
    await session.defaultSession.clearStorageData({
      storages: ['serviceworkers', 'cachestorage'],
    });
    await session.defaultSession.clearCache();
  } catch {
    // Non-fatal if storage clear is unavailable
  }
}

function loadAppEntry(win, targetUrl = LIVE_URL, forceBypassCache = false) {
  if (!win || win.isDestroyed()) return;
  loadedLocalFallback = false;
  const loadPromise = forceBypassCache
    ? win.loadURL(targetUrl, { extraHeaders: 'pragma: no-cache\nCache-Control: no-cache\n' })
    : win.loadURL(targetUrl);

  loadPromise.catch(() => {
    const localHtml = getLocalFallbackPath();
    if (fs.existsSync(localHtml) && !loadedLocalFallback) {
      loadedLocalFallback = true;
      win.loadFile(localHtml).catch(() => {});
    }
  });
}

function resolveSafeHttpsFeedUrl() {
  const custom = (process.env.NELIPLAY_DESKTOP_UPDATE_URL || '').trim();
  const candidate = custom || DEFAULT_UPDATE_FEED_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) {
    emitUpdateState({
      status: 'unsupported',
      error: 'electron-updater package is not available in this runtime.',
    });
    return;
  }

  const feedUrl = resolveSafeHttpsFeedUrl();
  if (!feedUrl) {
    emitUpdateState({
      status: 'error',
      error: 'Desktop update feed must use a valid HTTPS URL.',
    });
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.setFeedURL({
    provider: 'generic',
    url: feedUrl,
    channel: 'latest',
  });

  emitUpdateState({ updateFeedUrl: feedUrl });

  autoUpdater.on('checking-for-update', () => {
    emitUpdateState({ status: 'checking', error: null, checkedAt: Date.now() });
  });

  autoUpdater.on('update-available', (info) => {
    emitUpdateState({
      status: 'available',
      availableVersion: info?.version || null,
      releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : null,
      progressPercent: 0,
      error: null,
    });
  });

  autoUpdater.on('update-not-available', () => {
    emitUpdateState({
      status: 'up-to-date',
      availableVersion: null,
      progressPercent: 0,
      error: null,
      checkedAt: Date.now(),
    });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    emitUpdateState({
      status: 'downloading',
      progressPercent: Math.round(Number(progressObj?.percent || 0)),
      error: null,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitUpdateState({
      status: 'downloaded',
      availableVersion: info?.version || updateState.availableVersion,
      progressPercent: 100,
      error: null,
      checkedAt: Date.now(),
    });
  });

  autoUpdater.on('error', (err) => {
    const rawMsg = err instanceof Error ? err.message : String(err || 'Update check failed');
    emitUpdateState({
      status: 'error',
      error: rawMsg.slice(0, 260),
      checkedAt: Date.now(),
    });
  });
}

async function triggerUpdateCheck() {
  if (!autoUpdater) {
    emitUpdateState({
      status: 'unsupported',
      error: 'Updater module not initialized.',
      checkedAt: Date.now(),
    });
    return updateState;
  }
  if (!app.isPackaged) {
    emitUpdateState({
      status: 'error',
      error: 'Automatic binary updates run only in installed/packaged Windows builds (NeliPlay-Setup.exe).',
      checkedAt: Date.now(),
    });
    return updateState;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    emitUpdateState({
      status: 'error',
      error: err instanceof Error ? err.message : 'Unable to reach update server.',
      checkedAt: Date.now(),
    });
  }
  return updateState;
}

function buildAppMenu(win) {
  const template = [
    {
      label: 'NeliPlay',
      submenu: [
        {
          label: 'Home (neliplay.ai.studio)',
          click: () => loadAppEntry(win, LIVE_URL, true),
        },
        {
          label: 'Refresh Live Website',
          accelerator: 'CmdOrCtrl+R',
          click: async () => {
            if (isPlaybackActive) return;
            await clearStaleWebCaches();
            win.webContents.reloadIgnoringCache();
          },
        },
        {
          label: 'Check for Desktop Updates',
          click: () => {
            void triggerUpdateCheck();
          },
        },
        {
          label: 'Use Offline Bundle',
          click: () => {
            const localHtml = getLocalFallbackPath();
            if (fs.existsSync(localHtml)) {
              loadedLocalFallback = true;
              win.loadFile(localHtml).catch(() => {});
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Toggle Fullscreen',
          accelerator: 'F11',
          click: () => win.setFullScreen(!win.isFullScreen()),
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit NeliPlay' },
      ],
    },
    {
      label: 'Navigate',
      submenu: [
        {
          label: 'Back',
          accelerator: 'Alt+Left',
          click: () => {
            if (win.webContents.navigationHistory?.canGoBack()) {
              win.webContents.navigationHistory.goBack();
            }
          },
        },
        {
          label: 'Forward',
          accelerator: 'Alt+Right',
          click: () => {
            if (win.webContents.navigationHistory?.canGoForward()) {
              win.webContents.navigationHistory.goForward();
            }
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function configureSessionPermissions() {
  const allowedPermissions = new Set([
    'fullscreen',
    'media',
    'mediaKeySystem',
    'pointerLock',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });
}

function registerIpcHandlers() {
  ipcMain.handle('neliplay:get-app-info', () => ({
    isDesktop: true,
    appName: APP_NAME,
    version: app.getVersion(),
    liveUrl: LIVE_URL,
    platform: process.platform,
    arch: process.arch,
    loadedLocalFallback,
  }));

  ipcMain.handle('neliplay:get-update-state', () => ({
    ...updateState,
    isPlaybackActive,
  }));

  ipcMain.handle('neliplay:check-updates', async () => {
    return triggerUpdateCheck();
  });

  ipcMain.handle('neliplay:install-update-now', () => {
    if (isPlaybackActive) {
      return {
        ok: false,
        deferred: true,
        reason: 'Finish or pause active movie playback before restarting to install the update.',
      };
    }
    if (!autoUpdater || updateState.status !== 'downloaded') {
      return {
        ok: false,
        deferred: false,
        reason: 'No downloaded update is ready to install yet.',
      };
    }
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
    return { ok: true };
  });

  ipcMain.handle('neliplay:refresh-live-website', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    if (isPlaybackActive) {
      return { ok: false, reason: 'Playback active — refresh skipped so movie is not interrupted.' };
    }
    await clearStaleWebCaches();
    loadAppEntry(mainWindow, LIVE_URL, true);
    return { ok: true };
  });

  ipcMain.on('neliplay:set-playback-active', (_event, active) => {
    isPlaybackActive = Boolean(active);
  });
}

function createMainWindow() {
  const iconPng = path.join(__dirname, '../build/icon.png');
  const iconIco = path.join(__dirname, '../build/icon.ico');
  const resolvedIcon =
    process.platform === 'win32' && fs.existsSync(iconIco)
      ? iconIco
      : fs.existsSync(iconPng)
      ? iconPng
      : undefined;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: APP_NAME,
    backgroundColor: '#09090D',
    icon: resolvedIcon,
    show: false,
    autoHideMenuBar: true,
    fullScreenable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  buildAppMenu(mainWindow);

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.show();
    emitUpdateState();
    // Delay startup update check slightly so live site UI renders immediately
    setTimeout(() => {
      if (app.isPackaged) {
        void triggerUpdateCheck();
      }
    }, 5000);
  });

  // Safe background revalidation when returning to app after >15m idle, NEVER interrupting active movie playback
  mainWindow.on('blur', () => {
    lastBlurredAt = Date.now();
  });
  mainWindow.on('focus', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (isPlaybackActive) return;
    if (lastBlurredAt > 0 && Date.now() - lastBlurredAt >= REVALIDATE_IDLE_MS) {
      lastBlurredAt = 0;
      await clearStaleWebCaches();
      if (loadedLocalFallback) {
        loadAppEntry(mainWindow, LIVE_URL, true);
      } else {
        mainWindow.webContents.reloadIgnoringCache();
      }
    }
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow?.setMenuBarVisibility(false);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.setAutoHideMenuBar(true);
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    const localHtml = getLocalFallbackPath();
    if (!loadedLocalFallback && validatedURL && !validatedURL.startsWith('file://') && fs.existsSync(localHtml)) {
      loadedLocalFallback = true;
      mainWindow?.loadFile(localHtml).catch(() => {});
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedAuthOrAppOrigin(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          parent: mainWindow || undefined,
          backgroundColor: '#09090D',
          icon: resolvedIcon,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl.startsWith('file://') || isTrustedAuthOrAppOrigin(targetUrl)) {
      return;
    }
    event.preventDefault();
    if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
      shell.openExternal(targetUrl).catch(() => {});
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const initialTarget = pendingDeepLinkUrl || LIVE_URL;
  pendingDeepLinkUrl = null;
  loadAppEntry(mainWindow, initialTarget, true);
}

app.on('second-instance', (_event, argv) => {
  const linkArg = argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`));
  const resolved = resolveDeepLinkTarget(linkArg);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (resolved) {
      loadAppEntry(mainWindow, resolved, true);
    } else if (!isPlaybackActive) {
      void clearStaleWebCaches().then(() => mainWindow?.webContents.reloadIgnoringCache());
    }
  }
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  const resolved = resolveDeepLinkTarget(url);
  if (!resolved) return;
  if (mainWindow) {
    loadAppEntry(mainWindow, resolved, true);
  } else {
    pendingDeepLinkUrl = resolved;
  }
});

app.whenReady().then(async () => {
  const startupDeepLink = process.argv.find(
    (a) => typeof a === 'string' && a.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)
  );
  if (startupDeepLink) {
    pendingDeepLinkUrl = resolveDeepLinkTarget(startupDeepLink);
  }

  configureSessionPermissions();
  registerIpcHandlers();
  await clearStaleWebCaches();
  setupAutoUpdater();
  createMainWindow();

  setInterval(() => {
    if (app.isPackaged) {
      void triggerUpdateCheck();
    }
  }, AUTO_UPDATE_INTERVAL_MS);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
