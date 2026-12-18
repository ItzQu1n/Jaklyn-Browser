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
    'zoom-in': () => void api.zoomIn(),
    'zoom-out': () => void api.zoomOut(),
    'zoom-reset': () => void api.zoomReset(),
    fullscreen: () => void api.toggleFullscreen(),
    settings: () => void api.setOpenPanel('settings'),
  };

  // These switch the panel to another page themselves, so the menu must not close after.
  const switchesPanel = new Set(['bookmarks', 'history', 'downloads', 'find', 'settings', 'extensions']);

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
})();
