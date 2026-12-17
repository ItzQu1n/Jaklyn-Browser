const api = window.jaklyn;

let tabs: TabState[] = [];
let activeId: number | null = null;
let bookmarks: BookmarkEntry[] = [];
let addressFocused = false;
let openPanel: PanelMode = 'none';

const isPrivateWindow = new URLSearchParams(location.search).get('private') === '1';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const els = {
  tabs: $<HTMLDivElement>('tabs'),
  newTab: $<HTMLButtonElement>('new-tab'),
  privateBtn: $<HTMLButtonElement>('private-btn'),
  back: $<HTMLButtonElement>('back'),
  forward: $<HTMLButtonElement>('forward'),
  reload: $<HTMLButtonElement>('reload'),
  addressForm: $<HTMLFormElement>('address-form'),
  address: $<HTMLInputElement>('address'),
  bookmarkBtn: $<HTMLButtonElement>('bookmark-btn'),
  bookmarksBtn: $<HTMLButtonElement>('bookmarks-btn'),
  mediaBtn: $<HTMLButtonElement>('media-btn'),
  historyBtn: $<HTMLButtonElement>('history-btn'),
  downloadsBtn: $<HTMLButtonElement>('downloads-btn'),
  settingsBtn: $<HTMLButtonElement>('settings-btn'),
};

if (isPrivateWindow) {
  document.body.classList.add('private-window');
  document.title = 'Jaklyn Browser (Private)';
}

let loadedCustomFont: string | null = null;

function shade(hex: string, factor: number): string {
  const value = parseInt(hex.slice(1), 16);
  const r = Math.round(((value >> 16) & 0xff) * factor);
  const g = Math.round(((value >> 8) & 0xff) * factor);
  const b = Math.round((value & 0xff) * factor);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function applySettings(values: Settings): void {
  const root = document.documentElement.style;
  root.setProperty('--bg-raised', values.topBarColor);
  root.setProperty('--bg', shade(values.topBarColor, 0.85));
  root.setProperty('--accent', values.accentColor);

  document.body.classList.toggle('toolbar-bottom', values.toolbarPosition === 'bottom');
  document.body.classList.toggle('tabs-left', values.tabStripPosition === 'left');

  if (values.fontFamily === 'custom') {
    document.body.style.fontFamily = "'JaklynCustom', system-ui, sans-serif";
  } else if (values.fontFamily === 'system') {
    document.body.style.fontFamily = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  } else {
    document.body.style.fontFamily = `'${values.fontFamily}', system-ui, sans-serif`;
  }
}

async function applyCustomFont(font: CustomFont | null): Promise<void> {
  const key = font?.name ?? null;
  if (loadedCustomFont === key) return;
  loadedCustomFont = key;

  for (const face of [...document.fonts]) {
    if (face.family === 'JaklynCustom') document.fonts.delete(face);
  }
  if (!font) return;

  try {
    const face = new FontFace('JaklynCustom', `url("${font.dataUrl}")`);
    await face.load();
    document.fonts.add(face);
  } catch (error) {
    console.error('Failed to load custom font:', error);
  }
}

function refreshCustomFont(values: Settings): void {
  void api.getCustomFont().then((font) => {
    void applyCustomFont(values.fontFamily === 'custom' ? font : null);
  });
}

const activeTab = (): TabState | undefined => tabs.find((tab) => tab.id === activeId);

function toggleActiveBookmark(): void {
  const tab = activeTab();
  if (!tab || !/^https?:/.test(tab.url)) return;
  void api.toggleBookmark(tab.url, tab.title);
}

const isStartPage = (url: string): boolean => url.startsWith('file://');

function displayUrl(url: string): string {
  return isStartPage(url) ? '' : url;
}

/* ---------- rendering ---------- */

function renderTabs(): void {
  els.tabs.replaceChildren();

  for (const tab of tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === activeId ? ' active' : '') + (tab.pinned ? ' pinned' : '');

    if (tab.loading) {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      el.append(spinner);
    } else if (tab.favicon) {
      const img = document.createElement('img');
      img.className = 'favicon';
      img.src = tab.favicon;
      img.alt = '';
      img.onerror = () => img.replaceWith(fallbackIcon());
      el.append(img);
    } else {
      el.append(fallbackIcon());
    }

    if (!tab.pinned) {
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = isStartPage(tab.url) ? 'New Tab' : tab.title || displayUrl(tab.url) || 'New Tab';
      el.append(title);

      const close = document.createElement('button');
      close.className = 'close';
      close.title = 'Close tab (Ctrl+W)';
      close.textContent = '×';
      close.addEventListener('click', (event) => {
        event.stopPropagation();
        void api.closeTab(tab.id);
      });
      el.append(close);
    }

    el.addEventListener('click', () => void api.activateTab(tab.id));
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      void api.togglePin(tab.id);
    });
    el.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        void api.closeTab(tab.id);
      }
    });

    els.tabs.append(el);
  }
}

function fallbackIcon(): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'favicon-fallback';
  span.textContent = '◍';
  return span;
}

function renderToolbar(): void {
  const tab = activeTab();
  els.back.disabled = !tab?.canGoBack;
  els.forward.disabled = !tab?.canGoForward;
  els.reload.textContent = tab?.loading ? '×' : '⟳';
  els.reload.title = tab?.loading ? 'Stop loading' : 'Reload (Ctrl+R)';

  const starred = tab ? bookmarks.some((bookmark) => bookmark.url === tab.url) : false;
  els.bookmarkBtn.textContent = starred ? '★' : '☆';
  els.bookmarkBtn.title = starred ? 'Remove bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)';

  if (!addressFocused) {
    els.address.value = tab ? displayUrl(tab.url) : '';
  }
}

function applyState(state: TabListState): void {
  tabs = state.tabs;
  activeId = state.activeId;
  renderTabs();
  renderToolbar();
}

/* ---------- events ---------- */

els.newTab.addEventListener('click', () => void api.newTab());
els.privateBtn.addEventListener('click', () => void api.newPrivateWindow());

els.back.addEventListener('click', () => void api.back());
els.forward.addEventListener('click', () => void api.forward());
els.mediaBtn.addEventListener('click', () => void api.popOutMedia());
els.bookmarkBtn.addEventListener('click', () => toggleActiveBookmark());
els.bookmarksBtn.addEventListener('click', () => {
  void api.setOpenPanel(openPanel === 'bookmarks' ? 'none' : 'bookmarks');
});
els.reload.addEventListener('click', () => {
  const tab = activeTab();
  void (tab?.loading ? api.stop() : api.reload());
});

els.addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = els.address.value.trim();
  if (!value) return;
  void api.navigate(value);
  els.address.blur();
});

els.address.addEventListener('focus', () => {
  addressFocused = true;
  els.address.select();
});

els.address.addEventListener('blur', () => {
  addressFocused = false;
  renderToolbar();
});

els.downloadsBtn.addEventListener('click', () => {
  void api.setOpenPanel(openPanel === 'downloads' ? 'none' : 'downloads');
});

els.historyBtn.addEventListener('click', () => {
  void api.setOpenPanel(openPanel === 'history' ? 'none' : 'history');
});

els.settingsBtn.addEventListener('click', () => {
  void api.setOpenPanel(openPanel === 'settings' ? 'none' : 'settings');
});

document.addEventListener('click', (event) => {
  if (openPanel === 'none') return;
  const target = event.target as Node;
  if (
    !els.downloadsBtn.contains(target) &&
    !els.historyBtn.contains(target) &&
    !els.settingsBtn.contains(target) &&
    !els.bookmarksBtn.contains(target)
  ) {
    void api.setOpenPanel('none');
  }
});

document.addEventListener('keydown', (event) => {
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (event.key === 'F11') {
    event.preventDefault();
    void api.toggleFullscreen();
  } else if (ctrl && event.shiftKey && key === 'n') {
    event.preventDefault();
    void api.newPrivateWindow();
  } else if (ctrl && key === 'd') {
    event.preventDefault();
    toggleActiveBookmark();
  } else if (ctrl && key === 'f') {
    event.preventDefault();
    void api.openFind();
  } else if (ctrl && key === 'p') {
    event.preventDefault();
    void api.printPage();
  } else if (ctrl && (key === '=' || key === '+')) {
    event.preventDefault();
    void api.zoomIn();
  } else if (ctrl && key === '-') {
    event.preventDefault();
    void api.zoomOut();
  } else if (ctrl && key === '0') {
    event.preventDefault();
    void api.zoomReset();
  } else if (ctrl && key === 't') {
    event.preventDefault();
    void api.newTab();
  } else if (ctrl && key === 'w') {
    event.preventDefault();
    if (activeId !== null) void api.closeTab(activeId);
  } else if (ctrl && key === 'l') {
    event.preventDefault();
    els.address.focus();
  } else if (ctrl && key === 'r') {
    event.preventDefault();
    void api.reload();
  } else if (event.key === 'Escape' && addressFocused) {
    els.address.blur();
  }
});

api.onState(applyState);

api.onDownloads((entries) => {
  const hasActive = entries.some((entry) => entry.state === 'progressing');
  els.downloadsBtn.classList.toggle('has-items', hasActive);
});

api.onPanelState((panel) => {
  openPanel = panel;
});

api.onSettings((values) => {
  applySettings(values);
  refreshCustomFont(values);
});

api.onBookmarks((entries) => {
  bookmarks = entries;
  renderToolbar();
});

api.onFocusAddressBar(() => els.address.focus());

void api.getInitState().then((state) => {
  bookmarks = state.bookmarks ?? [];
  applyState(state);
  const hasActive = state.downloads.some((entry) => entry.state === 'progressing');
  els.downloadsBtn.classList.toggle('has-items', hasActive);
});

void api.getSettings().then((values) => {
  applySettings(values);
  refreshCustomFont(values);
});
