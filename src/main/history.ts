import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { HistoryEntry } from '../shared/types';

const MAX_ENTRIES = 5000;
const SAVE_DELAY_MS = 1000;

/** Persists visited pages as JSON in the app's userData directory. */
export class HistoryStore {
  private readonly file: string;
  private entries = new Map<string, HistoryEntry>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.file = path.join(app.getPath('userData'), 'history.json');

    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as HistoryEntry[];
      if (Array.isArray(raw)) {
        for (const entry of raw) {
          if (!entry || typeof entry.url !== 'string' || typeof entry.visitedAt !== 'number') continue;
          this.entries.set(entry.url, {
            url: entry.url,
            title: typeof entry.title === 'string' ? entry.title : '',
            visitedAt: entry.visitedAt,
            visits: typeof entry.visits === 'number' ? entry.visits : 1,
          });
        }
      }
    } catch {
      // First run or unreadable file: start empty.
    }
  }

  /** Record a navigation to url. */
  visit(url: string, title: string): void {
    if (!isRecordable(url)) return;

    const existing = this.entries.get(url);
    if (existing) {
      existing.visits += 1;
      existing.visitedAt = Date.now();
      if (title) existing.title = title;
    } else {
      this.entries.set(url, {
        url,
        title: title || url,
        visitedAt: Date.now(),
        visits: 1,
      });
      this.prune();
    }
    this.scheduleSave();
  }

  /** Update the stored title of an already visited page. */
  updateTitle(url: string, title: string): void {
    const entry = this.entries.get(url);
    if (!entry || !title || entry.title === title) return;
    entry.title = title;
    this.scheduleSave();
  }

  /** All entries, most recent first. */
  list(): HistoryEntry[] {
    return [...this.entries.values()].sort((a, b) => b.visitedAt - a.visitedAt);
  }

  clear(): void {
    this.entries.clear();
    this.cancelScheduledSave();
    this.saveNow();
  }

  /** Write any pending changes immediately (call before quitting). */
  flush(): void {
    if (!this.saveTimer) return;
    this.cancelScheduledSave();
    this.saveNow();
  }

  private prune(): void {
    if (this.entries.size <= MAX_ENTRIES) return;
    for (const entry of this.list().slice(MAX_ENTRIES)) {
      this.entries.delete(entry.url);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, SAVE_DELAY_MS);
  }

  private cancelScheduledSave(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
  }

  private saveNow(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.list()));
    } catch (error) {
      console.error('Failed to save history:', error);
    }
  }
}

function isRecordable(url: string): boolean {
  return /^https?:/i.test(url);
}
