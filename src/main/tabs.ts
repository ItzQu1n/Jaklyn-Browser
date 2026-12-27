import {
  BrowserWindow,
  ContextMenuParams,
  Session,
  WebContents,
  WebContentsView,
} from 'electron';
import {
  chromeInsets,
  ChromeLayout,
  TabGroup,
  TabListState,
  TabState,
} from '../shared/types';
import { toUrl } from './urls';
import { nextZoomLevel } from './zoom';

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
  onTogglePrivateMode?: () => void;
  /** Called for Ctrl+D inside a page. */
  onToggleBookmark?: () => void;
  /** Called for Ctrl+F inside a page. */
  onFind?: () => void;
  /** Called for Ctrl+P inside a page. */
  onPrint?: () => void;
  /** Called for Ctrl+J inside a page. */
  onDownloads?: () => void;
  /** Called when a web tab is closed and can be reopened. */
  onTabClosed?: (url: string) => void;
  /** Receives find-in-page match counts. */
  onFoundInPage?: (result: { matches: number; activeMatchOrdinal: number }) => void;
  /** Per-site zoom persistence. */
  zoomStore?: { get(url: string): number; set(url: string, level: number): number };
  /** Per-URL scroll position persistence. */
  scrollStore?: { get(url: string): number | undefined; set(url: string, y: number): void };
  /** Whether the owning window is currently private (nothing is remembered then). */
  isPrivate?: () => boolean;
  /** Called for right-clicks inside a page. */
  onContextMenu?: (params: ContextMenuParams, wc: WebContents) => void;
}

interface ClosedTab {
  url: string;
  title: string;
}

interface Tab {
  id: number;
  view: WebContentsView;
  title: string;
  url: string;
  favicon: string | null;
  loading: boolean;
  pinned: boolean;
  groupId: string | null;
  audible: boolean;
  muted: boolean;
  emulating: boolean;
}

const GROUP_COLORS = ['#7cc4ff', '#ff8a80', '#ffd180', '#b9f6ca', '#d1c4e9', '#ff80ab'];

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
  private session: Session | undefined;
  private groups = new Map<string, TabGroup>();
  private nextGroupId = 1;
  private closedTabs: ClosedTab[] = [];

  constructor(
    private readonly win: BrowserWindow,
    private readonly opts: TabManagerOptions,
  ) {
    this.session = opts.session;
  }

  getActiveId(): number | null {
    return this.activeId;
  }

  /** Info about the active tab, for bookmark shortcuts. */
  getActiveTabInfo(): { id: number; url: string; title: string } | null {
    const tab = this.activeTab();
    return tab ? { id: tab.id, url: tab.url, title: tab.title } : null;
  }

  /** Record a scroll position reported by a tab's preload. */
  reportScroll(wc: WebContents, y: unknown, url?: unknown): void {
    if (!this.opts.scrollStore || this.opts.isPrivate?.()) return;
    if (typeof y !== 'number' || !Number.isFinite(y) || y < 0) return;
    for (const tab of this.tabs.values()) {
      if (tab.view.webContents !== wc) continue;
      // Prefer the URL the reporting page itself supplied (a pagehide report
      // can land after the tab navigated); fall back to the tab's current URL.
      const key =
        typeof url === 'string' && /^https?:/i.test(url) && url.length <= 8192 ? url : tab.url;
      if (/^https?:/i.test(key)) this.opts.scrollStore.set(key, y);
      return;
    }
  }

  /** Whether a tab's web contents is showing the local start page. */
  isStartPageTab(wc: WebContents): boolean {
    for (const tab of this.tabs.values()) {
      if (tab.view.webContents === wc) {
        return tab.url.startsWith('file://') && tab.url.includes('start.html');
      }
    }
    return false;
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
        groupId: tab.groupId,
        audible: tab.audible,
        muted: tab.muted,
      };
    });
  }

  newTab(url?: string): number {
    const id = this.nextId++;
    const view = new WebContentsView({
      webPreferences: {
        preload: this.opts.tabPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        session: this.session,
      },
    });

    const tab: Tab = {
      id,
      view,
      title: 'New Tab',
      url: '',
      favicon: null,
      loading: false,
      pinned: false,
      groupId: null,
      audible: false,
      muted: false,
      emulating: false,
    };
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
    return id;
  }

  closeTab(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;

    const index = this.order.indexOf(id);
    if (/^https?:/i.test(tab.url)) {
      this.closedTabs.push({ url: tab.url, title: tab.title });
      if (this.closedTabs.length > 25) this.closedTabs.shift();
      this.opts.onTabClosed?.(tab.url);
    }
    this.destroyTab(id);
    this.order.splice(index, 1);
    this.cleanupGroups();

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
    if (tab.pinned && tab.groupId) {
      tab.groupId = null;
      this.cleanupGroups();
    }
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
    if (!tab) return;
    const wc = tab.view.webContents;
    const level = nextZoomLevel(wc.getZoomLevel(), this.opts.zoomStore?.get(tab.url), delta);
    const applied = this.opts.zoomStore ? this.opts.zoomStore.set(tab.url, level) : level;
    wc.setZoomLevel(applied);
  }

  /** Open the active page's source in a new tab. */
  viewSource(): void {
    const tab = this.activeTab();
    if (!tab || !/^https?:/i.test(tab.url)) return;
    this.newTab(`view-source:${tab.url}`);
  }

  /** Toggle mobile device emulation on the active tab; returns the new state. */
  toggleMobileEmulation(): boolean {
    const tab = this.activeTab();
    if (!tab) return false;
    const wc = tab.view.webContents;
    tab.emulating = !tab.emulating;
    if (tab.emulating) {
      wc.enableDeviceEmulation({
        screenPosition: 'mobile',
        screenSize: { width: 390, height: 844 },
        viewPosition: { x: 0, y: 0 },
        viewSize: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        scale: 1,
      });
    } else {
      wc.disableDeviceEmulation();
    }
    return tab.emulating;
  }

  /** Pretty-print the active page when it is raw JSON; returns what happened. */
  async prettyPrintJson(): Promise<string> {
    const tab = this.activeTab();
    if (!tab) return 'no-tab';
    const script = `(() => {
      const raw = document.body ? document.body.innerText : '';
      let data;
      try { data = JSON.parse(raw); } catch { return 'not-json'; }
      const pre = document.createElement('pre');
      pre.style.cssText = 'margin:0;padding:16px;white-space:pre-wrap;word-break:break-word;font:13px monospace;color:#e8e9ee;background:#16171b;min-height:100vh';
      pre.textContent = JSON.stringify(data, null, 2);
      document.body.replaceChildren(pre);
      return 'formatted';
    })()`;
    return String(await tab.view.webContents.executeJavaScript(script).catch(() => 'error'));
  }

  /** Navigate one tab (default: the active one), for AI tools. */
  navigateTab(id: number | undefined, url: string): void {
    const tab = id === undefined ? this.activeTab() : this.tabs.get(id);
    if (tab) void tab.view.webContents.loadURL(toUrl(url, this.searchUrl()));
  }

  /** Click the first element matching a CSS selector in a tab, for AI tools. */
  async clickTab(id: number | undefined, selector: string): Promise<string> {
    const tab = id === undefined ? this.activeTab() : this.tabs.get(id);
    if (!tab) return 'no-tab';
    const script = `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'not-found';
      el.scrollIntoView({ block: 'center' });
      el.click();
      return 'clicked';
    })()`;
    return String(
      await tab.view.webContents
        .executeJavaScript(script)
        .catch((error: Error) => `error: ${error.message}`),
    );
  }

  /** Type into the first element matching a CSS selector in a tab, for AI tools. */
  async typeInTab(id: number | undefined, selector: string, text: string): Promise<string> {
    const tab = id === undefined ? this.activeTab() : this.tabs.get(id);
    if (!tab) return 'no-tab';
    const script = `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'not-found';
      el.focus();
      const value = ${JSON.stringify(text)};
      if (el.isContentEditable) {
        el.textContent = value;
      } else {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, value); else el.value = value;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return 'typed';
    })()`;
    return String(
      await tab.view.webContents
        .executeJavaScript(script)
        .catch((error: Error) => `error: ${error.message}`),
    );
  }

  /** Title, URL and visible text of a tab (default: the active one), for AI tools. */
  async readTab(
    id?: number,
  ): Promise<{ id: number; title: string; url: string; text: string } | null> {
    const tab = id === undefined ? this.activeTab() : this.tabs.get(id);
    if (!tab) return null;
    const text = await tab.view.webContents
      .executeJavaScript('document.body ? document.body.innerText : ""')
      .catch(() => '');
    return { id: tab.id, title: tab.title, url: tab.url, text: String(text ?? '').slice(0, 20000) };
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

  /** Reopen the most recently closed tab (Ctrl+Shift+T). */
  reopenClosedTab(): void {
    const entry = this.closedTabs.pop();
    if (entry) this.newTab(entry.url);
  }

  /** Closed tabs, newest first, for the recently-closed menu. */
  getClosedTabs(): ClosedTab[] {
    return [...this.closedTabs].reverse();
  }

  /** Reopen one entry of getClosedTabs() by its index (newest first). */
  reopenClosedTabAt(index: number): void {
    const position = this.closedTabs.length - 1 - index;
    const entry = this.closedTabs[position];
    if (!entry) return;
    this.closedTabs.splice(position, 1);
    this.newTab(entry.url);
  }

  /** Open a copy of a tab right after the original and activate it. */
  duplicateTab(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    const index = this.order.indexOf(id);
    const before = new Set(this.tabs.keys());
    this.newTab(/^https?:/i.test(tab.url) ? tab.url : undefined);

    const created = [...this.tabs.keys()].find((other) => !before.has(other));
    if (created === undefined) return;
    this.order = this.order.filter((other) => other !== created);
    this.order.splice(index + 1, 0, created);
    this.emit();
  }

  /** Mute or unmute a tab's audio. */
  setMuted(id: number, muted: boolean): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    tab.view.webContents.setAudioMuted(muted);
    tab.muted = muted;
    this.emit();
  }

  /** Replace all tabs with a restored session. */
  restoreTabs(urls: string[], activeUrl: string | null): void {
    if (urls.length === 0) return;
    for (const id of [...this.order]) this.destroyTab(id);
    this.order = [];
    this.activeId = null;
    this.groups.clear();

    for (const url of urls) this.newTab(url);

    const activeIndex = activeUrl ? urls.indexOf(activeUrl) : -1;
    if (activeIndex >= 0) {
      const target = this.order[activeIndex];
      if (target !== undefined) this.activateTab(target);
    }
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

  /** Switch the session used by tabs (private mode), recreating all tabs. */
  setSession(session?: Session): void {
    this.session = session;
    this.groups.clear();
    for (const id of [...this.order]) this.destroyTab(id);
    this.order = [];
    this.activeId = null;
    this.newTab();
  }

  getTabInfo(id: number): { pinned: boolean; groupId: string | null } | null {
    const tab = this.tabs.get(id);
    return tab ? { pinned: tab.pinned, groupId: tab.groupId } : null;
  }

  createGroup(tabId: number): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const id = `group-${this.nextGroupId++}`;
    this.groups.set(id, {
      id,
      name: `Group ${this.nextGroupId - 1}`,
      color: GROUP_COLORS[(this.nextGroupId - 2) % GROUP_COLORS.length],
      collapsed: false,
    });
    this.assignGroup(tab, id);
    this.emit();
  }

  addToGroup(tabId: number, groupId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || !this.groups.has(groupId)) return;
    this.assignGroup(tab, groupId);
    this.emit();
  }

  removeFromGroup(tabId: number): void {
    const tab = this.tabs.get(tabId);
    if (!tab?.groupId) return;
    tab.groupId = null;
    this.cleanupGroups();
    this.emit();
  }

  toggleGroup(groupId: string): void {
    const group = this.groups.get(groupId);
    if (!group) return;
    group.collapsed = !group.collapsed;
    this.emit();
  }

  renameGroup(groupId: string, name: string): void {
    const group = this.groups.get(groupId);
    const trimmed = name.trim();
    if (!group || !trimmed) return;
    group.name = trimmed.slice(0, 40);
    this.emit();
  }

  private assignGroup(tab: Tab, groupId: string): void {
    tab.groupId = groupId;
    tab.pinned = false;

    const members = this.order.filter(
      (id) => id !== tab.id && this.tabs.get(id)?.groupId === groupId,
    );
    const last = members[members.length - 1];
    this.order = this.order.filter((id) => id !== tab.id);
    const index = last === undefined ? this.order.length : this.order.indexOf(last) + 1;
    this.order.splice(index, 0, tab.id);
  }

  private cleanupGroups(): void {
    for (const [id] of this.groups) {
      const used = [...this.tabs.values()].some((tab) => tab.groupId === id);
      if (!used) this.groups.delete(id);
    }
  }

  private destroyTab(id: number): void {
    const tab = this.tabs.get(id);
    if (!tab) return;
    this.win.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    this.tabs.delete(id);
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
    wc.on('audio-state-changed', () => {
      tab.audible = wc.isCurrentlyAudible();
      tab.muted = wc.isAudioMuted();
      this.emit();
    });
    wc.on('did-finish-load', () => {
      if (this.opts.isPrivate?.()) return;
      const y = this.opts.scrollStore?.get(tab.url);
      if (y && y > 0 && !wc.isDestroyed()) {
        void wc.executeJavaScript(`window.scrollTo(0, ${Math.round(y)})`).catch(() => {});
      }
    });

    wc.on('did-navigate', (_event, url) => {
      tab.url = url;
      tab.favicon = null;
      wc.setZoomLevel(this.opts.zoomStore?.get(url) ?? 0);
      this.opts.onVisit?.(url, '');
      this.emit();
    });

    wc.on('context-menu', (_event, params) => {
      // The start page handles right-clicks itself (shortcut tile editing).
      if (tab.url.startsWith('file://') && tab.url.includes('start.html')) return;
      this.opts.onContextMenu?.(params, wc);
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
        this.opts.onTogglePrivateMode?.();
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
      } else if (ctrl && input.shift && key === 't') {
        event.preventDefault();
        this.reopenClosedTab();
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

  getGroups(): TabGroup[] {
    return [...this.groups.values()];
  }

  private emit(): void {
    this.opts.onStateChanged({
      tabs: this.getStates(),
      groups: this.getGroups(),
      activeId: this.activeId,
    });
  }
}
