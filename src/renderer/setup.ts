// First-run setup wizard: Google services, search engine, appearance, features, summary.
(() => {
  const api = window.jaklyn;

  const STEPS = ['google', 'search', 'appearance', 'features', 'summary'] as const;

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

  const FEATURE_LABELS: Array<{ name: FeatureName; label: string; hint: string }> = [
    { name: 'tabGroups', label: 'Tab groups', hint: 'Colored groups of related tabs.' },
    { name: 'verticalTabs', label: 'Vertical tab strip', hint: 'Tabs on the left instead of the top.' },
    { name: 'sessionRestore', label: 'Session restore', hint: 'Reopen your tabs next time.' },
    { name: 'bookmarks', label: 'Bookmarks', hint: 'Save pages for later.' },
    { name: 'downloads', label: 'Downloads', hint: 'The downloads panel and its shortcuts.' },
    { name: 'history', label: 'History', hint: 'Remember the pages you visit.' },
    { name: 'extensions', label: 'Extensions', hint: 'Install Chromium extensions.' },
    { name: 'privateMode', label: 'Private mode', hint: 'A window that keeps nothing.' },
    { name: 'findBar', label: 'Find bar', hint: 'Search inside a page.' },
    { name: 'zoomMemory', label: 'Per-site zoom', hint: 'Remember zoom levels by site.' },
    { name: 'scrollMemory', label: 'Scroll memory', hint: 'Return to where you stopped scrolling.' },
    { name: 'quitGuard', label: 'Ask before closing many tabs', hint: 'Confirm when a window with 5+ tabs is closed.' },
    { name: 'startShortcuts', label: 'Start page shortcuts', hint: 'Favorite-site tiles on the new tab page.' },
    { name: 'aiBridge', label: 'AI tools bridge', hint: 'Let OpenCode read and drive this browser over a local socket.' },
    { name: 'devViewSource', label: 'View page source', hint: 'Open the source of the current page in a tab.' },
    { name: 'devLocalFiles', label: 'Open local files', hint: 'Open a file from disk as a tab.' },
    { name: 'devMobileEmulation', label: 'Mobile emulation', hint: 'Preview a page as a phone would render it.' },
    { name: 'devJsonViewer', label: 'JSON viewer', hint: 'Pretty-print raw JSON pages.' },
  ];

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    google: $<HTMLInputElement>('google-services'),
    search: $<HTMLSelectElement>('search-engine'),
    topbar: $<HTMLInputElement>('topbar-color'),
    accent: $<HTMLInputElement>('accent-color'),
    font: $<HTMLSelectElement>('font-family'),
    wallpaper: $<HTMLInputElement>('wallpaper-upload'),
    featureList: $<HTMLDivElement>('feature-list'),
    summary: $<HTMLUListElement>('summary-list'),
    back: $<HTMLButtonElement>('step-back'),
    next: $<HTMLButtonElement>('step-next'),
    skip: $<HTMLButtonElement>('skip'),
    finish: $<HTMLButtonElement>('finish'),
  };

  let settings: Settings;
  let engines: SearchEngine[] = [];
  let draft: Partial<Settings> = {};
  let step = 0;

  /** Saved settings with the wizard's unsaved choices on top. */
  function current(): Settings {
    return {
      ...settings,
      ...draft,
      features: { ...settings.features, ...(draft.features ?? {}) },
    };
  }

  function engineName(id: string): string {
    return engines.find((engine) => engine.id === id)?.name ?? id;
  }

  function renderSummary(): void {
    const values = current();
    const featuresOff = FEATURE_LABELS.filter((feature) => !values.features[feature.name]).map(
      (feature) => feature.label,
    );

    const items: Array<[string, string]> = [
      ['Google services', values.googleServices ? 'On' : 'Off'],
      ['Search engine', engineName(values.searchEngine)],
      [
        'Appearance',
        `${values.fontFamily === 'system' ? 'System font' : values.fontFamily} · ${values.topBarColor}`,
      ],
      ['Features', featuresOff.length === 0 ? 'All on' : `Off: ${featuresOff.join(', ')}`],
    ];

    els.summary.replaceChildren();
    for (const [label, value] of items) {
      const item = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = label;
      item.append(strong, document.createTextNode(` · ${value}`));
      els.summary.append(item);
    }
  }

  function showStep(index: number): void {
    step = Math.max(0, Math.min(index, STEPS.length - 1));
    const active = STEPS[step];

    for (const section of document.querySelectorAll<HTMLElement>('[data-step]')) {
      section.classList.toggle('active', section.dataset.step === active);
    }
    const dots = [...document.querySelectorAll<HTMLElement>('#progress .dot')];
    dots.forEach((dot, i) => dot.classList.toggle('active', i <= step));

    els.back.disabled = step === 0;
    els.next.classList.toggle('hidden', step === STEPS.length - 1);
    if (active === 'summary') renderSummary();
  }

  function buildSearchOptions(): void {
    els.search.replaceChildren();
    for (const engine of engines) {
      const option = document.createElement('option');
      option.value = engine.id;
      option.textContent = engine.name;
      els.search.append(option);
    }
    els.search.value = settings.searchEngine;
  }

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

  function buildFeatureList(): void {
    els.featureList.replaceChildren();
    for (const feature of FEATURE_LABELS) {
      const row = document.createElement('div');
      row.className = 'row';

      const label = document.createElement('label');
      label.htmlFor = `feature-${feature.name}`;
      label.textContent = feature.label;
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = feature.hint;
      label.append(hint);

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `feature-${feature.name}`;
      input.dataset.feature = feature.name;
      input.checked = settings.features[feature.name];
      input.addEventListener('change', () => {
        draft = {
          ...draft,
          features: { ...current().features, [feature.name]: input.checked },
        };
      });

      row.append(label, input);
      els.featureList.append(row);
    }
  }

  els.next.addEventListener('click', () => showStep(step + 1));
  els.back.addEventListener('click', () => showStep(step - 1));
  els.skip.addEventListener('click', () => void api.skipSetup());
  els.finish.addEventListener('click', () => void api.finishSetup(draft));

  els.google.addEventListener('change', () => {
    draft = { ...draft, googleServices: els.google.checked };
  });
  els.search.addEventListener('change', () => {
    draft = { ...draft, searchEngine: els.search.value };
  });
  els.topbar.addEventListener('input', () => {
    draft = { ...draft, topBarColor: els.topbar.value };
  });
  els.accent.addEventListener('input', () => {
    draft = { ...draft, accentColor: els.accent.value };
  });
  els.font.addEventListener('change', () => {
    draft = { ...draft, fontFamily: els.font.value };
  });
  els.wallpaper.addEventListener('change', () => {
    const file = els.wallpaper.files?.[0];
    if (!file) return;
    void file.arrayBuffer().then((data) => {
      void api.uploadWallpaper(file.name, data);
      els.wallpaper.value = '';
    });
  });

  void Promise.all([api.getSettings(), api.getSearchEngines()]).then(([values, list]) => {
    settings = values;
    engines = list;
    els.google.checked = settings.googleServices;
    els.topbar.value = settings.topBarColor;
    els.accent.value = settings.accentColor;
    buildSearchOptions();
    buildFontOptions();
    buildFeatureList();
    showStep(0);
  });
})();
