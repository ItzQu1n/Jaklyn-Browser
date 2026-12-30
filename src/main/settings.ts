import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import {
  CustomFont,
  DEFAULT_FEATURES,
  DEFAULT_SEARCH_ENGINE,
  FeatureSettings,
  SEARCH_ENGINES,
  Settings,
  normalizeFeatures,
  normalizeStartShortcuts,
  searchEngineById,
} from '../shared/types';

const DEFAULTS: Settings = {
  topBarColor: '#26282f',
  accentColor: '#7cc4ff',
  fontFamily: 'system',
  customFontName: null,
  searchEngine: DEFAULT_SEARCH_ENGINE.id,
  toolbarPosition: 'top',
  tabStripPosition: 'top',
  bookmarksDisplay: 'panel',
  wallpaper: null,
  setupComplete: false,
  googleServices: true,
  features: DEFAULT_FEATURES,
  sessionRestoreAsk: false,
  startShortcuts: [],
  startPageTheme: 'clean',
  customCssName: null,
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const FONT_MIME: Record<string, string> = {
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

interface StoredFont {
  name: string;
  file: string;
}

interface StoredSettings extends Settings {
  customFont: StoredFont | null;
}

const WALLPAPER_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** The one constant file name for uploaded start-page CSS. */
const CUSTOM_CSS_FILE = 'start-page.css';

const START_PAGE_THEMES = ['clean', 'classic', 'minimal'] as const;

/** Persists appearance settings (and the uploaded font) in the userData directory. */
export class SettingsStore {
  private readonly file: string;
  private readonly fontsDir: string;
  private readonly wallpapersDir: string;
  private values: StoredSettings;

  constructor() {
    this.file = path.join(app.getPath('userData'), 'settings.json');
    this.fontsDir = path.join(app.getPath('userData'), 'fonts');
    this.wallpapersDir = path.join(app.getPath('userData'), 'wallpapers');
    this.values = { ...DEFAULTS, customFont: null };

    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<StoredSettings>;
      if (raw && typeof raw === 'object') {
        if (typeof raw.topBarColor === 'string' && HEX_COLOR.test(raw.topBarColor)) {
          this.values.topBarColor = raw.topBarColor;
        }
        if (typeof raw.accentColor === 'string' && HEX_COLOR.test(raw.accentColor)) {
          this.values.accentColor = raw.accentColor;
        }
        if (typeof raw.fontFamily === 'string') this.values.fontFamily = raw.fontFamily;
        if (typeof raw.searchEngine === 'string') {
          this.values.searchEngine = searchEngineById(raw.searchEngine).id;
        }
        if (raw.toolbarPosition === 'top' || raw.toolbarPosition === 'bottom') {
          this.values.toolbarPosition = raw.toolbarPosition;
        }
        if (raw.tabStripPosition === 'top' || raw.tabStripPosition === 'left') {
          this.values.tabStripPosition = raw.tabStripPosition;
        }
        if (['panel', 'bar', 'both'].includes(raw.bookmarksDisplay as string)) {
          this.values.bookmarksDisplay = raw.bookmarksDisplay as 'panel' | 'bar' | 'both';
        }
        if (typeof raw.wallpaper === 'string') this.values.wallpaper = raw.wallpaper;
        this.values.features = normalizeFeatures(raw.features as Partial<FeatureSettings> | undefined);
        if (typeof raw.googleServices === 'boolean') this.values.googleServices = raw.googleServices;
        if (typeof raw.setupComplete === 'boolean') this.values.setupComplete = raw.setupComplete;
        if (typeof raw.sessionRestoreAsk === 'boolean') this.values.sessionRestoreAsk = raw.sessionRestoreAsk;
        this.values.startShortcuts = normalizeStartShortcuts(raw.startShortcuts);
        if ((START_PAGE_THEMES as readonly string[]).includes(raw.startPageTheme as string)) {
          this.values.startPageTheme = raw.startPageTheme as Settings['startPageTheme'];
        }
        if (typeof raw.customCssName === 'string' && fs.existsSync(path.join(app.getPath('userData'), CUSTOM_CSS_FILE))) {
          this.values.customCssName = path.basename(raw.customCssName);
        }

        const font = raw.customFont as StoredFont | null | undefined;
        if (
          font &&
          typeof font.name === 'string' &&
          typeof font.file === 'string' &&
          fs.existsSync(path.join(this.fontsDir, path.basename(font.file)))
        ) {
          this.values.customFont = { name: font.name, file: path.basename(font.file) };
        }
      }
    } catch {
      // First run or unreadable file: keep defaults.
    }

    if (this.values.fontFamily === 'custom' && !this.values.customFont) {
      this.values.fontFamily = 'system';
    }

    if (typeof this.values.wallpaper === 'string') {
      const file = path.join(this.wallpapersDir, path.basename(this.values.wallpaper));
      if (WALLPAPER_MIME[path.extname(file).toLowerCase()] && fs.existsSync(file)) {
        this.values.wallpaper = path.basename(this.values.wallpaper);
      } else {
        this.values.wallpaper = null;
      }
    } else {
      this.values.wallpaper = null;
    }
  }

  get(): Settings {
    return {
      topBarColor: this.values.topBarColor,
      accentColor: this.values.accentColor,
      fontFamily: this.values.fontFamily,
      customFontName: this.values.customFont?.name ?? null,
      searchEngine: this.values.searchEngine,
      toolbarPosition: this.values.toolbarPosition,
      tabStripPosition: this.values.tabStripPosition,
      bookmarksDisplay: this.values.bookmarksDisplay,
      wallpaper: this.values.wallpaper,
      setupComplete: this.values.setupComplete,
      googleServices: this.values.googleServices,
      features: { ...this.values.features },
      sessionRestoreAsk: this.values.sessionRestoreAsk,
      startShortcuts: this.values.startShortcuts.map((shortcut) => ({ ...shortcut })),
      startPageTheme: this.values.startPageTheme,
      customCssName: this.values.customCssName,
    };
  }

  /** Absolute path of the active wallpaper, if any. */
  wallpaperPath(): string | null {
    const name = this.values.wallpaper;
    if (!name) return null;
    const file = path.join(this.wallpapersDir, name);
    return fs.existsSync(file) ? file : null;
  }

  saveWallpaper(name: string, data: Uint8Array): Settings {
    const ext = path.extname(name).toLowerCase();
    if (!WALLPAPER_MIME[ext]) throw new Error(`Unsupported wallpaper type: ${ext || 'unknown'}`);

    fs.mkdirSync(this.wallpapersDir, { recursive: true });
    for (const existing of fs.readdirSync(this.wallpapersDir)) {
      fs.rmSync(path.join(this.wallpapersDir, existing), { force: true });
    }

    const file = `wallpaper${ext}`;
    fs.writeFileSync(path.join(this.wallpapersDir, file), Buffer.from(data));
    this.values.wallpaper = file;
    this.save();
    return this.get();
  }

  removeWallpaper(): Settings {
    this.values.wallpaper = null;
    try {
      fs.rmSync(this.wallpapersDir, { recursive: true, force: true });
    } catch {
      // Nothing to remove.
    }
    this.save();
    return this.get();
  }

  /** Absolute path of the uploaded custom start-page CSS, if any. */
  cssPath(): string | null {
    if (!this.values.customCssName) return null;
    const file = path.join(app.getPath('userData'), CUSTOM_CSS_FILE);
    return fs.existsSync(file) ? file : null;
  }

  /** Store uploaded start-page CSS (overwrites the single constant file). */
  saveCss(name: string, data: Uint8Array): Settings {
    if (typeof name !== 'string') throw new Error(`Unsupported start page CSS type: unknown`);
    const ext = path.extname(name).toLowerCase();
    if (ext !== '.css') throw new Error(`Unsupported start page CSS type: ${ext || 'unknown'}`);

    const file = path.join(app.getPath('userData'), CUSTOM_CSS_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data));
    this.values.customCssName = path.basename(name);
    this.save();
    return this.get();
  }

  removeCss(): Settings {
    this.values.customCssName = null;
    try {
      fs.rmSync(path.join(app.getPath('userData'), CUSTOM_CSS_FILE), { force: true });
    } catch {
      // Nothing to remove.
    }
    this.save();
    return this.get();
  }

  update(patch: Partial<Settings>): Settings {
    if (typeof patch.topBarColor === 'string' && HEX_COLOR.test(patch.topBarColor)) {
      this.values.topBarColor = patch.topBarColor;
    }
    if (typeof patch.accentColor === 'string' && HEX_COLOR.test(patch.accentColor)) {
      this.values.accentColor = patch.accentColor;
    }
    if (typeof patch.fontFamily === 'string') {
      if (patch.fontFamily !== 'custom' || this.values.customFont) {
        this.values.fontFamily = patch.fontFamily;
      }
    }
    if (typeof patch.searchEngine === 'string' && SEARCH_ENGINES.some((e) => e.id === patch.searchEngine)) {
      this.values.searchEngine = patch.searchEngine;
    }
    if (patch.toolbarPosition === 'top' || patch.toolbarPosition === 'bottom') {
      this.values.toolbarPosition = patch.toolbarPosition;
    }
    if (patch.tabStripPosition === 'top' || patch.tabStripPosition === 'left') {
      this.values.tabStripPosition = patch.tabStripPosition;
    }
    if (patch.bookmarksDisplay === 'panel' || patch.bookmarksDisplay === 'bar' || patch.bookmarksDisplay === 'both') {
      this.values.bookmarksDisplay = patch.bookmarksDisplay;
    }
    if (patch.features !== undefined && typeof patch.features === 'object') {
      // Only valid booleans change a feature; an invalid value must not reset one.
      const merged = { ...this.values.features };
      for (const [name, value] of Object.entries(patch.features)) {
        if (typeof value === 'boolean') merged[name as keyof typeof merged] = value;
      }
      this.values.features = normalizeFeatures(merged);
    }
    if (typeof patch.googleServices === 'boolean') this.values.googleServices = patch.googleServices;
    if (typeof patch.setupComplete === 'boolean') this.values.setupComplete = patch.setupComplete;
    if (typeof patch.sessionRestoreAsk === 'boolean') {
      this.values.sessionRestoreAsk = patch.sessionRestoreAsk;
    }
    if (Array.isArray(patch.startShortcuts)) {
      this.values.startShortcuts = normalizeStartShortcuts(patch.startShortcuts);
    }
    if (typeof patch.startPageTheme === 'string' && (START_PAGE_THEMES as readonly string[]).includes(patch.startPageTheme)) {
      this.values.startPageTheme = patch.startPageTheme as Settings['startPageTheme'];
    }
    this.save();
    return this.get();
  }

  /** Store an uploaded font file and select it. */
  saveFont(name: string, data: Uint8Array): Settings {
    const ext = path.extname(name).toLowerCase();
    if (!FONT_MIME[ext]) throw new Error(`Unsupported font type: ${ext || 'unknown'}`);

    fs.mkdirSync(this.fontsDir, { recursive: true });
    for (const existing of fs.readdirSync(this.fontsDir)) {
      fs.rmSync(path.join(this.fontsDir, existing), { force: true });
    }

    const file = `custom-font${ext}`;
    fs.writeFileSync(path.join(this.fontsDir, file), Buffer.from(data));
    this.values.customFont = { name: path.basename(name), file };
    this.values.fontFamily = 'custom';
    this.save();
    return this.get();
  }

  removeFont(): Settings {
    this.values.customFont = null;
    if (this.values.fontFamily === 'custom') this.values.fontFamily = 'system';
    try {
      fs.rmSync(this.fontsDir, { recursive: true, force: true });
    } catch {
      // Nothing to remove.
    }
    this.save();
    return this.get();
  }

  getFont(): CustomFont | null {
    const font = this.values.customFont;
    if (!font) return null;

    try {
      const data = fs.readFileSync(path.join(this.fontsDir, font.file));
      const mime = FONT_MIME[path.extname(font.file).toLowerCase()] ?? 'application/octet-stream';
      return { name: font.name, dataUrl: `data:${mime};base64,${data.toString('base64')}` };
    } catch {
      return null;
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
  }
}
