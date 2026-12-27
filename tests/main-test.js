// Main-process unit tests that do not need Electron.
// Run with: npm run test:main
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { buildPageContextMenu } = require(path.join(__dirname, '..', 'dist', 'main', 'context-menu.js'));

const baseParams = {
  x: 10,
  y: 20,
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  hasImageContents: false,
  isEditable: false,
  selectionText: '',
  titleText: '',
  misspelledWord: '',
  dictionarySuggestions: [],
  frameCharset: 'utf-8',
  formControlType: 'none',
  editFlags: {
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canDelete: false,
    canSelectAll: false,
  },
};

function makeActions() {
  const calls = [];
  const actions = new Proxy({}, {
    get: (_target, name) => (...args) => calls.push([String(name), ...args]),
  });
  return { actions, calls };
}

test('misspelled word shows suggestions and add-to-dictionary', () => {
  const { actions, calls } = makeActions();
  const template = buildPageContextMenu(
    { ...baseParams, misspelledWord: 'helo', dictionarySuggestions: ['hello', 'help'] },
    actions,
  );
  const labels = template.map((item) => item.label).filter(Boolean);
  assert.ok(labels.includes('hello'));
  assert.ok(labels.includes('help'));
  assert.ok(labels.some((label) => label.includes('to dictionary')));

  template.find((item) => item.label === 'hello').click();
  assert.deepEqual(calls[0], ['replaceMisspelling', 'hello']);
  template.find((item) => (item.label || '').includes('to dictionary')).click();
  assert.deepEqual(calls[1], ['addToDictionary', 'helo']);
});

test('misspelled word without suggestions is explained', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu(
    { ...baseParams, misspelledWord: 'zzzz', dictionarySuggestions: [] },
    actions,
  );
  assert.ok(template.some((item) => item.label === 'No spelling suggestions'));
});

test('editable fields get edit actions gated by editFlags', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu(
    {
      ...baseParams,
      isEditable: true,
      editFlags: { ...baseParams.editFlags, canUndo: true, canCopy: true, canPaste: false },
    },
    actions,
  );
  const byRole = (role) => template.find((item) => item.role === role);
  assert.equal(byRole('undo').enabled, true);
  assert.equal(byRole('redo').enabled, false);
  assert.equal(byRole('copy').enabled, true);
  assert.equal(byRole('paste').enabled, false);
});

test('selected text gets a copy item', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, selectionText: 'chosen' }, actions);
  assert.equal(template.filter((item) => item.role === 'copy').length, 1);
});

test('links get open and copy actions', () => {
  const { actions, calls } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, linkURL: 'https://a.dev/x' }, actions);
  template.find((item) => item.label === 'Open link in new tab').click();
  template.find((item) => item.label === 'Copy link address').click();
  assert.deepEqual(calls[0], ['openLink', 'https://a.dev/x']);
  assert.deepEqual(calls[1], ['copyText', 'https://a.dev/x']);
});

test('video gets a pop out item and every menu navigates', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, mediaType: 'video' }, actions);
  assert.ok(template.some((item) => item.label === 'Pop out media'));
  for (const label of ['Back', 'Forward', 'Reload', 'Inspect element']) {
    assert.ok(template.some((item) => item.label === label), label);
  }
});

/* ---------------- session store ---------------- */

const fs = require('node:fs');

test('session store saves and loads', async () => {
  const { SessionStore } = require(path.join(__dirname, '..', 'dist', 'main', 'session-store.js'));
  const file = path.join(__dirname, '..', '.test-session', 'session.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });

  const store = new SessionStore(file, 10);
  store.save({ urls: ['https://a.dev/', 'https://b.dev/'], activeUrl: 'https://b.dev/' });
  await new Promise((resolve) => setTimeout(resolve, 50));

  const loaded = store.load();
  assert.deepEqual(loaded.urls, ['https://a.dev/', 'https://b.dev/']);
  assert.equal(loaded.activeUrl, 'https://b.dev/');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('session store ignores non-web urls', () => {
  const { SessionStore } = require(path.join(__dirname, '..', 'dist', 'main', 'session-store.js'));
  const file = path.join(__dirname, '..', '.test-session', 'only-local.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ urls: ['file:///start.html', 'about:blank'], activeUrl: null }));
  assert.equal(new SessionStore(file, 10).load(), null);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('session store flush writes immediately', () => {
  const { SessionStore } = require(path.join(__dirname, '..', 'dist', 'main', 'session-store.js'));
  const file = path.join(__dirname, '..', '.test-session', 'flush.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });

  const store = new SessionStore(file, 10000);
  store.save({ urls: ['https://a.dev/'], activeUrl: 'https://a.dev/' });
  assert.equal(fs.existsSync(file), false);
  store.flush();
  assert.equal(store.load().urls.length, 1);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('normalizeFeatures fills defaults and keeps booleans', () => {
  const { DEFAULT_FEATURES, normalizeFeatures, featureEnabled } = require(
    path.join(__dirname, '..', 'dist', 'shared', 'types.js'),
  );
  assert.deepEqual(normalizeFeatures(undefined), DEFAULT_FEATURES);
  const merged = normalizeFeatures({ history: false });
  assert.equal(merged.history, false);
  assert.equal(merged.tabGroups, true);
  assert.equal(normalizeFeatures({ history: 'nope' }).history, true);
  assert.equal(featureEnabled(merged, 'history'), false);
  assert.equal(featureEnabled(merged, 'findBar'), true);
});

/* ---------------- scroll store ---------------- */

test('scroll store round-trips, clamps, and forgets the top', () => {
  const { ScrollStore } = require(path.join(__dirname, '..', 'dist', 'main', 'scroll.js'));
  const file = path.join(__dirname, '..', '.test-scroll', 'scroll.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });

  const store = new ScrollStore(file);
  assert.equal(store.get('https://a.dev/page'), undefined);
  store.set('https://a.dev/page', 640.6);
  assert.equal(store.get('https://a.dev/page'), 641);
  assert.equal(new ScrollStore(file).get('https://a.dev/page'), 641);
  store.set('https://a.dev/page', 0);
  assert.equal(store.get('https://a.dev/page'), undefined);
  store.set('https://a.dev/page', -50);
  assert.equal(store.get('https://a.dev/page'), undefined);
  store.set('https://a.dev/page', Number.NaN);
  assert.equal(store.get('https://a.dev/page'), undefined);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('scroll store ignores non-web urls and survives corrupt files', () => {
  const { ScrollStore } = require(path.join(__dirname, '..', 'dist', 'main', 'scroll.js'));
  const file = path.join(__dirname, '..', '.test-scroll', 'bad.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{not json');

  const store = new ScrollStore(file);
  assert.equal(store.get('https://a.dev/'), undefined);
  store.set('file:///tmp/start.html', 900);
  store.set('about:blank', 900);
  assert.equal(store.get('file:///tmp/start.html'), undefined);
  store.set('https://a.dev/', 120);
  assert.equal(new ScrollStore(file).get('https://a.dev/'), 120);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('scroll store caps entries and refreshes position on re-set', () => {
  const { ScrollStore } = require(path.join(__dirname, '..', 'dist', 'main', 'scroll.js'));
  const file = path.join(__dirname, '..', '.test-scroll', 'cap.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });

  const store = new ScrollStore(file);
  for (let i = 0; i < 500; i += 1) store.set(`https://a.dev/${i}`, 100 + i);
  store.set('https://a.dev/0', 999); // refresh: now newest, must survive eviction
  store.set('https://a.dev/new', 42);
  assert.equal(store.get('https://a.dev/1'), undefined);
  assert.equal(store.get('https://a.dev/0'), 999);
  assert.equal(store.get('https://a.dev/new'), 42);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('scroll memory feature defaults on', () => {
  const { normalizeFeatures } = require(path.join(__dirname, '..', 'dist', 'shared', 'types.js'));
  assert.equal(normalizeFeatures(undefined).scrollMemory, true);
  assert.equal(normalizeFeatures({ scrollMemory: false }).scrollMemory, false);
});

test('quit guard only prompts at five or more tabs when enabled', () => {
  const { shouldConfirmClose, QUIT_GUARD_MIN_TABS } = require(
    path.join(__dirname, '..', 'dist', 'main', 'quit-guard.js'),
  );
  assert.equal(QUIT_GUARD_MIN_TABS, 5);
  assert.equal(shouldConfirmClose(0, true), false);
  assert.equal(shouldConfirmClose(4, true), false);
  assert.equal(shouldConfirmClose(5, true), true);
  assert.equal(shouldConfirmClose(12, true), true);
  assert.equal(shouldConfirmClose(12, false), false);
});

test('quit guard feature defaults on', () => {
  const { normalizeFeatures } = require(path.join(__dirname, '..', 'dist', 'shared', 'types.js'));
  assert.equal(normalizeFeatures(undefined).quitGuard, true);
  assert.equal(normalizeFeatures({ quitGuard: false }).quitGuard, false);
});

test('start shortcuts are normalized, validated, and capped', () => {
  const { normalizeStartShortcuts, normalizeFeatures } = require(
    path.join(__dirname, '..', 'dist', 'shared', 'types.js'),
  );
  assert.deepEqual(normalizeStartShortcuts(undefined), []);
  assert.deepEqual(normalizeStartShortcuts('nope'), []);
  assert.deepEqual(normalizeStartShortcuts({}), []);
  assert.deepEqual(normalizeStartShortcuts([{ name: ' YouTube ', url: 'youtube.com/watch' }]), [
    { name: 'YouTube', url: 'https://youtube.com/watch' },
  ]);
  assert.deepEqual(
    normalizeStartShortcuts([
      { name: 'Evil', url: 'javascript:alert(1)' },
      { name: '   ', url: 'https://a.dev/' },
      { name: 42, url: 'https://b.dev/' },
      'junk',
      { name: 'Long', url: `https://${'a'.repeat(9000)}.dev/` },
      { name: 'Ok', url: 'https://c.dev/' },
    ]),
    [{ name: 'Ok', url: 'https://c.dev/' }],
  );
  assert.equal(normalizeStartShortcuts([{ name: 'x'.repeat(60), url: 'https://a.dev/' }])[0].name.length, 40);
  assert.deepEqual(
    normalizeStartShortcuts([
      { name: 'A', url: 'https://a.dev/' },
      { name: 'B', url: 'https://a.dev' },
    ]),
    [{ name: 'A', url: 'https://a.dev/' }],
  );
  const many = Array.from({ length: 30 }, (_, i) => ({ name: `S${i}`, url: `https://s${i}.dev/` }));
  assert.equal(normalizeStartShortcuts(many).length, 24);
  assert.equal(normalizeFeatures(undefined).startShortcuts, true);
  assert.equal(normalizeFeatures({ startShortcuts: false }).startShortcuts, false);
});

test('google services switches', () => {
  const { googleServicesSwitches } = require(path.join(__dirname, '..', 'dist', 'main', 'privacy.js'));
  assert.deepEqual(googleServicesSwitches(true), []);
  const flags = googleServicesSwitches(false).map(([name]) => name);
  assert.ok(flags.includes('disable-background-networking'));
  assert.ok(flags.includes('no-pings'));
  assert.ok(flags.includes('disable-component-update'));
});

test('google service hosts', () => {
  const { isGoogleServiceHost, googleServiceFilterUrls } = require(
    path.join(__dirname, '..', 'dist', 'main', 'privacy.js'),
  );
  assert.equal(isGoogleServiceHost('www.google-analytics.com'), true);
  assert.equal(isGoogleServiceHost('google-analytics.com'), true);
  assert.equal(isGoogleServiceHost('www.google.com'), false);
  assert.equal(isGoogleServiceHost('notgoogle.com'), false);
  assert.ok(googleServiceFilterUrls().every((url) => url.startsWith('*://*.')));
});

test('session store clear removes the saved session', () => {
  const { SessionStore } = require(path.join(__dirname, '..', 'dist', 'main', 'session-store.js'));
  const file = path.join(__dirname, '..', '.test-session', 'clear.json');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  const store = new SessionStore(file, 10000);
  store.save({ urls: ['https://a.dev/'], activeUrl: 'https://a.dev/' });
  store.flush();
  assert.ok(fs.existsSync(file));
  store.clear();
  assert.equal(fs.existsSync(file), false);
  assert.equal(store.load(), null);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});

test('bridge dispatch allows only known methods', async () => {
  const { dispatchBridge } = require(path.join(__dirname, '..', 'dist', 'main', 'bridge.js'));
  const handlers = {
    status: () => ({ ok: 1 }),
    listTabs: () => [],
    readTab: async () => ({ text: 'x' }),
  };
  assert.deepEqual(await dispatchBridge('status', {}, handlers), { ok: 1 });
  await assert.rejects(() => dispatchBridge('evil.exec', {}, handlers), /Unknown method/);
});

test('bridge serves requests over a local socket', async () => {
  const net = require('node:net');
  const os = require('node:os');
  const { startBridge } = require(path.join(__dirname, '..', 'dist', 'main', 'bridge.js'));
  const socketPath = path.join(os.tmpdir(), `jaklyn-bridge-test-${process.pid}.sock`);

  const server = await startBridge(socketPath, {
    status: () => ({ name: 'Jaklyn' }),
    listTabs: () => [],
    readTab: async () => ({ text: 'hello' }),
  });

  const request = (payload) =>
    new Promise((resolve, reject) => {
      const socket = net.connect(socketPath);
      let buffer = '';
      socket.on('connect', () => socket.write(payload + '\n'));
      socket.on('data', (chunk) => {
        buffer += chunk;
        if (buffer.includes('\n')) {
          socket.end();
          resolve(JSON.parse(buffer.trim()));
        }
      });
      socket.on('error', reject);
    });

  const status = await request(JSON.stringify({ id: 7, method: 'status', params: {} }));
  assert.deepEqual(status, { id: 7, ok: true, result: { name: 'Jaklyn' } });

  const read = await request(JSON.stringify({ id: 8, method: 'tab.read', params: { id: 1 } }));
  assert.deepEqual(read, { id: 8, ok: true, result: { text: 'hello' } });

  const refused = await request(JSON.stringify({ id: 9, method: 'evil.exec', params: {} }));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Unknown method/);

  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(socketPath, { force: true });
});

test('the jaklyn cli talks to the bridge', async () => {
  const { execFile } = require('node:child_process');
  const os = require('node:os');
  const { startBridge } = require(path.join(__dirname, '..', 'dist', 'main', 'bridge.js'));
  const socketPath = path.join(os.tmpdir(), `jaklyn-cli-test-${process.pid}.sock`);

  const server = await startBridge(socketPath, {
    status: () => ({ name: 'Jaklyn', tabs: 2 }),
    listTabs: () => [{ id: 1, title: 'One', url: 'https://one.dev/' }],
    readTab: async () => ({ title: 'One', text: 'hello from the page' }),
    openTab: (url) => ({ opened: url }),
  });

  const run = (args) =>
    new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [path.join(__dirname, '..', 'integrations', 'jaklyn-cli', 'jaklyn.js'), ...args],
        { env: { ...process.env, JAKLYN_BRIDGE_SOCKET: socketPath } },
        (error, stdout, stderr) => (error ? reject(new Error(stderr || error.message)) : resolve(stdout)),
      );
    });

  try {
    assert.match(await run(['status']), /Jaklyn/);
    assert.match(await run(['tabs']), /One/);
    assert.match(await run(['read']), /hello from the page/);
    assert.match(await run(['open', 'https://z.dev/']), /z\.dev/);
    await assert.rejects(() => run(['evil']), /Unknown command/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(socketPath, { force: true });
  }
});


test('bridge validates action parameters', async () => {
  const { dispatchBridge } = require(path.join(__dirname, '..', 'dist', 'main', 'bridge.js'));
  const handlers = {
    status: () => 0,
    listTabs: () => [],
    readTab: async () => null,
    openTab: (url) => ({ opened: url }),
    navigateTab: (id, url) => ({ id, url }),
    closeTab: (id) => ({ closed: id }),
    clickTab: async (id, selector) => ({ id, selector }),
    typeInTab: async (id, selector, text) => ({ id, selector, text }),
  };
  assert.deepEqual(await dispatchBridge('tab.open', { url: 'https://x.dev/' }, handlers), { opened: 'https://x.dev/' });
  assert.deepEqual(await dispatchBridge('tab.navigate', { id: 4, url: 'https://y.dev/' }, handlers), { id: 4, url: 'https://y.dev/' });
  assert.deepEqual(await dispatchBridge('tab.type', { selector: '#q', text: 'hi' }, handlers), { id: undefined, selector: '#q', text: 'hi' });

  await assert.rejects(() => dispatchBridge('tab.open', {}, handlers), /Invalid url/);
  await assert.rejects(() => dispatchBridge('tab.click', { selector: 'x'.repeat(2000) }, handlers), /Invalid selector/);
  await assert.rejects(() => dispatchBridge('tab.close', {}, handlers), /Invalid id/);
});

test('fresh reset wipes only Jaklyn-owned profile data', () => {
  const { wipeFreshResetData, FRESH_RESET_PATHS } = require(
    path.join(__dirname, '..', 'dist', 'main', 'fresh-reset.js'),
  );
  const dir = path.join(__dirname, '..', '.test-fresh-reset');
  fs.rmSync(dir, { recursive: true, force: true });
  for (const relative of FRESH_RESET_PATHS) {
    const target = path.join(dir, relative);
    if (relative.includes('.')) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, '{}');
    } else {
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'keep.txt'), 'x');
    }
  }
  fs.writeFileSync(path.join(dir, 'Cookies'), 'not-jaklyn-data');

  const removed = wipeFreshResetData(dir);
  assert.deepEqual(removed, [...FRESH_RESET_PATHS]);
  for (const relative of FRESH_RESET_PATHS) {
    assert.equal(fs.existsSync(path.join(dir, relative)), false, relative);
  }
  assert.equal(fs.existsSync(path.join(dir, 'Cookies')), true);
  fs.rmSync(dir, { recursive: true, force: true });
});
