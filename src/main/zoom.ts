import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';

const MIN_LEVEL = -5;
const MAX_LEVEL = 5;

/** Persists per-site zoom levels as JSON in the app's userData directory. */
export class ZoomStore {
  private readonly file: string;
  private levels: Record<string, number> = {};

  constructor() {
    this.file = path.join(app.getPath('userData'), 'zoom.json');

    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, unknown>;
      for (const [origin, level] of Object.entries(raw)) {
        if (typeof level === 'number' && Number.isFinite(level)) {
          this.levels[origin] = clamp(level);
        }
      }
    } catch {
      // First run or unreadable file: start empty.
    }
  }

  /** Zoom level for a page URL (0 = 100%). */
  get(url: string): number {
    const origin = originOf(url);
    return origin ? this.levels[origin] ?? 0 : 0;
  }

  /** Store a zoom level for the page's site and return the clamped value. */
  set(url: string, level: number): number {
    const origin = originOf(url);
    if (!origin) return 0;

    const value = clamp(Math.round(level));
    if (value === 0) delete this.levels[origin];
    else this.levels[origin] = value;

    this.save();
    return value;
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.levels, null, 2));
    } catch (error) {
      console.error('Failed to save zoom levels:', error);
    }
  }
}

/**
 * Zoom level after a step (delta +1 in, -1 out, 0 reset), clamped.
 * `current` is the page's live level, `stored` the remembered level for its
 * site - absent when per-site memory is turned off, and zoom still works.
 */
export function nextZoomLevel(current: number, stored: number | undefined, delta: number): number {
  if (delta === 0) return 0;
  return clamp(Math.round((stored ?? current) + delta));
}

function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

function clamp(level: number): number {
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
}
