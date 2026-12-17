import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { BookmarkEntry } from '../shared/types';

/** Persists bookmarked pages as JSON in the app's userData directory. */
export class BookmarkStore {
  private readonly file: string;
  private entries = new Map<string, BookmarkEntry>();

  constructor() {
    this.file = path.join(app.getPath('userData'), 'bookmarks.json');

    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as BookmarkEntry[];
      if (Array.isArray(raw)) {
        for (const entry of raw) {
          if (!entry || typeof entry.url !== 'string') continue;
          this.entries.set(entry.url, {
            url: entry.url,
            title: typeof entry.title === 'string' ? entry.title : entry.url,
            addedAt: typeof entry.addedAt === 'number' ? entry.addedAt : Date.now(),
          });
        }
      }
    } catch {
      // First run or unreadable file: start empty.
    }
  }

  /** Bookmarks, most recently added first. */
  list(): BookmarkEntry[] {
    return [...this.entries.values()].sort((a, b) => b.addedAt - a.addedAt);
  }

  has(url: string): boolean {
    return this.entries.has(url);
  }

  /** Add the page if missing, remove it if already bookmarked. */
  toggle(url: string, title: string): BookmarkEntry[] {
    if (!isBookmarkable(url)) return this.list();

    if (this.entries.has(url)) {
      this.entries.delete(url);
    } else {
      this.entries.set(url, { url, title: title || url, addedAt: Date.now() });
    }
    this.save();
    return this.list();
  }

  remove(url: string): BookmarkEntry[] {
    this.entries.delete(url);
    this.save();
    return this.list();
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.list()));
    } catch (error) {
      console.error('Failed to save bookmarks:', error);
    }
  }
}

function isBookmarkable(url: string): boolean {
  return /^https?:/i.test(url);
}
