// Shared types between the main process, preload and renderer.

/** Dimensions of the browser chrome parts in CSS pixels. */
export const TAB_STRIP_HEIGHT = 36;
export const TOOLBAR_HEIGHT = 50;
export const TAB_STRIP_WIDTH = 200;
export const BOOKMARKS_BAR_HEIGHT = 30;

export type BookmarkDisplay = 'panel' | 'bar' | 'both';

/** Start page theme. 'clean' is the default, including on upgrade. */
export type StartPageTheme = 'clean' | 'classic' | 'minimal';

export type ToolbarPosition = 'top' | 'bottom';
export type TabStripPosition = 'top' | 'left';

export interface ChromeLayout {
  toolbarPosition: ToolbarPosition;
  tabStripPosition: TabStripPosition;
  /** Whether the bookmarks bar is shown under the address bar. */
  bookmarksBar?: boolean;
}

/** Space the browser chrome takes around the page area. */
export function chromeInsets(layout: ChromeLayout): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const tabsLeft = layout.tabStripPosition === 'left';
  const toolbarTop = layout.toolbarPosition === 'top';
  const bar = layout.bookmarksBar ? BOOKMARKS_BAR_HEIGHT : 0;
  return {
    top: (tabsLeft ? 0 : TAB_STRIP_HEIGHT) + (toolbarTop ? TOOLBAR_HEIGHT + bar : 0),
    bottom: toolbarTop ? 0 : TOOLBAR_HEIGHT + bar,
    left: tabsLeft ? TAB_STRIP_WIDTH : 0,
    right: 0,
  };
}

/** Size of the downloads panel overlaid under the toolbar. */
export const DOWNLOADS_PANEL_HEIGHT = 320;
export const DOWNLOADS_PANEL_WIDTH = 340;

/** Size of the history panel overlaid under the toolbar. */
export const HISTORY_PANEL_HEIGHT = 420;
export const HISTORY_PANEL_WIDTH = 420;

/** Size of the bookmarks panel overlaid under the toolbar. */
export const BOOKMARKS_PANEL_HEIGHT = 420;
export const BOOKMARKS_PANEL_WIDTH = 420;

/** Size of the find-in-page bar overlaid under the toolbar. */
export const FIND_PANEL_HEIGHT = 52;
export const FIND_PANEL_WIDTH = 360;

/** Size of the clear browsing data panel. */
export const CLEAR_DATA_PANEL_HEIGHT = 320;
export const CLEAR_DATA_PANEL_WIDTH = 380;

/** Size of the main menu dropdown. */
export const MENU_PANEL_HEIGHT = 520;
export const MENU_PANEL_WIDTH = 300;

/** Size of the extensions panel. */
export const EXTENSIONS_PANEL_HEIGHT = 460;
export const EXTENSIONS_PANEL_WIDTH = 460;

/** Size of the extension store panel. */
export const STORE_PANEL_HEIGHT = 520;
export const STORE_PANEL_WIDTH = 480;

/** Size of an extension's popup panel. */
export const EXTENSION_POPUP_HEIGHT = 620;
export const EXTENSION_POPUP_WIDTH = 420;

/** Size of the settings panel overlaid under the toolbar. */
export const SETTINGS_PANEL_HEIGHT = 400;
export const SETTINGS_PANEL_WIDTH = 420;

/** Which overlay panel is open under the toolbar. */
export type PanelMode =
  | 'none'
  | 'downloads'
  | 'history'
  | 'settings'
  | 'bookmarks'
  | 'find'
  | 'menu'
  | 'extensions'
  | 'store'
  | 'cleardata'
  | 'extension-popup'
  | 'setup';

/** Result of a find-in-page request. */
/** What to wipe when clearing browsing data. */
export interface ClearDataOptions {
  history: boolean;
  cookies: boolean;
  cache: boolean;
  downloads: boolean;
}

export interface FindResult {
  matches: number;
  activeMatchOrdinal: number;
}

/** A selectable search engine. */
export interface SearchEngine {
  id: string;
  name: string;
  /** Search URL prefix; the query is appended URL-encoded. */
  searchUrl: string;
}

export const SEARCH_ENGINES: SearchEngine[] = [
  { id: 'duckduckgo', name: 'DuckDuckGo', searchUrl: 'https://duckduckgo.com/?q=' },
  { id: 'google', name: 'Google', searchUrl: 'https://www.google.com/search?q=' },
  { id: 'bing', name: 'Bing', searchUrl: 'https://www.bing.com/search?q=' },
  { id: 'brave', name: 'Brave Search', searchUrl: 'https://search.brave.com/search?q=' },
  { id: 'ecosia', name: 'Ecosia', searchUrl: 'https://www.ecosia.org/search?q=' },
  { id: 'qwant', name: 'Qwant', searchUrl: 'https://www.qwant.com/?q=' },
  { id: 'startpage', name: 'Startpage', searchUrl: 'https://www.startpage.com/sp/search?query=' },
  { id: 'yahoo', name: 'Yahoo', searchUrl: 'https://search.yahoo.com/search?p=' },
];

export const DEFAULT_SEARCH_ENGINE = SEARCH_ENGINES[0];

export function searchEngineById(id: string): SearchEngine {
  return SEARCH_ENGINES.find((engine) => engine.id === id) ?? DEFAULT_SEARCH_ENGINE;
}

/** Optional browser features the user can turn off. Core tabs are never optional. */
export interface FeatureSettings {
  tabGroups: boolean;
  verticalTabs: boolean;
  sessionRestore: boolean;
  bookmarks: boolean;
  downloads: boolean;
  history: boolean;
  extensions: boolean;
  privateMode: boolean;
  findBar: boolean;
  zoomMemory: boolean;
  /** Remember how far down each page you had scrolled. */
  scrollMemory: boolean;
  /** Ask before closing a window that has many tabs open. */
  quitGuard: boolean;
  /** Manual shortcut tiles on the start page. */
  startShortcuts: boolean;
  /** Local socket that lets AI tools (the OpenCode plugin) read and drive the browser. */
  aiBridge: boolean;
  /** Developer tools: view source, local files, device emulation, JSON viewer. */
  devViewSource: boolean;
  devLocalFiles: boolean;
  devMobileEmulation: boolean;
  devJsonViewer: boolean;
}

export type FeatureName = keyof FeatureSettings;

/** Everything on: the browser behaves exactly as before until the user chooses. */
export const DEFAULT_FEATURES: FeatureSettings = {
  tabGroups: true,
  verticalTabs: true,
  sessionRestore: true,
  bookmarks: true,
  downloads: true,
  history: true,
  extensions: true,
  privateMode: true,
  findBar: true,
  zoomMemory: true,
  scrollMemory: true,
  quitGuard: true,
  startShortcuts: true,
  // Opt-in: nothing listens unless the user turns the bridge on.
  aiBridge: false,
  devViewSource: true,
  devLocalFiles: true,
  devMobileEmulation: true,
  devJsonViewer: true,
};

/** Merge a stored/partial feature object over the defaults, ignoring invalid values. */
export function normalizeFeatures(patch: Partial<FeatureSettings> | undefined): FeatureSettings {
  const result = { ...DEFAULT_FEATURES };
  if (!patch || typeof patch !== 'object') return result;
  for (const name of Object.keys(DEFAULT_FEATURES) as FeatureName[]) {
    if (typeof patch[name] === 'boolean') result[name] = patch[name] as boolean;
  }
  return result;
}

export function featureEnabled(features: FeatureSettings, name: FeatureName): boolean {
  return features?.[name] !== false;
}

/** A manual tile on the start page linking to a favorite site. */
export interface StartShortcut {
  name: string;
  url: string;
}

const SHORTCUT_HOST_RE = /^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/;
const SHORTCUT_LOCAL_RE = /^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/|$)/i;

/**
 * Validate a stored or user-supplied shortcut list: at most 24 entries,
 * trimmed non-empty names (40 chars max), http(s) URLs stored in normalized
 * form (host-like input gains `https://`), duplicates dropped.
 */
export function normalizeStartShortcuts(raw: unknown): StartShortcut[] {
  if (!Array.isArray(raw)) return [];

  const result: StartShortcut[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (result.length >= 24) break;
    if (!entry || typeof entry !== 'object') continue;
    const { name, url } = entry as { name?: unknown; url?: unknown };
    if (typeof name !== 'string' || typeof url !== 'string') continue;

    const label = name.trim().slice(0, 40);
    if (!label) continue;

    const text = url.trim();
    if (!text || text.length > 8192) continue;

    let parsed: URL | null = null;
    try {
      parsed = new URL(text);
    } catch {
      if (SHORTCUT_HOST_RE.test(text) || SHORTCUT_LOCAL_RE.test(text)) {
        try {
          parsed = new URL(`https://${text}`);
        } catch {
          parsed = null;
        }
      }
    }
    if (!parsed || !/^https?:$/.test(parsed.protocol)) continue;

    const href = parsed.href;
    if (seen.has(href)) continue;
    seen.add(href);
    result.push({ name: label, url: href });
  }
  return result;
}

/** User-configurable appearance settings, persisted between sessions. */
export interface Settings {
  topBarColor: string;
  accentColor: string;
  /** 'system', a CSS font family name, or 'custom' for the uploaded font. */
  fontFamily: string;
  customFontName: string | null;
  /** Id of the selected search engine. */
  searchEngine: string;
  /** Where the address bar/toolbar sits. */
  toolbarPosition: ToolbarPosition;
  /** Whether tabs are a horizontal strip on top or a vertical strip on the left. */
  tabStripPosition: TabStripPosition;
  /** Where bookmarks are shown: the panel, the bar under the address bar, or both. */
  bookmarksDisplay: BookmarkDisplay;
  /** File name of the new-tab wallpaper (image, gif or video) in userData/wallpapers, or null. */
  wallpaper: string | null;
  /** Whether the first-run setup has been finished or skipped. */
  setupComplete: boolean;
  /** Whether Google services (background networking, telemetry, …) are allowed. */
  googleServices: boolean;
  /** Optional browser features. */
  features: FeatureSettings;
  /** Ask before restoring the last session instead of restoring it automatically. */
  sessionRestoreAsk: boolean;
  /** Manual shortcut tiles shown on the start page. */
  startShortcuts: StartShortcut[];
  /** Start page theme (clean default, including for upgraded installs). */
  startPageTheme: StartPageTheme;
  /** Display name of the uploaded custom start-page CSS, or null. Stored file is always userData/start-page.css. */
  customCssName: string | null;
}

export interface CustomFont {
  name: string;
  /** base64 data URL ready for the FontFace API. */
  dataUrl: string;
}

export interface TabState {
  id: number;
  title: string;
  url: string;
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  pinned: boolean;
  groupId: string | null;
  /** Whether the tab is currently playing audio. */
  audible: boolean;
  /** Whether the tab's audio is muted. */
  muted: boolean;
}

/** A tab group shown as a colored pill in the tab strip. */
export interface TabGroup {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
}

export type DownloadStatus = 'progressing' | 'completed' | 'cancelled' | 'interrupted';

export interface DownloadState {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: DownloadStatus;
  paused: boolean;
}

export interface TabListState {
  tabs: TabState[];
  groups: TabGroup[];
  activeId: number | null;
}

export interface HistoryEntry {
  url: string;
  title: string;
  visitedAt: number;
  visits: number;
}

export interface BookmarkEntry {
  url: string;
  title: string;
  addedAt: number;
}

// Extension types come from the jaklyn-ext-compat package (see src/main/main.ts).
export type {
  CompatCapability,
  CompatReport,
  CompatStatus,
  ExtensionInfo,
  RegistryEntry,
} from 'jaklyn-ext-compat';

/** A toolbar action an installed extension provides. */
export interface ExtensionActionInfo {
  id: string;
  name: string;
  /** Data URL of the extension icon, if it has one. */
  icon: string | null;
  popupPath: string;
}

export interface InitState extends TabListState {
  downloads: DownloadState[];
  bookmarks: BookmarkEntry[];
}

/** API exposed to the chrome UI and the downloads panel by the preload script. */
export interface JaklynApi {
  getInitState(): Promise<InitState>;
  newTab(url?: string): Promise<void>;
  reopenClosedTab(): Promise<void>;
  closeTab(id: number): Promise<void>;
  activateTab(id: number): Promise<void>;
  navigate(url: string): Promise<void>;
  back(): Promise<void>;
  forward(): Promise<void>;
  reload(): Promise<void>;
  stop(): Promise<void>;
  popOutMedia(): Promise<void>;
  /** Warm up the connection to the current search engine. */
  preconnectSearch(): Promise<void>;
  printPage(): Promise<void>;
  zoomIn(): Promise<void>;
  zoomOut(): Promise<void>;
  zoomReset(): Promise<void>;
  togglePin(id: number): Promise<void>;
  setTabMuted(id: number, muted: boolean): Promise<void>;
  /** Menu of recently closed tabs at the given screen position. */
  showClosedTabsMenu(x: number, y: number): Promise<void>;
  openFind(): Promise<void>;
  findQuery(text: string, forward: boolean, findNext: boolean): Promise<void>;
  findStop(): Promise<void>;
  openDownloadsFolder(): Promise<void>;
  getDownloads(): Promise<DownloadState[]>;
  getHistory(): Promise<HistoryEntry[]>;
  clearHistory(): Promise<void>;
  clearBrowsingData(options: ClearDataOptions): Promise<void>;
  getBookmarks(): Promise<BookmarkEntry[]>;
  toggleBookmark(url: string, title: string): Promise<BookmarkEntry[]>;
  removeBookmark(url: string): Promise<BookmarkEntry[]>;
  togglePrivateMode(): Promise<void>;
  isPrivateMode(): Promise<boolean>;
  showTabMenu(tabId: number, x: number, y: number): Promise<void>;
  toggleGroup(groupId: string): Promise<void>;
  renameGroup(groupId: string, name: string): Promise<void>;
  getExtensions(): Promise<ExtensionInfo[]>;
  installExtension(source: string): Promise<ExtensionInfo>;
  pickExtensionFile(): Promise<ExtensionInfo | null>;
  pickExtensionFolder(): Promise<ExtensionInfo | null>;
  removeExtension(id: string): Promise<void>;
  setExtensionEnabled(id: string, enabled: boolean): Promise<void>;
  getExtensionActions(): Promise<ExtensionActionInfo[]>;
  openExtensionPopup(id: string): Promise<void>;
  getExtensionRegistry(): Promise<RegistryEntry[]>;
  installRegistryExtension(id: string): Promise<ExtensionInfo>;
  openRegistryExtension(id: string): Promise<void>;
  /** Absolute path of a dropped file (empty when unavailable). */
  getFilePath(file: File): string;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  getSearchEngines(): Promise<SearchEngine[]>;
  getCustomFont(): Promise<CustomFont | null>;
  uploadFont(name: string, data: ArrayBuffer): Promise<Settings>;
  removeCustomFont(): Promise<Settings>;
  uploadWallpaper(name: string, data: ArrayBuffer): Promise<Settings>;
  removeWallpaper(): Promise<Settings>;
  /** Upload custom start-page CSS (CSS only; stored as userData/start-page.css). */
  uploadStartPageCss(name: string, data: ArrayBuffer): Promise<Settings>;
  removeStartPageCss(): Promise<Settings>;
  toggleFullscreen(): Promise<void>;
  setOpenPanel(panel: PanelMode): Promise<void>;
  /** Save the setup choices and relaunch the browser. */
  finishSetup(patch: Partial<Settings>): Promise<void>;
  /** Mark setup as done with the current defaults and close it. */
  skipSetup(): Promise<void>;
  /** Reopen the setup wizard from settings. */
  openSetup(): Promise<void>;
  /** Confirm, wipe all Jaklyn profile data, then relaunch. */
  freshReset(): Promise<void>;
  /** Open the active page's source in a new tab. */
  viewSource(): Promise<void>;
  /** Pick a local file and open it as a tab. */
  openLocalFile(): Promise<void>;
  /** Toggle mobile device emulation for the active tab. */
  toggleMobileEmulation(): Promise<boolean>;
  /** Pretty-print the active page if it is JSON. */
  prettyPrintJson(): Promise<string>;
  openDownloadedFile(path: string): Promise<void>;
  showDownloadedFile(path: string): Promise<void>;
  pauseDownload(id: string): Promise<void>;
  resumeDownload(id: string): Promise<void>;
  cancelDownload(id: string): Promise<void>;
  onState(cb: (state: TabListState) => void): void;
  onDownloads(cb: (downloads: DownloadState[]) => void): void;
  onPanelState(cb: (panel: PanelMode) => void): void;
  onSettings(cb: (settings: Settings) => void): void;
  onBookmarks(cb: (bookmarks: BookmarkEntry[]) => void): void;
  onExtensions(cb: (extensions: ExtensionInfo[]) => void): void;
  onPrivateMode(cb: (isPrivate: boolean) => void): void;
  onFindResult(cb: (result: FindResult) => void): void;
  onFindFocus(cb: () => void): void;
  onFocusAddressBar(cb: () => void): void;
  onTabClosed(cb: () => void): void;
}
