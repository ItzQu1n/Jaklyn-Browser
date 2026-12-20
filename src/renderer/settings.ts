// Settings panel: appearance options for the browser chrome.
(() => {
  const api = window.jaklyn;

  const FONTS: Array<{ value: string; label: string }> = [
    { value: 'system', label: 'System default' },
    { value: 'Arial', label: 'Arial' },
    { value: 'Helvetica', label: 'Helvetica' },
    { value: 'Verdana', label: 'Verdana' },
    { value: 'Tahoma', label: 'Tahoma' },
    { value: 'Trebuchet MS', label: 'Trebuchet MS' },
    { value: 'Segoe UI', label: 'Segoe UI' },
    { value: 'Roboto', label: 'Roboto' },
    { value: 'Ubuntu', label: 'Ubuntu' },
    { value: 'Noto Sans', label: 'Noto Sans' },
    { value: 'Georgia', label: 'Georgia' },
    { value: 'Times New Roman', label: 'Times New Roman' },
    { value: 'Courier New', label: 'Courier New' },
    { value: 'Consolas', label: 'Consolas' },
    { value: 'monospace', label: 'Monospace' },
  ];

  const DEFAULTS = {
    topBarColor: '#26282f',
    accentColor: '#7cc4ff',
    fontFamily: 'system',
    searchEngine: 'duckduckgo',
    toolbarPosition: 'top' as ToolbarPosition,
    tabStripPosition: 'top' as TabStripPosition,
    bookmarksDisplay: 'panel' as BookmarkDisplay,
  };

  let settings: Settings;
  let engines: SearchEngine[] = [];
  let pending: Partial<Settings> = {};
  let timer: number | null = null;

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    topbar: $<HTMLInputElement>('topbar-color'),
    accent: $<HTMLInputElement>('accent-color'),
    font: $<HTMLSelectElement>('font-family'),
    upload: $<HTMLInputElement>('font-upload'),
    fontName: $<HTMLSpanElement>('font-name'),
    removeFont: $<HTMLButtonElement>('remove-font'),
    wallpaperUpload: $<HTMLInputElement>('wallpaper-upload'),
    wallpaperName: $<HTMLSpanElement>('wallpaper-name'),
    removeWallpaper: $<HTMLButtonElement>('remove-wallpaper'),
    searchEngine: $<HTMLSelectElement>('search-engine'),
    toolbarPosition: $<HTMLSelectElement>('toolbar-position'),
    tabStripPosition: $<HTMLSelectElement>('tab-strip-position'),
    bookmarkDisplay: $<HTMLSelectElement>('bookmark-display'),
    reset: $<HTMLButtonElement>('reset'),
  };

  function buildFontOptions(): void {
    els.font.replaceChildren();
    for (const font of FONTS) {
      const option = document.createElement('option');
      option.value = font.value;
      option.textContent = font.label;
      els.font.append(option);
    }
    if (settings.customFontName) {
      const option = document.createElement('option');
      option.value = 'custom';
      option.textContent = `Custom: ${settings.customFontName}`;
      els.font.append(option);
    }
    els.font.value = settings.fontFamily;
  }

  function buildSearchEngineOptions(): void {
    els.searchEngine.replaceChildren();
    for (const engine of engines) {
      const option = document.createElement('option');
      option.value = engine.id;
      option.textContent = engine.name;
      els.searchEngine.append(option);
    }
    els.searchEngine.value = settings.searchEngine;
  }

  function render(): void {
    els.topbar.value = settings.topBarColor;
    els.accent.value = settings.accentColor;
    els.fontName.textContent = settings.customFontName ?? 'No custom font uploaded';
    els.removeFont.disabled = !settings.customFontName;
    els.wallpaperName.textContent = settings.wallpaper ?? 'No wallpaper';
    els.removeWallpaper.disabled = !settings.wallpaper;
    els.toolbarPosition.value = settings.toolbarPosition;
    els.tabStripPosition.value = settings.tabStripPosition;
    els.bookmarkDisplay.value = settings.bookmarksDisplay;
    buildFontOptions();
    buildSearchEngineOptions();
    document.documentElement.style.setProperty('--accent', settings.accentColor);
  }

  /** Batch rapid color-picker changes into one save. */
  function queueUpdate(patch: Partial<Settings>): void {
    pending = { ...pending, ...patch };
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      const update = pending;
      pending = {};
      void api.updateSettings(update).then((updated) => {
        settings = updated;
        render();
      });
    }, 200);
  }

  els.topbar.addEventListener('input', () => queueUpdate({ topBarColor: els.topbar.value }));
  els.accent.addEventListener('input', () => queueUpdate({ accentColor: els.accent.value }));
  els.font.addEventListener('change', () => queueUpdate({ fontFamily: els.font.value }));
  els.searchEngine.addEventListener('change', () =>
    queueUpdate({ searchEngine: els.searchEngine.value }),
  );
  els.toolbarPosition.addEventListener('change', () =>
    queueUpdate({ toolbarPosition: els.toolbarPosition.value as ToolbarPosition }),
  );
  els.tabStripPosition.addEventListener('change', () =>
    queueUpdate({ tabStripPosition: els.tabStripPosition.value as TabStripPosition }),
  );
  els.bookmarkDisplay.addEventListener('change', () =>
    queueUpdate({ bookmarksDisplay: els.bookmarkDisplay.value as BookmarkDisplay }),
  );

  els.upload.addEventListener('change', () => {
    const file = els.upload.files?.[0];
    if (!file) return;
    void file.arrayBuffer().then((data) =>
      api.uploadFont(file.name, data).then((updated) => {
        settings = updated;
        els.upload.value = '';
        render();
      }),
    );
  });

  els.removeFont.addEventListener('click', () => {
    void api.removeCustomFont().then((updated) => {
      settings = updated;
      render();
    });
  });

  els.wallpaperUpload.addEventListener('change', () => {
    const file = els.wallpaperUpload.files?.[0];
    if (!file) return;
    void file.arrayBuffer().then((data) =>
      api.uploadWallpaper(file.name, data).then((updated) => {
        settings = updated;
        els.wallpaperUpload.value = '';
        render();
      }),
    );
  });

  els.removeWallpaper.addEventListener('click', () => {
    void api.removeWallpaper().then((updated) => {
      settings = updated;
      render();
    });
  });

  els.reset.addEventListener('click', () => queueUpdate(DEFAULTS));

  // Settings tabs
  const tabButtons = [...document.querySelectorAll<HTMLButtonElement>('.tab-btn')];
  for (const button of tabButtons) {
    button.addEventListener('click', () => {
      for (const other of tabButtons) other.classList.toggle('active', other === button);
      for (const section of document.querySelectorAll<HTMLElement>('[data-tab-content]')) {
        section.classList.toggle('active', section.dataset.tabContent === button.dataset.tab);
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  void Promise.all([api.getSettings(), api.getSearchEngines()]).then(([values, list]) => {
    settings = values;
    engines = list;
    render();
  });
})();
