import * as fs from 'fs';
import * as path from 'path';

/** Jaklyn-owned profile files/folders removed by a fresh reset. */
export const FRESH_RESET_PATHS = [
  'settings.json',
  'session.json',
  'scroll.json',
  'zoom.json',
  'history.json',
  'bookmarks.json',
  'extensions.json',
  'extensions',
  'fonts',
  'wallpapers',
  'start-page.css',
] as const;

/** Remove every Jaklyn-owned data file/folder inside `userData`. */
export function wipeFreshResetData(userData: string): string[] {
  const removed: string[] = [];
  for (const relative of FRESH_RESET_PATHS) {
    const target = path.join(userData, relative);
    try {
      fs.rmSync(target, { recursive: true, force: true });
      removed.push(relative);
    } catch (error) {
      console.error(`Failed to remove ${relative} during fresh reset:`, error);
    }
  }
  return removed;
}
