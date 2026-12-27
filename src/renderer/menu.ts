// Main menu dropdown (three-dot button).
(() => {
  const api = window.jaklyn;

  const actions: Record<string, () => void> = {
    'new-tab': () => void api.newTab(),
    'toggle-private': () => void api.togglePrivateMode(),
    bookmarks: () => void api.setOpenPanel('bookmarks'),
    history: () => void api.setOpenPanel('history'),
    downloads: () => void api.setOpenPanel('downloads'),
    extensions: () => void api.setOpenPanel('extensions'),
    find: () => void api.openFind(),
    print: () => void api.printPage(),
    'pop-out-media': () => void api.popOutMedia(),
    'view-source': () => void api.viewSource(),
    'open-file': () => void api.openLocalFile(),
    'toggle-emulation': () => void api.toggleMobileEmulation(),
    'pretty-json': () => void api.prettyPrintJson(),
    'zoom-in': () => void api.zoomIn(),
    'zoom-out': () => void api.zoomOut(),
    'zoom-reset': () => void api.zoomReset(),
    fullscreen: () => void api.toggleFullscreen(),
    'clear-data': () => void api.setOpenPanel('cleardata'),
    settings: () => void api.setOpenPanel('settings'),
  };

  // These switch the panel to another page themselves, so the menu must not close after.
  const switchesPanel = new Set(['bookmarks', 'history', 'downloads', 'find', 'settings', 'extensions', 'clear-data']);

  for (const item of document.querySelectorAll<HTMLButtonElement>('.menu-item')) {
    item.addEventListener('click', () => {
      const action = item.dataset.action ?? '';
      actions[action]?.();
      if (!switchesPanel.has(action)) void api.setOpenPanel('none');
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  // Hide entries whose feature is turned off.
  void api.getSettings().then((values) => {
    for (const item of document.querySelectorAll<HTMLElement>('[data-feature]')) {
      const name = item.dataset.feature as FeatureName;
      item.classList.toggle('hidden', values?.features?.[name] === false);
    }
  });

  // Show whether this window is already in private mode.
  const privateRow = document.querySelector<HTMLButtonElement>('[data-action="toggle-private"]');
  if (privateRow) {
    void api.isPrivateMode().then((isPrivate) => {
      privateRow.classList.toggle('active', isPrivate);
      const hint = privateRow.querySelector('.hint');
      if (hint && isPrivate) hint.textContent = 'on';
    });
  }
})();
