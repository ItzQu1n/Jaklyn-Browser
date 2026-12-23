import * as fs from 'fs';
import * as path from 'path';

export interface SessionState {
  urls: string[];
  activeUrl: string | null;
}

/**
 * Persists the last browsing session (open tab URLs) so it can be restored on
 * the next launch. Writes are debounced; call flush() before quitting.
 */
export class SessionStore {
  private readonly file: string;
  private readonly delay: number;
  private timer: NodeJS.Timeout | null = null;
  private pending: SessionState | null = null;

  constructor(file: string, delay = 500) {
    this.file = file;
    this.delay = delay;
  }

  load(): SessionState | null {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<SessionState>;
      if (!raw || !Array.isArray(raw.urls)) return null;
      const urls = raw.urls.filter(
        (url): url is string => typeof url === 'string' && /^https?:/i.test(url),
      );
      if (urls.length === 0) return null;
      const activeUrl = typeof raw.activeUrl === 'string' ? raw.activeUrl : null;
      return { urls, activeUrl };
    } catch {
      return null;
    }
  }

  save(state: SessionState): void {
    this.pending = state;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.write();
    }, this.delay);
  }

  /** Forget the saved session (e.g. when the user starts fresh). */
  clear(): void {
    this.pending = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      fs.rmSync(this.file, { force: true });
    } catch (error) {
      console.error('Failed to clear session:', error);
    }
  }

  /** Write any pending state immediately. */
  flush(): void {
    if (!this.timer && !this.pending) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.write();
  }

  private write(): void {
    const state = this.pending;
    this.pending = null;
    if (!state) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(state));
    } catch (error) {
      console.error('Failed to save session:', error);
    }
  }
}
