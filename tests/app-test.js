// Runs the real Jaklyn main process headlessly (offscreen rendering) and drives the UI.
// Requires a display-less Linux box; run with: npm run test:app
const fs = require('fs');
const path = require('path');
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

const AdmZip = require('adm-zip');
const crypto = require('crypto');

const fixtureDir = path.join(__dirname, 'fixtures', 'extensions', 'simple-mv3');
function buildFixtureZip() {
  const zip = new AdmZip();
  zip.addLocalFolder(fixtureDir);
  return zip.toBuffer();
}
const packageBytes = buildFixtureZip();
const packageHash = crypto.createHash('sha256').update(packageBytes).digest('hex');

const registryIndex = {
  version: 1,
  extensions: [
    { id: 'fixture-ext', name: 'Fixture Extension', version: '1.0.0', description: 'from registry', source: 'native', license: 'MIT', package: 'packages/fixture.zip', sha256: packageHash },
    { id: 'bad-ext', name: 'Bad Extension', version: '1.0.0', description: 'bad hash', source: 'native', package: 'packages/fixture.zip', sha256: '0'.repeat(64) },
    { id: 'fixture-ext-new', name: 'Simple Test Extension', version: '1.1.0', description: 'newer build', source: 'native', package: 'packages/fixture.zip', sha256: packageHash },
  ],
};

// Registry downloads go through Node's https module (see src/main/main.ts).
// The registry index is signed; the harness uses a throwaway key pair.
const registryKeyPair = crypto.generateKeyPairSync('ed25519');
process.env.JAKLYN_REGISTRY_PUBKEY = registryKeyPair.publicKey.export({ type: 'spki', format: 'pem' });
const registryJson = JSON.stringify(registryIndex);
const registrySignature = crypto
  .sign(null, Buffer.from(registryJson), registryKeyPair.privateKey)
  .toString('base64');
let tamperIndex = false;

const httpsStub = {
  get: (url, _options, callback) => {
    const target = String(url);
    const { EventEmitter } = require('events');
    const response = new EventEmitter();
    response.statusCode = 200;
    response.headers = {};
    response.resume = () => {};
    const request = new EventEmitter();
    request.destroy = (error) => {
      if (error) request.emit('error', error);
    };
    setTimeout(() => {
      if (target.endsWith('index.json.sig')) {
        callback(response);
        response.emit('data', Buffer.from(registrySignature));
        response.emit('end');
      } else if (target.endsWith('index.json')) {
        callback(response);
        const served = tamperIndex ? registryJson.replace('fixture-ext', 'evil-ext') : registryJson;
        response.emit('data', Buffer.from(served));
        response.emit('end');
      } else if (target.endsWith('fixture.zip')) {
        callback(response);
        response.emit('data', Buffer.from(packageBytes));
        response.emit('end');
      } else {
        response.statusCode = 404;
        callback(response);
        response.emit('end');
      }
    }, 0);
    return request;
  },
};

let lastMenuTemplate = null;

// Configurable native message box (quit-guard checks below).
let messageBoxResponse = 1;
const messageBoxCalls = [];
const menuStub = {
  setApplicationMenu: () => {},
  buildFromTemplate: (template) => ({
    popup: () => {
      lastMenuTemplate = template;
    },
  }),
};

Module._load = function (request, ...rest) {
  if (request === 'https') return httpsStub;
  if (request === 'electron') {
    return new Proxy(electron, {
      get(target, prop) {
        if (prop === 'BrowserWindow') return HeadlessWindow;
        if (prop === 'WebContentsView') return HeadlessView;
        if (prop === 'dialog') {
          return {
            showSaveDialog: async () => ({ canceled: false, filePath: '/tmp/opencode/print-test.pdf' }),
            showMessageBox: async (_win, options) => {
              messageBoxCalls.push(options);
              return { response: messageBoxResponse };
            },
          };
        }
        if (prop === 'Menu') return menuStub;
        // The real single-instance lock would make the harness quit while the
        // user's browser is running.
        if (prop === 'requestSingleInstanceLock') return () => true;

        return target[prop];
      },
    });
  }
  return originalLoad.call(this, request, ...rest);
};

// A session saved by a previous run (the quit-guard checks close the window,
// which flushes it) would restore extra tabs here and skew the first checks.
try {
  fs.rmSync(path.join(app.getPath('userData'), 'session.json'), { force: true });
} catch {
  // Nothing to clear.
}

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
  const waitFor = async (fn, timeout = 8000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await fn()) return true;
      await sleep(150);
    }
    return false;
  };

  check(
    'chrome UI loaded',
    await waitFor(async () => (await chrome.executeJavaScript('document.querySelectorAll(".tab").length')) === 1),
  );
  check(
    'start page tab title',
    await waitFor(
      async () => (await chrome.executeJavaScript('document.querySelector(".tab .title")?.textContent')) === 'New Tab',
    ),
  );

  let startTabView = null;
  await waitFor(async () => {
    startTabView = win.contentView.children.find(
      (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
    );
    return !!startTabView;
  });
  const scriptDisplay = startTabView
    ? await startTabView.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("script")).display',
      )
    : 'missing';
  check('start page uses the engine base styles', scriptDisplay === 'none', scriptDisplay);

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

  await chrome.executeJavaScript('window.jaklyn.removeBookmark("https://example.com/")');
  await sleep(300);
  await chrome.executeJavaScript('document.getElementById("bookmark-btn").click()');
  check(
    'bookmark star filled',
    await waitFor(
      async () =>
        (await chrome.executeJavaScript('document.getElementById("bookmark-btn").textContent')) === '★',
    ),
  );

  const activeTabView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && /^https?:/.test(v.webContents.getURL()),
  );

  // Developer tools: page source opens a view-source tab.
  await chrome.executeJavaScript('window.jaklyn.viewSource()');
  await sleep(1200);
  const sourceView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().startsWith('view-source:'),
  );
  check(
    'view source opens a source tab',
    !!sourceView,
    sourceView ? sourceView.webContents.getURL() : 'none',
  );
  // The view-source renderer cannot be scripted, so only the tab itself is checked.

  await chrome.executeJavaScript("window.jaklyn.updateSettings({ bookmarksDisplay: 'bar' })");
  await sleep(800);
  const barBounds = activeTabView.getBounds();
  check('bookmarks bar insets the page', barBounds.y === 116, JSON.stringify(barBounds));
  await chrome.executeJavaScript("window.jaklyn.updateSettings({ bookmarksDisplay: 'panel' })");
  await sleep(500);


  // Right-click inside a page opens the standard context menu.
  lastMenuTemplate = null;
  activeTabView.webContents.sendInputEvent({ type: 'mouseDown', x: 150, y: 120, button: 'right', clickCount: 1 });
  activeTabView.webContents.sendInputEvent({ type: 'mouseUp', x: 150, y: 120, button: 'right', clickCount: 1 });
  await sleep(600);
  const pageMenuLabels = Array.isArray(lastMenuTemplate)
    ? lastMenuTemplate.map((item) => item.label).filter(Boolean)
    : [];
  check('page context menu built', pageMenuLabels.includes('Reload'), pageMenuLabels.join(','));

  // Tab context menu (native menu stubbed in the harness).
  await chrome.executeJavaScript(
    'document.querySelector(".tab").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 30 }))',
  );
  await sleep(400);
  check('tab context menu built', Array.isArray(lastMenuTemplate));
  lastMenuTemplate.find((item) => item.label === 'Pin tab').click();
  await sleep(500);
  check('pin tab from menu', await chrome.executeJavaScript('!!document.querySelector(".tab.pinned")'));

  await chrome.executeJavaScript(
    '[...document.querySelectorAll(".tab")][1].dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 30 }))',
  );
  await sleep(400);
  lastMenuTemplate.find((item) => item.label === 'New group').click();
  await sleep(500);
  check('new group from menu', await chrome.executeJavaScript('!!document.querySelector(".group-pill")'));

  await chrome.executeJavaScript('document.querySelector(".group-pill").click()');
  await sleep(400);
  check(
    'group collapses',
    await chrome.executeJavaScript('document.querySelector(".group-pill").classList.contains("collapsed")'),
  );
  await chrome.executeJavaScript('document.querySelector(".group-pill").click()');
  await sleep(300);

  // Hover card: shown under the tab, inside the chrome band.
  const hoverCard = await chrome.executeJavaScript(`(() => {
    const tab = document.querySelector('.tab');
    tab.dispatchEvent(new MouseEvent('mouseenter'));
    const card = document.getElementById('tab-card');
    const strip = document.getElementById('tabstrip').getBoundingClientRect();
    const toolbar = document.getElementById('toolbar').getBoundingClientRect();
    return {
      hidden: card.classList.contains('hidden'),
      top: parseFloat(card.style.top),
      text: card.textContent,
      chromeBottom: Math.max(strip.bottom, toolbar.bottom),
    };
  })()`);
  check(
    'tab hover card shown inside the chrome',
    !hoverCard.hidden && hoverCard.text.length > 0 && hoverCard.top < hoverCard.chromeBottom,
    JSON.stringify(hoverCard),
  );
  await chrome.executeJavaScript("document.querySelector('.tab').dispatchEvent(new MouseEvent('mouseleave'))");

  // Duplicate tab from the tab context menu.
  const tabsBeforeDuplicate = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  await chrome.executeJavaScript(
    'document.querySelector(".tab").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 80, clientY: 30 }))',
  );
  await sleep(400);
  lastMenuTemplate.find((item) => item.label === 'Duplicate tab')?.click();
  await sleep(600);
  check(
    'duplicate tab from menu',
    (await chrome.executeJavaScript('document.querySelectorAll(".tab").length')) === tabsBeforeDuplicate + 1,
  );

  // Recently closed: close an https tab, then right-click the empty strip.
  await chrome.executeJavaScript('window.jaklyn.newTab("https://example.com/")');
  await sleep(900);
  await chrome.executeJavaScript('[...document.querySelectorAll(".tab")].at(-1).querySelector(".close").click()');
  await sleep(600);
  lastMenuTemplate = null;
  await chrome.executeJavaScript(
    'document.getElementById("tabstrip").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 500, clientY: 20 }))',
  );
  await sleep(400);
  check('recently closed menu lists tabs', Array.isArray(lastMenuTemplate) && lastMenuTemplate.length > 0);
  const tabsBeforeReopen = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  lastMenuTemplate?.[0]?.click();
  await sleep(700);
  check(
    'recently closed reopens the tab',
    (await chrome.executeJavaScript('document.querySelectorAll(".tab").length')) === tabsBeforeReopen + 1,
  );

  // Zoom in and reset.
  await chrome.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", { key: "=", ctrlKey: true, bubbles: true }))',
  );
  await sleep(500);
  check('zoom in applies to page', activeTabView.webContents.getZoomLevel() === 1, String(activeTabView.webContents.getZoomLevel()));
  await chrome.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", { key: "0", ctrlKey: true, bubbles: true }))',
  );
  await sleep(500);
  check('zoom reset applies to page', activeTabView.webContents.getZoomLevel() === 0);

  // Find in page.
  await chrome.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }))',
  );
  await sleep(1000);
  const findView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('find.html'),
  );
  check('find panel opened', !!findView);
  if (findView) {
    await findView.webContents.executeJavaScript(
      `(() => { const i = document.getElementById('find'); i.value = 'Example'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );
    await sleep(1000);
    const count = await findView.webContents.executeJavaScript('document.getElementById("count").textContent');
    check('find in page finds matches', /^\d+\/\d+$/.test(count) && !count.startsWith('0/'), count);
    await findView.webContents.executeJavaScript(
      'document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))',
    );
    await sleep(400);
  }

  // Print to PDF (save dialog stubbed above).
  require('fs').rmSync('/tmp/opencode/print-test.pdf', { force: true });
  await chrome.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", { key: "p", ctrlKey: true, bubbles: true }))',
  );
  await sleep(2500);
  const pdf = require('fs').existsSync('/tmp/opencode/print-test.pdf')
    ? require('fs').readFileSync('/tmp/opencode/print-test.pdf')
    : null;
  check('print to PDF writes file', !!pdf && pdf.slice(0, 4).toString() === '%PDF', pdf ? pdf.length + ' bytes' : 'missing');

  await chrome.executeJavaScript('document.getElementById("menu-btn").click()');
  await sleep(1000);
  const menuView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('menu.html'),
  );
  check('menu panel opened', !!menuView);
  if (menuView) {
    const rows = await menuView.webContents.executeJavaScript(
      '[...document.querySelectorAll(".menu-item")].map((b) => b.dataset.action).join(",")',
    );
    check(
      'menu lists browser actions',
      ['history', 'downloads', 'bookmarks', 'find', 'settings'].every((action) => rows.includes(action)),
      rows,
    );
    await menuView.webContents.executeJavaScript('document.querySelector(\'[data-action="downloads"]\').click()');
    await sleep(1000);
    check(
      'menu Downloads opens downloads panel',
      win.contentView.children.some(
        (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('downloads.html'),
      ),
    );
  }

  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('settings')");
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
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('settings')");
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

  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('history')");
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

  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('bookmarks')");
  await sleep(1000);
  const bookmarksView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('bookmarks.html'),
  );
  check('bookmarks panel opened', !!bookmarksView);
  if (bookmarksView) {
    await waitFor(
      async () =>
        (await bookmarksView.webContents.executeJavaScript('document.querySelectorAll(".entry .url").length')) > 0,
    );
    const urls = await bookmarksView.webContents.executeJavaScript(
      '[...document.querySelectorAll(".entry .url")].map((e) => e.textContent).join(",")',
    );
    check('bookmarks panel lists bookmarked page', urls.includes('example.com'), urls);
  }
  await chrome.executeJavaScript("window.jaklyn.updateSettings({ bookmarksDisplay: 'bar' })");
  await sleep(800);
  await chrome.executeJavaScript("window.jaklyn.updateSettings({ bookmarksDisplay: 'panel' })");
  await sleep(500);

  await chrome.executeJavaScript('window.jaklyn.removeBookmark("https://example.com/")');

  // Extensions: install the fixture through the real IPC, see it, remove it.
  const fixtureDir = path.join(__dirname, 'fixtures', 'extensions', 'simple-mv3');
  const installed = await chrome.executeJavaScript(
    `window.jaklyn.installExtension(${JSON.stringify(fixtureDir)}).then((e) => e.name)`,
  );
  check('extension installs via IPC', installed === 'Simple Test Extension', String(installed));
  const listed = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l.length)');
  check('extension listed', listed === 1, String(listed));
  const preconnect = await chrome.executeJavaScript(
    'window.jaklyn.preconnectSearch().then(() => "ok").catch((e) => "error " + e.message)',
  );
  check('preconnect works with extensions loaded', preconnect === 'ok', preconnect);

  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('extensions')");
  await sleep(1200);
  const extensionsView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('extensions.html'),
  );
  check('extensions panel opened', !!extensionsView);
  if (extensionsView) {
    const names = await waitFor(
      async () =>
        (await extensionsView.webContents.executeJavaScript(
          '[...document.querySelectorAll(".extension .name")].map((e) => e.textContent).join(",")',
        )) || false,
    );
    check('extensions panel lists extension', !!names);
  }

  // Registry store: list entries, install a native one, reject a bad hash.
  const registryIds = await chrome.executeJavaScript(
    'window.jaklyn.getExtensionRegistry().then((l) => l.map((e) => e.id).join(","))',
  );
  check('registry listed', registryIds.includes('fixture-ext'), registryIds);

  const fromRegistry = await chrome.executeJavaScript(
    `window.jaklyn.installRegistryExtension('fixture-ext').then((e) => e.name)`,
  );
  check('registry install works', fromRegistry === 'Simple Test Extension', String(fromRegistry));

  const badResult = await chrome.executeJavaScript(
    `window.jaklyn.installRegistryExtension('bad-ext').then(() => 'installed').catch(() => 'rejected')`,
  );
  check('registry rejects a bad hash', badResult === 'rejected', badResult);

  // Extension action popup, hosted in the overlay panel.
  const popupFixture = path.join(__dirname, 'fixtures', 'extensions', 'popup-ext');
  const popupName = await chrome.executeJavaScript(
    `window.jaklyn.installExtension(${JSON.stringify(popupFixture)}).then((e) => e.name)`,
  );
  check('popup extension installs', popupName === 'Popup Extension', String(popupName));

  const actions = await chrome.executeJavaScript(
    'window.jaklyn.getExtensionActions().then((l) => l.map((a) => a.name + ":" + a.popupPath).join(","))',
  );
  check('extension actions listed', actions.includes('Popup Extension:popup.html'), actions);

  const popupExtId = await chrome.executeJavaScript(
    'window.jaklyn.getExtensions().then((l) => l.find((e) => e.name === "Popup Extension").id)',
  );
  await chrome.executeJavaScript(`window.jaklyn.openExtensionPopup(${JSON.stringify(popupExtId)})`);
  await sleep(2000);
  const popupView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().startsWith('chrome-extension://'),
  );
  check(
    'extension popup opened in panel',
    !!popupView && popupView.webContents.getURL().endsWith('/popup.html'),
    popupView ? popupView.webContents.getURL() : 'none',
  );
  if (popupView) {
    const popupTitle = await popupView.webContents.executeJavaScript(
      'document.getElementById("title")?.textContent',
    );
    check('extension popup rendered', popupTitle === 'Popup works', String(popupTitle));
    const popupBounds = popupView.getBounds();
    check('extension popup fits its content', popupBounds.height < 620, JSON.stringify(popupBounds));
  }
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('none')");
  await chrome.executeJavaScript(`window.jaklyn.removeExtension(${JSON.stringify(popupExtId)})`);
  await sleep(300);

  // The compatibility shims are injected on install.
  const notifyFixture = path.join(__dirname, 'fixtures', 'extensions', 'notify-ext');
  const notifyName = await chrome.executeJavaScript(
    `window.jaklyn.installExtension(${JSON.stringify(notifyFixture)}).then((e) => e.name)`,
  );
  check('shimmed extension installs', notifyName === 'Notify Ext', String(notifyName));
  check(
    'shim injected on install',
    fs.existsSync(path.join(app.getPath('userData'), 'extensions', 'notify-ext-1-0-0', 'jaklyn-shims.js')),
  );
  const notifyId = await chrome.executeJavaScript(
    'window.jaklyn.getExtensions().then((l) => l.find((e) => e.name === "Notify Ext").id)',
  );
  await chrome.executeJavaScript(`window.jaklyn.removeExtension(${JSON.stringify(notifyId)})`);
  await sleep(300);

  // Updating replaces the old copy (extension ids are path-derived).
  await chrome.executeJavaScript(`window.jaklyn.installRegistryExtension('fixture-ext-new')`);
  await sleep(700);
  const afterUpdate = await chrome.executeJavaScript(
    'window.jaklyn.getExtensions().then((l) => l.filter((e) => e.name === "Simple Test Extension").length)',
  );
  check('registry update replaces the old copy', afterUpdate === 1, String(afterUpdate));

  // Store panel lists the registry.
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('store')");
  await sleep(1200);
  const storeView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('store.html'),
  );
  check('store panel opened', !!storeView);
  if (storeView) {
    const storeCards = await waitFor(
      async () =>
        (await storeView.webContents.executeJavaScript('document.querySelectorAll(".card").length')) > 0,
    );
    check('store panel lists entries', storeCards);
  }

  // A tampered index must be rejected by the signature check.
  tamperIndex = true;
  const tampered = await chrome.executeJavaScript(
    `window.jaklyn.getExtensionRegistry().then(() => 'no-error').catch(() => 'rejected')`,
  );
  check('registry rejects a bad signature', tampered === 'rejected', tampered);
  tamperIndex = false;

  const extensionId = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l[0].id)');
  await chrome.executeJavaScript(`window.jaklyn.removeExtension(${JSON.stringify(extensionId)})`);
  await sleep(500);
  const afterRemove = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l.length)');
  check('extension removed', afterRemove === 0, String(afterRemove));

  // Reopen closed tab.
  await chrome.executeJavaScript('window.jaklyn.newTab("https://example.com/")');
  await sleep(800);
  const tabCountBefore = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  await chrome.executeJavaScript('[...document.querySelectorAll(".tab .close")].pop().click()');
  await sleep(600);
  const tabCountClosed = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  check(
    'closed-tab toast appears',
    !(await chrome.executeJavaScript('document.getElementById("toast").classList.contains("hidden")')),
  );

  await chrome.executeJavaScript('document.getElementById("toast-undo").click()');
  await sleep(1000);
  const tabCountUndone = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  check(
    'toast undo reopens the tab',
    tabCountClosed === tabCountBefore - 1 && tabCountUndone === tabCountBefore,
    `${tabCountBefore} -> ${tabCountClosed} -> ${tabCountUndone}`,
  );
  check(
    'toast hidden after undo',
    await chrome.executeJavaScript('document.getElementById("toast").classList.contains("hidden")'),
  );

  await chrome.executeJavaScript('[...document.querySelectorAll(".tab .close")].pop().click()');
  await sleep(600);
  await chrome.executeJavaScript(
    'document.dispatchEvent(new KeyboardEvent("keydown", { key: "t", ctrlKey: true, shiftKey: true, bubbles: true }))',
  );
  await sleep(1000);
  const tabCountReopened = await chrome.executeJavaScript('document.querySelectorAll(".tab").length');
  check(
    'reopen closed tab',
    tabCountReopened === tabCountBefore,
    `${tabCountBefore} -> ${tabCountReopened}`,
  );

  // Wallpaper: uploaded through IPC, the start page picks it up on reload.
  const startView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  await chrome.executeJavaScript("window.jaklyn.uploadWallpaper('wp.png', new Uint8Array([1, 2, 3]).buffer)");
  await sleep(1500);
  const wallpaperStyle = startView
    ? await startView.webContents.executeJavaScript('document.body.style.backgroundImage')
    : '';
  check('wallpaper applied to start page', String(wallpaperStyle).includes('wallpaper.png'), String(wallpaperStyle).slice(0, 90));
  await chrome.executeJavaScript('window.jaklyn.removeWallpaper()');
  await sleep(800);

  // Private mode: same window switches session on and off.
  check('normal tabs use the persistent session', pageView.webContents.session.isPersistent());

  check(
    'private badge hidden normally',
    (await chrome.executeJavaScript('getComputedStyle(document.getElementById("private-badge")).display')) === 'none',
  );

  await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
  await sleep(1500);
  check('private mode keeps the same window', createdWindows.length === 1);
  check(
    'private mode marks the UI',
    await chrome.executeJavaScript('document.body.classList.contains("private-window")'),
  );
  const privateBadgeDisplay = await chrome.executeJavaScript(
    'getComputedStyle(document.getElementById("private-badge")).display',
  );
  check('private badge shown in private mode', privateBadgeDisplay !== 'none', privateBadgeDisplay);
  const privateTab = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  check('private tabs use an in-memory session', privateTab ? !privateTab.webContents.session.isPersistent() : false);

  const countBefore = await chrome.executeJavaScript('window.jaklyn.getHistory().then((h) => h.length)');
  await privateTab.webContents.loadURL('https://example.com/?private-visit');
  await sleep(3000);
  const countAfter = await chrome.executeJavaScript('window.jaklyn.getHistory().then((h) => h.length)');
  check('private browsing not added to history', countAfter === countBefore, `${countBefore} -> ${countAfter}`);

  await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
  await sleep(1200);
  check(
    'private mode off restores normal UI',
    !(await chrome.executeJavaScript('document.body.classList.contains("private-window")')),
  );
  check(
    'private badge hidden after leaving private mode',
    (await chrome.executeJavaScript('getComputedStyle(document.getElementById("private-badge")).display')) === 'none',
  );

  // Start page themes + custom CSS: theme param lands on <html>, custom CSS
  // link applies its rules, removal restores the theme default.
  await chrome.executeJavaScript("window.jaklyn.updateSettings({ startPageTheme: 'minimal' })");
  await sleep(1500);
  const themedStart = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  const themedAttr = themedStart
    ? await themedStart.webContents.executeJavaScript('document.documentElement.dataset.theme')
    : 'none';
  check('start page theme applied', themedAttr === 'minimal', String(themedAttr));

  const cssBytes = new TextEncoder().encode('#jaklyn-search input{color:rgb(255,0,0)}').buffer;
  await chrome.executeJavaScript(
    `window.jaklyn.uploadStartPageCss('probe.css', new Uint8Array([${[...new Uint8Array(cssBytes)].join(',')}]).buffer)`,
  );
  await sleep(1500);
  const cssLinkPresent = themedStart
    ? await themedStart.webContents.executeJavaScript(
        "!!document.querySelector('link[rel=\"stylesheet\"][href*=\"start-page.css\"]')",
      )
    : false;
  check('custom css link present on start page', cssLinkPresent === true, String(cssLinkPresent));
  const searchColor = themedStart
    ? await themedStart.webContents.executeJavaScript(
        "getComputedStyle(document.getElementById('q')).color",
      )
    : 'none';
  check('custom css rule applied', searchColor === 'rgb(255, 0, 0)', String(searchColor));

  // Custom CSS also applies in a private window (file:// link mechanism proof).
  await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
  await sleep(1500);
  const privateStart = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  const privateColor = privateStart
    ? await privateStart.webContents.executeJavaScript(
        "getComputedStyle(document.getElementById('q')).color",
      )
    : 'none';
  check('custom css applied in private window', privateColor === 'rgb(255, 0, 0)', String(privateColor));

  // Video wallpaper + custom CSS together: the video layer must survive
  // while custom rules are active (combo pinned per final review). Uses a
  // real tiny mp4: garbage bytes make Chromium fire `error` and start.html
  // removes the element by design.
  const tinyMp4 = fs.readFileSync('/tmp/opencode/tiny.mp4');
  await chrome.executeJavaScript(
    `window.jaklyn.uploadWallpaper('combo.mp4', new Uint8Array([${[...tinyMp4].join(',')}]).buffer)`,
  );
  await sleep(2000);
  const comboStart = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  const comboState = comboStart
    ? await comboStart.webContents.executeJavaScript(
        "(() => { const v = document.querySelector('video.wallpaper'); const q = document.getElementById('q'); return JSON.stringify({ hasVideo: !!v, ready: v ? v.readyState : -1, color: q ? getComputedStyle(q).color : 'none' }); })()",
      )
    : '{"hasVideo":false,"ready":-1,"color":"none"}';
  const combo = JSON.parse(String(comboState));
  check('video wallpaper coexists with custom css', combo.hasVideo === true && combo.color === 'rgb(255, 0, 0)', String(comboState));
  await chrome.executeJavaScript('window.jaklyn.removeWallpaper()');
  await sleep(800);

  await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
  await sleep(1200);

  await chrome.executeJavaScript('window.jaklyn.removeStartPageCss()');
  await sleep(1500);
  const startAfterRemove = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('start.html'),
  );
  const colorAfterRemove = startAfterRemove
    ? await startAfterRemove.webContents.executeJavaScript(
        "getComputedStyle(document.getElementById('q')).color",
      )
    : 'none';
  check('custom css removal restores theme default', colorAfterRemove !== 'rgb(255, 0, 0)', String(colorAfterRemove));
  await chrome.executeJavaScript("window.jaklyn.updateSettings({ startPageTheme: 'clean' })");
  await sleep(800);

  // Only one overlay is shown at a time: opening the menu replaces the extensions panel.
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('extensions')");
  await sleep(800);
  await chrome.executeJavaScript('document.getElementById("menu-btn").click()');
  await sleep(800);
  const menuPanel = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('menu.html'),
  );
  check('menu replaces an open panel', !!menuPanel);
  if (menuPanel) {
    check('menu panel resized', menuPanel.getBounds().width === 300, JSON.stringify(menuPanel.getBounds()));
  }

  // Clear browsing data through the real IPC.
  await chrome.executeJavaScript(
    "window.jaklyn.clearBrowsingData({ history: true, cookies: false, cache: false, downloads: false })",
  );
  await sleep(500);
  const historyAfterClear = await chrome.executeJavaScript('window.jaklyn.getHistory().then((h) => h.length)');
  check('clear browsing data wipes history', historyAfterClear === 0, String(historyAfterClear));

  // Scroll memory (U8): scroll a tall page, leave, come back, land in place.
  const http = require('node:http');
  const tallServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><body style="margin:0"><div style="height:4000px">tall</div></body></html>');
  });
  await new Promise((resolve) => tallServer.listen(0, '127.0.0.1', resolve));
  const tallUrl = `http://127.0.0.1:${tallServer.address().port}/page`;
  const findTabView = (needle) =>
    win.contentView.children.find(
      (v) => typeof v.webContents !== 'undefined' && !v.webContents.isDestroyed() && v.webContents.getURL().includes(needle),
    );
  try {
    await chrome.executeJavaScript(`window.jaklyn.newTab(${JSON.stringify(tallUrl)})`);
    await waitFor(async () => (await findTabView('127.0.0.1')?.webContents.executeJavaScript('document.readyState')) === 'complete');
    const tallView = findTabView('127.0.0.1');
    await tallView.webContents.executeJavaScript('window.scrollTo(0, 1200)');
    await sleep(600); // let the throttled scroll report reach the store
    await tallView.webContents.loadURL('https://example.com/');
    await sleep(1200);
    await tallView.webContents.loadURL(tallUrl);
    await sleep(1200);
    const restoredY = await tallView.webContents.executeJavaScript('window.scrollY');
    check('scroll position restored on revisit', restoredY > 1000, String(restoredY));

    // Private windows must not leak scroll positions to disk.
    await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
    await sleep(1500);
    const privateScrollUrl = `${tallUrl}?private=1`;
    await chrome.executeJavaScript(`window.jaklyn.newTab(${JSON.stringify(privateScrollUrl)})`);
    await waitFor(
      async () => (await findTabView('private=1')?.webContents.executeJavaScript('document.readyState')) === 'complete',
    );
    const privateScrollView = findTabView('private=1');
    await privateScrollView.webContents.executeJavaScript('window.scrollTo(0, 1500)');
    await sleep(600);
    await chrome.executeJavaScript('window.jaklyn.togglePrivateMode()');
    await sleep(1200);
    const scrollFile = path.join(app.getPath('userData'), 'scroll.json');
    const storedScroll = fs.existsSync(scrollFile) ? JSON.parse(fs.readFileSync(scrollFile, 'utf8')) : {};
    check('private scroll positions are not saved', !(privateScrollUrl in storedScroll));
  } finally {
    tallServer.close();
  }

  // Quit guard (U9): no prompt at 4 tabs, prompt at 5, confirm bypasses after.
  // A harness listener prevents every test close from destroying the window.
  win.on('close', (event) => event.preventDefault());
  const httpTabCount = () =>
    win.contentView.children.filter(
      (v) =>
        typeof v.webContents !== 'undefined' &&
        !v.webContents.isDestroyed() &&
        /^https?:/i.test(v.webContents.getURL()),
    ).length;
  while (httpTabCount() > 4) {
    await chrome.executeJavaScript('[...document.querySelectorAll(".tab .close")].pop().click()');
    await sleep(400);
  }
  while (httpTabCount() < 4) {
    await chrome.executeJavaScript('window.jaklyn.newTab("https://example.com/")');
    await sleep(500);
  }
  messageBoxCalls.length = 0;
  win.close();
  await sleep(700);
  check('no quit prompt below five tabs', messageBoxCalls.length === 0 && !win.isDestroyed(), String(messageBoxCalls.length));

  await chrome.executeJavaScript('window.jaklyn.newTab("https://example.com/")');
  await waitFor(async () => httpTabCount() === 5);
  messageBoxResponse = 1; // Cancel
  win.close();
  await sleep(700);
  check(
    'quit prompt at five tabs',
    messageBoxCalls.length === 1 && String(messageBoxCalls[0].message).includes('5') && !win.isDestroyed(),
    JSON.stringify(messageBoxCalls.map((c) => c.message)),
  );

  messageBoxResponse = 0; // Close tabs
  win.close();
  await sleep(700);
  check('confirming close asks only once', messageBoxCalls.length === 2, String(messageBoxCalls.length));
  win.close();
  await sleep(500);
  check('confirmed window does not prompt again', messageBoxCalls.length === 2 && !win.isDestroyed(), String(messageBoxCalls.length));

  // Start shortcuts: bridge only on the start page; save, render, form, remove.
  const shortcutStartView = findTabView('start.html');
  check(
    'shortcut bridge present on start page',
    !!shortcutStartView &&
      (await shortcutStartView.webContents.executeJavaScript(`typeof window.jaklynShortcuts?.save`)) === 'function',
  );
  await chrome.executeJavaScript('window.jaklyn.newTab("https://example.com/")');
  await waitFor(async () => findTabView('example.com')?.webContents.getURL().startsWith('https://example.com/'));
  const webShortcutsBridge = await findTabView('example.com').webContents.executeJavaScript(
    `typeof window.jaklynShortcuts`,
  );
  check('no shortcut bridge on web pages', webShortcutsBridge === 'undefined', webShortcutsBridge);

  await shortcutStartView.webContents.executeJavaScript(
    `window.jaklynShortcuts.save([{ name: 'Example', url: 'example.com' }]); 'started'`,
  );
  const savedShortcuts = await waitFor(
    async () =>
      (await chrome.executeJavaScript('window.jaklyn.getSettings().then((s) => JSON.stringify(s.startShortcuts))')) ===
      JSON.stringify([{ name: 'Example', url: 'https://example.com/' }]),
  );
  check('shortcut saved and normalized', savedShortcuts);
  const tileLabels = async () =>
    shortcutStartView.webContents.executeJavaScript(
      `[...document.querySelectorAll('#shortcut-row .tile .tile-label')].map((el) => el.textContent).join(',')`,
    );
  check('shortcut tile rendered after reload', await waitFor(async () => (await tileLabels()) === 'Example,Add shortcut'));
  check(
    'shortcut icon renders',
    await waitFor(async () => {
      const hasIcon = await shortcutStartView.webContents.executeJavaScript(
        `document.querySelector('#shortcut-row .tile-icon') !== null`,
      );
      return hasIcon;
    }),
  );

  // Add a second tile through the on-page form.
  await shortcutStartView.webContents.executeJavaScript(`document.querySelector('#shortcut-row .tile:last-child').click()`);
  await shortcutStartView.webContents.executeJavaScript(`
    document.getElementById('shortcut-name').value = 'Docs';
    document.getElementById('shortcut-url').value = 'developer.mozilla.org';
    document.getElementById('shortcut-form').requestSubmit();
  `);
  check(
    'shortcut added through the form',
    await waitFor(async () => (await tileLabels()) === 'Example,Docs,Add shortcut'),
  );

  await shortcutStartView.webContents.executeJavaScript(`window.jaklynShortcuts.save([]); 'started'`);
  check('shortcuts removed', await waitFor(async () => (await tileLabels()) === 'Add shortcut'));

  const accentHex = await chrome.executeJavaScript('window.jaklyn.getSettings().then((s) => s.accentColor)');
  const accentRgb = `rgb(${[1, 3, 5].map((i) => parseInt(accentHex.slice(i, i + 2), 16)).join(', ')})`;
  const addTileBg = await shortcutStartView.webContents.executeJavaScript(
    `getComputedStyle(document.querySelector('#shortcut-row .tile:last-child .tile-icon')).backgroundColor`,
  );
  check('add tile uses the accent color', addTileBg === accentRgb, `${addTileBg} vs ${accentRgb}`);

  // Danger Zone tab is visible; cancelling fresh reset keeps profile data.
  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('settings')");
  await sleep(800);
  const settingsPanel = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('settings.html'),
  );
  await settingsPanel.webContents.executeJavaScript(
    `document.querySelector('[data-tab="danger-zone"]').click()`,
  );
  await sleep(300);
  const dangerPath = await settingsPanel.webContents.executeJavaScript(`
    getComputedStyle(document.querySelector('[data-tab-content="danger-zone"]')).display
  `);
  check('danger zone tab shows fresh reset', dangerPath !== 'none', dangerPath);
  messageBoxCalls.length = 0;
  messageBoxResponse = 0; // Cancel button in the fresh-reset dialog
  await settingsPanel.webContents.executeJavaScript(`document.getElementById('fresh-reset').click()`);
  await sleep(500);
  check(
    'fresh reset asks before wiping',
    messageBoxCalls.length === 1 && String(messageBoxCalls[0].title).includes('Fresh reset'),
    JSON.stringify(messageBoxCalls.map((c) => c.title)),
  );
  check(
    'cancelling fresh reset keeps settings',
    fs.existsSync(path.join(app.getPath('userData'), 'settings.json')),
  );

  const failed = results.some(([, ok]) => !ok);
  console.log(failed ? 'SOME CHECKS FAILED' : 'ALL APP CHECKS PASSED');
  app.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('TEST ERROR', error);
  app.exit(1);
});
