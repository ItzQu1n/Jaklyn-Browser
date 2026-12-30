import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  BookmarkEntry,
  ClearDataOptions,
  CustomFont,
  DownloadState,
  FindResult,
  HistoryEntry,
  InitState,
  JaklynApi,
  ExtensionActionInfo,
  ExtensionInfo,
  PanelMode,
  RegistryEntry,
  SearchEngine,
  Settings,
  TabListState,
} from '../shared/types';

const api: JaklynApi = {
  getInitState: () => ipcRenderer.invoke('app:get-init') as Promise<InitState>,
  newTab: (url?: string) => ipcRenderer.invoke('tab:new', url) as Promise<void>,
  reopenClosedTab: () => ipcRenderer.invoke('tab:reopen') as Promise<void>,
  closeTab: (id: number) => ipcRenderer.invoke('tab:close', id) as Promise<void>,
  activateTab: (id: number) => ipcRenderer.invoke('tab:activate', id) as Promise<void>,
  navigate: (url: string) => ipcRenderer.invoke('nav:go', url) as Promise<void>,
  back: () => ipcRenderer.invoke('nav:back') as Promise<void>,
  forward: () => ipcRenderer.invoke('nav:forward') as Promise<void>,
  reload: () => ipcRenderer.invoke('nav:reload') as Promise<void>,
  stop: () => ipcRenderer.invoke('nav:stop') as Promise<void>,
  popOutMedia: () => ipcRenderer.invoke('media:popout') as Promise<void>,
  preconnectSearch: () => ipcRenderer.invoke('network:preconnect-search') as Promise<void>,
  printPage: () => ipcRenderer.invoke('page:print') as Promise<void>,
  zoomIn: () => ipcRenderer.invoke('zoom:in') as Promise<void>,
  zoomOut: () => ipcRenderer.invoke('zoom:out') as Promise<void>,
  zoomReset: () => ipcRenderer.invoke('zoom:reset') as Promise<void>,
  togglePin: (id: number) => ipcRenderer.invoke('tab:pin', id) as Promise<void>,
  setTabMuted: (id: number, muted: boolean) =>
    ipcRenderer.invoke('tab:mute', id, muted) as Promise<void>,
  showClosedTabsMenu: (x: number, y: number) =>
    ipcRenderer.invoke('tabs:closed-menu', x, y) as Promise<void>,
  openFind: () => ipcRenderer.invoke('find:open') as Promise<void>,
  findQuery: (text: string, forward: boolean, findNext: boolean) =>
    ipcRenderer.invoke('find:query', text, forward, findNext) as Promise<void>,
  findStop: () => ipcRenderer.invoke('find:stop') as Promise<void>,
  openDownloadsFolder: () => ipcRenderer.invoke('downloads:open-folder') as Promise<void>,
  getDownloads: () => ipcRenderer.invoke('downloads:get') as Promise<DownloadState[]>,
  getHistory: () => ipcRenderer.invoke('history:get') as Promise<HistoryEntry[]>,
  clearHistory: () => ipcRenderer.invoke('history:clear') as Promise<void>,
  clearBrowsingData: (options: ClearDataOptions) =>
    ipcRenderer.invoke('data:clear', options) as Promise<void>,
  getBookmarks: () => ipcRenderer.invoke('bookmarks:get') as Promise<BookmarkEntry[]>,
  toggleBookmark: (url: string, title: string) =>
    ipcRenderer.invoke('bookmarks:toggle', url, title) as Promise<BookmarkEntry[]>,
  removeBookmark: (url: string) =>
    ipcRenderer.invoke('bookmarks:remove', url) as Promise<BookmarkEntry[]>,
  togglePrivateMode: () => ipcRenderer.invoke('window:toggle-private') as Promise<void>,
  isPrivateMode: () => ipcRenderer.invoke('window:is-private') as Promise<boolean>,
  showTabMenu: (tabId: number, x: number, y: number) =>
    ipcRenderer.invoke('tab:menu', tabId, x, y) as Promise<void>,
  toggleGroup: (groupId: string) => ipcRenderer.invoke('group:toggle', groupId) as Promise<void>,
  getExtensions: () => ipcRenderer.invoke('extensions:get') as Promise<ExtensionInfo[]>,
  installExtension: (source: string) =>
    ipcRenderer.invoke('extensions:install', source) as Promise<ExtensionInfo>,
  pickExtensionFile: () =>
    ipcRenderer.invoke('extensions:pick-file') as Promise<ExtensionInfo | null>,
  pickExtensionFolder: () =>
    ipcRenderer.invoke('extensions:pick-folder') as Promise<ExtensionInfo | null>,
  removeExtension: (id: string) => ipcRenderer.invoke('extensions:remove', id) as Promise<void>,
  setExtensionEnabled: (id: string, enabled: boolean) =>
    ipcRenderer.invoke('extensions:enable', id, enabled) as Promise<void>,
  getExtensionActions: () =>
    ipcRenderer.invoke('extensions:actions') as Promise<ExtensionActionInfo[]>,
  openExtensionPopup: (id: string) =>
    ipcRenderer.invoke('extensions:popup', id) as Promise<void>,
  getExtensionRegistry: () =>
    ipcRenderer.invoke('extensions:registry') as Promise<RegistryEntry[]>,
  installRegistryExtension: (id: string) =>
    ipcRenderer.invoke('extensions:registry:install', id) as Promise<ExtensionInfo>,
  openRegistryExtension: (id: string) =>
    ipcRenderer.invoke('extensions:registry:open', id) as Promise<void>,
  getFilePath: (file: File) => webUtils.getPathForFile(file),
  renameGroup: (groupId: string, name: string) =>
    ipcRenderer.invoke('group:rename', groupId, name) as Promise<void>,
  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<Settings>,
  updateSettings: (patch: Partial<Settings>) =>
    ipcRenderer.invoke('settings:update', patch) as Promise<Settings>,
  getSearchEngines: () =>
    ipcRenderer.invoke('search-engines:get') as Promise<SearchEngine[]>,
  getCustomFont: () => ipcRenderer.invoke('settings:get-font') as Promise<CustomFont | null>,
  uploadFont: (name: string, data: ArrayBuffer) =>
    ipcRenderer.invoke('settings:upload-font', name, data) as Promise<Settings>,
  removeCustomFont: () => ipcRenderer.invoke('settings:remove-font') as Promise<Settings>,
  uploadWallpaper: (name: string, data: ArrayBuffer) =>
    ipcRenderer.invoke('settings:upload-wallpaper', name, data) as Promise<Settings>,
  removeWallpaper: () => ipcRenderer.invoke('settings:remove-wallpaper') as Promise<Settings>,
  uploadStartPageCss: (name: string, data: ArrayBuffer) =>
    ipcRenderer.invoke('settings:upload-css', name, data) as Promise<Settings>,
  removeStartPageCss: () => ipcRenderer.invoke('settings:remove-css') as Promise<Settings>,
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen') as Promise<void>,
  setOpenPanel: (panel: PanelMode) =>
    ipcRenderer.invoke('chrome:open-panel', panel) as Promise<void>,
  finishSetup: (patch: Partial<Settings>) =>
    ipcRenderer.invoke('setup:finish', patch) as Promise<void>,
  skipSetup: () => ipcRenderer.invoke('setup:skip') as Promise<void>,
  openSetup: () => ipcRenderer.invoke('setup:open') as Promise<void>,
  freshReset: () => ipcRenderer.invoke('settings:fresh-reset') as Promise<void>,
  viewSource: () => ipcRenderer.invoke('dev:view-source') as Promise<void>,
  openLocalFile: () => ipcRenderer.invoke('dev:open-file') as Promise<void>,
  toggleMobileEmulation: () => ipcRenderer.invoke('dev:toggle-emulation') as Promise<boolean>,
  prettyPrintJson: () => ipcRenderer.invoke('dev:pretty-json') as Promise<string>,
  openDownloadedFile: (savePath: string) =>
    ipcRenderer.invoke('downloads:open-file', savePath) as Promise<void>,
  showDownloadedFile: (savePath: string) =>
    ipcRenderer.invoke('downloads:show-file', savePath) as Promise<void>,
  pauseDownload: (id: string) => ipcRenderer.invoke('downloads:pause', id) as Promise<void>,
  resumeDownload: (id: string) => ipcRenderer.invoke('downloads:resume', id) as Promise<void>,
  cancelDownload: (id: string) => ipcRenderer.invoke('downloads:cancel', id) as Promise<void>,
  onState: (cb: (state: TabListState) => void) => {
    ipcRenderer.on('state:update', (_event, state: TabListState) => cb(state));
  },
  onDownloads: (cb: (downloads: DownloadState[]) => void) => {
    ipcRenderer.on('downloads:update', (_event, entries: DownloadState[]) => cb(entries));
  },
  onPanelState: (cb: (panel: PanelMode) => void) => {
    ipcRenderer.on('panel:state', (_event, panel: PanelMode) => cb(panel));
  },
  onSettings: (cb: (settings: Settings) => void) => {
    ipcRenderer.on('settings:update', (_event, settings: Settings) => cb(settings));
  },
  onBookmarks: (cb: (bookmarks: BookmarkEntry[]) => void) => {
    ipcRenderer.on('bookmarks:update', (_event, bookmarks: BookmarkEntry[]) => cb(bookmarks));
  },
  onExtensions: (cb: (extensions: ExtensionInfo[]) => void) => {
    ipcRenderer.on('extensions:update', (_event, extensions: ExtensionInfo[]) => cb(extensions));
  },
  onPrivateMode: (cb: (isPrivate: boolean) => void) => {
    ipcRenderer.on('window:private', (_event, isPrivate: boolean) => cb(isPrivate));
  },
  onFindResult: (cb: (result: FindResult) => void) => {
    ipcRenderer.on('find:result', (_event, result: FindResult) => cb(result));
  },
  onFindFocus: (cb: () => void) => {
    ipcRenderer.on('find:focus', () => cb());
  },
  onFocusAddressBar: (cb: () => void) => {
    ipcRenderer.on('shortcut:focus-address', () => cb());
  },
  onTabClosed: (cb: () => void) => {
    ipcRenderer.on('tab:closed', () => cb());
  },
};

contextBridge.exposeInMainWorld('jaklyn', api);
