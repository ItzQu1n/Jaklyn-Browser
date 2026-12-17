import { BrowserWindow, Session, WebContents, WebContentsView } from 'electron';
import {
  chromeInsets,
  ChromeLayout,
  TabListState,
  TabState,
} from '../shared/types';
import { toUrl } from './urls';

export interface TabManagerOptions {
  /** Absolute path to the local new-tab page. */
  startPage: string;
  onStateChanged: (state: TabListState) => void;
  onFocusAddressBar: () => void;
  /** Called when a tab navigates to a new page. */
  onVisit?: (url: string, title: string) => void;
  /** Called when a page's title becomes known or changes. */
  onTitleUpdated?: (url: string, title: string) => void;
  /** Called when the user presses F11 inside a page. */
  onToggleFullscreen?: () => void;
  /** Search URL prefix used when address bar input is not a URL. */
  getSearchUrl?: () => string;
  /** Query parameters for the local start page (accent color, search engine). */
  getStartPageQuery?: () => Record<string, string>;
  /** Preload script injected into each tab page (media overlay). */
  tabPreload?: string;
  /** Current chrome layout (toolbar/tab strip placement). */
  getChromeLayout?: () => ChromeLayout;
  /** Session for tab pages (defaults to the default session). */
  session?: Session;
  /** Called for Ctrl+Shift+N inside a page. */
  onNewPrivateWindow?: () => void;
  /** Called for Ctrl+D inside a page. */
  onToggleBookmark?: () => void;
  /** Called for Ctrl+F inside a page. */
  onFind?: () => void;
  /** Called for Ctrl+P inside a page. */
  onPrint?: () => void;
  /** Called for Ctrl+J inside a page. */
  onDownloads?: () => void;
  /** Receives find-in-page match counts. */
  onFoundInPage?: (result: { matches: number; activeMatchOrdinal: number }) => void;
  /** Per-site zoom persistence. */
  zoomStore?: { get(url: string): number; set(url: string, level: number): number };
}

interface Tab {
  id: number;
  view: WebContentsView;
  title: string;
  url: string;
  favicon: string | null;
  loading: boolean;
  pinned: boolean;
}

interface HistoryApi {
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): void;
  goForward(): void;
}

const POP_OUT_SCRIPT = `(() => {
  const videos = [...document.querySelectorAll('video')];
  if (!videos.length) return 'no-media';
  const playing = videos.find((v) => !v.paused && !v.ended);
  const target = playing || videos.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (document.pictureInPictureElement === target) return document.exitPictureInPicture();
  return target.requestPictureInPicture().catch(() => {});
})()`;

export class TabManager {
  private tabs = new Map<number, Tab>();
  private order: number[] = [];
  private activeId: number | null = null;
  private nextId = 1;

  constructor(
    private readonly win: BrowserWindow,
    private readonly opts: TabManagerOptions,
  ) {}

  getActiveId(): number | null {
    return this.activeId;
  }

  /** Info about the active tab, for bookmark shortcuts. */
  getActiveTabInfo(): { id: number; url: string; title: string } | null {
    const tab = this.activeTab();
    return tab ? { id: tab.id, url: tab.url, title: tab.title } : null;
  }

  /** Whether the given web contents belongs to one of this manager's tabs. */
  owns(wc: WebContents): boolean {
    for (const tab of this.tabs.values()) {
      if (tab.view.webContents === wc) return true;
    }
    return false;
  }

  getStates(): TabState[] {
    return this.order.map((id) => {
      const tab = this.tabs.get(id)!;
      const history = this.history(tab.view.webContents);
      return {
        id: tab.id,
        title: tab.title,
        url: tab.url,
        favicon: tab.favicon,
        loading: tab.loading,
        canGoBack: history.canGoBack(),
        canGoForward: history.canGoForward(),
        pinned: tab.pinned,
      };
    });
  }

  newTab(url?: string): void {
    const id = this.nextId++;
    const view = new WebContentsView({
      webPreferences: {
        preload: this.opts.tabPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        session: this.opts.session,
      },
    });

    const tab: Tab = { id, view, title: 'New Tab', url: '', favicon: null, loading: false, pinned: false };
    this.tabs.set(id, tab);
    this.order.push(id);
    // Index 0 keeps tab views below chrome overlays (e.g. the downloads panel).
    this.win.contentView.addChildView(view, 0);
    this.wireTab(tab);

    if (url) {
      void view.webContents.loadURL(toUrl(url, this.searchUrl()));
    } else {
      void view.webContents.loadFile(this.opts.startPage, {
        query: this.opts.getStartPageQuery?.(),
      });
    }

    this.activateTab(id);
  }

  closeTab(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;

    const index = this.order.indexOf(id);
    this.win.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    this.tabs.delete(id);
    this.order.splice(index, 1);

    if (this.order.length === 0) {
      this.activeId = null;
      this.emit();
      this.win.close();
      return;
    }

    if (this.activeId === id) {
      this.activeId = null;
      const nextId = this.order[Math.min(index, this.order.length - 1)];
      this.activateTab(nextId);
      return;
    }

    this.emit();
  }

  activateTab(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;

    if (this.activeId !== null && this.activeId !== id) {
      this.tabs.get(this.activeId)?.view.setVisible(false);
    }

    this.activeId = id;
    tab.view.setVisible(true);
    this.layout();
    tab.view.webContents.focus();
    this.emit();
  }

  navigate(url: string): void {
    const tab = this.activeTab();
    if (!tab) return;
    void tab.view.webContents.loadURL(toUrl(url, this.searchUrl()));
  }

  back(): void {
    const tab = this.activeTab();
    if (tab) this.history(tab.view.webContents).goBack();
  }

  forward(): void {
    const tab = this.activeTab();
    if (tab) this.history(tab.view.webContents).goForward();
  }

  reload(): void {
    this.activeTab()?.view.webContents.reload();
  }

  stop(): void {
    this.activeTab()?.view.webContents.stop();
  }

  /** Toggle Picture-in-Picture for the active tab's main video. */
  popOutMedia(): void {
    const tab = this.activeTab();
    if (!tab) return;
    void tab.view.webContents.executeJavaScript(POP_OUT_SCRIPT, true).catch(() => {});
  }

  /** In fullscreen the page covers the browser chrome as well. */
  layout(): void {
    const { width, height } = this.win.getContentBounds();

    let bounds = { x: 0, y: 0, width, height };
    if (!this.win.isFullScreen()) {
      const insets = chromeInsets(
        this.opts.getChromeLayout?.() ?? { toolbarPosition: 'top', tabStripPosition: 'top' },
      );
      bounds = {
        x: insets.left,
        y: insets.top,
        width: Math.max(0, width - insets.left - insets.right),
        height: Math.max(0, height - insets.top - insets.bottom),
      };
    }

    for (const tab of this.tabs.values()) {
      tab.view.setBounds(bounds);
    }
  }

  /** Pin/unpin a tab; pinned tabs move to the front of the strip. */
  togglePin(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    tab.pinned = !tab.pinned;
    if (tab.pinned) {
      const pinnedCount = this.order.filter((other) => other !== id && this.tabs.get(other)?.pinned).length;
      this.order = this.order.filter((other) => other !== id);
      this.order.splice(pinnedCount, 0, id);
    }
    this.emit();
  }

  /** Adjust the active tab's zoom: +1 in, -1 out, 0 reset. */
  zoom(delta: number): void {
    const tab = this.activeTab();
    if (!tab || !this.opts.zoomStore) return;
    const level = delta === 0 ? 0 : this.opts.zoomStore.get(tab.url) + delta;
    const applied = this.opts.zoomStore.set(tab.url, level);
    tab.view.webContents.setZoomLevel(applied);
  }

  findInPage(text: string, forward: boolean, findNext: boolean): void {
    const wc = this.activeTab()?.view.webContents;
    if (!wc) return;
    if (!text) {
      wc.stopFindInPage('clearSelection');
      return;
    }
    wc.findInPage(text, { forward, findNext });
  }

  stopFind(): void {
    this.activeTab()?.view.webContents.stopFindInPage('clearSelection');
  }

  printActivePage(): Promise<Buffer> | null {
    const wc = this.activeTab()?.view.webContents;
    if (!wc) return null;
    return wc.printToPDF({ printBackground: true });
  }

  /** Reload open start pages so they pick up new accent/search settings. */
  reloadStartPages(): void {
    for (const tab of this.tabs.values()) {
      if (!tab.url.startsWith('file://') || !tab.url.includes('start.html')) continue;
      void tab.view.webContents.loadFile(this.opts.startPage, {
        query: this.opts.getStartPageQuery?.(),
      });
    }
  }

  private searchUrl(): string {
    return this.opts.getSearchUrl?.() ?? 'https://duckduckgo.com/?q=';
  }

  private activeTab(): Tab | undefined {
    return this.activeId === null ? undefined : this.tabs.get(this.activeId);
  }

  private history(wc: WebContents): HistoryApi {
    const nav = (wc as unknown as { navigationHistory?: HistoryApi }).navigationHistory;
    if (nav) {
      return {
        canGoBack: () => nav.canGoBack(),
        canGoForward: () => nav.canGoForward(),
        goBack: () => nav.goBack(),
        goForward: () => nav.goForward(),
      };
    }
    return {
      canGoBack: () => wc.canGoBack(),
      canGoForward: () => wc.canGoForward(),
      goBack: () => wc.goBack(),
      goForward: () => wc.goForward(),
    };
  }

  private wireTab(tab: Tab): void {
    const wc = tab.view.webContents;

    wc.setWindowOpenHandler(({ url }) => {
      if (url) this.newTab(url);
      return { action: 'deny' };
    });

    wc.on('did-start-loading', () => {
      tab.loading = true;
      this.emit();
    });
    wc.on('did-stop-loading', () => {
      tab.loading = false;
      this.emit();
    });
    wc.on('page-title-updated', (_event, title) => {
      tab.title = title;
      this.opts.onTitleUpdated?.(tab.url, title);
      this.emit();
    });
    wc.on('page-favicon-updated', (_event, favicons) => {
      tab.favicon = favicons[0] ?? null;
      this.emit();
    });
    wc.on('did-navigate', (_event, url) => {
      tab.url = url;
      tab.favicon = null;
      wc.setZoomLevel(this.opts.zoomStore?.get(url) ?? 0);
      this.opts.onVisit?.(url, '');
      this.emit();
    });

    wc.on('found-in-page', (_event, result) => {
      this.opts.onFoundInPage?.({
        matches: result.matches,
        activeMatchOrdinal: result.activeMatchOrdinal,
      });
    });

    wc.on('did-navigate-in-page', (_event, url) => {
      tab.url = url;
      this.emit();
    });
    wc.on('did-fail-load', (_event, code, _desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3 = dismissed/aborted
      tab.loading = false;
      this.emit();
    });

    // HTML5 fullscreen requested by the page (e.g. a video player).
    wc.on('enter-html-full-screen', () => this.win.setFullScreen(true));
    wc.on('leave-html-full-screen', () => this.win.setFullScreen(false));

    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const ctrl = input.control || input.meta;
      const key = input.key.toLowerCase();

      if (input.key === 'F11') {
        event.preventDefault();
        this.opts.onToggleFullscreen?.();
      } else if (ctrl && input.shift && key === 'n') {
        event.preventDefault();
        this.opts.onNewPrivateWindow?.();
      } else if (ctrl && key === 'd') {
        event.preventDefault();
        this.opts.onToggleBookmark?.();
      } else if (ctrl && key === 'f') {
        event.preventDefault();
        this.opts.onFind?.();
      } else if (ctrl && key === 'p') {
        event.preventDefault();
        this.opts.onPrint?.();
      } else if (ctrl && key === 'j') {
        event.preventDefault();
        this.opts.onDownloads?.();
      } else if (ctrl && (key === '=' || key === '+')) {
        event.preventDefault();
        this.zoom(1);
      } else if (ctrl && key === '-') {
        event.preventDefault();
        this.zoom(-1);
      } else if (ctrl && key === '0') {
        event.preventDefault();
        this.zoom(0);
      } else if (ctrl && key === 't') {
        event.preventDefault();
        this.newTab();
      } else if (ctrl && key === 'w') {
        event.preventDefault();
        if (this.activeId !== null) this.closeTab(this.activeId);
      } else if (ctrl && key === 'l') {
        event.preventDefault();
        this.opts.onFocusAddressBar();
      } else if (ctrl && key === 'r') {
        event.preventDefault();
        this.reload();
      } else if (input.alt && input.key === 'ArrowLeft') {
        event.preventDefault();
        this.back();
      } else if (input.alt && input.key === 'ArrowRight') {
        event.preventDefault();
        this.forward();
      }
    });
  }

  private emit(): void {
    this.opts.onStateChanged({ tabs: this.getStates(), activeId: this.activeId });
  }
}
