// Runs the real Jaklyn main process headlessly (offscreen rendering) and drives the UI.
// Requires a display-less Linux box; run with: npm run test:app
const electron = require('electron');
const { app } = electron;

app.disableHardwareAcceleration();

const Module = require('module');
const originalLoad = Module._load;

const OriginalWindow = electron.BrowserWindow;
const createdWindows = [];
class HeadlessWindow extends OriginalWindow {
  constructor(options = {}) {
    super({ ...options, show: false, webPreferences: { ...(options.webPreferences || {}), offscreen: true } });
    createdWindows.push(this);
  }
}
const OriginalView = electron.WebContentsView;
class HeadlessView extends OriginalView {
  constructor(options = {}) {
    super({ ...options, webPreferences: { ...(options.webPreferences || {}), offscreen: true } });
  }
}

Module._load = function (request, ...rest) {
  if (request === 'electron') {
    return new Proxy(electron, {
      get(target, prop) {
        if (prop === 'BrowserWindow') return HeadlessWindow;
        if (prop === 'WebContentsView') return HeadlessView;
        return target[prop];
      },
    });
  }
  return originalLoad.call(this, request, ...rest);
};

require('../dist/main/main.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  await sleep(3000);

  const win = createdWindows[0];
  if (!win) {
    console.log('FAIL no window created');
    app.exit(1);
    return;
  }
  const chrome = win.webContents;
  const results = [];
  const check = (name, ok, extra = '') => {
    console.log('CHECK', name, ok ? 'ok' : 'FAILED', extra);
    results.push([name, ok, extra]);
  };

  check('chrome UI loaded', (await chrome.executeJavaScript('document.querySelectorAll(".tab").length')) === 1);
  check(
    'start page tab title',
    (await chrome.executeJavaScript('document.querySelector(".tab .title")?.textContent')) === 'New Tab',
  );

  await chrome.executeJavaScript('document.getElementById("new-tab").click()');
  await sleep(400);
  check('new tab button adds a tab', (await chrome.executeJavaScript('document.querySelectorAll(".tab").length')) === 2);

  await chrome.executeJavaScript(
    `(() => {
      const input = document.getElementById('address');
      input.value = 'example.com';
      document.getElementById('address-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    })()`,
  );
  await sleep(4000);
  const address = await chrome.executeJavaScript('document.getElementById("address").value');
  check('address bar navigates', address.startsWith('https://example.com'), address);

  await chrome.executeJavaScript('document.getElementById("bookmark-btn").click()');
  await sleep(600);
  check(
    'bookmark star filled',
    (await chrome.executeJavaScript('document.getElementById("bookmark-btn").textContent')) === '★',
  );

  await chrome.executeJavaScript('document.getElementById("settings-btn").click()');
  await sleep(1200);
  const views = win.contentView.children.filter((v) => typeof v.webContents !== 'undefined');
  const panel = views.find((v) => v.webContents.getURL().includes('settings.html'));
  check('settings panel opened', !!panel);
  if (panel) {
    const options = await panel.webContents.executeJavaScript(
      '[...document.getElementById("search-engine").options].map((o) => o.value).join(",")',
    );
    check('search engines in settings UI', options.includes('google') && options.includes('duckduckgo'), options);
    const accent = await panel.webContents.executeJavaScript(
      'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()',
    );
    check('settings panel accent applied', accent.length > 0, accent);

    await panel.webContents.executeJavaScript(
      `(() => {
        const select = document.getElementById('search-engine');
        select.value = 'google';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
    );
    await sleep(800);
    await chrome.executeJavaScript(
      `(() => {
        const input = document.getElementById('address');
        input.value = 'test query';
        document.getElementById('address-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      })()`,
    );
    await sleep(1500);
    const url = await chrome.executeJavaScript('document.getElementById("address").value');
    check('address bar uses selected engine', url.includes('google.com'), url);
  }

  // Panel: clicks inside it must not close it; a real page click must.
  await chrome.executeJavaScript("window.__panel = 'none'; window.jaklyn.onPanelState((p) => { window.__panel = p; });");
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('none')");
  await sleep(400);
  await chrome.executeJavaScript('document.getElementById("settings-btn").click()');
  await sleep(800);
  check('panel opens (state event)', (await chrome.executeJavaScript('window.__panel')) === 'settings');

  const tabWc = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && /^https?:/.test(v.webContents.getURL()),
  );
  tabWc.webContents.focus(); // what a closing native dialog does
  await sleep(400);
  check('panel stays open when page regains focus', (await chrome.executeJavaScript('window.__panel')) === 'settings');

  const settingsView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('settings.html'),
  );
  await settingsView.webContents.executeJavaScript(
    'document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))',
  );
  await sleep(400);
  check('panel stays open after click inside', (await chrome.executeJavaScript('window.__panel')) === 'settings');

  const pageView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && /^https?:/.test(v.webContents.getURL()),
  );
  await pageView.webContents.executeJavaScript('window.dispatchEvent(new PointerEvent("pointerdown"))');
  await sleep(600);
  check('panel closes after click in page', (await chrome.executeJavaScript('window.__panel')) === 'none');

  // Layout settings move the page view.
  const content = win.getContentBounds();
  const before = pageView.getBounds();
  check('layout: default view bounds', before.x === 0 && before.y === 86, JSON.stringify(before));

  const original = await chrome.executeJavaScript('window.jaklyn.getSettings()');
  await chrome.executeJavaScript(
    "window.jaklyn.updateSettings({ toolbarPosition: 'bottom', tabStripPosition: 'left' })",
  );
  await sleep(800);
  const after = pageView.getBounds();
  check(
    'layout: left tabs + bottom toolbar insets',
    after.x === 200 &&
      after.y === 0 &&
      after.width === content.width - 200 &&
      after.height === content.height - 50,
    JSON.stringify(after),
  );
  await chrome.executeJavaScript(
    `window.jaklyn.updateSettings({ toolbarPosition: '${original.toolbarPosition}', tabStripPosition: '${original.tabStripPosition}' })`,
  );
  await sleep(500);

  await chrome.executeJavaScript('document.getElementById("history-btn").click()');
  await sleep(1200);
  const historyView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('history.html'),
  );
  check('history panel opened', !!historyView);
  if (historyView) {
    const entries = await historyView.webContents.executeJavaScript(
      '[...document.querySelectorAll(".entry .url")].map((e) => e.textContent).join(",")',
    );
    check('history contains visited page', entries.includes('example.com'), entries);
  }

  await chrome.executeJavaScript('document.getElementById("bookmarks-btn").click()');
  await sleep(1000);
  const bookmarksView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('bookmarks.html'),
  );
  check('bookmarks panel opened', !!bookmarksView);
  if (bookmarksView) {
    const urls = await bookmarksView.webContents.executeJavaScript(
      '[...document.querySelectorAll(".entry .url")].map((e) => e.textContent).join(",")',
    );
    check('bookmarks panel lists bookmarked page', urls.includes('example.com'), urls);
  }

  // Private window: own in-memory session, and nothing lands in history.
  await chrome.executeJavaScript('document.getElementById("private-btn").click()');
  await sleep(1500);
  check('private window created', createdWindows.length === 2);
  if (createdWindows[1]) {
    const privateChrome = createdWindows[1].webContents;
    check(
      'private window marks its UI',
      await privateChrome.executeJavaScript('document.body.classList.contains("private-window")'),
    );
    const privateTab = createdWindows[1].contentView.children.find(
      (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
    );
    check('private tabs use an in-memory session', privateTab ? !privateTab.webContents.session.isPersistent() : false);
    check('normal tabs use the persistent session', pageView.webContents.session.isPersistent());

    const countBefore = await privateChrome.executeJavaScript('window.jaklyn.getHistory().then((h) => h.length)');
    await privateTab.webContents.loadURL('https://example.com/?private-visit');
    await sleep(3000);
    const countAfter = await privateChrome.executeJavaScript('window.jaklyn.getHistory().then((h) => h.length)');
    check('private browsing not added to history', countAfter === countBefore, `${countBefore} -> ${countAfter}`);
  }

  const failed = results.some(([, ok]) => !ok);
  console.log(failed ? 'SOME CHECKS FAILED' : 'ALL APP CHECKS PASSED');
  app.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('TEST ERROR', error);
  app.exit(1);
});
