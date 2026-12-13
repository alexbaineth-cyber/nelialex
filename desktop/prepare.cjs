'use strict';

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const foldersToSync = ['dist', 'electron', 'build'];

for (const folder of foldersToSync) {
  const src = path.join(rootDir, folder);
  const dest = path.join(__dirname, folder);
  if (!fs.existsSync(src)) {
    console.error(`[desktop/prepare] Missing required folder: ${src}`);
    process.exit(1);
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
  console.log(`[desktop/prepare] Synced ${folder} -> desktop/${folder}`);
}
