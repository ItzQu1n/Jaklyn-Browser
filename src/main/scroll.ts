import * as fs from 'fs';
import * as path from 'path';

/** Most URLs remembered; the oldest positions are forgotten beyond this. */
const MAX_ENTRIES = 500;

/** Persists per-URL vertical scroll positions as JSON (like zoom levels). */
export class ScrollStore {
  private readonly file: string;
  private positions = new Map<string, number>();

  constructor(file: string) {
    this.file = file;

    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      if (raw && typeof raw === 'object') {
        for (const [url, y] of Object.entries(raw)) {
          if (isWebUrl(url) && typeof y === 'number' && Number.isFinite(y) && y > 0) {
            this.positions.set(url, Math.round(y));
          }
        }
        while (this.positions.size > MAX_ENTRIES) {
          const oldest = this.positions.keys().next().value;
          if (oldest === undefined) break;
          this.positions.delete(oldest);
        }
      }
    } catch {
      // First run or unreadable file: start empty.
    }
  }

  /** Remembered scroll offset for a page URL, if any. */
  get(url: string): number | undefined {
    return isWebUrl(url) ? this.positions.get(url) : undefined;
  }

  /** Store a scroll offset; 0 (the top) forgets the entry. */
  set(url: string, y: number): void {
    if (!isWebUrl(url) || !Number.isFinite(y)) return;

    const value = Math.round(y);
    // Re-insert so a refreshed position counts as most recent.
    this.positions.delete(url);
    if (value > 0) {
      this.positions.set(url, value);
      while (this.positions.size > MAX_ENTRIES) {
        const oldest = this.positions.keys().next().value;
        if (oldest === undefined) break;
        this.positions.delete(oldest);
      }
    }
    this.save();
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(Object.fromEntries(this.positions), null, 2));
    } catch (error) {
      console.error('Failed to save scroll positions:', error);
    }
  }
}

function isWebUrl(url: string): boolean {
  return /^https?:/i.test(url) && url.length <= 8192;
}
