import { app, BrowserWindow, ipcMain, Menu, WebContentsView } from 'electron';
import * as path from 'path';
import {
  chromeInsets,
  ChromeLayout,
  DOWNLOADS_PANEL_HEIGHT,
  DOWNLOADS_PANEL_WIDTH,
  HISTORY_PANEL_HEIGHT,
  HISTORY_PANEL_WIDTH,
  PanelMode,
  SEARCH_ENGINES,
  SETTINGS_PANEL_HEIGHT,
  SETTINGS_PANEL_WIDTH,
  Settings,
  searchEngineById,
} from '../shared/types';
import { DownloadManager } from './downloads';
import { HistoryStore } from './history';
import { SettingsStore } from './settings';
import { TabManager } from './tabs';

let win: BrowserWindow | null = null;
let tabs: TabManager | null = null;
let downloads: DownloadManager | null = null;
let history: HistoryStore | null = null;
let settings: SettingsStore | null = null;
let panelView: WebContentsView | null = null;
let panelMode: PanelMode = 'none';
let lastDownloadCount = 0;

const PANEL_PAGES: Record<Exclude<PanelMode, 'none'>, string> = {
  downloads: 'downloads.html',
  history: 'history.html',
  settings: 'settings.html',
};

const PANEL_SIZES: Record<Exclude<PanelMode, 'none'>, { width: number; height: number }> = {
  downloads: { width: DOWNLOADS_PANEL_WIDTH, height: DOWNLOADS_PANEL_HEIGHT },
  history: { width: HISTORY_PANEL_WIDTH, height: HISTORY_PANEL_HEIGHT },
  settings: { width: SETTINGS_PANEL_WIDTH, height: SETTINGS_PANEL_HEIGHT },
};

const preloadPath = (): string => path.join(__dirname, '../preload/preload.js');

function createWindow(): void {
  win = new BrowserWindow({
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
  Menu.setApplicationMenu(null);

  const window = win;

  tabs = new TabManager(window, {
    startPage: path.join(__dirname, '../renderer/start.html'),
    onStateChanged: (state) => window.webContents.send('state:update', state),
    onFocusAddressBar: () => {
      window.webContents.focus();
      window.webContents.send('shortcut:focus-address');
    },
    onVisit: (url, title) => history?.visit(url, title),
    onTitleUpdated: (url, title) => history?.updateTitle(url, title),
    onToggleFullscreen: () => toggleFullscreen(),
    getSearchUrl: () => searchEngineById(currentSettings().searchEngine).searchUrl,
    getStartPageQuery: () => ({
      accent: currentSettings().accentColor,
      search: searchEngineById(currentSettings().searchEngine).searchUrl,
    }),
    getChromeLayout: () => chromeLayout(),
    tabPreload: path.join(__dirname, '../preload/media-overlay.js'),
  });

  // The overlay panel (downloads/history) is its own view so it floats above the page.
  panelView = new WebContentsView({
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  window.contentView.addChildView(panelView);
  panelView.setBackgroundColor('#26282f');
  panelView.setVisible(false);
  void panelView.webContents.loadFile(path.join(__dirname, '../renderer/downloads.html'));

  downloads = new DownloadManager((entries) => {
    const grew = entries.length > lastDownloadCount;
    lastDownloadCount = entries.length;
    window.webContents.send('downloads:update', entries);
    panelView?.webContents.send('downloads:update', entries);
    if (grew && panelMode === 'none') setOpenPanel('downloads', false);
  });
  downloads.init();

  window.on('resize', () => relayout());
  window.on('maximize', () => relayout());
  window.on('unmaximize', () => relayout());
  window.on('restore', () => relayout());
  window.on('enter-full-screen', () => {
    setOpenPanel('none');
    relayout();
  });
  window.on('leave-full-screen', () => relayout());

  // Some window managers don't deliver resize/fullscreen events reliably, so
  // re-layout whenever the window geometry or fullscreen state actually changes.
  // Runs often enough that a missed event is corrected almost instantly.
  let lastLayout = { width: 0, height: 0, fullscreen: false };
  const syncLayout = (): void => {
    if (window.isDestroyed()) return;
    const bounds = window.getContentBounds();
    const fullscreen = window.isFullScreen();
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
  window.on('closed', () => clearInterval(watchdog));

  window.on('closed', () => {
    win = null;
    tabs = null;
    downloads = null;
    panelView = null;
    panelMode = 'none';
  });

  void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  tabs.newTab();
}

function relayout(): void {
  tabs?.layout();
  layoutPanel();
}

function toggleFullscreen(): void {
  if (!win) return;
  win.setFullScreen(!win.isFullScreen());
}

function layoutPanel(): void {
  if (!win || !panelView) return;
  const { width, height } = win.getContentBounds();
  const insets = win.isFullScreen()
    ? { top: 0, bottom: 0, left: 0, right: 0 }
    : chromeInsets(chromeLayout());
  const target = panelMode === 'none' ? PANEL_SIZES.downloads : PANEL_SIZES[panelMode];
  const panelWidth = Math.min(target.width, Math.max(0, width - 20));
  const panelHeight = Math.min(
    target.height,
    Math.max(0, height - insets.top - insets.bottom - 10),
  );
  // Sit under the toolbar when it is on top, above it when it is docked at the bottom.
  const y =
    insets.bottom > 0
      ? Math.max(insets.top, height - insets.bottom - panelHeight)
      : insets.top;
  panelView.setBounds({
    x: width - panelWidth - 10,
    y,
    width: panelWidth,
    height: panelHeight,
  });
}

function setOpenPanel(mode: PanelMode, focus = true): void {
  const previous = panelMode;
  panelMode = mode;
  if (!panelView) return;

  if (mode !== 'none' && mode !== previous) {
    void panelView.webContents.loadFile(
      path.join(__dirname, '../renderer', PANEL_PAGES[mode]),
    );
  }

  layoutPanel();
  panelView.setVisible(mode !== 'none');
  if (mode !== 'none' && focus) panelView.webContents.focus();
  win?.webContents.send('panel:state', mode);
}

function broadcastSettings(): void {
  if (!settings) return;
  const values = settings.get();
  win?.webContents.send('settings:update', values);
  panelView?.webContents.send('settings:update', values);
  tabs?.reloadStartPages();
  relayout();
}

function chromeLayout(): ChromeLayout {
  const values = currentSettings();
  return { toolbarPosition: values.toolbarPosition, tabStripPosition: values.tabStripPosition };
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
    }
  );
}

function registerIpc(): void {
  ipcMain.handle('app:get-init', () => ({
    tabs: tabs?.getStates() ?? [],
    activeId: tabs?.getActiveId() ?? null,
    downloads: downloads?.getEntries() ?? [],
  }));

  ipcMain.handle('tab:new', (_event, url?: string) => tabs?.newTab(url));
  ipcMain.handle('tab:close', (_event, id: number) => tabs?.closeTab(id));
  ipcMain.handle('tab:activate', (_event, id: number) => tabs?.activateTab(id));
  ipcMain.handle('nav:go', (_event, url: string) => tabs?.navigate(url));
  ipcMain.handle('nav:back', () => tabs?.back());
  ipcMain.handle('nav:forward', () => tabs?.forward());
  ipcMain.handle('nav:reload', () => tabs?.reload());
  ipcMain.handle('nav:stop', () => tabs?.stop());
  ipcMain.handle('media:popout', () => tabs?.popOutMedia());

  ipcMain.handle('downloads:open-folder', () => downloads?.openFolder());
  ipcMain.handle('downloads:get', () => downloads?.getEntries() ?? []);
  ipcMain.handle('history:get', () => history?.list() ?? []);
  ipcMain.handle('history:clear', () => history?.clear());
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
  ipcMain.handle('window:toggle-fullscreen', () => toggleFullscreen());
  ipcMain.handle('chrome:open-panel', (_event, mode: PanelMode) => setOpenPanel(mode));

  // Sent by the tab preload on real clicks in page content. Focus changes are
  // unreliable here (native popups can hand focus back to the page).
  ipcMain.on('tab-page-clicked', () => {
    if (panelMode !== 'none') setOpenPanel('none');
  });
  ipcMain.handle('downloads:open-file', (_event, savePath: string) => downloads?.openFile(savePath));
  ipcMain.handle('downloads:show-file', (_event, savePath: string) => downloads?.showFile(savePath));
  ipcMain.handle('downloads:pause', (_event, id: string) => downloads?.pause(id));
  ipcMain.handle('downloads:resume', (_event, id: string) => downloads?.resume(id));
  ipcMain.handle('downloads:cancel', (_event, id: string) => downloads?.cancel(id));
}

app.whenReady().then(() => {
  history = new HistoryStore();
  settings = new SettingsStore();
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  history?.flush();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
