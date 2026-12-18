// Extensions panel: install, inspect and manage loaded extensions.
(() => {
  const api = window.jaklyn;

  let extensions: ExtensionInfo[] = [];
  let registry: RegistryEntry[] = [];

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    installFile: $<HTMLButtonElement>('install-file'),
    installFolder: $<HTMLButtonElement>('install-folder'),
    list: $<HTMLDivElement>('list'),
    error: $<HTMLDivElement>('error'),
    dropzone: $<HTMLDivElement>('dropzone'),
    available: $<HTMLDivElement>('available'),
  };

  function showError(message: string): void {
    els.error.textContent = message;
    els.error.classList.remove('hidden');
  }

  function clearError(): void {
    els.error.classList.add('hidden');
    els.error.textContent = '';
  }

  function runInstall(promise: Promise<ExtensionInfo | null | undefined>): void {
    clearError();
    promise
      .then((info) => {
        if (info) void refresh();
      })
      .catch((error: Error) => showError(error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));
  }

  function refresh(): Promise<void> {
    return api.getExtensions().then((list) => {
      extensions = list;
      render();
    });
  }

  function renderRegistry(): void {
    els.available.replaceChildren();

    if (registry.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nothing in the registry.';
      els.available.append(empty);
      return;
    }

    const installedNames = new Set(extensions.map((info) => info.name));

    for (const entry of registry) {
      const card = document.createElement('div');
      card.className = 'extension';

      const row = document.createElement('div');
      row.className = 'row';

      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = entry.name;
      name.title = entry.name;

      const tag = document.createElement('span');
      tag.className = `tag ${entry.source}`;
      tag.textContent = entry.source;

      const license = document.createElement('span');
      license.className = 'license';
      license.textContent = entry.license ?? '';

      const action = document.createElement('button');
      action.className = 'action';
      const installed = installedNames.has(entry.name);

      if (installed) {
        action.textContent = 'Installed';
        action.disabled = true;
      } else if (entry.source === 'native') {
        action.textContent = 'Install';
        action.addEventListener('click', () =>
          runInstall(api.installRegistryExtension(entry.id).then((info) => {
            void refresh();
            return info;
          })),
        );
      } else {
        action.textContent = 'Open';
        action.addEventListener('click', () => void api.openRegistryExtension(entry.id));
      }

      row.append(name, tag, license, action);

      const description = document.createElement('div');
      description.className = 'desc';
      description.textContent = entry.description;

      card.append(row, description);
      els.available.append(card);
    }
  }

  function statusDot(status: string): HTMLSpanElement {
    const dot = document.createElement('span');
    dot.className = `dot ${status}`;
    return dot;
  }

  function capabilityItem(capability: CompatCapability): HTMLLIElement {
    const item = document.createElement('li');
    item.append(statusDot(capability.status));
    const text = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'cap-name';
    name.textContent = capability.name;
    text.append(name);
    if (capability.detail) {
      const detail = document.createElement('span');
      detail.className = 'cap-detail';
      detail.textContent = ` - ${capability.detail}`;
      text.append(detail);
    }
    item.append(text);
    return item;
  }

  function extensionCard(info: ExtensionInfo): HTMLDivElement {
    const card = document.createElement('div');
    card.className = 'extension';

    const row = document.createElement('div');
    row.className = 'row';

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = info.enabled;
    toggle.title = info.enabled ? 'Disable extension' : 'Enable extension';
    toggle.addEventListener('change', () => {
      void api.setExtensionEnabled(info.id, toggle.checked);
    });

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = info.name;
    name.title = info.name;

    const version = document.createElement('span');
    version.className = 'version';
    version.textContent = `v${info.version}`;

    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.title = 'Remove extension';
    remove.textContent = '×';
    remove.addEventListener('click', () => void api.removeExtension(info.id));

    row.append(toggle, name, version, remove);

    const counts = { supported: 0, partial: 0, unsupported: 0 };
    for (const capability of info.report.capabilities) counts[capability.status] += 1;
    const summary = document.createElement('div');
    summary.className = 'summary';
    summary.textContent = `${counts.supported} supported · ${counts.partial} partial · ${counts.unsupported} unsupported`;

    const details = document.createElement('details');
    const detailsSummary = document.createElement('summary');
    detailsSummary.textContent = 'Compatibility details';
    const list = document.createElement('ul');
    for (const capability of info.report.capabilities) list.append(capabilityItem(capability));
    details.append(detailsSummary, list);

    card.append(row, summary, details);
    return card;
  }

  function render(): void {
    els.list.replaceChildren();

    if (extensions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No extensions installed. Use "Load extension…" or drop an archive above.';
      els.list.append(empty);
    } else {
      for (const info of extensions) els.list.append(extensionCard(info));
    }

    renderRegistry();
  }

  els.installFile.addEventListener('click', () => runInstall(api.pickExtensionFile()));
  els.installFolder.addEventListener('click', () => runInstall(api.pickExtensionFolder()));

  // Accept drops anywhere on the panel, not just the dashed area.
  document.addEventListener('dragover', (event) => {
    event.preventDefault();
    els.dropzone.classList.add('dragging');
  });
  document.addEventListener('dragleave', () => els.dropzone.classList.remove('dragging'));
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    els.dropzone.classList.remove('dragging');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    const source = api.getFilePath(file);
    if (!source) {
      showError('Could not read the dropped file path.');
      return;
    }
    runInstall(api.installExtension(source));
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  api.onExtensions((list) => {
    extensions = list;
    render();
  });

  void refresh();
  void api
    .getExtensionRegistry()
    .then((list) => {
      registry = list;
      renderRegistry();
    })
    .catch((error: Error) => showError(error.message));
})();
