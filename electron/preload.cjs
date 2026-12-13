'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('neliplayDesktop', {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  appName: 'NeliPlay Desktop',
  getAppInfo: () => ipcRenderer.invoke('neliplay:get-app-info'),
  getUpdateState: () => ipcRenderer.invoke('neliplay:get-update-state'),
  checkForUpdates: () => ipcRenderer.invoke('neliplay:check-updates'),
  installUpdateNow: () => ipcRenderer.invoke('neliplay:install-update-now'),
  refreshLiveWebsite: () => ipcRenderer.invoke('neliplay:refresh-live-website'),
  setPlaybackActive: (active) => ipcRenderer.send('neliplay:set-playback-active', Boolean(active)),
  onUpdateStateChange: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const wrapped = (_event, state) => listener(state);
    ipcRenderer.on('neliplay:update-state', wrapped);
    return () => ipcRenderer.removeListener('neliplay:update-state', wrapped);
  },
});
