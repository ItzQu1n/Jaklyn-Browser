// Headless checks for the renderers (chrome, downloads, history, settings) and the stores.
// Run with: npm test
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const results = [];
const check = (name, ok) => results.push([name, ok]);

function makeDom(htmlFile, apiFactory) {
  const html = fs.readFileSync(path.join(root, 'dist/renderer', htmlFile), 'utf8');
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'file:///test/' + htmlFile,
  });
  const calls = [];
  dom.window.jaklyn = apiFactory(calls);
  const jsFile = htmlFile === 'index.html' ? 'renderer.js' : htmlFile.replace('.html', '.js');
  dom.window.eval(fs.readFileSync(path.join(root, 'dist/renderer', jsFile), 'utf8'));
  return { window: dom.window, doc: dom.window.document, calls };
}

const tick = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

const defaultSettings = {
  topBarColor: '#26282f',
  accentColor: '#7cc4ff',
  fontFamily: 'system',
  customFontName: null,
  searchEngine: 'duckduckgo',
  toolbarPosition: 'top',
  tabStripPosition: 'top',
  bookmarksDisplay: 'panel',
  setupComplete: true,
  googleServices: true,
  sessionRestoreAsk: false,
  features: {
    tabGroups: true,
    verticalTabs: true,
    sessionRestore: true,
    bookmarks: true,
    downloads: true,
    history: true,
    extensions: true,
    privateMode: true,
    findBar: true,
    zoomMemory: true,
    aiBridge: false,
    devViewSource: true,
    devLocalFiles: true,
    devMobileEmulation: true,
    devJsonViewer: true,
  },
};

const completed = { id: '1', filename: 'done.zip', url: 'https://x/done.zip', savePath: '/dl/done.zip', totalBytes: 100, receivedBytes: 100, state: 'completed', paused: false };
const progressing = { id: '2', filename: 'busy.iso', url: 'https://x/busy.iso', savePath: '/dl/busy.iso', totalBytes: 200, receivedBytes: 50, state: 'progressing', paused: false };

async function chromeTest() {
  const { window, doc, calls } = makeDom('index.html', (calls) => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: [{ id: 1, title: 'T', url: 'https://example.com', favicon: null, loading: false, canGoBack: false, canGoForward: false }],
          activeId: 1,
          downloads: [progressing],
          bookmarks: [],
        });
      }
      if (name === 'getSettings') {
        return Promise.resolve({ ...defaultSettings, topBarColor: '#303540', toolbarPosition: 'bottom', tabStripPosition: 'left' });
      }
      if (name === 'getExtensionActions') {
        return Promise.resolve([{ id: 'ext-1', name: 'Popup Ext', icon: null, popupPath: 'popup.html' }]);
      }
      return Promise.resolve();
    },
  }));

  await tick();
  const click = (id) => doc.getElementById(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

  click('new-tab');
  click('back');
  click('forward');
  click('reload');
  click('menu-btn');
  click('bookmark-btn');
  const input = doc.getElementById('address');
  input.dispatchEvent(new window.Event('focus', { bubbles: true }));
  input.value = 'example.com';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  doc.getElementById('address-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'F11', bubbles: true }));
  for (const key of ['f', 'p', '=', '-', '0']) {
    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }));
  }
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 't', ctrlKey: true, shiftKey: true, bubbles: true }));
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'n', ctrlKey: true, shiftKey: true, bubbles: true }));
  doc.querySelector('.tab').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

  const called = (name) => calls.some((c) => c[0] === name);
  check('chrome: new tab button', called('newTab'));
  check('chrome: back button', called('back'));
  check('chrome: forward button', called('forward'));
  check('chrome: reload button', called('reload'));
  check('chrome: menu button opens menu', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'menu'));
  check('chrome: bookmark button toggles bookmark', calls.some((c) => c[0] === 'toggleBookmark' && c[1] === 'https://example.com'));
  check('chrome: Ctrl+F opens find', called('openFind'));
  check('chrome: Ctrl+P prints page', called('printPage'));
  check('chrome: Ctrl+= zooms in', called('zoomIn'));
  check('chrome: Ctrl+- zooms out', called('zoomOut'));
  check('chrome: Ctrl+0 resets zoom', called('zoomReset'));
  check('chrome: Ctrl+Shift+N toggles private mode', called('togglePrivateMode'));
  check('chrome: Ctrl+Shift+T reopens closed tab', called('reopenClosedTab'));
  check('chrome: right-click opens tab menu', calls.some((c) => c[0] === 'showTabMenu' && c[1] === 1));
  check('chrome: address bar navigates', calls.some((c) => c[0] === 'navigate' && c[1] === 'example.com'));
  check('chrome: address focus preconnects search', called('preconnectSearch'));
  check('chrome: F11 toggles fullscreen', called('toggleFullscreen'));
  check('chrome: saved top bar color applied', doc.documentElement.style.getPropertyValue('--bg-raised') === '#303540');

  const extBtn = doc.querySelector('.ext-btn');
  check('chrome: extension action button rendered', !!extBtn);
  extBtn?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check('chrome: extension action opens popup', calls.some((c) => c[0] === 'openExtensionPopup' && c[1] === 'ext-1'));
  check('chrome: toolbar bottom layout applied', doc.body.classList.contains('toolbar-bottom'));
  check('chrome: left tab strip layout applied', doc.body.classList.contains('tabs-left'));
  // chromeTest uses defaultSettings (no startPageTheme field) → defaults clean.
  check('chrome: clean theme class applied by default', doc.body.classList.contains('theme-clean'));

  check('chrome: window title follows the active tab', doc.title === 'T');

  const tabEl = doc.querySelector('.tab');
  const card = doc.getElementById('tab-card');
  tabEl.getBoundingClientRect = () => ({ left: 1000, top: 5, right: 1100, bottom: 40, width: 100, height: 35 });
  doc.getElementById('toolbar').getBoundingClientRect = () => ({ left: 0, top: 36, right: 1280, bottom: 86, width: 1280, height: 50 });
  Object.defineProperty(card, 'offsetWidth', { value: 200, configurable: true });
  Object.defineProperty(card, 'offsetHeight', { value: 50, configurable: true });
  doc.body.classList.remove('tabs-left');
  tabEl.dispatchEvent(new window.MouseEvent('mouseenter'));
  check(
    'chrome: hover card shows the full url',
    !!card && !card.classList.contains('hidden') && card.textContent.includes('https://example.com'),
  );
  check(
    'chrome: hover card sits under the tab and inside the window',
    card.style.top === '46px' && card.style.left === '816px',
    `${card.style.top} ${card.style.left}`,
  );

  // With the tab strip on the left the card must stay inside the strip,
  // because the page view covers everything to its right.
  doc.body.classList.add('tabs-left');
  doc.getElementById('tabstrip').getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 768, width: 200, height: 768 });
  tabEl.getBoundingClientRect = () => ({ left: 10, top: 5, right: 190, bottom: 40, width: 180, height: 35 });
  tabEl.dispatchEvent(new window.MouseEvent('mouseenter'));
  check(
    'chrome: hover card stays inside a left strip',
    card.style.left === '8px' && card.style.maxWidth === '184px',
    `${card.style.left} ${card.style.maxWidth}`,
  );
  tabEl.dispatchEvent(new window.MouseEvent('mouseleave'));
  check('chrome: hover card hides', card.classList.contains('hidden'));
}

async function audioIndicatorTest() {
  const calls = [];
  const { window, doc } = makeDom('index.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: [{ id: 3, title: 'Music', url: 'https://music.example', favicon: null, loading: false, canGoBack: false, canGoForward: false, pinned: false, groupId: null, audible: true, muted: false }],
          activeId: 3,
          downloads: [],
          bookmarks: [],
        });
      }
      if (name === 'getSettings') return Promise.resolve(defaultSettings);
      if (name === 'getExtensionActions') return Promise.resolve([]);
      return Promise.resolve();
    },
  }));
  await tick();
  const icon = doc.querySelector('.audio-icon');
  check('chrome: audible tab shows the audio icon', !!icon && !!icon.querySelector('svg'));
  icon?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check(
    'chrome: audio icon mutes the tab',
    calls.some((c) => c[0] === 'setTabMuted' && c[1] === 3 && c[2] === true),
  );
}

async function pinnedTabTest() {
  const { doc } = makeDom('index.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: [{ id: 7, title: 'Pinned', url: 'https://x/', favicon: null, loading: false, canGoBack: false, canGoForward: false, pinned: true }],
          activeId: 7,
          downloads: [],
          bookmarks: [],
        });
      }
      if (name === 'getSettings') return Promise.resolve(defaultSettings);
      if (name === 'getExtensionActions') return Promise.resolve([]);
      return Promise.resolve();
    },
  }));
  await tick();
  const tab = doc.querySelector('.tab');
  check(
    'chrome: pinned tab rendered compact',
    tab.classList.contains('pinned') && !tab.querySelector('.title') && !tab.querySelector('.close'),
  );
}

async function findPanelTest() {
  const calls = [];
  let resultCb = null;
  const { window, doc } = makeDom('find.html', () => ({
    findQuery: (text, forward, findNext) => { calls.push(['findQuery', text, forward, findNext]); return Promise.resolve(); },
    findStop: () => { calls.push(['findStop']); return Promise.resolve(); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
    onFindResult: (cb) => { resultCb = cb; },
    onFindFocus: () => {},
  }));

  const input = doc.getElementById('find');
  input.value = 'hello';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  check('find: typing queries page', calls.some((c) => c[0] === 'findQuery' && c[1] === 'hello' && c[2] === true && c[3] === true));

  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check('find: Enter finds next', calls.some((c) => c[0] === 'findQuery' && c[1] === 'hello' && c[3] === false));

  resultCb({ matches: 3, activeMatchOrdinal: 2 });
  check('find: match count shown', doc.getElementById('count').textContent === '2/3');

  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('find: Escape closes panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'));
}

async function tabGroupsTest() {
  let stateCb = null;
  const calls = [];
  const baseTabs = [
    { id: 1, title: 'One', url: 'https://a/', favicon: null, loading: false, canGoBack: false, canGoForward: false, pinned: false, groupId: 'group-1' },
    { id: 2, title: 'Two', url: 'https://b/', favicon: null, loading: false, canGoBack: false, canGoForward: false, pinned: false, groupId: 'group-1' },
    { id: 3, title: 'Three', url: 'https://c/', favicon: null, loading: false, canGoBack: false, canGoForward: false, pinned: false, groupId: null },
  ];
  const { window, doc } = makeDom('index.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: baseTabs,
          groups: [{ id: 'group-1', name: 'Work', color: '#ff8a80', collapsed: false }],
          activeId: 1,
          downloads: [],
          bookmarks: [],
        });
      }
      if (name === 'getSettings') return Promise.resolve(defaultSettings);
      if (name === 'isPrivateMode') return Promise.resolve(false);
      if (name === 'getExtensionActions') return Promise.resolve([]);
      if (name === 'onState') { stateCb = args[0]; return undefined; }
      return Promise.resolve();
    },
  }));

  await tick();
  check('groups: pill rendered once', doc.querySelectorAll('.group-pill').length === 1);
  check('groups: pill name', doc.querySelector('.group-pill span').textContent === 'Work');
  check('groups: member tabs marked', doc.querySelectorAll('.tab.grouped').length === 2);

  doc.querySelector('.group-pill').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check('groups: pill click toggles group', calls.some((c) => c[0] === 'toggleGroup' && c[1] === 'group-1'));

  stateCb({
    tabs: baseTabs,
    groups: [{ id: 'group-1', name: 'Work', color: '#ff8a80', collapsed: true }],
    activeId: 1,
  });
  check('groups: collapsed hides member tabs', doc.querySelectorAll('.tab').length === 1);
}

async function menuPanelTest() {
  const calls = [];
  const { doc } = makeDom('menu.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      return Promise.resolve();
    },
  }));

  const clickAction = (action) => doc.querySelector(`[data-action="${action}"]`).click();

  clickAction('new-tab');
  check(
    'menu: new tab then closes',
    calls.some((c) => c[0] === 'newTab') && calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'),
  );

  calls.length = 0;
  clickAction('history');
  check(
    'menu: history switches panel without closing',
    calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'history') &&
      !calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'),
  );

  calls.length = 0;
  clickAction('find');
  check('menu: find opens find bar', calls.some((c) => c[0] === 'openFind'));

  calls.length = 0;
  clickAction('extensions');
  check('menu: extensions switches panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'extensions'));

  calls.length = 0;
  clickAction('clear-data');
  check('menu: clear data switches panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'cleardata'));

  calls.length = 0;
  clickAction('toggle-private');
  check('menu: private mode toggle', calls.some((c) => c[0] === 'togglePrivateMode'));

  calls.length = 0;
  clickAction('zoom-in');
  check('menu: zoom in', calls.some((c) => c[0] === 'zoomIn'));

  calls.length = 0;
  clickAction('settings');
  check('menu: settings switches panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'settings'));

  calls.length = 0;
  clickAction('view-source');
  check('menu: view source', calls.some((c) => c[0] === 'viewSource'));
}

async function startPageWallpaperTest() {
  const html = fs.readFileSync(path.join(root, 'dist/renderer/start.html'), 'utf8');
  const imageDom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///test/start.html?wallpaper=file%3A%2F%2F%2Ftmp%2Fwall.png&accent=%23ff0000&search=https%3A%2F%2Fduckduckgo.com%2F%3Fq%3D',
  });
  const imageBody = imageDom.window.document.body;
  check('start page: image wallpaper applied', imageBody.style.backgroundImage.includes('/tmp/wall.png'), imageBody.style.backgroundImage);
  check('start page: shade added', !!imageBody.querySelector('.wallpaper-shade'));

  const videoDom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///test/start.html?wallpaper=file%3A%2F%2F%2Ftmp%2Fwall.mp4',
  });
  const video = videoDom.window.document.querySelector('video.wallpaper');
  check('start page: video wallpaper element', !!video && video.src.endsWith('/tmp/wall.mp4'), video ? video.src : 'none');
  check('start page: video hidden until it has a frame', !!video && !video.classList.contains('ready'));
  video.dispatchEvent(new videoDom.window.Event('loadeddata'));
  check('start page: video shown once loaded', video.classList.contains('ready'));
  video.dispatchEvent(new videoDom.window.Event('error'));
  check(
    'start page: broken video removed instead of painted',
    !videoDom.window.document.querySelector('video.wallpaper'),
  );
  check(
    'start page: dark background behind the wallpaper',
    videoDom.window.getComputedStyle(videoDom.window.document.documentElement).backgroundColor === 'rgb(22, 23, 27)',
    videoDom.window.getComputedStyle(videoDom.window.document.documentElement).backgroundColor,
  );
  imageDom.window.close();
  videoDom.window.close();

  const themedDom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///test/start.html?theme=minimal&css=file%3A%2F%2F%2Ftmp%2Fcustom.css',
  });
  const themedDoc = themedDom.window.document;
  check('start page: theme param sets data-theme', themedDoc.documentElement.dataset.theme === 'minimal');
  const customLink = themedDoc.querySelector('link[rel="stylesheet"][href*="custom.css"]');
  check('start page: custom css link injected', !!customLink);
  const themeStyle = themedDoc.querySelector('style[data-jaklyn-theme]');
  check(
    'start page: custom css after theme styles (DOM order)',
    !!customLink && !!themeStyle && (themeStyle.compareDocumentPosition(customLink) & 4) !== 0,
  );
  check('start page: jaklyn block hooks exist',
    !!themedDoc.getElementById('jaklyn-logo') &&
    !!themedDoc.getElementById('jaklyn-search') &&
    !!themedDoc.getElementById('jaklyn-shortcuts') &&
    !!themedDoc.getElementById('jaklyn-tip') &&
    !!themedDoc.getElementById('jaklyn-hint'));

  const defaultDom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'file:///test/start.html',
  });
  check('start page: theme defaults to clean', defaultDom.window.document.documentElement.dataset.theme === 'clean');
  check('start page: no custom css without css param', !defaultDom.window.document.querySelector('link[rel="stylesheet"][href*="custom.css"], style[data-jaklyn-custom]'));
  themedDom.window.close();
  defaultDom.window.close();
}

async function storePanelTest() {
  const installedInfo = {
    id: 'ext-1', name: 'Always Dark', version: '1.0.0', enabled: true,
    report: { manifestVersion: 3, name: 'Always Dark', version: '1.0.0', permissions: [], hostPermissions: [], capabilities: [] },
  };
  const entries = [
    { id: 'always-dark', name: 'Always Dark', version: '1.1.0', description: 'Dark everywhere', source: 'native', license: 'MIT', categories: ['Appearance'], permissions: [], size: 586 },
    { id: 'hide-shorts', name: 'Hide Shorts', version: '1.0.0', description: 'Hides shorts', source: 'native', license: 'MIT', categories: ['Media'], permissions: [], size: 600 },
    { id: 'dark-reader', name: 'Dark Reader', version: 'latest', description: 'Dark mode', source: 'external', license: 'MIT', categories: ['Appearance'], homepage: 'https://x' },
    { id: 'icon-ext', name: 'Icon Ext', version: '1.0.0', description: 'Has an icon', source: 'external', license: 'MIT', categories: ['Tools'], homepage: 'https://y', icon: 'data:image/png;base64,AAAA' },
  ];
  const { window, doc, calls } = makeDom('store.html', (calls) => ({
    getExtensionRegistry: () => Promise.resolve(entries),
    getExtensions: () => Promise.resolve([installedInfo]),
    onExtensions: () => {},
    installRegistryExtension: (id) => { calls.push(['installRegistryExtension', id]); return Promise.resolve(installedInfo); },
    openRegistryExtension: (id) => { calls.push(['openRegistryExtension', id]); return Promise.resolve(); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
  }));

  await tick(120);
  const cards = () => [...doc.querySelectorAll('.card')];
  const cardFor = (name) => cards().find((c) => c.querySelector('.name').textContent === name);
  const actionOf = (name) => cardFor(name).querySelector('.action');

  check('store: entries rendered', cards().length === 4);
  check(
    'store: entry icon rendered',
    cardFor('Icon Ext')?.querySelector('.icon img')?.src.startsWith('data:image/png') ?? false,
  );
  check('store: update offered for installed native', actionOf('Always Dark').textContent === 'Update');
  check('store: install offered for new native', actionOf('Hide Shorts').textContent === 'Install');
  check('store: open offered for external', actionOf('Dark Reader').textContent === 'Open');
  check('store: categories rendered', [...doc.querySelectorAll('.chip')].map((c) => c.textContent).includes('Appearance'));

  doc.getElementById('show-installed').click();
  check('store: back to installed', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'extensions'));

  const search = doc.getElementById('search');
  search.value = 'shorts';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  check('store: search filters', cards().length === 1);
  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));

  [...doc.querySelectorAll('.chip')].find((c) => c.textContent === 'Appearance').click();
  check('store: category filters', cards().length === 2);

  actionOf('Always Dark').click();
  check('store: update installs', calls.some((c) => c[0] === 'installRegistryExtension' && c[1] === 'always-dark'));

  [...doc.querySelectorAll('.chip')].find((c) => c.textContent === 'All').click();
  actionOf('Hide Shorts').click();
  check('store: install installs', calls.some((c) => c[0] === 'installRegistryExtension' && c[1] === 'hide-shorts'));

  actionOf('Dark Reader').click();
  check('store: external opens', calls.some((c) => c[0] === 'openRegistryExtension' && c[1] === 'dark-reader'));
}

async function bookmarksBarTest() {
  const { doc } = makeDom('index.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: [],
          groups: [],
          activeId: null,
          downloads: [],
          bookmarks: [{ url: 'https://example.com/', title: 'Example', addedAt: 1 }],
        });
      }
      if (name === 'getSettings') return Promise.resolve({ ...defaultSettings, bookmarksDisplay: 'bar' });
      if (name === 'isPrivateMode') return Promise.resolve(false);
      if (name === 'getExtensionActions') return Promise.resolve([]);
      return Promise.resolve();
    },
  }));

  await tick();
  check(
    'bookmarks bar shown when enabled',
    doc.body.classList.contains('bookmarks-bar') && doc.querySelectorAll('.bm-item').length === 1,
  );
  check('bookmarks bar item title', doc.querySelector('.bm-item').textContent === 'Example');
}

async function clearDataPanelTest() {
  const { window, doc, calls } = makeDom('cleardata.html', (calls) => ({
    clearBrowsingData: (options) => { calls.push(['clearBrowsingData', options]); return Promise.resolve(); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
  }));

  const click = () => doc.getElementById('clear').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

  for (const id of ['history', 'cookies', 'cache', 'downloads']) doc.getElementById(id).checked = false;
  click();
  check('clear data: nothing selected is explained', doc.getElementById('status').textContent === 'Nothing selected.');

  doc.getElementById('history').checked = true;
  doc.getElementById('cache').checked = true;
  click();
  await tick();
  const call = calls.find((c) => c[0] === 'clearBrowsingData');
  check(
    'clear data: selected options sent',
    !!call && call[1].history === true && call[1].cache === true && call[1].cookies === false && call[1].downloads === false,
  );
  check('clear data: status updated', doc.getElementById('status').textContent === 'Browsing data cleared.');
}

async function tabClosedToastTest() {
  let tabClosedCb = null;
  const { window, doc, calls } = makeDom('index.html', (calls) => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getInitState') return Promise.resolve({ tabs: [], activeId: null, downloads: [], bookmarks: [] });
      if (name === 'getSettings') return Promise.resolve(defaultSettings);
      if (name === 'isPrivateMode') return Promise.resolve(false);
      if (name === 'getExtensionActions') return Promise.resolve([]);
      if (name === 'onTabClosed') {
        tabClosedCb = args[0];
        return undefined;
      }
      return Promise.resolve();
    },
  }));

  await tick();
  const toast = doc.getElementById('toast');
  check('toast hidden at first', toast.classList.contains('hidden'));

  tabClosedCb();
  check('toast shown after closing a tab', !toast.classList.contains('hidden'));
  check(
    'toast text',
    toast.textContent.includes('Looks like you closed a tab') && toast.textContent.includes('Want to undo?'),
  );

  doc.getElementById('toast-undo').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  check('toast undo reopens', calls.some((c) => c[0] === 'reopenClosedTab'));
  check('toast hidden after undo', toast.classList.contains('hidden'));
}

async function downloadsPanelTest() {
  let updateCb = null;
  const { window, doc, calls } = makeDom('downloads.html', (calls) => ({
    getDownloads: () => Promise.resolve([completed, progressing]),
    onDownloads: (cb) => { updateCb = cb; },
    getSettings: () => Promise.resolve({ ...defaultSettings, accentColor: '#ff0000' }),
    onSettings: () => {},
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
    openDownloadedFile: (p) => { calls.push(['openDownloadedFile', p]); return Promise.resolve(); },
    showDownloadedFile: () => Promise.resolve(),
    pauseDownload: () => Promise.resolve(),
    resumeDownload: () => Promise.resolve(),
    cancelDownload: () => Promise.resolve(),
    openDownloadsFolder: () => Promise.resolve(),
  }));

  await tick();
  const rows = () => [...doc.querySelectorAll('.download')];
  const rowFor = (name) => rows().find((r) => r.querySelector('.name').textContent === name);

  check('downloads: rows rendered', rows().length === 2);
  check('downloads: accent color applied', doc.documentElement.style.getPropertyValue('--accent') === '#ff0000');
  check('downloads: completed has no progress line', !rowFor('done.zip').querySelector('.progress'));
  check('downloads: active has progress line', !!rowFor('busy.iso').querySelector('.progress'));

  const openBtn = [...rowFor('done.zip').querySelectorAll('.actions button')].find((b) => b.textContent === 'Open');
  openBtn.click();
  check('downloads: Open calls openDownloadedFile', calls.some((c) => c[0] === 'openDownloadedFile' && c[1] === '/dl/done.zip'));

  updateCb([{ ...progressing, state: 'completed', receivedBytes: 200 }]);
  check('downloads: progress line gone after completion', !rowFor('busy.iso').querySelector('.progress'));

  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('downloads: Escape closes panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'));
}

async function historyPanelTest() {
  const entries = [
    { url: 'https://example.com/', title: 'Example', visitedAt: Date.now() - 120000, visits: 2 },
    { url: 'https://jaklyn.dev/docs', title: 'Jaklyn docs', visitedAt: Date.now() - 7200000, visits: 1 },
  ];
  const { window, doc, calls } = makeDom('history.html', (calls) => ({
    getHistory: () => Promise.resolve(entries),
    getSettings: () => Promise.resolve(defaultSettings),
    onSettings: () => {},
    clearHistory: () => { calls.push(['clearHistory']); return Promise.resolve(); },
    navigate: (url) => { calls.push(['navigate', url]); return Promise.resolve(); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
  }));

  await tick();
  const rows = () => [...doc.querySelectorAll('.entry')];
  check('history: entries rendered', rows().length === 2);
  check('history: title shown', rows()[0].querySelector('.title').textContent === 'Example');

  const search = doc.getElementById('search');
  search.value = 'docs';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  check('history: search filters', rows().length === 1 && rows()[0].querySelector('.url').textContent.includes('jaklyn.dev'));

  rows()[0].click();
  check('history: entry click navigates', calls.some((c) => c[0] === 'navigate' && c[1] === 'https://jaklyn.dev/docs'));
  check('history: entry click closes panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'));

  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  doc.getElementById('clear').click();
  await tick();
  check('history: clear all', calls.some((c) => c[0] === 'clearHistory') && rows().length === 0);
}

async function bookmarksPanelTest() {
  const entries = [
    { url: 'https://example.com/', title: 'Example', addedAt: Date.now() - 5000 },
    { url: 'https://jaklyn.dev/', title: 'Jaklyn', addedAt: Date.now() - 10000 },
  ];
  let updateCb = null;
  const { window, doc, calls } = makeDom('bookmarks.html', (calls) => ({
    getBookmarks: () => Promise.resolve(entries),
    onBookmarks: (cb) => { updateCb = cb; },
    getSettings: () => Promise.resolve(defaultSettings),
    onSettings: () => {},
    removeBookmark: (url) => { calls.push(['removeBookmark', url]); return Promise.resolve(entries.filter((e) => e.url !== url)); },
    navigate: (url) => { calls.push(['navigate', url]); return Promise.resolve(); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
  }));

  await tick();
  const rows = () => [...doc.querySelectorAll('.entry')];
  check('bookmarks: entries rendered', rows().length === 2);
  check('bookmarks: title shown', rows()[0].querySelector('.title').textContent === 'Example');

  const search = doc.getElementById('search');
  search.value = 'jaklyn';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  check('bookmarks: search filters', rows().length === 1);

  rows()[0].querySelector('.open').click();
  check('bookmarks: entry click navigates', calls.some((c) => c[0] === 'navigate' && c[1] === 'https://jaklyn.dev/'));
  check('bookmarks: entry click closes panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'none'));

  search.value = '';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  rows()[0].querySelector('.remove').click();
  check('bookmarks: remove calls main', calls.some((c) => c[0] === 'removeBookmark' && c[1] === 'https://example.com/'));

  updateCb([entries[1]]);
  check('bookmarks: updates re-render', rows().length === 1);
}

async function extensionsPanelTest() {
  const info = {
    id: 'ext-1',
    name: 'Test Extension',
    version: '1.0.0',
    enabled: true,
    report: {
      manifestVersion: 3,
      name: 'Test Extension',
      version: '1.0.0',
      permissions: ['storage'],
      hostPermissions: [],
      capabilities: [
        { name: 'storage', status: 'supported' },
        { name: 'nativeMessaging', status: 'unsupported', detail: 'not available in Electron' },
      ],
    },
  };
  const { window, doc, calls } = makeDom('extensions.html', (calls) => ({
    getExtensions: () => Promise.resolve([info]),
    setExtensionEnabled: (id, enabled) => { calls.push(['setExtensionEnabled', id, enabled]); return Promise.resolve(); },
    removeExtension: (id) => { calls.push(['removeExtension', id]); return Promise.resolve(); },
    pickExtensionFile: () => { calls.push(['pickExtensionFile']); return Promise.resolve(null); },
    pickExtensionFolder: () => { calls.push(['pickExtensionFolder']); return Promise.resolve(null); },
    getFilePath: (file) => '/fake/' + file.name,
    installExtension: (source) => { calls.push(['installExtension', source]); return Promise.resolve(info); },
    setOpenPanel: (mode) => { calls.push(['setOpenPanel', mode]); return Promise.resolve(); },
    getExtensionRegistry: () => Promise.resolve([
      { id: 'always-dark', name: 'Always Dark', version: '1.0.0', description: 'Dark everywhere', source: 'native', license: 'MIT', package: 'packages/always-dark.zip', sha256: 'a'.repeat(64) },
      { id: 'dark-reader', name: 'Dark Reader', version: 'latest', description: 'Dark mode', source: 'external', license: 'MIT', homepage: 'https://example.com' },
      { id: 'installed-ext', name: 'Test Extension', version: 'latest', description: 'Already here', source: 'external', license: 'MIT', homepage: 'https://example.com' },
    ]),
    installRegistryExtension: (id) => { calls.push(['installRegistryExtension', id]); return Promise.resolve(info); },
    openRegistryExtension: (id) => { calls.push(['openRegistryExtension', id]); return Promise.resolve(); },
    onExtensions: () => {},
  }));

  await tick();
  check('extensions: extension listed', doc.querySelectorAll('#list .extension').length === 1);
  check('extensions: name shown', doc.querySelector('#list .extension .name').textContent === 'Test Extension');
  check('extensions: compat summary', /1 supported/.test(doc.querySelector('#list .extension .summary').textContent));

  const toggle = doc.querySelector('.extension input[type="checkbox"]');
  toggle.checked = false;
  toggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  check('extensions: toggle disables', calls.some((c) => c[0] === 'setExtensionEnabled' && c[1] === 'ext-1' && c[2] === false));

  doc.querySelector('.extension .remove').click();
  check('extensions: remove', calls.some((c) => c[0] === 'removeExtension' && c[1] === 'ext-1'));

  doc.getElementById('install-file').click();
  check('extensions: load file button', calls.some((c) => c[0] === 'pickExtensionFile'));
  doc.getElementById('install-folder').click();
  check('extensions: load folder button', calls.some((c) => c[0] === 'pickExtensionFolder'));

  doc.getElementById('browse-store').click();
  check('extensions: browse store button', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'store'));

  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  const droppedFile = new window.File(['x'], 'ext.zip');
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [droppedFile] } });
  doc.getElementById('dropzone').dispatchEvent(drop);
  await tick();
  check('extensions: dropping a file installs it', calls.some((c) => c[0] === 'installExtension' && c[1] === '/fake/ext.zip'));
}

async function settingsPanelTest() {
  let settings = { ...defaultSettings };
  const { window, doc, calls } = makeDom('settings.html', (calls) => ({
    getSettings: () => Promise.resolve(settings),
    getSearchEngines: () => Promise.resolve([
      { id: 'duckduckgo', name: 'DuckDuckGo', searchUrl: 'https://duckduckgo.com/?q=' },
      { id: 'google', name: 'Google', searchUrl: 'https://www.google.com/search?q=' },
    ]),
    updateSettings: (patch) => { calls.push(['updateSettings', patch]); settings = { ...settings, ...patch }; return Promise.resolve(settings); },
    uploadFont: (name, data) => {
      calls.push(['uploadFont', name, data.byteLength]);
      settings = { ...settings, fontFamily: 'custom', customFontName: name };
      return Promise.resolve(settings);
    },
    removeCustomFont: () => {
      calls.push(['removeCustomFont']);
      settings = { ...settings, fontFamily: 'system', customFontName: null };
      return Promise.resolve(settings);
    },
    uploadWallpaper: (name, data) => {
      calls.push(['uploadWallpaper', name, data.byteLength]);
      settings = { ...settings, wallpaper: 'wallpaper.png' };
      return Promise.resolve(settings);
    },
    removeWallpaper: () => {
      calls.push(['removeWallpaper']);
      settings = { ...settings, wallpaper: null };
      return Promise.resolve(settings);
    },
    uploadStartPageCss: (name, data) => {
      calls.push(['uploadStartPageCss', name, data.byteLength]);
      if (!/\.css$/i.test(name)) {
        return Promise.reject(new Error(`Unsupported start page CSS type: ${name.split('.').pop() || 'unknown'}`));
      }
      settings = { ...settings, customCssName: name };
      return Promise.resolve(settings);
    },
    removeStartPageCss: () => {
      calls.push(['removeStartPageCss']);
      settings = { ...settings, customCssName: null };
      return Promise.resolve(settings);
    },
    setOpenPanel: () => Promise.resolve(),
    openSetup: () => { calls.push(['openSetup']); return Promise.resolve(); },
  }));

  await tick();
  const fontSelect = doc.getElementById('font-family');
  const options = [...fontSelect.options].map((o) => o.value);
  check('settings: popular fonts listed', options.includes('Arial') && options.includes('Georgia') && options.includes('monospace'));
  check('settings: no custom option without upload', !options.includes('custom'));
  check('settings: remove disabled without font', doc.getElementById('remove-font').disabled);

  const topbar = doc.getElementById('topbar-color');
  topbar.value = '#112233';
  topbar.dispatchEvent(new window.Event('input', { bubbles: true }));
  await tick(300);
  check('settings: color change saved', calls.some((c) => c[0] === 'updateSettings' && c[1].topBarColor === '#112233'));

  fontSelect.value = 'Georgia';
  fontSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: font change saved', calls.some((c) => c[0] === 'updateSettings' && c[1].fontFamily === 'Georgia'));

  const engineSelect = doc.getElementById('search-engine');
  check('settings: search engines listed', [...engineSelect.options].map((o) => o.value).join(',') === 'duckduckgo,google');
  engineSelect.value = 'google';
  engineSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: search engine change saved', calls.some((c) => c[0] === 'updateSettings' && c[1].searchEngine === 'google'));

  const toolbarSelect = doc.getElementById('toolbar-position');
  toolbarSelect.value = 'bottom';
  toolbarSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: toolbar position saved', calls.some((c) => c[0] === 'updateSettings' && c[1].toolbarPosition === 'bottom'));

  const tabStripSelect = doc.getElementById('tab-strip-position');
  tabStripSelect.value = 'left';
  tabStripSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: tab strip position saved', calls.some((c) => c[0] === 'updateSettings' && c[1].tabStripPosition === 'left'));

  const layoutTab = doc.querySelector('.tab-btn[data-tab="layout"]');
  layoutTab.click();
  check(
    'settings: tabs switch sections',
    doc.querySelector('[data-tab-content="layout"]').classList.contains('active') &&
      !doc.querySelector('[data-tab-content="appearance"]').classList.contains('active'),
  );

  const bookmarkDisplay = doc.getElementById('bookmark-display');
  bookmarkDisplay.value = 'both';
  bookmarkDisplay.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: bookmark display saved', calls.some((c) => c[0] === 'updateSettings' && c[1].bookmarksDisplay === 'both'));

  const upload = doc.getElementById('font-upload');
  const file = new window.File([new Uint8Array([1, 2, 3, 4])], 'MyFont.ttf');
  if (!file.arrayBuffer) file.arrayBuffer = () => Promise.resolve(new Uint8Array([1, 2, 3, 4]).buffer);
  Object.defineProperty(upload, 'files', { value: [file], configurable: true });
  upload.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  check('settings: font upload sent to main', calls.some((c) => c[0] === 'uploadFont' && c[1] === 'MyFont.ttf' && c[2] === 4));
  check('settings: custom font option appears', [...fontSelect.options].some((o) => o.value === 'custom'));
  check('settings: remove enabled after upload', !doc.getElementById('remove-font').disabled);

  doc.getElementById('remove-font').click();
  await tick();
  check('settings: remove font', calls.some((c) => c[0] === 'removeCustomFont'));

  const wallpaperUpload = doc.getElementById('wallpaper-upload');
  const wallpaperFile = new window.File([new Uint8Array([1, 2, 3])], 'wp.png');
  if (!wallpaperFile.arrayBuffer) wallpaperFile.arrayBuffer = () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer);
  Object.defineProperty(wallpaperUpload, 'files', { value: [wallpaperFile], configurable: true });
  wallpaperUpload.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  check('settings: wallpaper upload sent', calls.some((c) => c[0] === 'uploadWallpaper' && c[1] === 'wp.png' && c[2] === 3));
  check('settings: wallpaper name shown', doc.getElementById('wallpaper-name').textContent === 'wallpaper.png');
  check('settings: remove wallpaper enabled', !doc.getElementById('remove-wallpaper').disabled);

  doc.getElementById('remove-wallpaper').click();
  await tick();
  check('settings: remove wallpaper', calls.some((c) => c[0] === 'removeWallpaper'));

  const themeSelect = doc.getElementById('start-theme');
  check('settings: start page themes listed', [...themeSelect.options].map((o) => o.value).join(',') === 'clean,classic,minimal');
  themeSelect.value = 'minimal';
  themeSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check('settings: start page theme saved', calls.some((c) => c[0] === 'updateSettings' && c[1].startPageTheme === 'minimal'));

  check('settings: remove css disabled without css', doc.getElementById('remove-start-css').disabled);
  const cssUpload = doc.getElementById('start-css-upload');
  const cssFile = new window.File([new Uint8Array([1, 2, 3, 4, 5])], 'mine.css');
  if (!cssFile.arrayBuffer) cssFile.arrayBuffer = () => Promise.resolve(new Uint8Array([1, 2, 3, 4, 5]).buffer);
  Object.defineProperty(cssUpload, 'files', { value: [cssFile], configurable: true });
  cssUpload.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  check('settings: css upload sent to main', calls.some((c) => c[0] === 'uploadStartPageCss' && c[1] === 'mine.css' && c[2] === 5));
  check('settings: css name shown', doc.getElementById('start-css-name').textContent === 'mine.css');
  check('settings: remove css enabled after upload', !doc.getElementById('remove-start-css').disabled);

  doc.getElementById('remove-start-css').click();
  await tick();
  check('settings: remove start css', calls.some((c) => c[0] === 'removeStartPageCss'));

  // Rejected upload (non-.css): error surfaces in the status line, the file
  // input is cleared for a retry, and no CSS becomes active.
  const badCss = new window.File([new Uint8Array([1])], 'evil.txt');
  if (!badCss.arrayBuffer) badCss.arrayBuffer = () => Promise.resolve(new Uint8Array([1]).buffer);
  Object.defineProperty(cssUpload, 'files', { value: [badCss], configurable: true });
  cssUpload.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
  check('settings: css upload error shown', doc.getElementById('start-css-status').textContent.includes('Unsupported'));
  check('settings: css input cleared after rejection', cssUpload.value === '');
  check('settings: rejected css not active', doc.getElementById('start-css-name').textContent === 'No custom CSS');

  const historyToggle = doc.getElementById('feature-history');
  historyToggle.checked = false;
  historyToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check(
    'settings: feature toggle saved',
    calls.some((c) => c[0] === 'updateSettings' && c[1].features && c[1].features.history === false && c[1].features.tabGroups === true),
  );

  doc.getElementById('run-setup').click();
  check('settings: run setup again', calls.some((c) => c[0] === 'openSetup'));

  const bridgeToggle = doc.getElementById('feature-aiBridge');
  bridgeToggle.checked = true;
  bridgeToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check(
    'settings: AI bridge toggle saved',
    calls.some((c) => c[0] === 'updateSettings' && c[1].features?.aiBridge === true),
  );

  const restoreMode = doc.getElementById('session-restore-mode');
  restoreMode.value = 'ask';
  restoreMode.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check(
    'settings: session restore mode saved',
    calls.some((c) => c[0] === 'updateSettings' && c[1].sessionRestoreAsk === true && c[1].features?.sessionRestore === true),
  );
  restoreMode.value = 'off';
  restoreMode.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick(300);
  check(
    'settings: session restore off saved',
    calls.some((c) => c[0] === 'updateSettings' && c[1].features?.sessionRestore === false),
  );
}

function historyStoreTest() {
  const userData = path.join(root, '.test-history');
  fs.rmSync(userData, { recursive: true, force: true });

  const Module = require('module');
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { getPath: () => userData } };
    return original.call(this, request, ...rest);
  };
  const { HistoryStore } = require(path.join(root, 'dist/main/history.js'));
  Module._load = original;

  const store = new HistoryStore();
  store.visit('https://example.com/', '');
  store.visit('https://example.com/', '');
  store.updateTitle('https://example.com/', 'Example Domain');
  store.visit('https://jaklyn.dev/', 'Jaklyn');
  store.visit('file:///start.html', 'Start page');
  store.visit('about:blank', '');

  const list = store.list();
  check('history store: http(s) pages recorded, others ignored', list.length === 2);
  check('history store: repeat visits merged', list.find((e) => e.url === 'https://example.com/').visits === 2);
  check('history store: title updated', list.find((e) => e.url === 'https://example.com/').title === 'Example Domain');

  store.flush();
  const reloaded = new HistoryStore();
  check('history store: persisted across restarts', reloaded.list().length === 2);

  reloaded.clear();
  check('history store: cleared', new HistoryStore().list().length === 0);
  fs.rmSync(userData, { recursive: true, force: true });
}

function bookmarksStoreTest() {
  const userData = path.join(root, '.test-bookmarks');
  fs.rmSync(userData, { recursive: true, force: true });

  const Module = require('module');
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { getPath: () => userData } };
    return original.call(this, request, ...rest);
  };
  const { BookmarkStore } = require(path.join(root, 'dist/main/bookmarks.js'));
  Module._load = original;

  const store = new BookmarkStore();
  check('bookmarks store: empty at first', store.list().length === 0);

  store.toggle('https://example.com/', 'Example');
  check('bookmarks store: add', store.list().length === 1 && store.has('https://example.com/'));

  store.toggle('file:///x.html', 'Local');
  check('bookmarks store: non-web urls ignored', store.list().length === 1);

  store.toggle('https://example.com/', 'Example');
  check('bookmarks store: toggle removes', store.list().length === 0);

  store.toggle('https://jaklyn.dev/', 'Jaklyn');
  const reloaded = new BookmarkStore();
  check('bookmarks store: persisted', reloaded.list().length === 1 && reloaded.list()[0].title === 'Jaklyn');

  reloaded.remove('https://jaklyn.dev/');
  check('bookmarks store: removed and saved', new BookmarkStore().list().length === 0);
  fs.rmSync(userData, { recursive: true, force: true });
}

function settingsStoreTest() {
  const userData = path.join(root, '.test-settings');
  fs.rmSync(userData, { recursive: true, force: true });

  const Module = require('module');
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { getPath: () => userData } };
    return original.call(this, request, ...rest);
  };
  const { SettingsStore } = require(path.join(root, 'dist/main/settings.js'));
  Module._load = original;

  const store = new SettingsStore();
  check('settings store: defaults', store.get().topBarColor === '#26282f' && store.get().fontFamily === 'system');
  check('settings store: default search engine', store.get().searchEngine === 'duckduckgo');
  check('settings store: default layout', store.get().toolbarPosition === 'top' && store.get().tabStripPosition === 'top');

  store.update({ topBarColor: '#101820', accentColor: '#ff8800' });
  store.update({ topBarColor: 'not-a-color' });
  check('settings store: valid colors kept, invalid ignored', store.get().topBarColor === '#101820' && store.get().accentColor === '#ff8800');

  store.update({ searchEngine: 'google' });
  store.update({ searchEngine: 'not-an-engine' });
  check('settings store: search engine validated', store.get().searchEngine === 'google');

  store.update({ toolbarPosition: 'bottom', tabStripPosition: 'left' });
  store.update({ toolbarPosition: 'middle', tabStripPosition: 'right' });
  check('settings store: layout validated', store.get().toolbarPosition === 'bottom' && store.get().tabStripPosition === 'left');

  check('settings store: bookmarks display default', store.get().bookmarksDisplay === 'panel');
  store.update({ bookmarksDisplay: 'both' });
  store.update({ bookmarksDisplay: 'nope' });
  check('settings store: bookmarks display validated', store.get().bookmarksDisplay === 'both');

  check(
    'settings store: feature defaults',
    store.get().features.history === true && store.get().googleServices === true && store.get().setupComplete === false,
  );
  store.update({ features: { history: false }, googleServices: false });
  store.update({ features: { history: 'nope' } });
  check(
    'settings store: features merge and validate',
    store.get().features.history === false && store.get().features.tabGroups === true,
  );
  store.update({ setupComplete: true });

  store.update({
    startShortcuts: [
      { name: 'Example', url: 'example.com' },
      { name: 'Bad', url: 'javascript:alert(1)' },
    ],
  });
  check(
    'settings store: shortcuts normalized',
    store.get().startShortcuts.length === 1 && store.get().startShortcuts[0].url === 'https://example.com/',
  );
  const leaked = store.get().startShortcuts;
  leaked.push({ name: 'Hack', url: 'https://hack.dev/' });
  check('settings store: shortcuts returned as a copy', store.get().startShortcuts.length === 1);

  store.saveFont('MyFont.ttf', new Uint8Array([1, 2, 3]));
  check('settings store: uploaded font becomes active', store.get().fontFamily === 'custom' && store.get().customFontName === 'MyFont.ttf');
  check('settings store: font data URL served', store.getFont()?.dataUrl.startsWith('data:font/ttf;base64,'));

  const reloaded = new SettingsStore();
  check('settings store: persisted across restarts', reloaded.get().topBarColor === '#101820' && reloaded.getFont()?.name === 'MyFont.ttf');
  check('settings store: search engine persisted', reloaded.get().searchEngine === 'google');
  check('settings store: layout persisted', reloaded.get().toolbarPosition === 'bottom' && reloaded.get().tabStripPosition === 'left');
  check(
    'settings store: features and privacy persisted',
    reloaded.get().features.history === false && reloaded.get().googleServices === false && reloaded.get().setupComplete === true,
  );
  check(
    'settings store: shortcuts persisted',
    reloaded.get().startShortcuts.length === 1 && reloaded.get().startShortcuts[0].name === 'Example',
  );
  reloaded.update({ startShortcuts: 'nope' });
  check('settings store: invalid shortcut patch ignored', reloaded.get().startShortcuts.length === 1);

  reloaded.removeFont();
  check('settings store: font removed', new SettingsStore().get().customFontName === null);

  reloaded.saveWallpaper('wall.png', new Uint8Array([9, 9]));
  check('settings store: wallpaper saved', new SettingsStore().get().wallpaper === 'wallpaper.png');
  check('settings store: wallpaper path', !!new SettingsStore().wallpaperPath());
  assertWallpaperTypeRejected: {
    let rejected = false;
    try {
      new SettingsStore().saveWallpaper('evil.exe', new Uint8Array([1]));
    } catch {
      rejected = true;
    }
    check('settings store: wallpaper type validated', rejected);
  }
  new SettingsStore().removeWallpaper();
  check('settings store: wallpaper removed', new SettingsStore().get().wallpaper === null);

  check('settings store: start page theme defaults to clean', new SettingsStore().get().startPageTheme === 'clean');
  check('settings store: customCssName defaults null', new SettingsStore().get().customCssName === null);
  const themeStore = new SettingsStore();
  themeStore.update({ startPageTheme: 'minimal' });
  check('settings store: valid theme patch kept', themeStore.get().startPageTheme === 'minimal');
  themeStore.update({ startPageTheme: 'neon' });
  check('settings store: invalid theme patch ignored', themeStore.get().startPageTheme === 'minimal');
  themeStore.saveCss('My Theme.CSS', new TextEncoder().encode('#jaklyn-search{color:red}'));
  check('settings store: css saved with basename display name', themeStore.get().customCssName === 'My Theme.CSS');
  check('settings store: cssPath resolves existing file', !!themeStore.cssPath() && themeStore.cssPath().endsWith('start-page.css'));
  check('settings store: css content written', fs.readFileSync(themeStore.cssPath(), 'utf8').includes('#jaklyn-search'));
  assertCssTypeRejected: {
    let rejected = false;
    try {
      themeStore.saveCss('evil.txt', new Uint8Array([1]));
    } catch {
      rejected = true;
    }
    check('settings store: css type validated', rejected);
  }
  check('settings store: css persisted across restarts', new SettingsStore().get().customCssName === 'My Theme.CSS');
  themeStore.removeCss();
  check('settings store: removeCss clears name and file', themeStore.get().customCssName === null && themeStore.cssPath() === null);
  fs.rmSync(userData, { recursive: true, force: true });

  // An older settings.json without the new fields keeps the feature defaults.
  const legacyDir = path.join(root, '.test-settings-legacy');
  fs.rmSync(legacyDir, { recursive: true, force: true });
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'settings.json'), JSON.stringify({ topBarColor: '#123456' }));

  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { getPath: () => legacyDir } };
    return original.call(this, request, ...rest);
  };
  const settingsPath = require.resolve(path.join(root, 'dist/main/settings.js'));
  delete require.cache[settingsPath];
  const { SettingsStore: LegacyStore } = require(settingsPath);
  Module._load = original;

  const legacy = new LegacyStore();
  check(
    'settings store: old settings file keeps feature defaults',
    legacy.get().topBarColor === '#123456' &&
      legacy.get().features.history === true &&
      legacy.get().googleServices === true &&
      legacy.get().setupComplete === false,
  );
  check('settings store: old settings file defaults theme to clean', legacy.get().startPageTheme === 'clean');
  fs.rmSync(legacyDir, { recursive: true, force: true });
}

function zoomStoreTest() {
  const userData = path.join(root, '.test-zoom');
  fs.rmSync(userData, { recursive: true, force: true });

  const Module = require('module');
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { app: { getPath: () => userData } };
    return original.call(this, request, ...rest);
  };
  const { ZoomStore } = require(path.join(root, 'dist/main/zoom.js'));
  Module._load = original;

  const store = new ZoomStore();
  check('zoom store: default level', store.get('https://example.com/page') === 0);
  store.set('https://example.com/page', 2);
  check('zoom store: level per origin', store.get('https://example.com/other') === 2 && store.get('https://other.dev/') === 0);
  check('zoom store: clamped', store.set('https://example.com/', 99) === 5);
  check('zoom store: persisted', new ZoomStore().get('https://example.com/') === 5);
  new ZoomStore().set('https://example.com/', 0);
  check('zoom store: reset removes entry', new ZoomStore().get('https://example.com/') === 0);

  const { nextZoomLevel } = require(path.join(root, 'dist/main/zoom.js'));
  check('zoom: steps without persistence', nextZoomLevel(1, undefined, 1) === 2 && nextZoomLevel(2, undefined, -1) === 1);
  check('zoom: uses the remembered level', nextZoomLevel(0, 3, 1) === 4);
  check('zoom: reset goes to 100%', nextZoomLevel(3, 3, 0) === 0);
  check('zoom: clamped', nextZoomLevel(5, 5, 1) === 5);
  fs.rmSync(userData, { recursive: true, force: true });
}

function urlsTest() {
  const { toUrl } = require(path.join(root, 'dist/main/urls.js'));
  check('urls: domain gets https', toUrl('example.com', 'https://duckduckgo.com/?q=') === 'https://example.com');
  check('urls: scheme kept', toUrl('https://a.dev/x', 'https://duckduckgo.com/?q=') === 'https://a.dev/x');
  check('urls: search uses selected engine', toUrl('hello world', 'https://www.google.com/search?q=') === 'https://www.google.com/search?q=hello%20world');
}

function layoutTest() {
  const { chromeInsets } = require(path.join(root, 'dist/shared/types.js'));
  const top = chromeInsets({ toolbarPosition: 'top', tabStripPosition: 'top' });
  check('layout: default insets', top.top === 86 && top.bottom === 0 && top.left === 0);
  const bottom = chromeInsets({ toolbarPosition: 'bottom', tabStripPosition: 'top' });
  check('layout: bottom toolbar insets', bottom.top === 36 && bottom.bottom === 50 && bottom.left === 0);
  const left = chromeInsets({ toolbarPosition: 'top', tabStripPosition: 'left' });
  check('layout: left tabs insets', left.top === 50 && left.left === 200 && left.bottom === 0);
  const both = chromeInsets({ toolbarPosition: 'bottom', tabStripPosition: 'left' });
  check('layout: left tabs + bottom toolbar', both.top === 0 && both.bottom === 50 && both.left === 200);
  const withBar = chromeInsets({ toolbarPosition: 'top', tabStripPosition: 'top', bookmarksBar: true });
  check('layout: bookmarks bar adds a row', withBar.top === 116, String(withBar.top));
}

function preloadSafetyTest() {
  for (const name of ['preload.js', 'media-overlay.js']) {
    const preload = fs.readFileSync(path.join(root, 'dist/preload', name), 'utf8');
    check(`preload ${name}: no relative requires (sandbox-safe)`, !/require\(['"]\.\.?\//.test(preload));
  }
  const renderer = fs.readFileSync(path.join(root, 'dist/renderer/renderer.js'), 'utf8');
  check('renderer: no CommonJS wrapper', !renderer.includes('__esModule'));
  const preload = fs.readFileSync(path.join(root, 'dist/preload/preload.js'), 'utf8');
  check('preload: uploadStartPageCss channel wired', preload.includes("settings:upload-css") && preload.includes('uploadStartPageCss'));
  check('preload: removeStartPageCss channel wired', preload.includes("settings:remove-css") && preload.includes('removeStartPageCss'));
}

async function featureUiTest() {
  const calls = [];
  const { window, doc } = makeDom('index.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getInitState') {
        return Promise.resolve({
          tabs: [{ id: 1, title: 'T', url: 'https://example.com', favicon: null, loading: false, canGoBack: false, canGoForward: false }],
          activeId: 1,
          downloads: [],
          bookmarks: [],
        });
      }
      if (name === 'getSettings') {
        return Promise.resolve({ ...defaultSettings, features: { ...defaultSettings.features, bookmarks: false, downloads: false } });
      }
      return Promise.resolve();
    },
  }));
  await tick();
  check('features: disabled bookmark button hidden', doc.getElementById('bookmark-btn').classList.contains('hidden'));

  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }));
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
  check(
    'features: disabled shortcuts do nothing',
    !calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'downloads') &&
      !calls.some((c) => c[0] === 'toggleBookmark'),
  );
}

async function menuFeatureTest() {
  const { doc } = makeDom('menu.html', () => new Proxy({}, {
    get: (_t, name) => (...args) => {
      if (name === 'getSettings') {
        return Promise.resolve({ ...defaultSettings, features: { ...defaultSettings.features, history: false, devJsonViewer: false } });
      }
      return Promise.resolve();
    },
  }));
  await tick();
  check(
    'features: disabled menu item hidden',
    doc.querySelector('[data-action="history"]').classList.contains('hidden') &&
      doc.querySelector('[data-action="pretty-json"]').classList.contains('hidden') &&
      !doc.querySelector('[data-action="settings"]').classList.contains('hidden'),
  );
}

async function setupTest() {
  const { window, doc, calls } = makeDom('setup.html', (calls) => new Proxy({}, {
    get: (_t, name) => (...args) => {
      calls.push([String(name), ...args]);
      if (name === 'getSettings') return Promise.resolve({ ...defaultSettings, setupComplete: false });
      if (name === 'getSearchEngines') {
        return Promise.resolve([{ id: 'duckduckgo', name: 'DuckDuckGo', searchUrl: 'https://duckduckgo.com/?q=' }]);
      }
      return Promise.resolve();
    },
  }));

  await tick();
  const click = (id) => doc.getElementById(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const next = () => click('step-next');

  next();
  next();
  next();
  const historyToggle = doc.querySelector('[data-feature="history"]');
  historyToggle.checked = false;
  historyToggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  next();

  check(
    'setup: summary lists the search engine',
    doc.querySelector('[data-step="summary"]').classList.contains('active') &&
      doc.getElementById('summary-list').textContent.includes('DuckDuckGo'),
  );

  click('finish');
  const finishCall = calls.find((c) => c[0] === 'finishSetup');
  check('setup: finish sends the choices', !!finishCall && finishCall[1].features.history === false);

  click('skip');
  check('setup: skip is sent', calls.some((c) => c[0] === 'skipSetup'));
}

(async () => {
  await chromeTest();
  await pinnedTabTest();
  await audioIndicatorTest();
  await findPanelTest();
  await tabGroupsTest();
  await menuPanelTest();
  await extensionsPanelTest();
  await bookmarksBarTest();
  await storePanelTest();
  await startPageWallpaperTest();
  await clearDataPanelTest();
  await tabClosedToastTest();
  await downloadsPanelTest();
  await historyPanelTest();
  await bookmarksPanelTest();
  await settingsPanelTest();
  await featureUiTest();
  await menuFeatureTest();
  await setupTest();
  historyStoreTest();
  bookmarksStoreTest();
  settingsStoreTest();
  zoomStoreTest();
  urlsTest();
  layoutTest();
  preloadSafetyTest();

  for (const [name, ok] of results) console.log((ok ? 'PASS' : 'FAIL') + '  ' + name);
  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  if (failed) process.exitCode = 1;
})();
