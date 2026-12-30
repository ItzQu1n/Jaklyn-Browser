import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,

  MenuItemConstructorOptions,
  Session,
  session,
  WebContents,
  WebContentsView,
} from 'electron';
import * as fs from 'fs';
import * as https from 'https';
import * as path from 'path';
import { pathToFileURL } from 'url';
import {
  BOOKMARKS_PANEL_HEIGHT,
  BOOKMARKS_PANEL_WIDTH,
  chromeInsets,
  ChromeLayout,
  CLEAR_DATA_PANEL_HEIGHT,
  CLEAR_DATA_PANEL_WIDTH,
  ClearDataOptions,
  DEFAULT_FEATURES,
  DOWNLOADS_PANEL_HEIGHT,
  DOWNLOADS_PANEL_WIDTH,
  EXTENSIONS_PANEL_HEIGHT,
  EXTENSIONS_PANEL_WIDTH,
  EXTENSION_POPUP_HEIGHT,
  EXTENSION_POPUP_WIDTH,
  ExtensionActionInfo,
  ExtensionInfo,
  FeatureName,
  FIND_PANEL_HEIGHT,
  FIND_PANEL_WIDTH,
  HISTORY_PANEL_HEIGHT,
  HISTORY_PANEL_WIDTH,
  MENU_PANEL_HEIGHT,
  MENU_PANEL_WIDTH,
  PanelMode,
  SEARCH_ENGINES,
  SETTINGS_PANEL_HEIGHT,
  SETTINGS_PANEL_WIDTH,
  STORE_PANEL_HEIGHT,
  STORE_PANEL_WIDTH,
  Settings,
  featureEnabled,
  normalizeStartShortcuts,
  searchEngineById,
} from '../shared/types';
import { BookmarkStore } from './bookmarks';
import { buildPageContextMenu } from './context-menu';
import { DownloadManager } from './downloads';
import { wipeFreshResetData } from './fresh-reset';
import {
  ExtensionManager,
  parseRegistry,
  resolvePackageUrl,
  verifyPackage,
  verifyRegistrySignature,
} from 'jaklyn-ext-compat';
import { HistoryStore } from './history';
import { googleServiceFilterUrls, googleServicesSwitches, isGoogleServiceHost } from './privacy';
import { bridgeSocketPath, startBridge } from './bridge';
import type { Server } from 'net';
import { SessionStore } from './session-store';
import { SettingsStore } from './settings';
import { TabManager } from './tabs';
import { shouldConfirmClose } from './quit-guard';
import { ScrollStore } from './scroll';
import { ZoomStore } from './zoom';

interface AppWindow {
  win: BrowserWindow;
  tabs: TabManager;
  panelView: WebContentsView;
  panelMode: PanelMode;
  isPrivate: boolean;
  popupExtensionId: string | null;
  popupContentSize: { width: number; height: number } | null;
  /** True once the user confirmed closing this window past the quit guard. */
  closeConfirmed: boolean;
}

let settings: SettingsStore | null = null;
let history: HistoryStore | null = null;
let bookmarks: BookmarkStore | null = null;
let normalDownloads: DownloadManager | null = null;
let privateDownloads: DownloadManager | null = null;
let privateSession: Session | null = null;
let extensionManager: ExtensionManager | null = null;
let zoomStore: ZoomStore | null = null;
let scrollStore: ScrollStore | null = null;
let sessionStore: SessionStore | null = null;
const windowSessions = new Map<number, { urls: string[]; activeUrl: string | null }>();
let lastNormalDownloadCount = 0;
let lastPrivateDownloadCount = 0;
/** Guards against a double relaunch when the restart button fires twice. */
let restarting = false;
/** Local socket for AI tools, running only while the aiBridge feature is on. */
let bridgeServer: Server | null = null;

const windows = new Set<AppWindow>();

// A second copy would race the first one on settings.json and session.json,
// silently overwriting the other's changes. Only one instance may run.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const existing = [...windows][0];
    if (!existing) return;
    if (existing.win.isMinimized()) existing.win.restore();
    existing.win.focus();
  });
}

// Settings are read before app startup so privacy switches can be applied in time.
settings = new SettingsStore();
if (!settings.get().googleServices) {
  for (const [name, value] of googleServicesSwitches(false)) {
    if (value === undefined) app.commandLine.appendSwitch(name);
    else app.commandLine.appendSwitch(name, value);
  }
}

const PANEL_PAGES: Record<Exclude<PanelMode, 'none'>, string> = {
  downloads: 'downloads.html',
  history: 'history.html',
  settings: 'settings.html',
  bookmarks: 'bookmarks.html',
  find: 'find.html',
  menu: 'menu.html',
  extensions: 'extensions.html',
  'extension-popup': 'extensions.html',
  cleardata: 'cleardata.html',
  store: 'store.html',
  setup: 'setup.html',
};

const PANEL_SIZES: Record<Exclude<PanelMode, 'none'>, { width: number; height: number }> = {
  downloads: { width: DOWNLOADS_PANEL_WIDTH, height: DOWNLOADS_PANEL_HEIGHT },
  history: { width: HISTORY_PANEL_WIDTH, height: HISTORY_PANEL_HEIGHT },
  settings: { width: SETTINGS_PANEL_WIDTH, height: SETTINGS_PANEL_HEIGHT },
  bookmarks: { width: BOOKMARKS_PANEL_WIDTH, height: BOOKMARKS_PANEL_HEIGHT },
  find: { width: FIND_PANEL_WIDTH, height: FIND_PANEL_HEIGHT },
  menu: { width: MENU_PANEL_WIDTH, height: MENU_PANEL_HEIGHT },
  extensions: { width: EXTENSIONS_PANEL_WIDTH, height: EXTENSIONS_PANEL_HEIGHT },
  'extension-popup': { width: EXTENSION_POPUP_WIDTH, height: EXTENSION_POPUP_HEIGHT },
  cleardata: { width: CLEAR_DATA_PANEL_WIDTH, height: CLEAR_DATA_PANEL_HEIGHT },
  store: { width: STORE_PANEL_WIDTH, height: STORE_PANEL_HEIGHT },
  // The setup wizard covers the whole window; layoutPanel special-cases it.
  setup: { width: 0, height: 0 },
};

const preloadPath = (): string => path.join(__dirname, '../preload/preload.js');

const REGISTRY_URL =
  'https://raw.githubusercontent.com/ItzQu1n/jaklyn-ext-compat/main/registry/index.json';

// Public half of the registry signing key (the private key stays offline).
const REGISTRY_PUBLIC_KEY =
  process.env.JAKLYN_REGISTRY_PUBKEY ||
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAAd64VkmuLmqWK6SJyznxgtlAs7oEm8q94SIgpmW8DiY=
-----END PUBLIC KEY-----`;


async function fetchRegistry(): Promise<{
  baseUrl: string;
  entries: ReturnType<typeof parseRegistry>['extensions'];
}> {
  const response = await httpsGet(REGISTRY_URL);
  if (!response.ok) throw new Error(`Could not load the extension registry (${response.status})`);
  const indexJson = response.body.toString('utf8');

  const signatureResponse = await httpsGet(`${REGISTRY_URL}.sig`);
  if (!signatureResponse.ok) throw new Error('The extension registry is not signed');
  const signature = signatureResponse.body.toString('utf8').trim();
  if (!verifyRegistrySignature(indexJson, signature, REGISTRY_PUBLIC_KEY)) {
    throw new Error('The extension registry signature is invalid');
  }

  const index = parseRegistry(indexJson);
  return {
    baseUrl: REGISTRY_URL.slice(0, REGISTRY_URL.lastIndexOf('/') + 1),
    entries: index.extensions,
  };
}

async function installRegistryExtension(id: string): Promise<ExtensionInfo | undefined> {
  if (!extensionManager) return undefined;
  const { baseUrl, entries } = await fetchRegistry();
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry || entry.source !== 'native') {
    throw new Error('This extension is not hosted in the registry');
  }
  const packageUrl = resolvePackageUrl(entry, baseUrl);
  if (!packageUrl || !entry.sha256) throw new Error('Registry entry is incomplete');

  const response = await httpsGet(packageUrl);
  if (!response.ok) throw new Error(`Could not download the extension (${response.status})`);

  const data = response.body;
  if (!verifyPackage(data, entry.sha256)) {
    throw new Error('Extension package failed its integrity check');
  }

  const tempFile = path.join(app.getPath('temp'), `jaklyn-ext-${id}-${Date.now()}.zip`);
  fs.writeFileSync(tempFile, data);
  try {
    // Extension ids are path-derived, so an update must replace the old copy.
    const existing = extensionManager.list().find((extension) => extension.name === entry.name);
    if (existing) extensionManager.remove(existing.id);
    return await extensionManager.install(tempFile);
  } finally {
    fs.rmSync(tempFile, { force: true });
  }
}

function createWindow(): AppWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    title: 'Jaklyn Browser',
    backgroundColor: '#1e1f24',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const state: AppWindow = {
    win,
    tabs: undefined as unknown as TabManager,
    panelView: undefined as unknown as WebContentsView,
    panelMode: 'none',
    isPrivate: false,
    popupExtensionId: null,
    popupContentSize: null,
    closeConfirmed: false,
  };
  windows.add(state);

  state.tabs = new TabManager(win, {
    startPage: path.join(__dirname, '../renderer/start.html'),
    onStateChanged: (tabState) => {
      win.webContents.send('state:update', tabState);
      if (!state.isPrivate && can('sessionRestore') && sessionStore) {
        const urls = tabState.tabs
          .map((tab) => tab.url)
          .filter((url) => /^https?:/i.test(url));
        const activeUrl = tabState.tabs.find((tab) => tab.id === tabState.activeId)?.url ?? null;
        windowSessions.set(win.webContents.id, { urls, activeUrl });
        const all = [...windowSessions.values()];
        sessionStore.save({
          urls: all.flatMap((entry) => entry.urls),
          activeUrl,
        });
      }
    },
    onFocusAddressBar: () => {
      win.webContents.focus();
      win.webContents.send('shortcut:focus-address');
    },
    onVisit: (url, title) => {
      if (!state.isPrivate && can('history')) history?.visit(url, title);
    },
    onTitleUpdated: (url, title) => {
      if (!state.isPrivate && can('history')) history?.updateTitle(url, title);
    },
    onToggleFullscreen: () => toggleFullscreen(win),
    onTogglePrivateMode: () => togglePrivateMode(state),
    onToggleBookmark: () => toggleBookmarkForActiveTab(state),
    getSearchUrl: () => searchEngineById(currentSettings().searchEngine).searchUrl,
    getStartPageQuery: () => {
      const wallpaperPath = settings?.wallpaperPath();
      const cssPath = settings?.cssPath();
      return {
        accent: currentSettings().accentColor,
        search: searchEngineById(currentSettings().searchEngine).searchUrl,
        wallpaper: wallpaperPath ? pathToFileURL(wallpaperPath).toString() : '',
        // Empty string hides the tile row entirely (feature off).
        shortcuts: can('startShortcuts')
          ? JSON.stringify(currentSettings().startShortcuts)
          : '',
        // High-resolution favicon service, only when Google services are on.
        googleIcons: currentSettings().googleServices ? '1' : '0',
        theme: currentSettings().startPageTheme,
        css: cssPath ? pathToFileURL(cssPath).toString() : '',
      };
    },
    getChromeLayout: () => chromeLayout(),
    tabPreload: path.join(__dirname, '../preload/media-overlay.js'),
    zoomStore: can('zoomMemory') ? zoomStore ?? undefined : undefined,
    scrollStore: can('scrollMemory') ? scrollStore ?? undefined : undefined,
    isPrivate: () => state.isPrivate,
    onContextMenu: (params, wc) => {
      const template = buildPageContextMenu(params, {
        openLink: (url) => state.tabs.newTab(url),
        back: () => state.tabs.back(),
        forward: () => state.tabs.forward(),
        reload: () => state.tabs.reload(),
        popOutMedia: () => state.tabs.popOutMedia(),
        inspect: (x, y) => wc.inspectElement(x, y),
        replaceMisspelling: (word) => wc.replaceMisspelling(word),
        addToDictionary: (word) => wc.session.addWordToSpellCheckerDictionary(word),
        copyText: (text) => clipboard.writeText(text),
      });
      if (template.length === 0) return;
      const insets = win.isFullScreen() ? { top: 0, left: 0 } : chromeInsets(chromeLayout());
      Menu.buildFromTemplate(template).popup({
        window: win,
        x: insets.left + params.x,
        y: insets.top + params.y,
      });
    },
    onFind: () => openFind(state),
    onPrint: () => void printActivePage(state),
    onDownloads: () => {
      if (can('downloads')) setOpenPanel(state, 'downloads');
    },
    onTabClosed: () => win.webContents.send('tab:closed'),
    onFoundInPage: (result) => {
      if (state.panelMode === 'find') state.panelView.webContents.send('find:result', result);
    },
  });

  // The overlay panel (downloads/history/settings/bookmarks) floats above the page.
  state.panelView = new WebContentsView({
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.contentView.addChildView(state.panelView);
  state.panelView.setBackgroundColor('#26282f');
  state.panelView.setVisible(false);
  state.panelView.webContents.setWindowOpenHandler(({ url }) => {
    state.tabs.newTab(url);
    return { action: 'deny' };
  });
  state.panelView.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      // The setup wizard stays open until it is finished or skipped.
      if (state.panelMode === 'setup') return;
      setOpenPanel(state, 'none');
    }
  });
  void state.panelView.webContents.loadFile(path.join(__dirname, '../renderer/downloads.html'));

  const relayout = (): void => {
    state.tabs.layout();
    layoutPanel(state);
  };

  // Write the session out whenever the window closes, so a crash or a kill
  // after this point cannot lose the open tabs. With many tabs open, ask
  // first (U9) so one misclick cannot wipe the window.
  win.on('close', (event) => {
    sessionStore?.flush();
    if (state.closeConfirmed || restarting) return;
    const tabCount = state.tabs
      .getStates()
      .filter((tab) => /^https?:/i.test(tab.url)).length;
    if (!shouldConfirmClose(tabCount, can('quitGuard'))) return;
    event.preventDefault();
    void dialog
      .showMessageBox(win, {
        type: 'question',
        buttons: ['Close tabs', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Close Jaklyn?',
        message: `Close ${tabCount} tabs?`,
      })
      .then(({ response }) => {
        if (response === 0 && !win.isDestroyed()) {
          state.closeConfirmed = true;
          win.close();
        }
      })
      .catch(() => {});
  });

  win.on('resize', relayout);
  win.on('maximize', relayout);
  win.on('unmaximize', relayout);
  win.on('restore', relayout);
  win.on('enter-full-screen', () => {
    setOpenPanel(state, 'none');
    relayout();
  });
  win.on('leave-full-screen', relayout);

  // Some window managers don't deliver resize/fullscreen events reliably, so
  // re-layout whenever the window geometry or fullscreen state actually changes.
  let lastLayout = { width: 0, height: 0, fullscreen: false };
  const syncLayout = (): void => {
    if (win.isDestroyed()) return;
    const bounds = win.getContentBounds();
    const fullscreen = win.isFullScreen();
    if (
      bounds.width !== lastLayout.width ||
      bounds.height !== lastLayout.height ||
      fullscreen !== lastLayout.fullscreen
    ) {
      lastLayout = { width: bounds.width, height: bounds.height, fullscreen };
      relayout();
    }
  };
  const watchdog = setInterval(syncLayout, 100);
  win.on('closed', () => {
    clearInterval(watchdog);
    windows.delete(state);
  });

  void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  state.tabs.newTab();
  if (!currentSettings().setupComplete) setOpenPanel(state, 'setup');
  return state;
}

function toggleFullscreen(win: BrowserWindow): void {
  win.setFullScreen(!win.isFullScreen());
}

/** Switch the window between normal and private browsing. */
function togglePrivateMode(state: AppWindow): void {
  if (!can('privateMode')) return;
  const isPrivate = !state.isPrivate;
  state.isPrivate = isPrivate;
  state.tabs.setSession(isPrivate ? privateSession ?? undefined : undefined);

  // Leaving private mode wipes everything the private session kept in memory.
  if (!isPrivate && privateSession) {
    void privateSession.clearStorageData();
    void privateSession.clearCache();
  }

  state.win.webContents.send('window:private', isPrivate);
}

function showTabMenu(state: AppWindow, tabId: number, x: number, y: number): void {
  const tab = state.tabs.getTabInfo(tabId);
  if (!tab) return;

  const groupItems: MenuItemConstructorOptions[] = can('tabGroups')
    ? [
        { label: 'New group', click: () => state.tabs.createGroup(tabId) },
        ...state.tabs
          .getGroups()
          .filter((group) => group.id !== tab.groupId)
          .map((group) => ({
            label: `Add to "${group.name}"`,
            click: () => state.tabs.addToGroup(tabId, group.id),
          })),
        ...(tab.groupId
          ? [{ label: 'Remove from group', click: () => state.tabs.removeFromGroup(tabId) }]
          : []),
      ]
    : [];

  const template: MenuItemConstructorOptions[] = [
    { label: tab.pinned ? 'Unpin tab' : 'Pin tab', click: () => state.tabs.togglePin(tabId) },
    { label: 'Duplicate tab', click: () => state.tabs.duplicateTab(tabId) },
    ...groupItems,
    { type: 'separator' as const },
    { label: 'Close tab', click: () => state.tabs.closeTab(tabId) },
  ];

  Menu.buildFromTemplate(template).popup({
    window: state.win,
    x: Math.round(x),
    y: Math.round(y),
  });
}

function layoutPanel(state: AppWindow): void {
  const { win, panelView } = state;
  if (win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  if (state.panelMode === 'setup') {
    panelView.setBounds({ x: 0, y: 0, width, height });
    return;
  }
  const insets = win.isFullScreen()
    ? { top: 0, bottom: 0, left: 0, right: 0 }
    : chromeInsets(chromeLayout());
  const target = PANEL_SIZES[state.panelMode === 'none' ? 'downloads' : state.panelMode];

  let desiredWidth = target.width;
  let desiredHeight = target.height;
  if (state.panelMode === 'extension-popup' && state.popupContentSize) {
    // Honor the size the extension's popup asks for.
    desiredWidth = Math.max(240, Math.min(target.width, state.popupContentSize.width));
    desiredHeight = Math.max(120, Math.min(target.height, state.popupContentSize.height));
  }

  const panelWidth = Math.min(desiredWidth, Math.max(0, width - 20));
  const panelHeight = Math.min(
    desiredHeight,
    Math.max(0, height - insets.top - insets.bottom - 10),
  );
  // Sit under the toolbar when it is on top, above it when it is docked at the bottom.
  const y =
    insets.bottom > 0 ? Math.max(insets.top, height - insets.bottom - panelHeight) : insets.top;
  panelView.setBounds({ x: width - panelWidth - 10, y, width: panelWidth, height: panelHeight });
}

function setOpenPanel(state: AppWindow, mode: PanelMode, focus = true): void {
  const previous = state.panelMode;
  state.panelMode = mode;
  if (state.win.isDestroyed()) return;

  if (previous === 'find' && mode !== 'find') state.tabs.stopFind();

  if (mode !== 'none' && mode !== previous) {
    if (mode === 'extension-popup') {
      const action = extensionActions().find((entry) => entry.id === state.popupExtensionId);
      if (action) {
        state.popupContentSize = null;
        const contents = state.panelView.webContents;

        const measure = async (): Promise<void> => {
          if (state.win.isDestroyed() || state.panelMode !== 'extension-popup') return;
          try {
            const size = (await contents.executeJavaScript(`({
              width: document.body ? document.body.scrollWidth : document.documentElement.scrollWidth,
              height: document.body ? document.body.scrollHeight : document.documentElement.scrollHeight,
            })`)) as { width: number; height: number } | undefined;
            if (!size || typeof size.width !== 'number' || typeof size.height !== 'number') return;
            const previous = state.popupContentSize;
            state.popupContentSize = {
              width: Math.max(previous?.width ?? 0, size.width),
              height: Math.max(previous?.height ?? 0, size.height),
            };
            layoutPanel(state);
          } catch {
            // The popup navigated away while measuring.
          }
        };

        void contents
          .loadURL(`chrome-extension://${action.id}/${action.popupPath}`)
          .then(() => {
            void measure();
            // Popups often render late; measure again once they settled.
            setTimeout(() => void measure(), 800);
          })
          .catch(() => {});
      }
    } else {
      void state.panelView.webContents.loadFile(
        path.join(__dirname, '../renderer', PANEL_PAGES[mode]),
      );
    }
  }

  layoutPanel(state);
  state.panelView.setVisible(mode !== 'none');
  if (mode !== 'none' && focus) state.panelView.webContents.focus();
  state.win.webContents.send('panel:state', mode);
}

function openFind(state: AppWindow): void {
  if (!can('findBar')) return;
  if (state.panelMode === 'find') {
    state.panelView.webContents.send('find:focus');
    return;
  }
  setOpenPanel(state, 'find');
}

async function printActivePage(state: AppWindow): Promise<void> {
  const tab = state.tabs.getActiveTabInfo();
  const pdf = state.tabs.printActivePage();
  if (!tab || !pdf) return;

  const data = await pdf;
  const safeTitle = tab.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page';
  const result = await dialog.showSaveDialog(state.win, {
    title: 'Save page as PDF',
    defaultPath: `${safeTitle}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return;
  await fs.promises.writeFile(result.filePath, data);
}

/**
 * Plain HTTPS download. Registry traffic deliberately avoids Chromium's network
 * stack, which can crash while extensions are loaded.
 */
function httpsGet(
  url: string,
  redirects = 0,
): Promise<{ ok: boolean; status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('Too many redirects'));
      return;
    }

    const request = https.get(url, { timeout: 15000 }, (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location) {
        response.resume();
        httpsGet(new URL(location, url).toString(), redirects + 1).then(resolve, reject);
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 200 * 1024 * 1024) {
          request.destroy(new Error('Response is too large'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () =>
        resolve({ ok: status >= 200 && status < 300, status, body: Buffer.concat(chunks) }),
      );
      response.on('error', reject);
    });

    request.on('timeout', () =>
      request.destroy(new Error('The extension registry did not respond (network timeout)')),
    );
    request.on('error', reject);
  });
}

function extensionActions(): ExtensionActionInfo[] {
  const actions: ExtensionActionInfo[] = [];

  for (const extension of session.defaultSession.getAllExtensions()) {
    const manifest = extension.manifest as {
      action?: { default_popup?: string };
      browser_action?: { default_popup?: string };
      icons?: Record<string, string>;
    };
    const popupPath = manifest.action?.default_popup ?? manifest.browser_action?.default_popup;
    if (!popupPath) continue;
    actions.push({
      id: extension.id,
      name: extension.name,
      icon: readExtensionIcon(extension.path, manifest.icons),
      popupPath: popupPath.replace(/^\//, ''),
    });
  }

  return actions;
}

function readExtensionIcon(
  extensionPath: string,
  icons?: Record<string, string>,
): string | null {
  if (!icons) return null;

  const sizes = Object.keys(icons)
    .map(Number)
    .filter((size) => Number.isFinite(size))
    .sort((a, b) => b - a);

  for (const size of sizes) {
    try {
      const file = path.join(extensionPath, icons[String(size)]);
      const data = fs.readFileSync(file);
      const mime = path.extname(file).toLowerCase() === '.svg' ? 'image/svg+xml' : 'image/png';
      return `data:${mime};base64,${data.toString('base64')}`;
    } catch {
      // Try the next size.
    }
  }
  return null;
}

function openExtensionPopup(state: AppWindow, id: string): void {
  if (state.panelMode === 'extension-popup' && state.popupExtensionId === id) {
    setOpenPanel(state, 'none');
    return;
  }
  if (!extensionActions().some((action) => action.id === id)) return;
  state.popupExtensionId = id;
  setOpenPanel(state, 'extension-popup');
}

/** The window the bridge talks to: the focused one, else the first. */
function bridgeWindow(): AppWindow | undefined {
  return [...windows].find((state) => state.win.isFocused()) ?? [...windows][0];
}

function windowFor(sender: WebContents): AppWindow | undefined {
  for (const state of windows) {
    if (state.win.webContents === sender || state.panelView.webContents === sender) return state;
    if (state.tabs.owns(sender)) return state;
  }
  return undefined;
}

function downloadsFor(state: AppWindow | undefined): DownloadManager | null {
  if (state?.isPrivate) return privateDownloads;
  return normalDownloads;
}

function currentSettings(): Settings {
  return (
    settings?.get() ?? {
      topBarColor: '#26282f',
      accentColor: '#7cc4ff',
      fontFamily: 'system',
      customFontName: null,
      searchEngine: 'duckduckgo',
      toolbarPosition: 'top',
      tabStripPosition: 'top',
      bookmarksDisplay: 'panel',
      wallpaper: null,
      setupComplete: true,
      googleServices: true,
      features: DEFAULT_FEATURES,
      sessionRestoreAsk: false,
      startShortcuts: [],
      startPageTheme: 'clean',
      customCssName: null,
    }
  );
}

/** Whether an optional feature is enabled in the saved settings. */
const can = (name: FeatureName): boolean => featureEnabled(currentSettings().features, name);

function chromeLayout(): ChromeLayout {
  const values = currentSettings();
  return {
    toolbarPosition: values.toolbarPosition,
    tabStripPosition: can('verticalTabs') ? values.tabStripPosition : 'top',
    bookmarksBar:
      can('bookmarks') &&
      values.bookmarksDisplay !== 'panel' &&
      (bookmarks?.list().length ?? 0) > 0,
  };
}

function broadcastSettings(): void {
  if (!settings) return;
  const values = settings.get();
  for (const state of windows) {
    state.win.webContents.send('settings:update', values);
    state.panelView.webContents.send('settings:update', values);
    state.tabs.reloadStartPages();
    state.tabs.layout();
    layoutPanel(state);
  }
}

function broadcastExtensions(extensions: ExtensionInfo[]): void {
  for (const state of windows) {
    state.win.webContents.send('extensions:update', extensions);
    state.panelView.webContents.send('extensions:update', extensions);
  }
}

function broadcastBookmarks(): void {
  const entries = bookmarks?.list() ?? [];
  for (const state of windows) {
    state.win.webContents.send('bookmarks:update', entries);
    state.panelView.webContents.send('bookmarks:update', entries);
    // The bookmarks bar changes the page area.
    state.tabs.layout();
    layoutPanel(state);
  }
}

function toggleBookmarkForActiveTab(state: AppWindow): void {
  if (!can('bookmarks')) return;
  const info = state.tabs.getActiveTabInfo();
  if (!info) return;
  bookmarks?.toggle(info.url, info.title);
  broadcastBookmarks();
}

function broadcastDownloads(entries: ReturnType<DownloadManager['getEntries']>, isPrivate: boolean): void {
  const previousCount = isPrivate ? lastPrivateDownloadCount : lastNormalDownloadCount;
  const grew = entries.length > previousCount;
  if (isPrivate) lastPrivateDownloadCount = entries.length;
  else lastNormalDownloadCount = entries.length;

  const targets = [...windows].filter((state) => state.isPrivate === isPrivate);
  for (const state of targets) {
    state.win.webContents.send('downloads:update', entries);
    state.panelView.webContents.send('downloads:update', entries);
  }

  if (!grew) return;
  if (!can('downloads')) return;
  const target = targets.find((state) => state.win.isFocused()) ?? targets[0];
  if (target && target.panelMode === 'none') setOpenPanel(target, 'downloads', false);
}

function registerIpc(): void {
  ipcMain.handle('app:get-init', (event) => {
    const state = windowFor(event.sender);
    return {
      tabs: state?.tabs.getStates() ?? [],
      activeId: state?.tabs.getActiveId() ?? null,
      downloads: downloadsFor(state)?.getEntries() ?? [],
      bookmarks: bookmarks?.list() ?? [],
    };
  });

  ipcMain.handle('tab:new', (event, url?: string) => windowFor(event.sender)?.tabs.newTab(url));
  ipcMain.handle('tab:reopen', (event) => windowFor(event.sender)?.tabs.reopenClosedTab());
  ipcMain.handle('tab:close', (event, id: number) => windowFor(event.sender)?.tabs.closeTab(id));
  ipcMain.handle('tab:activate', (event, id: number) => windowFor(event.sender)?.tabs.activateTab(id));
  ipcMain.handle('nav:go', (event, url: string) => windowFor(event.sender)?.tabs.navigate(url));
  ipcMain.handle('nav:back', (event) => windowFor(event.sender)?.tabs.back());
  ipcMain.handle('nav:forward', (event) => windowFor(event.sender)?.tabs.forward());
  ipcMain.handle('nav:reload', (event) => windowFor(event.sender)?.tabs.reload());
  ipcMain.handle('nav:stop', (event) => windowFor(event.sender)?.tabs.stop());
  ipcMain.handle('media:popout', (event) => windowFor(event.sender)?.tabs.popOutMedia());
  ipcMain.handle('network:preconnect-search', (event) => {
    // Warm up DNS/TLS for the next search so Enter only waits for the page.
    const state = windowFor(event.sender);
    const target = state?.isPrivate ? privateSession : session.defaultSession;
    const searchUrl = searchEngineById(currentSettings().searchEngine).searchUrl;
    try {
      target?.preconnect({ url: new URL(searchUrl).origin, numSockets: 2 });
    } catch {
      // Invalid search URL: nothing to warm up.
    }
  });
  ipcMain.handle('page:print', (event) => {
    const state = windowFor(event.sender);
    if (state) void printActivePage(state);
  });
  ipcMain.handle('zoom:in', (event) => windowFor(event.sender)?.tabs.zoom(1));
  ipcMain.handle('zoom:out', (event) => windowFor(event.sender)?.tabs.zoom(-1));
  ipcMain.handle('zoom:reset', (event) => windowFor(event.sender)?.tabs.zoom(0));
  ipcMain.handle('tab:pin', (event, id: number) => windowFor(event.sender)?.tabs.togglePin(id));
  ipcMain.handle('tab:mute', (event, id: number, muted: boolean) =>
    windowFor(event.sender)?.tabs.setMuted(id, muted),
  );
  ipcMain.handle('tabs:closed-menu', (event, x: number, y: number) => {
    const state = windowFor(event.sender);
    if (!state) return;
    const closed = state.tabs.getClosedTabs().slice(0, 10);
    if (closed.length === 0) return;
    const template: MenuItemConstructorOptions[] = closed.map((entry, index) => ({
      label: entry.title || entry.url,
      click: () => state.tabs.reopenClosedTabAt(index),
    }));
    Menu.buildFromTemplate(template).popup({
      window: state.win,
      x: Math.round(x),
      y: Math.round(y),
    });
  });
  ipcMain.handle('find:query', (event, text: string, forward: boolean, findNext: boolean) =>
    windowFor(event.sender)?.tabs.findInPage(text, forward, findNext),
  );
  ipcMain.handle('find:stop', (event) => windowFor(event.sender)?.tabs.stopFind());
  ipcMain.handle('find:open', (event) => {
    const state = windowFor(event.sender);
    if (state) openFind(state);
  });

  ipcMain.handle('downloads:open-folder', () => normalDownloads?.openFolder());
  ipcMain.handle('downloads:get', (event) => downloadsFor(windowFor(event.sender))?.getEntries() ?? []);
  ipcMain.handle('downloads:open-file', (event, savePath: string) =>
    downloadsFor(windowFor(event.sender))?.openFile(savePath),
  );
  ipcMain.handle('downloads:show-file', (event, savePath: string) =>
    downloadsFor(windowFor(event.sender))?.showFile(savePath),
  );
  ipcMain.handle('downloads:pause', (event, id: string) =>
    downloadsFor(windowFor(event.sender))?.pause(id),
  );
  ipcMain.handle('downloads:resume', (event, id: string) =>
    downloadsFor(windowFor(event.sender))?.resume(id),
  );
  ipcMain.handle('downloads:cancel', (event, id: string) =>
    downloadsFor(windowFor(event.sender))?.cancel(id),
  );

  ipcMain.handle('history:get', () => history?.list() ?? []);
  ipcMain.handle('history:clear', () => history?.clear());
  ipcMain.handle('data:clear', async (_event, options: ClearDataOptions) => {
    if (options?.history) history?.clear();
    if (options?.downloads) {
      normalDownloads?.clearEntries();
      privateDownloads?.clearEntries();
    }
    if (options?.cookies || options?.cache) {
      const sessions = [session.defaultSession, privateSession].filter(
        (entry): entry is Session => !!entry,
      );
      for (const entry of sessions) {
        if (options.cookies) await entry.clearStorageData();
        if (options.cache) await entry.clearCache();
      }
    }
  });

  ipcMain.handle('bookmarks:get', () => bookmarks?.list() ?? []);
  ipcMain.handle('bookmarks:toggle', (_event, url: string, title: string) => {
    if (!can('bookmarks')) return bookmarks?.list() ?? [];
    const entries = bookmarks?.toggle(url, title);
    broadcastBookmarks();
    return entries;
  });
  ipcMain.handle('bookmarks:remove', (_event, url: string) => {
    const entries = bookmarks?.remove(url);
    broadcastBookmarks();
    return entries;
  });

  ipcMain.handle('extensions:get', () => extensionManager?.list() ?? []);
  ipcMain.handle('extensions:install', (_event, source: string) =>
    extensionManager?.install(source),
  );
  ipcMain.handle('extensions:pick-file', async (event) => {
    const state = windowFor(event.sender);
    if (!state) return null;
    const picked = await dialog.showOpenDialog(state.win, {
      title: 'Select an extension .zip or .crx',
      properties: ['openFile'],
      filters: [{ name: 'Extensions', extensions: ['zip', 'crx'] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    return extensionManager?.install(picked.filePaths[0]);
  });
  ipcMain.handle('extensions:pick-folder', async (event) => {
    const state = windowFor(event.sender);
    if (!state) return null;
    const picked = await dialog.showOpenDialog(state.win, {
      title: 'Select an extension folder',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    return extensionManager?.install(picked.filePaths[0]);
  });
  ipcMain.handle('extensions:remove', (_event, id: string) => extensionManager?.remove(id));
  ipcMain.handle('extensions:enable', (_event, id: string, enabled: boolean) =>
    extensionManager?.setEnabled(id, enabled),
  );
  ipcMain.handle('extensions:actions', () => extensionActions());
  ipcMain.handle('extensions:popup', (event, id: string) => {
    const state = windowFor(event.sender);
    if (state) openExtensionPopup(state, id);
  });
  ipcMain.handle('extensions:registry', async () => (await fetchRegistry()).entries);
  ipcMain.handle('extensions:registry:install', (_event, id: string) =>
    installRegistryExtension(id),
  );
  ipcMain.handle('extensions:registry:open', async (event, id: string) => {
    const state = windowFor(event.sender);
    const entry = (await fetchRegistry()).entries.find((candidate) => candidate.id === id);
    const target = entry?.downloadUrl ?? entry?.homepage;
    if (state && target) state.tabs.newTab(target);
  });

  // Only the start page itself may save tiles: the sender must be a tab
  // currently showing it (the preload bridge exists nowhere else).
  ipcMain.handle('start-shortcuts:set', (event, list: unknown) => {
    const state = windowFor(event.sender);
    if (!state || !state.tabs.isStartPageTab(event.sender)) {
      return settings?.get().startShortcuts ?? [];
    }
    const values = settings?.update({ startShortcuts: normalizeStartShortcuts(list) });
    broadcastSettings(); // also reloads every start page with the new list
    return values?.startShortcuts ?? [];
  });

  ipcMain.handle('settings:get', () => settings?.get());
  ipcMain.handle('search-engines:get', () => SEARCH_ENGINES);
  ipcMain.handle('settings:update', (_event, patch: Partial<Settings>) => {
    const values = settings?.update(patch);
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:get-font', () => settings?.getFont() ?? null);
  ipcMain.handle('settings:upload-font', (_event, name: string, data: ArrayBuffer) => {
    const values = settings?.saveFont(name, new Uint8Array(data));
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:remove-font', () => {
    const values = settings?.removeFont();
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:upload-wallpaper', (_event, name: string, data: ArrayBuffer) => {
    const values = settings?.saveWallpaper(name, new Uint8Array(data));
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:remove-wallpaper', () => {
    const values = settings?.removeWallpaper();
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:upload-css', (_event, name: string, data: ArrayBuffer) => {
    const values = settings?.saveCss(name, new Uint8Array(data));
    broadcastSettings();
    return values;
  });
  ipcMain.handle('settings:remove-css', () => {
    const values = settings?.removeCss();
    broadcastSettings();
    return values;
  });

  ipcMain.handle('window:toggle-fullscreen', (event) => {
    const state = windowFor(event.sender);
    if (state) toggleFullscreen(state.win);
  });
  ipcMain.handle('window:toggle-private', (event) => {
    const state = windowFor(event.sender);
    if (state) togglePrivateMode(state);
  });
  ipcMain.handle('window:is-private', (event) => windowFor(event.sender)?.isPrivate ?? false);
  ipcMain.handle('tab:menu', (event, tabId: number, x: number, y: number) => {
    const state = windowFor(event.sender);
    if (state) showTabMenu(state, tabId, x, y);
  });
  ipcMain.handle('group:toggle', (event, groupId: string) => {
    if (!can('tabGroups')) return;
    windowFor(event.sender)?.tabs.toggleGroup(groupId);
  });
  ipcMain.handle('group:rename', (event, groupId: string, name: string) => {
    if (!can('tabGroups')) return;
    windowFor(event.sender)?.tabs.renameGroup(groupId, name);
  });
  ipcMain.handle('chrome:open-panel', (event, mode: PanelMode) => {
    const state = windowFor(event.sender);
    if (state) setOpenPanel(state, mode);
  });

  ipcMain.handle('setup:finish', (_event, patch: Partial<Settings>) => {
    if (restarting) return;
    restarting = true;
    settings?.update({ ...patch, setupComplete: true });
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle('setup:skip', (event) => {
    settings?.update({ setupComplete: true });
    broadcastSettings();
    const state = windowFor(event.sender);
    if (state) setOpenPanel(state, 'none');
  });
  ipcMain.handle('setup:open', (event) => {
    const state = windowFor(event.sender);
    if (state) setOpenPanel(state, 'setup');
  });

  // Danger Zone: confirm in native dialog, wipe Jaklyn-owned profile data,
  // then relaunch. Only the settings panel may trigger this.
  ipcMain.handle('settings:fresh-reset', async (event) => {
    const state = windowFor(event.sender);
    if (!state || event.sender !== state.panelView.webContents || restarting) return;
    const choice = await dialog.showMessageBox(state.win, {
      type: 'warning',
      buttons: ['Cancel', 'Fresh reset'],
      defaultId: 0,
      cancelId: 0,
      title: 'Fresh reset?',
      message:
        'This permanently deletes your settings, session, scroll positions, zoom levels, history, bookmarks, extensions, fonts and wallpapers, then relaunches Jaklyn.',
    });
    if (choice.response !== 1) return;

    restarting = true;
    sessionStore?.clear();
    if (bridgeServer) {
      bridgeServer.close();
      bridgeServer = null;
    }
    wipeFreshResetData(app.getPath('userData'));
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('dev:view-source', (event) => windowFor(event.sender)?.tabs.viewSource());
  ipcMain.handle('dev:open-file', async (event) => {
    const state = windowFor(event.sender);
    if (!state) return;
    const picked = await dialog.showOpenDialog(state.win, {
      title: 'Open a local file',
      properties: ['openFile'],
    });
    if (picked.canceled || !picked.filePaths[0]) return;
    state.tabs.newTab(pathToFileURL(picked.filePaths[0]).toString());
  });
  ipcMain.handle(
    'dev:toggle-emulation',
    (event) => windowFor(event.sender)?.tabs.toggleMobileEmulation() ?? false,
  );
  ipcMain.handle(
    'dev:pretty-json',
    (event) => windowFor(event.sender)?.tabs.prettyPrintJson() ?? 'no-tab',
  );

  // Sent by the tab preload on real clicks in page content. Focus changes are
  // unreliable here (native popups can hand focus back to the page).
  // Sent by tab preloads as the page scrolls (scroll memory, U8).
  ipcMain.on('tab-scrolled', (event, y: unknown, url?: unknown) => {
    windowFor(event.sender)?.tabs.reportScroll(event.sender, y, url);
  });

  ipcMain.on('tab-page-clicked', (event) => {
    const state = windowFor(event.sender);
    if (state && state.panelMode !== 'none' && state.panelMode !== 'setup') {
      setOpenPanel(state, 'none');
    }
  });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

  history = new HistoryStore();
  bookmarks = new BookmarkStore();
  zoomStore = new ZoomStore();
  scrollStore = new ScrollStore(path.join(app.getPath('userData'), 'scroll.json'));
  sessionStore = new SessionStore(path.join(app.getPath('userData'), 'session.json'));

  normalDownloads = new DownloadManager((entries) => broadcastDownloads(entries, false));
  normalDownloads.init(session.defaultSession);

  privateSession = session.fromPartition('jaklyn-private');
  try {
    session.defaultSession.setSpellCheckerLanguages(['en-US']);
    privateSession.setSpellCheckerLanguages(['en-US']);
  } catch {
    // Spellcheck is unavailable in this environment.
  }
  privateDownloads = new DownloadManager((entries) => broadcastDownloads(entries, true));
  privateDownloads.init(privateSession);

  if (!currentSettings().googleServices) {
    for (const target of [session.defaultSession, privateSession]) {
      target.webRequest.onBeforeRequest({ urls: googleServiceFilterUrls() }, (details, callback) => {
        let blocked = false;
        try {
          blocked = isGoogleServiceHost(new URL(details.url).hostname);
        } catch {
          blocked = false;
        }
        callback({ cancel: blocked });
      });
    }
  }

  if (can('extensions')) {
    extensionManager = new ExtensionManager({
      extensionsDir: path.join(app.getPath('userData'), 'extensions'),
      stateFile: path.join(app.getPath('userData'), 'extensions.json'),
      load: async (dir) => (await session.defaultSession.loadExtension(dir)).id,
      unload: (id) => session.defaultSession.removeExtension(id),
      onChange: (extensions) => broadcastExtensions(extensions),
    });
    extensionManager.restore();
  }

  // Read the previous session before a window exists: opening one schedules a
  // save of the fresh session, which would otherwise overwrite the file first.
  const lastSession = can('sessionRestore') ? sessionStore.load() : null;

  registerIpc();
  const firstWindow = createWindow();

  if (can('aiBridge')) {
    try {
      bridgeServer = await startBridge(bridgeSocketPath(app.getPath('userData')), {
        status: () => {
          const state = bridgeWindow();
          const tabs = state?.tabs.getStates() ?? [];
          return {
            name: 'Jaklyn Browser',
            version: app.getVersion(),
            tabs: tabs.length,
            activeId: state?.tabs.getActiveId() ?? null,
          };
        },
        listTabs: () => bridgeWindow()?.tabs.getStates() ?? [],
        readTab: async (id) => (await bridgeWindow()?.tabs.readTab(id)) ?? null,
        openTab: (url) => bridgeWindow()?.tabs.newTab(url) ?? null,
        navigateTab: (id, url) => bridgeWindow()?.tabs.navigateTab(id, url),
        closeTab: (id) => bridgeWindow()?.tabs.closeTab(id),
        clickTab: async (id, selector) => (await bridgeWindow()?.tabs.clickTab(id, selector)) ?? 'no-tab',
        typeInTab: async (id, selector, text) =>
          (await bridgeWindow()?.tabs.typeInTab(id, selector, text)) ?? 'no-tab',
      });
    } catch (error) {
      console.error('Failed to start the AI bridge:', error);
    }
  }

  if (lastSession && currentSettings().sessionRestoreAsk) {
    const choice = await dialog.showMessageBox(firstWindow.win, {
      type: 'question',
      buttons: ['Restore tabs', 'Start fresh'],
      defaultId: 0,
      cancelId: 1,
      title: 'Restore your tabs?',
      message: `Jaklyn has ${lastSession.urls.length} tab(s) from your last session.`,
    });
    if (choice.response === 0) {
      firstWindow.tabs.restoreTabs(lastSession.urls, lastSession.activeUrl);
    } else {
      sessionStore.clear();
    }
  } else if (lastSession) {
    firstWindow.tabs.restoreTabs(lastSession.urls, lastSession.activeUrl);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (bridgeServer) {
    bridgeServer.close();
    bridgeServer = null;
    if (process.platform !== 'win32') {
      try {
        fs.rmSync(bridgeSocketPath(app.getPath('userData')), { force: true });
      } catch {
        // Nothing to clean up.
      }
    }
  }
  history?.flush();
  sessionStore?.flush();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
