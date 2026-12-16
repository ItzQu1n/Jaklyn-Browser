// History panel: rendered in its own view so it floats above the page.
(() => {
  const api = window.jaklyn;

  function applyAccent(color: string): void {
    document.documentElement.style.setProperty('--accent', color);
  }

  api.getSettings().then((values) => applyAccent(values.accentColor));
  api.onSettings((values) => applyAccent(values.accentColor));

  let entries: HistoryEntry[] = [];
  let query = '';

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    list: $<HTMLDivElement>('list'),
    search: $<HTMLInputElement>('search'),
    clear: $<HTMLButtonElement>('clear'),
  };

  function formatTime(timestamp: number): string {
    const minutes = Math.floor((Date.now() - timestamp) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(timestamp).toLocaleDateString();
  }

  function render(): void {
    els.list.replaceChildren();

    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter(
          (entry) =>
            entry.url.toLowerCase().includes(q) || entry.title.toLowerCase().includes(q),
        )
      : entries;

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = entries.length === 0 ? 'No history yet.' : 'No matches.';
      els.list.append(empty);
      return;
    }

    for (const entry of filtered) {
      const row = document.createElement('button');
      row.className = 'entry';
      row.title = entry.url;

      const top = document.createElement('div');
      top.className = 'top';
      const title = document.createElement('span');
      title.className = 'title';
      title.textContent = entry.title || entry.url;
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = formatTime(entry.visitedAt);
      top.append(title, time);

      const url = document.createElement('div');
      url.className = 'url';
      url.textContent = entry.url;

      row.append(top, url);
      row.addEventListener('click', () => {
        void api.navigate(entry.url);
        void api.setOpenPanel('none');
      });
      els.list.append(row);
    }
  }

  els.search.addEventListener('input', () => {
    query = els.search.value;
    render();
  });

  els.clear.addEventListener('click', () => {
    void api.clearHistory().then(() => {
      entries = [];
      render();
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  void api.getHistory().then((history) => {
    entries = history;
    render();
  });
})();
