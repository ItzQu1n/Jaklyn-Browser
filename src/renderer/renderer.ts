const api = window.jaklyn;

let tabs: TabState[] = [];
let activeId: number | null = null;
let bookmarks: BookmarkEntry[] = [];
let groups: TabGroup[] = [];
let addressFocused = false;
let openPanel: PanelMode = 'none';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const els = {
  tabs: $<HTMLDivElement>('tabs'),
  tabstrip: $<HTMLDivElement>('tabstrip'),
  tabCard: $<HTMLDivElement>('tab-card'),
  newTab: $<HTMLButtonElement>('new-tab'),
  back: $<HTMLButtonElement>('back'),
  forward: $<HTMLButtonElement>('forward'),
  reload: $<HTMLButtonElement>('reload'),
  addressForm: $<HTMLFormElement>('address-form'),
  loadingBar: $<HTMLDivElement>('loading-bar'),
  copyMarkdown: $<HTMLButtonElement>('copy-markdown'),
  address: $<HTMLInputElement>('address'),
  bookmarkBtn: $<HTMLButtonElement>('bookmark-btn'),
  extActions: $<HTMLDivElement>('ext-actions'),
  menuBtn: $<HTMLButtonElement>('menu-btn'),
  toast: $<HTMLDivElement>('toast'),
  toastUndo: $<HTMLButtonElement>('toast-undo'),
  bookmarksBar: $<HTMLDivElement>('bookmarks-bar'),
};

let bookmarksDisplay: BookmarkDisplay = 'panel';
let privateUi = false;
let features: FeatureSettings | undefined;
const featureOn = (name: FeatureName): boolean => features?.[name] !== false;

function updateBookmarksBar(): void {
  const visible = featureOn('bookmarks') && bookmarksDisplay !== 'panel' && bookmarks.length > 0;
  document.body.classList.toggle('bookmarks-bar', visible);
  els.bookmarksBar.classList.toggle('hidden', !visible);
  if (!visible) return;

  els.bookmarksBar.replaceChildren();
  for (const bookmark of bookmarks) {
    const item = document.createElement('button');
    item.className = 'bm-item';
    item.textContent = bookmark.title || bookmark.url;
    item.title = bookmark.url;
    item.addEventListener('click', () => void api.navigate(bookmark.url));
    els.bookmarksBar.append(item);
  }
}

let toastTimer: number | null = null;

function hideTabClosedToast(): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  els.toast.classList.add('hidden');
}

function showTabClosedToast(): void {
  els.toast.classList.remove('hidden');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastTimer = null;
    els.toast.classList.add('hidden');
  }, 5000);
}

function renderExtensionActions(actions: ExtensionActionInfo[]): void {
  if (!Array.isArray(actions)) return;
  els.extActions.replaceChildren();
  if (!featureOn('extensions')) return;

  for (const action of actions) {
    const button = document.createElement('button');
    button.className = 'nav-btn ext-btn';
    button.title = action.name;

    if (action.icon) {
      const img = document.createElement('img');
      img.src = action.icon;
      img.alt = '';
      button.append(img);
    } else {
      button.textContent = action.name.slice(0, 1).toUpperCase();
    }

    button.addEventListener('click', () => void api.openExtensionPopup(action.id));
    els.extActions.append(button);
  }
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

  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const renderedGroups = new Set<string>();
  const groupsOn = featureOn('tabGroups');

  for (const tab of tabs) {
    const group = groupsOn && tab.groupId ? groupsById.get(tab.groupId) : undefined;
    if (group) {
      if (!renderedGroups.has(group.id)) {
        renderedGroups.add(group.id);
        els.tabs.append(groupPill(group));
      }
      if (group.collapsed) continue;
    }

    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === activeId ? ' active' : '') + (tab.pinned ? ' pinned' : '');
    if (group) {
      el.classList.add('grouped');
      el.style.setProperty('--group-color', group.color);
    }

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

    if (tab.audible || tab.muted) {
      const audio = document.createElement('button');
      audio.className = 'audio-icon';
      audio.title = tab.muted ? 'Unmute tab' : 'Mute tab';
      audio.append(speakerIcon(tab.muted));
      audio.addEventListener('click', (event) => {
        event.stopPropagation();
        void api.setTabMuted(tab.id, !tab.muted);
      });
      el.append(audio);
    }

    el.addEventListener('mouseenter', () => showTabCard(tab, el));
    el.addEventListener('mouseleave', () => els.tabCard.classList.add('hidden'));
    el.addEventListener('click', () => void api.activateTab(tab.id));
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      void api.showTabMenu(tab.id, event.clientX, event.clientY);
    });
    el.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        void api.closeTab(tab.id);
      }
    });

    els.tabs.append(el);
  }

  // Show the loading bar if any tab is loading, hide it otherwise.
  const anyLoading = tabs.some((tab) => tab.loading);
  els.loadingBar.style.opacity = anyLoading ? '1' : '0';
}

function fallbackIcon(): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'favicon-fallback';
  span.textContent = '◍';
  return span;
}

function groupPill(group: TabGroup): HTMLElement {
  const pill = document.createElement('div');
  pill.className = 'group-pill' + (group.collapsed ? ' collapsed' : '');
  pill.style.setProperty('--group-color', group.color);
  pill.title = group.collapsed ? 'Expand group' : 'Collapse group (double-click to rename)';
  const name = document.createElement('span');
  name.textContent = group.name;
  pill.append(name);

  pill.addEventListener('click', () => void api.toggleGroup(group.id));
  pill.addEventListener('dblclick', (event) => {
    event.preventDefault();
    startRename(group, pill);
  });
  return pill;
}

function startRename(group: TabGroup, pill: HTMLElement): void {
  const input = document.createElement('input');
  input.className = 'group-rename';
  input.value = group.name;
  pill.replaceChildren(input);
  input.focus();
  input.select();

  let done = false;
  const commit = (): void => {
    if (done) return;
    done = true;
    void api.renameGroup(group.id, input.value);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      done = true;
      renderTabs();
    } else if (event.key === '/' && event.ctrlKey) {
      event.preventDefault();
      showCheatSheet();
    }
  });
  input.addEventListener('blur', commit);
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
  groups = state.groups ?? [];
  activeId = state.activeId;
  renderTabs();
  renderToolbar();
  updateWindowTitle();
}

/** The window title follows the active tab (and marks private windows). */
function updateWindowTitle(): void {
  const tab = activeTab();
  const base = tab && !isStartPage(tab.url) ? tab.title || tab.url : 'Jaklyn Browser';
  document.title = privateUi ? `Private - ${base}` : base;
}

function showCheatSheet(): void {
  const existing = document.getElementById('jaklyn-cheat-sheet');
  if (existing) {
    existing.remove();
    return;
  }
  // Build a simple cheat sheet listing the most-used keyboard shortcuts.
  const lines = [
    'Jaklyn Keyboard Shortcuts:',
    '',
    'Ctrl+T          New tab',
    'Ctrl+W          Close tab',
    'Ctrl+Shift+T    Reopen closed tab',
    'Ctrl+L          Focus address bar',
    'Ctrl+F          Find in page',
    'Ctrl+P          Print',
    'Ctrl+D          Bookmark page',
    'Ctrl+Shift+D    Bookmark all tabs',
    'Ctrl+Tab        Next tab',
    'Ctrl+Shift+Tab  Prev tab',
    '',
    'Press Ctrl+/ again to close this sheet.',
  ];
  const sheet = document.createElement('div');
  sheet.id = 'jaklyn-cheat-sheet';
  sheet.style.cssText = [
    'position: fixed',
    'top: 0; left: 0; right: 0; bottom: 0;',
    'background: rgba(0, 0, 0, 0.85);',
    'color: #e8e9ee;',
    'font-family: system-ui, sans-serif;',
    'font-size: 14px;',
    'padding: 20px;',
    'z-index: 1000;',
    'overflow: auto;',
  ].join('; ');
  sheet.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  document.body.appendChild(sheet);
  // Close on Esc or click outside.
  const khandler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      document.body.removeChild(sheet);
      document.removeEventListener('keydown', khandler);
      document.removeEventListener('click', mhandler);
    }
  };
  const mhandler = (e: MouseEvent) => {
    document.body.removeChild(sheet);
    document.removeEventListener('keydown', khandler);
    document.removeEventListener('click', mhandler);
  };
  document.addEventListener('keydown', khandler);
  document.addEventListener('click', mhandler);
}

function showTabCard(tab: TabState, anchor: HTMLElement): void {
  els.tabCard.replaceChildren();

  const title = document.createElement('div');
  title.className = 'tab-card-title';
  title.textContent = tab.title || 'New Tab';
  const url = document.createElement('div');
  url.className = 'tab-card-url';
  url.textContent = displayUrl(tab.url) || 'New Tab';
  els.tabCard.append(title, url);

  els.tabCard.classList.remove('hidden');

  // The chrome renderer draws under the tab views. With a left strip only the
  // strip itself is visible, so the card must fit inside it; otherwise it sits
  // under the tab, capped to the window. Text wraps inside either way.
  const rect = anchor.getBoundingClientRect();
  const stripLeft = document.body.classList.contains('tabs-left');
  const strip = els.tabstrip.getBoundingClientRect();
  const maxWidth = stripLeft
    ? Math.max(80, strip.width - 16)
    : Math.min(360, window.innerWidth - 16);
  els.tabCard.style.maxWidth = `${Math.round(maxWidth)}px`;

  const width = els.tabCard.offsetWidth;
  const height = els.tabCard.offsetHeight;
  const left = stripLeft
    ? Math.max(8, Math.min(rect.left, strip.width - width - 8))
    : Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const top = Math.max(
    8,
    Math.min(stripLeft ? rect.top : rect.bottom + 6, window.innerHeight - height - 8),
  );
  els.tabCard.style.left = `${Math.round(left)}px`;
  els.tabCard.style.top = `${Math.round(top)}px`;
}

/** Flat speaker icon: waves when playing, a cross when muted. */
function speakerIcon(muted: boolean): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');

  const speaker = document.createElementNS(NS, 'path');
  speaker.setAttribute('d', 'M2 6h2.5L8 3v10L4.5 10H2z');
  speaker.setAttribute('fill', 'currentColor');
  svg.append(speaker);

  const mark = document.createElementNS(NS, 'path');
  mark.setAttribute('fill', 'none');
  mark.setAttribute('stroke', 'currentColor');
  mark.setAttribute('stroke-width', '1.3');
  mark.setAttribute('stroke-linecap', 'round');
  mark.setAttribute('d', muted ? 'M10 6l4 4M14 6l-4 4' : 'M10 5.5a3.5 3.5 0 0 1 0 5');
  svg.append(mark);

  return svg;
}

/* ---------- events ---------- */

function setPrivateUi(isPrivate: boolean): void {
  privateUi = isPrivate;
  document.body.classList.toggle('private-window', isPrivate);
  updateWindowTitle();
}

void api.isPrivateMode().then(setPrivateUi);

els.newTab.addEventListener('click', () => void api.newTab());

// Right-click on the empty tab strip: the recently closed tabs.
els.tabstrip.addEventListener('contextmenu', (event) => {
  if ((event.target as HTMLElement).closest('.tab')) return;
  event.preventDefault();
  void api.showClosedTabsMenu(event.clientX, event.clientY);
});


els.tabstrip.addEventListener('dblclick', (event) => {
  // Double-click on the empty tab strip creates a new tab.
  const target = event.target as HTMLElement;
  if (target.closest('.tab')) return;
  void api.newTab();
});
els.back.addEventListener('click', () => void api.back());
els.forward.addEventListener('click', () => void api.forward());
els.bookmarkBtn.addEventListener('click', () => toggleActiveBookmark());
els.copyMarkdown.addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab || !/^https?:/.test(tab.url)) return;
  const title = tab.title || displayUrl(tab.url) || 'New Tab';
  const text = '[' + title + '](' + tab.url + ')';
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // fallback: use the deprecated clipboard API for older browsers
    const textArea = document.createElement('textarea');
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
  }
});
els.menuBtn.addEventListener('click', () => {
  void api.setOpenPanel(openPanel === 'menu' ? 'none' : 'menu');
});

els.reload.addEventListener('click', () => {
  const tab = activeTab();
  void (tab?.loading ? api.stop() : api.reload());
});

els.toastUndo.addEventListener('click', () => {
  hideTabClosedToast();
  void api.reopenClosedTab();
});

els.addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = els.address.value.trim();
  if (!value) return;
  void api.navigate(value);
  els.address.blur();
});

let lastPreconnect = 0;
function preconnectSearch(): void {
  const now = Date.now();
  if (now - lastPreconnect < 30000) return;
  lastPreconnect = now;
  void api.preconnectSearch();
}

els.address.addEventListener('focus', () => {
  addressFocused = true;
  els.address.select();
  preconnectSearch();
});

els.address.addEventListener('input', preconnectSearch);

els.address.addEventListener('blur', () => {
  addressFocused = false;
  renderToolbar();
});

document.addEventListener('click', (event) => {
  if (openPanel === 'none') return;
  const target = event.target as Node;
  if (!els.menuBtn.contains(target) && !els.extActions.contains(target)) {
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
    if (featureOn('privateMode')) void api.togglePrivateMode();
  } else if (ctrl && key === 'd') {
    event.preventDefault();
    if (featureOn('bookmarks')) toggleActiveBookmark();
  } else if (ctrl && key === 'f') {
    event.preventDefault();
    if (featureOn('findBar')) void api.openFind();
  } else if (ctrl && key === 'p') {
    event.preventDefault();
    void api.printPage();
  } else if (ctrl && key === 'j') {
    event.preventDefault();
    if (featureOn('downloads')) void api.setOpenPanel(openPanel === 'downloads' ? 'none' : 'downloads');
  } else if (ctrl && (key === '=' || key === '+')) {
    event.preventDefault();
    void api.zoomIn();
  } else if (ctrl && key === '-') {
    event.preventDefault();
    void api.zoomOut();
  } else if (ctrl && key === '0') {
    event.preventDefault();
    void api.zoomReset();
  } else if (ctrl && event.shiftKey && key === 't') {
    event.preventDefault();
    void api.reopenClosedTab();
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
  } else if (ctrl && event.key === '/') {
    event.preventDefault();
    showCheatSheet();
  } else if (event.key === 'Escape' && addressFocused) {
    els.address.blur();
  }
});

api.onState(applyState);

api.onPanelState((panel) => {
  openPanel = panel;
});

api.onPrivateMode(setPrivateUi);

api.onSettings((values) => {
  applySettings(values);
  refreshCustomFont(values);
});

api.onBookmarks((entries) => {
  bookmarks = entries;
  renderToolbar();
  updateBookmarksBar();
});

api.onExtensions(() => {
  void api.getExtensionActions().then(renderExtensionActions);
});

void api.getExtensionActions().then(renderExtensionActions);

api.onFocusAddressBar(() => els.address.focus());

api.onTabClosed(() => showTabClosedToast());

void api.getInitState().then((state) => {
  bookmarks = state.bookmarks ?? [];
  applyState(state);
  updateBookmarksBar();
});

void api.getSettings().then((values) => {
  applySettings(values);
  refreshCustomFont(values);
});

/* ---------- theming ---------- */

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

  features = values.features;
  document.body.classList.toggle('toolbar-bottom', values.toolbarPosition === 'bottom');
  document.body.classList.toggle(
    'tabs-left',
    featureOn('verticalTabs') && values.tabStripPosition === 'left',
  );
  document.body.classList.toggle('theme-clean', (values.startPageTheme ?? 'clean') === 'clean');

  els.bookmarkBtn.classList.toggle('hidden', !featureOn('bookmarks'));
  if (!featureOn('extensions')) els.extActions.replaceChildren();

  bookmarksDisplay = values.bookmarksDisplay ?? 'panel';
  updateBookmarksBar();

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
