// Clear browsing data panel.
(() => {
  const api = window.jaklyn;

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    history: $<HTMLInputElement>('history'),
    cookies: $<HTMLInputElement>('cookies'),
    cache: $<HTMLInputElement>('cache'),
    downloads: $<HTMLInputElement>('downloads'),
    clear: $<HTMLButtonElement>('clear'),
    status: $<HTMLSpanElement>('status'),
  };

  els.clear.addEventListener('click', () => {
    const options: ClearDataOptions = {
      history: els.history.checked,
      cookies: els.cookies.checked,
      cache: els.cache.checked,
      downloads: els.downloads.checked,
    };

    if (!options.history && !options.cookies && !options.cache && !options.downloads) {
      els.status.textContent = 'Nothing selected.';
      return;
    }

    els.status.textContent = 'Clearing…';
    void api.clearBrowsingData(options).then(() => {
      els.status.textContent = 'Browsing data cleared.';
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });
})();
