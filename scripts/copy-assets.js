// Copies static renderer assets from src/renderer into dist/renderer after tsc runs.
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'src', 'renderer');
const dest = path.join(__dirname, '..', 'dist', 'renderer');

fs.mkdirSync(dest, { recursive: true });
for (const file of [
  'index.html',
  'start.html',
  'downloads.html',
  'history.html',
  'settings.html',
  'bookmarks.html',
  'find.html',
  'menu.html',
  'extensions.html',
  'store.html',
  'cleardata.html',
  'setup.html',
  'style.css',
]) {
  fs.copyFileSync(path.join(src, file), path.join(dest, file));
}

console.log('Copied renderer assets to dist/renderer');
