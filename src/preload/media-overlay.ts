// Tab preload (isolated world): adds a hover "pop out" button to videos that
// puts them into Picture-in-Picture. Runs in every page, before page scripts.
(() => {
  const { contextBridge, ipcRenderer } = require('electron') as {
    contextBridge: { exposeInMainWorld(key: string, api: unknown): void };
    ipcRenderer: {
      send(channel: string, ...args: unknown[]): void;
      invoke(channel: string, ...args: unknown[]): Promise<unknown>;
    };
  };

  // Only the local start page gets a shortcut-saving bridge; web pages never
  // see this object, and main re-checks the sender before accepting a save.
  try {
    const here = new URL(location.href);
    if (here.protocol === 'file:' && here.pathname.endsWith('/start.html')) {
      contextBridge.exposeInMainWorld('jaklynShortcuts', {
        save: (shortcuts: unknown) => ipcRenderer.invoke('start-shortcuts:set', shortcuts),
      });
    }
  } catch {
    // No bridge: the start page simply renders its tiles read-only.
  }

  // Report real clicks on the page so the browser can close open panels.
  window.addEventListener('pointerdown', () => ipcRenderer.send('tab-page-clicked'), true);

  // Report the window scroll position (throttled) so the browser can remember
  // where this page was scrolled to.
  let lastScrollReport = 0;
  let scrollReportTimer = 0;
  const reportScroll = (): void => {
    lastScrollReport = Date.now();
    // Include the URL: a pagehide report can arrive after the tab has already
    // navigated, and the position belongs to the page being left.
    ipcRenderer.send('tab-scrolled', window.scrollY, location.href);
  };
  window.addEventListener(
    'scroll',
    () => {
      if (Date.now() - lastScrollReport >= 200) {
        reportScroll();
        return;
      }
      clearTimeout(scrollReportTimer);
      scrollReportTimer = window.setTimeout(reportScroll, 200);
    },
    true,
  );
  window.addEventListener('pagehide', reportScroll);

  if (!document.pictureInPictureEnabled) return;

  let host: HTMLElement | null = null;
  let button: HTMLButtonElement | null = null;
  let current: HTMLVideoElement | null = null;
  let hideTimer = 0;

  const hide = (): void => {
    if (button) button.style.display = 'none';
    current = null;
  };

  const scheduleHide = (): void => {
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hide, 450);
  };

  const ensureUi = (): void => {
    if (host) return;

    host = document.createElement('jaklyn-media-overlay');
    host.style.cssText =
      'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      button {
        position: fixed;
        display: none;
        width: 34px;
        height: 34px;
        padding: 0;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        background: rgba(18, 20, 26, 0.82);
        color: #fff;
        font: 16px/1 system-ui, sans-serif;
        cursor: pointer;
        pointer-events: auto;
      }
      button:hover {
        background: rgba(40, 44, 54, 0.95);
        border-color: #7cc4ff;
      }
    `;

    button = document.createElement('button');
    button.type = 'button';
    button.title = 'Pop out video';
    button.textContent = '⧉';

    shadow.append(style, button);

    button.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    button.addEventListener('mouseleave', scheduleHide);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!current) return;
      if (document.pictureInPictureElement === current) {
        document.exitPictureInPicture().catch(() => {});
      } else {
        current.requestPictureInPicture().catch(() => {});
      }
    });

    (document.body || document.documentElement).append(host);
    window.addEventListener('scroll', hide, true);
  };

  const position = (video: HTMLVideoElement): void => {
    if (!button) return;
    const rect = video.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return;
    current = video;
    button.style.display = 'block';
    button.style.top = `${Math.max(8, rect.top + 8)}px`;
    button.style.left = `${Math.max(8, rect.right - 42)}px`;
  };

  const attach = (video: HTMLVideoElement): void => {
    if ((video as HTMLVideoElement & { __jaklynOverlay?: boolean }).__jaklynOverlay) return;
    (video as HTMLVideoElement & { __jaklynOverlay?: boolean }).__jaklynOverlay = true;
    video.addEventListener('mouseenter', () => {
      ensureUi();
      position(video);
    });
    video.addEventListener('mousemove', () => position(video));
    video.addEventListener('mouseleave', scheduleHide);
  };

  const scan = (): void => {
    document.querySelectorAll('video').forEach(attach);
  };

  const mount = (): void => {
    scan();
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
