// Find-in-page bar, rendered in a small overlay view under the toolbar.
(() => {
  const api = window.jaklyn;

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    input: $<HTMLInputElement>('find'),
    count: $<HTMLSpanElement>('count'),
    prev: $<HTMLButtonElement>('prev'),
    next: $<HTMLButtonElement>('next'),
    close: $<HTMLButtonElement>('close'),
  };

  const run = (forward: boolean, findNext: boolean): void => {
    const text = els.input.value;
    if (!text) {
      els.count.textContent = '';
      void api.findStop();
      return;
    }
    void api.findQuery(text, forward, findNext);
  };

  els.input.addEventListener('input', () => run(true, true));
  els.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      run(!event.shiftKey, false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      void api.setOpenPanel('none');
    }
  });

  els.prev.addEventListener('click', () => run(false, false));
  els.next.addEventListener('click', () => run(true, false));
  els.close.addEventListener('click', () => void api.setOpenPanel('none'));

  api.onFindResult((result) => {
    els.count.textContent = result.matches
      ? `${result.activeMatchOrdinal}/${result.matches}`
      : '0/0';
  });
  api.onFindFocus(() => {
    els.input.focus();
    els.input.select();
  });

  els.input.focus();
})();
