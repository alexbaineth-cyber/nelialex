'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('neliplayDesktop', {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  appName: 'NeliPlay Desktop',
});
