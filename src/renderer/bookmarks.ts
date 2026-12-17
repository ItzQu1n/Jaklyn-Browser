// Bookmarks panel: rendered in its own view so it floats above the page.
(() => {
  const api = window.jaklyn;

  function applyAccent(color: string): void {
    document.documentElement.style.setProperty('--accent', color);
  }

  api.getSettings().then((values) => applyAccent(values.accentColor));
  api.onSettings((values) => applyAccent(values.accentColor));

  let entries: BookmarkEntry[] = [];
  let query = '';

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    list: $<HTMLDivElement>('list'),
    search: $<HTMLInputElement>('search'),
    count: $<HTMLElement>('count'),
  };

  function render(): void {
    els.list.replaceChildren();
    els.count.textContent = `Bookmarks (${entries.length})`;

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
      empty.textContent =
        entries.length === 0 ? 'No bookmarks yet. Press Ctrl+D on a page to add one.' : 'No matches.';
      els.list.append(empty);
      return;
    }

    for (const entry of filtered) {
      const row = document.createElement('div');
      row.className = 'entry';

      const open = document.createElement('button');
      open.className = 'open';
      open.title = entry.url;
      const title = document.createElement('div');
      title.className = 'title';
      title.textContent = entry.title || entry.url;
      const url = document.createElement('div');
      url.className = 'url';
      url.textContent = entry.url;
      open.append(title, url);
      open.addEventListener('click', () => {
        void api.navigate(entry.url);
        void api.setOpenPanel('none');
      });

      const remove = document.createElement('button');
      remove.className = 'remove';
      remove.title = 'Remove bookmark';
      remove.textContent = '×';
      remove.addEventListener('click', () => void api.removeBookmark(entry.url));

      row.append(open, remove);
      els.list.append(row);
    }
  }

  els.search.addEventListener('input', () => {
    query = els.search.value;
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  api.onBookmarks((list) => {
    entries = list;
    render();
  });

  void api.getBookmarks().then((list) => {
    entries = list;
    render();
  });
})();
