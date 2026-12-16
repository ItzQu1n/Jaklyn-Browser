// Downloads panel: rendered in its own view so it floats above the page.
(() => {
  const api = window.jaklyn;

  function applyAccent(color: string): void {
    document.documentElement.style.setProperty('--accent', color);
  }

  api.getSettings().then((values) => applyAccent(values.accentColor));
  api.onSettings((values) => applyAccent(values.accentColor));

  let downloads: DownloadState[] = [];

  const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  const els = {
    list: $<HTMLDivElement>('list'),
    openFolder: $<HTMLButtonElement>('open-folder'),
  };

  function formatBytes(bytes: number): string {
    if (!bytes) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
  }

  function progressPercent(download: DownloadState): number {
    if (!download.totalBytes) return 10;
    return Math.min(100, Math.round((download.receivedBytes / download.totalBytes) * 100));
  }

  function downloadMeta(download: DownloadState): string {
    const done = formatBytes(download.receivedBytes);
    const total = formatBytes(download.totalBytes);
    switch (download.state) {
      case 'completed':
        return total || done || 'Done';
      case 'cancelled':
        return 'Cancelled';
      case 'interrupted':
        return 'Failed';
      default:
        if (download.paused) return `${done} · paused`;
        return total ? `${done} / ${total}` : done;
    }
  }

  function actionButton(label: string, onClick: () => void, danger = false): HTMLButtonElement {
    const button = document.createElement('button');
    button.textContent = label;
    if (danger) button.className = 'danger';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
    return button;
  }

  function render(): void {
    els.list.replaceChildren();

    if (downloads.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No downloads yet.';
      els.list.append(empty);
      return;
    }

    for (const download of [...downloads].reverse()) {
      const el = document.createElement('div');
      el.className = 'download' + (download.state === 'interrupted' ? ' failed' : '');

      const nameRow = document.createElement('div');
      nameRow.className = 'name-row';
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = download.filename;
      name.title = download.savePath || download.filename;
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = downloadMeta(download);
      nameRow.append(name, meta);
      el.append(nameRow);

      // Only show a progress line while the download is actually running.
      if (download.state === 'progressing') {
        const progress = document.createElement('div');
        progress.className = 'progress';
        const bar = document.createElement('div');
        bar.style.width = `${progressPercent(download)}%`;
        progress.append(bar);
        el.append(progress);
      }

      const actions = document.createElement('div');
      actions.className = 'actions';

      if (download.state === 'progressing') {
        actions.append(
          actionButton(download.paused ? 'Resume' : 'Pause', () => {
            void (download.paused ? api.resumeDownload(download.id) : api.pauseDownload(download.id));
          }),
          actionButton('Cancel', () => void api.cancelDownload(download.id), true),
        );
      } else if (download.state === 'completed') {
        actions.append(
          actionButton('Open', () => void api.openDownloadedFile(download.savePath)),
          actionButton('Show in folder', () => void api.showDownloadedFile(download.savePath)),
        );
      } else {
        actions.append(
          actionButton('Show in folder', () => void api.showDownloadedFile(download.savePath)),
        );
      }

      el.append(actions);
      els.list.append(el);
    }
  }

  api.onDownloads((entries) => {
    downloads = entries;
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') void api.setOpenPanel('none');
  });

  els.openFolder.addEventListener('click', () => void api.openDownloadsFolder());

  void api.getDownloads().then((entries) => {
    downloads = entries;
    render();
  });
})();
