// Extension store panel: browse the registry, install or update extensions.
(() => {
  const api = window.jaklyn;

  let entries: RegistryEntry[] = [];
  let installed: ExtensionInfo[] = [];
  let query = '';
  let category = 'All';

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    search: $<HTMLInputElement>('search'),
    categories: $<HTMLDivElement>('categories'),
    grid: $<HTMLDivElement>('grid'),
    error: $<HTMLDivElement>('error'),
    count: $<HTMLSpanElement>('count'),
  };

  function isNewer(candidate: string, current: string): boolean {
    const a = candidate.split('.').map((part) => parseInt(part, 10) || 0);
    const b = current.split('.').map((part) => parseInt(part, 10) || 0);
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const left = a[index] ?? 0;
      const right = b[index] ?? 0;
      if (left !== right) return left > right;
    }
    return false;
  }

  const installedFor = (entry: RegistryEntry): ExtensionInfo | undefined =>
    installed.find((extension) => extension.name === entry.name);

  const formatSize = (bytes?: number): string => {
    if (!bytes) return '';
    return bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
  };

  function showError(message: string): void {
    els.error.textContent = message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    els.error.classList.remove('hidden');
  }

  function install(entry: RegistryEntry): void {
    els.error.classList.add('hidden');
    void api
      .installRegistryExtension(entry.id)
      .then(() => api.getExtensions())
      .then((list) => {
        installed = list;
        render();
      })
      .catch((error: Error) => showError(error.message));
  }

  function renderCategories(): void {
    const categories = ['All', ...new Set(entries.flatMap((entry) => entry.categories ?? []))];
    els.categories.replaceChildren();
    for (const name of categories) {
      const chip = document.createElement('button');
      chip.className = 'chip' + (name === category ? ' active' : '');
      chip.textContent = name;
      chip.addEventListener('click', () => {
        category = name;
        renderCategories();
        render();
      });
      els.categories.append(chip);
    }
  }

  function card(entry: RegistryEntry): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'card';

    const head = document.createElement('div');
    head.className = 'head';

    const icon = document.createElement('span');
    icon.className = 'icon';
    if (entry.icon) {
      const image = document.createElement('img');
      image.src = entry.icon;
      image.alt = '';
      icon.append(image);
    } else {
      icon.textContent = entry.name.slice(0, 1).toUpperCase();
    }

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = entry.name;
    name.title = entry.name;

    const version = document.createElement('span');
    version.className = 'version';
    version.textContent = entry.version === 'latest' ? '' : `v${entry.version}`;

    const tag = document.createElement('span');
    tag.className = `tag ${entry.source}`;
    tag.textContent = entry.source;

    const license = document.createElement('span');
    license.className = 'license';
    license.textContent = entry.license ?? '';

    const action = document.createElement('button');
    action.className = 'action';
    const current = installedFor(entry);

    if (current) {
      if (entry.source === 'native' && isNewer(entry.version, current.version)) {
        action.textContent = 'Update';
        action.classList.add('primary');
        action.addEventListener('click', () => install(entry));
      } else {
        action.textContent = 'Installed';
        action.disabled = true;
      }
    } else if (entry.source === 'native') {
      action.textContent = 'Install';
      action.classList.add('primary');
      action.addEventListener('click', () => install(entry));
    } else {
      action.textContent = 'Open';
      action.addEventListener('click', () => void api.openRegistryExtension(entry.id));
    }

    head.append(icon, name, version, tag, license, action);

    const description = document.createElement('div');
    description.className = 'desc';
    description.textContent = entry.description;

    const metaParts = [
      formatSize(entry.size),
      (entry.categories ?? []).join(', '),
      (entry.permissions ?? []).slice(0, 4).join(', '),
    ].filter(Boolean);

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = metaParts.join(' · ');

    el.append(head, description, meta);
    return el;
  }

  function render(): void {
    const search = query.trim().toLowerCase();
    const filtered = entries.filter((entry) => {
      const matchesCategory = category === 'All' || (entry.categories ?? []).includes(category);
      const matchesSearch =
        !search ||
        entry.name.toLowerCase().includes(search) ||
        entry.description.toLowerCase().includes(search) ||
        (entry.categories ?? []).some((name) => name.toLowerCase().includes(search));
      return matchesCategory && matchesSearch;
    });

    els.count.textContent = `(${filtered.length})`;
    els.grid.replaceChildren();

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = entries.length === 0 ? 'The registry is empty.' : 'No matches.';
      els.grid.append(empty);
      return;
    }

    for (const entry of filtered) els.grid.append(card(entry));
  }

  els.search.addEventListener('input', () => {
    query = els.search.value;
    render();
  });

  $<HTMLButtonElement>('show-installed').addEventListener('click', () =>
    void api.setOpenPanel('extensions'),
  );

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  api.onExtensions((list) => {
    installed = list;
    render();
  });

  void api.getExtensions().then((list) => {
    installed = list;
    render();
  });

  void api
    .getExtensionRegistry()
    .then((list) => {
      entries = list;
      renderCategories();
      render();
    })
    .catch((error: Error) => showError(error.message));
})();
