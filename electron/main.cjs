'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, session, shell } = require('electron');

const LIVE_URL = process.env.NELIPLAY_DESKTOP_URL || 'https://neliplay.ai.studio/';
const APP_NAME = 'NeliPlay Desktop';
const APP_ID = 'com.neliplay.desktop';
const PROTOCOL_SCHEME = 'neliplay';

// Configure Chromium media autoplay & GPU video friendliness on Windows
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

function loadAppEntry(win, targetUrl = LIVE_URL) {
  if (!win || win.isDestroyed()) return;
  loadedLocalFallback = false;
  win.loadURL(targetUrl).catch(() => {
    const localHtml = getLocalFallbackPath();
    if (fs.existsSync(localHtml) && !loadedLocalFallback) {
      loadedLocalFallback = true;
      win.loadFile(localHtml).catch(() => {});
    }
  });
}

function buildAppMenu(win) {
  const template = [
    {
      label: 'NeliPlay',
      submenu: [
        {
          label: 'Home (neliplay.ai.studio)',
          click: () => loadAppEntry(win, LIVE_URL),
        },
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => win.webContents.reload(),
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
  });

  // Preserve native fullscreen video behavior cleanly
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

  // Handle Google OAuth / Firebase Auth popups cleanly in-app while sending external links to Windows browser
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
  loadAppEntry(mainWindow, initialTarget);
}

app.on('second-instance', (_event, argv) => {
  const linkArg = argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`));
  const resolved = resolveDeepLinkTarget(linkArg);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (resolved) loadAppEntry(mainWindow, resolved);
  }
});

app.on('open-url', (event, url) => {
  event.preventDefault();
  const resolved = resolveDeepLinkTarget(url);
  if (!resolved) return;
  if (mainWindow) {
    loadAppEntry(mainWindow, resolved);
  } else {
    pendingDeepLinkUrl = resolved;
  }
});

app.whenReady().then(() => {
  const startupDeepLink = process.argv.find(
    (a) => typeof a === 'string' && a.toLowerCase().startsWith(`${PROTOCOL_SCHEME}://`)
  );
  if (startupDeepLink) {
    pendingDeepLinkUrl = resolveDeepLinkTarget(startupDeepLink);
  }

  configureSessionPermissions();
  createMainWindow();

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
