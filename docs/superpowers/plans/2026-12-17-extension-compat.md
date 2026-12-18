# Extension Compatibility Layer (P1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users install, inspect and manage unpacked Chromium extensions from `.crx`, `.zip` or folder sources through the browser UI.

**Architecture:** A new `src/main/extensions/` module unpacks and validates an extension, analyzes its manifest into a compatibility report, and loads it through Electron's `session.loadExtension()`. An `ExtensionManager` owns the installed records (persisted to `extensions.json`) and drives an Extensions overlay panel built like the existing downloads/history panels.

**Tech Stack:** Electron 33, TypeScript (strict, CommonJS), adm-zip for archive extraction, jsdom for renderer tests, the existing headless real-app harness.

**Spec:** docs/extensions-design.md

## Global Constraints

- Electron 33 API only: `session.loadExtension(path, options?) -> Promise<Extension>`, `session.removeExtension(id)`, `session.getAllExtensions()`. There is no `session.extensions` namespace in this version.
- Preloads run sandboxed: only `require('electron')`; expose data via IPC.
- Renderer scripts are plain scripts (no imports/exports); shared types go in `src/renderer/env.d.ts`.
- Overlay panels are `WebContentsView`s; tab views stay at child index 0. Panel pages and sizes are registered in `src/main/main.ts` and `src/shared/types.ts`.
- Node.js 20+; `npm run build` must stay clean under strict TypeScript.
- All tests must pass headlessly: `npm test` (jsdom/Node) and `npm run test:app` (real app, offscreen).
- Release artifacts are Linux AppImage (always) plus Windows exe/setup, committed under `release/` with Git LFS.

## Review Focus

- A `.crx`/`.zip` entry like `../evil.txt` or `/etc/passwd` must never be written outside the target directory.
- A corrupt or truncated archive must fail with a clear `ExtensionError`, leave no partial install and no record.
- Installing the same extension twice must replace it: no duplicate records, no orphaned files.
- An extension with `__MSG_name__`, no icon or an empty permission list must still display sensibly.
- Disabling or removing an already-unloaded extension must not crash or corrupt `extensions.json`.

---

### Task 1: Manifest reading and validation

**Files:**
- Create: `src/main/extensions/manifest.ts`
- Create: `tests/fixtures/extensions/simple-mv3/manifest.json`
- Create: `tests/fixtures/extensions/msg-name/manifest.json`
- Create: `tests/fixtures/extensions/msg-name/_locales/en/messages.json`
- Create: `tests/fixtures/extensions/broken-manifest/manifest.json`
- Create: `tests/fixtures/extensions/no-manifest/readme.txt`
- Create: `tests/extensions-test.js`
- Modify: `package.json` (add `test:extensions` script)

**Interfaces:**
- Produces:
  - `class ExtensionError extends Error`
  - `interface ExtensionManifest { manifest_version: number; name: string; version: string; default_locale?: string; permissions?: string[]; host_permissions?: string[]; background?: { page?: string; scripts?: string[]; service_worker?: string }; action?: { default_popup?: string }; browser_action?: { default_popup?: string }; content_scripts?: Array<{ matches?: string[]; js?: string[]; css?: string[] }>; [key: string]: unknown }`
  - `function readManifest(dir: string): ExtensionManifest`
  - `function resolveName(dir: string, manifest: ExtensionManifest): string`

- [ ] **Step 1: Write the failing tests in `tests/extensions-test.js`**

```js
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const fixture = (name) => path.join(__dirname, 'fixtures', 'extensions', name);

test('reads a valid manifest', () => {
  const { readManifest } = require('../dist/main/extensions/manifest.js');
  const manifest = readManifest(fixture('simple-mv3'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Simple Test Extension');
  assert.equal(manifest.version, '1.0.0');
});

test('rejects a directory without manifest.json', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('no-manifest')), ExtensionError);
});

test('rejects invalid JSON', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('broken-manifest')), ExtensionError);
});

test('rejects a manifest without name or version', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('broken-manifest')), /name/);
});

test('resolves __MSG_ names from _locales', () => {
  const { readManifest, resolveName } = require('../dist/main/extensions/manifest.js');
  const manifest = readManifest(fixture('msg-name'));
  assert.equal(resolveName(fixture('msg-name'), manifest), 'Localized Name');
});
```

Fixtures:

`simple-mv3/manifest.json`
```json
{ "manifest_version": 3, "name": "Simple Test Extension", "version": "1.0.0", "permissions": ["storage"] }
```

`msg-name/manifest.json`
```json
{ "manifest_version": 3, "name": "__MSG_name__", "version": "1.0.0", "default_locale": "en" }
```

`msg-name/_locales/en/messages.json`
```json
{ "name": { "message": "Localized Name" } }
```

`broken-manifest/manifest.json`
```json
{ "manifest_version": 3, "name": "Broken", "version": }
```

`no-manifest/readme.txt` - one line of text.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/extensions-test.js`
Expected: FAIL - cannot find module `../dist/main/extensions/manifest.js`.

- [ ] **Step 3: Implement `src/main/extensions/manifest.ts`**

`readManifest(dir)`: read `manifest.json` (throw `ExtensionError('manifest.json is missing')` on ENOENT, `ExtensionError('manifest.json is not valid JSON')` on parse errors), then validate `manifest_version` is 2 or 3, `name` and `version` are non-empty strings - error messages must mention the offending field. `resolveName(dir, manifest)`: if the name matches `/^__MSG_(.+)__$/`, read `_locales/<default_locale>/messages.json` and return `messages[key].message`, falling back to the raw name when anything is missing.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/extensions-test.js`
Expected: all Task 1 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/extensions/manifest.ts tests/extensions-test.js tests/fixtures/extensions package.json
git commit -m "add extension manifest reading and validation"
```

---

### Task 2: Safe unpacking of folder, zip and crx sources

**Files:**
- Create: `src/main/extensions/unpack.ts`
- Modify: `package.json` (add `adm-zip` to `dependencies`)
- Modify: `tests/extensions-test.js`

**Interfaces:**
- Consumes: `ExtensionError` from `manifest.ts`.
- Produces: `interface UnpackOptions { maxBytes?: number }`, `async function unpackExtension(source: string, targetDir: string, options?: UnpackOptions): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

```js
const fs = require('node:fs');
const os = require('node:os');

test('unpacks a folder', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const target = path.join(__dirname, '..', '.test-extensions', 'folder');
  await unpackExtension(fixture('simple-mv3'), target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

test('unpacks a zip', async () => {
  const AdmZip = require('adm-zip');
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const zipPath = path.join(__dirname, '..', '.test-extensions', 'simple.zip');
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  new AdmZip().addLocalFolder(fixture('simple-mv3')).writeZip(zipPath);
  const target = path.join(__dirname, '..', '.test-extensions', 'zip');
  await unpackExtension(zipPath, target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

test('strips the crx header', async () => {
  const AdmZip = require('adm-zip');
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const zip = new AdmZip();
  zip.addLocalFolder(fixture('simple-mv3'));
  const zipBuffer = zip.toBuffer();
  const header = Buffer.alloc(12);
  header.write('Cr24', 0);
  header.writeUInt32LE(3, 4); // crx version
  header.writeUInt32LE(4, 8); // header size
  const crxPath = path.join(__dirname, '..', '.test-extensions', 'simple.crx');
  fs.writeFileSync(crxPath, Buffer.concat([header, Buffer.from([0, 0, 0, 0]), zipBuffer]));
  const target = path.join(__dirname, '..', '.test-extensions', 'crx');
  await unpackExtension(crxPath, target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

test('rejects zip-slip entries', async () => {
  const AdmZip = require('adm-zip');
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const zipPath = path.join(__dirname, '..', '.test-extensions', 'evil.zip');
  const zip = new AdmZip();
  zip.addFile('../escaped.txt', Buffer.from('evil'));
  zip.writeZip(zipPath);
  const target = path.join(__dirname, '..', '.test-extensions', 'evil-out');
  await assert.rejects(() => unpackExtension(zipPath, target), ExtensionError);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', '.test-extensions', 'escaped.txt')));
});

test('rejects oversized archives', async () => {
  const AdmZip = require('adm-zip');
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const zipPath = path.join(__dirname, '..', '.test-extensions', 'big.zip');
  const zip = new AdmZip();
  zip.addFile('data.txt', Buffer.alloc(2048));
  zip.writeZip(zipPath);
  await assert.rejects(
    () => unpackExtension(zipPath, path.join(__dirname, '..', '.test-extensions', 'big'), { maxBytes: 1024 }),
    ExtensionError,
  );
});

test('rejects a corrupt archive', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const crxPath = path.join(__dirname, '..', '.test-extensions', 'corrupt.crx');
  fs.writeFileSync(crxPath, Buffer.from('not a real archive'));
  await assert.rejects(() => unpackExtension(crxPath, path.join(__dirname, '..', '.test-extensions', 'corrupt')), ExtensionError);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/extensions-test.js`
Expected: FAIL - cannot find module `../dist/main/extensions/unpack.js`.

- [ ] **Step 3: Implement `src/main/extensions/unpack.ts`**

Behavior:
1. `fs.rm(targetDir, { recursive: true, force: true })`, then `mkdir -p`.
2. If `source` is a directory: `fs.cp(source, targetDir, { recursive: true })` and return.
3. Read the file. If it starts with `Cr24`: version at offset 4; v2: header length = 16 + pubkeyLen + sigLen (both at offsets 8/12); v3: header length = 12 + headerSize (offset 8). Slice off the header; else use the bytes as-is.
4. `new AdmZip(buffer)`; iterate `getEntries()`: reject entry names that are absolute or resolve outside `targetDir` (`path.resolve(targetDir, entryName).startsWith(targetDir + path.sep)`), and reject when the sum of entry sizes exceeds `options.maxBytes ?? 200 * 1024 * 1024`.
5. `zip.extractAllTo(targetDir, true)`. Wrap any archive error as `ExtensionError('Unsupported or corrupt extension archive')` and clean up `targetDir` on failure.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/extensions-test.js`
Expected: all Task 1-2 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/main/extensions/unpack.ts tests/extensions-test.js package.json package-lock.json
git commit -m "add safe extension unpacking for folder, zip and crx"
```

---

### Task 3: Compatibility analysis

**Files:**
- Modify: `src/shared/types.ts` (add `CompatCapability`, `CompatReport`)
- Create: `src/main/extensions/compat.ts`
- Create: `tests/fixtures/extensions/rich-mv2/manifest.json`
- Modify: `tests/extensions-test.js`

**Interfaces:**
- Consumes: `readManifest`, `resolveName` from `manifest.ts`.
- Produces:
  - `type CompatStatus = 'supported' | 'partial' | 'unsupported'`
  - `interface CompatCapability { name: string; status: CompatStatus; detail?: string }`
  - `interface CompatReport { manifestVersion: number; name: string; version: string; permissions: string[]; hostPermissions: string[]; capabilities: CompatCapability[] }`
  - `function analyzeExtension(dir: string): CompatReport`

- [ ] **Step 1: Write the failing tests**

```js
test('reports supported permissions', () => {
  const { analyzeExtension } = require('../dist/main/extensions/compat.js');
  const report = analyzeExtension(fixture('simple-mv3'));
  const storage = report.capabilities.find((c) => c.name === 'storage');
  assert.equal(storage.status, 'supported');
  assert.equal(report.name, 'Simple Test Extension');
  assert.equal(report.manifestVersion, 3);
});

test('reports unsupported permissions and partial features', () => {
  const { analyzeExtension } = require('../dist/main/extensions/compat.js');
  const report = analyzeExtension(fixture('rich-mv2'));
  const byName = (name) => report.capabilities.find((c) => c.name === name);
  assert.equal(byName('nativeMessaging').status, 'unsupported');
  assert.equal(byName('contextMenus').status, 'unsupported');
  assert.equal(byName('action popup').status, 'partial');
  assert.equal(byName('content scripts').status, 'supported');
});
```

`rich-mv2/manifest.json`
```json
{
  "manifest_version": 2,
  "name": "Rich MV2",
  "version": "2.1.0",
  "permissions": ["contextMenus", "nativeMessaging", "webRequest"],
  "browser_action": { "default_popup": "popup.html" },
  "content_scripts": [{ "matches": ["https://*/*"], "js": ["content.js"] }]
}
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/extensions-test.js`
Expected: FAIL - cannot find module `../dist/main/extensions/compat.js`.

- [ ] **Step 3: Implement `src/main/extensions/compat.ts`**

A `CAPABILITY_MAP` from permission/feature name to status and optional detail:

- supported: `storage`, `webRequest`, `webNavigation`, `tabs`, `cookies`, `content scripts` (from `content_scripts`), `background page` (MV2 `background.page`/`scripts`)
- partial: `action popup` (from `action.default_popup` or `browser_action.default_popup`, detail "popup UI is not shown yet"), `service worker` (MV3 `background.service_worker`, detail "MV3 support is partial")
- unsupported: `contextMenus`, `notifications`, `declarativeNetRequest`, `nativeMessaging`, `identity`, `debugger`, `webstore`, `management`, `devtools` (detail "not available in Electron")
- unknown permission names: `unsupported` with detail `"unverified API - may still work"`.

`analyzeExtension` reads the manifest, collects `permissions` + `host_permissions`, adds feature capabilities, de-duplicates by name and returns the report with the resolved name.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/extensions-test.js`
Expected: all Task 1-3 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/main/extensions/compat.ts tests/fixtures/extensions/rich-mv2 tests/extensions-test.js
git commit -m "add extension compatibility analysis"
```

---

### Task 4: ExtensionManager (install, persist, enable, remove)

**Files:**
- Modify: `src/shared/types.ts` (add `ExtensionInfo`)
- Create: `src/main/extensions/manager.ts`
- Modify: `tests/extensions-test.js`

**Interfaces:**
- Consumes: `unpackExtension`, `readManifest`, `resolveName`, `analyzeExtension`, `ExtensionError`.
- Produces:
  - `interface ExtensionInfo { id: string; name: string; version: string; enabled: boolean; report: CompatReport }`
  - `interface ExtensionManagerOptions { extensionsDir: string; stateFile: string; load: (dir: string) => Promise<string>; unload: (id: string) => void; onChange?: (extensions: ExtensionInfo[]) => void }`
  - `class ExtensionManager { constructor(options); list(): ExtensionInfo[]; restore(): void; install(source: string): Promise<ExtensionInfo>; remove(id: string): void; setEnabled(id: string, enabled: boolean): void }`

- [ ] **Step 1: Write the failing tests**

```js
function managerHarness(loadImpl) {
  const { ExtensionManager } = require('../dist/main/extensions/manager.js');
  const base = path.join(__dirname, '..', '.test-extensions', 'manager');
  fs.rmSync(base, { recursive: true, force: true });
  const loaded = [];
  const manager = new ExtensionManager({
    extensionsDir: path.join(base, 'extensions'),
    stateFile: path.join(base, 'extensions.json'),
    load: loadImpl ?? (async (dir) => { loaded.push(dir); return 'ext-1'; }),
    unload: (id) => loaded.splice(loaded.indexOf(id), 1),
  });
  return { manager, loaded, base };
}

test('installs an extension and records it', async () => {
  const { manager } = managerHarness();
  const info = await manager.install(fixture('simple-mv3'));
  assert.equal(info.name, 'Simple Test Extension');
  assert.equal(info.enabled, true);
  assert.equal(manager.list().length, 1);
});

test('restores enabled extensions from disk', async () => {
  const { manager } = managerHarness();
  await manager.install(fixture('simple-mv3'));
  const loaded = [];
  const { ExtensionManager } = require('../dist/main/extensions/manager.js');
  const base = path.join(__dirname, '..', '.test-extensions', 'manager');
  const second = new ExtensionManager({
    extensionsDir: path.join(base, 'extensions'),
    stateFile: path.join(base, 'extensions.json'),
    load: async (dir) => { loaded.push(dir); return 'ext-1'; },
    unload: () => {},
  });
  second.restore();
  assert.equal(loaded.length, 1);
  assert.equal(second.list().length, 1);
});

test('disables and re-enables an extension', async () => {
  const { manager, loaded } = managerHarness();
  await manager.install(fixture('simple-mv3'));
  manager.setEnabled('ext-1', false);
  assert.equal(manager.list()[0].enabled, false);
  assert.equal(loaded.length, 0);
  manager.setEnabled('ext-1', true);
  assert.equal(manager.list()[0].enabled, true);
});

test('removes files and record', async () => {
  const { manager, base } = managerHarness();
  const info = await manager.install(fixture('simple-mv3'));
  manager.remove(info.id);
  assert.equal(manager.list().length, 0);
  assert.equal(fs.readdirSync(path.join(base, 'extensions')).length, 0);
});

test('reinstalling replaces instead of duplicating', async () => {
  const { manager } = managerHarness();
  await manager.install(fixture('simple-mv3'));
  await manager.install(fixture('simple-mv3'));
  assert.equal(manager.list().length, 1);
});

test('failed load cleans up', async () => {
  const { manager, base } = managerHarness(async () => {
    throw new Error('boom');
  });
  await assert.rejects(() => manager.install(fixture('simple-mv3')));
  assert.equal(manager.list().length, 0);
  assert.equal(fs.existsSync(path.join(base, 'extensions')) ? fs.readdirSync(path.join(base, 'extensions')).length : 0, 0);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/extensions-test.js`
Expected: FAIL - cannot find module `../dist/main/extensions/manager.js`.

- [ ] **Step 3: Implement `src/main/extensions/manager.ts`**

Behavior:
- Constructor loads `stateFile` (JSON array of records: id, name, version, path, enabled, report) and keeps them in a `Map<string, StoredRecord>`; unreadable state falls back to empty.
- `install(source)`: slug = sanitized `<name>-<version>`; `unpackExtension(source, path.join(extensionsDir, slug))`; `readManifest`; `resolveName`; `analyzeExtension`; `load(dir)`; on failure `fs.rm(dir, recursive)` and rethrow `ExtensionError`; on success replace any record with the same id (remove old dir if different), save, emit `onChange`.
- `setEnabled(id, enabled)`: `unload(id)` when disabling; `load(dir)` when enabling; update record; save; emit.
- `remove(id)`: `unload(id)` (ignore errors), delete record, `fs.rm(record.path, recursive)`, save, emit.
- `restore()`: for every enabled record, `load(path)` inside try/catch (a broken extension must not prevent startup), emit.
- `save()` writes JSON; errors are logged, never thrown.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/extensions-test.js`
Expected: all Task 1-4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/main/extensions/manager.ts tests/extensions-test.js
git commit -m "add extension manager with persistence"
```

---

### Task 5: IPC wiring and the Extensions panel

**Files:**
- Modify: `src/shared/types.ts` (`PanelMode` + `'extensions'`, `EXTENSIONS_PANEL_WIDTH/HEIGHT`, `JaklynApi` methods)
- Modify: `src/main/main.ts` (manager, IPC handlers, panel registration)
- Modify: `src/preload/preload.ts`
- Modify: `src/renderer/env.d.ts` (global `ExtensionInfo` type)
- Create: `src/renderer/extensions.html`
- Create: `src/renderer/extensions.ts`
- Modify: `src/renderer/menu.html` + `src/renderer/menu.ts` (Extensions entry)
- Modify: `scripts/copy-assets.js`
- Modify: `tests/renderer-test.js`

**Interfaces:**
- Produces (on `JaklynApi`):
  - `getExtensions(): Promise<ExtensionInfo[]>`
  - `installExtension(source: string): Promise<ExtensionInfo>`
  - `pickAndInstallExtension(): Promise<ExtensionInfo | null>`
  - `removeExtension(id: string): Promise<void>`
  - `setExtensionEnabled(id: string, enabled: boolean): Promise<void>`
  - `onExtensions(cb: (extensions: ExtensionInfo[]) => void): void`
- Panel mode `'extensions'` renders `extensions.html` at 460x460.

- [ ] **Step 1: Write the failing renderer test in `tests/renderer-test.js`**

```js
async function extensionsPanelTest() {
  const calls = [];
  const info = {
    id: 'ext-1', name: 'Test Extension', version: '1.0.0', enabled: true,
    report: {
      manifestVersion: 3, name: 'Test Extension', version: '1.0.0',
      permissions: ['storage'], hostPermissions: [],
      capabilities: [
        { name: 'storage', status: 'supported' },
        { name: 'nativeMessaging', status: 'unsupported', detail: 'not available in Electron' },
      ],
    },
  };
  const { doc } = makeDom('extensions.html', (calls) => ({
    getExtensions: () => Promise.resolve([info]),
    setExtensionEnabled: (id, enabled) => { calls.push(['setExtensionEnabled', id, enabled]); return Promise.resolve(); },
    removeExtension: (id) => { calls.push(['removeExtension', id]); return Promise.resolve(); },
    pickAndInstallExtension: () => { calls.push(['pickAndInstallExtension']); return Promise.resolve(null); },
    onExtensions: () => {},
  }));

  await tick();
  check('extensions: extension listed', doc.querySelectorAll('.extension').length === 1);
  check('extensions: name shown', doc.querySelector('.extension .name').textContent === 'Test Extension');
  check('extensions: compat summary', /1 supported/.test(doc.querySelector('.extension .summary').textContent));

  doc.querySelector('.extension input[type="checkbox"]').dispatchEvent(new window.Event('change', { bubbles: true }));
  check('extensions: toggle disables', calls.some((c) => c[0] === 'setExtensionEnabled' && c[1] === 'ext-1' && c[2] === false));

  doc.querySelector('.extension .remove').click();
  check('extensions: remove', calls.some((c) => c[0] === 'removeExtension' && c[1] === 'ext-1'));

  doc.getElementById('install').click();
  check('extensions: install button', calls.some((c) => c[0] === 'pickAndInstallExtension'));
}
```

Also add to `chromeTest`: nothing new (the menu row test covers the entry) and to `menuPanelTest`:
```js
  calls.length = 0;
  clickAction('extensions');
  check('menu: extensions switches panel', calls.some((c) => c[0] === 'setOpenPanel' && c[1] === 'extensions'));
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL - `extensions.html` / `extensions.js` missing.

- [ ] **Step 3: Implement**

- `main.ts`: create `extensionManager` in `whenReady` with `load: (dir) => session.defaultSession.loadExtension(dir).then((ext) => ext.id)`, `unload: (id) => session.defaultSession.removeExtension(id)`, `onChange: broadcastExtensions`; call `restore()`. Register IPC handlers for the six methods (folder picker uses `dialog.showOpenDialog(state.win, { properties: ['openDirectory'] })`). Add `extensions: 'extensions.html'` to `PANEL_PAGES` and the size to `PANEL_SIZES`.
- `preload.ts`: wire the six methods (`onExtensions` listens to `extensions:update`).
- `extensions.html`: header "Extensions" + "Load extension…" button + a `.dropzone` ("Drop a .zip, .crx or folder here") + `#error` banner + `#list`.
- `extensions.ts`: render rows (name, version, summary `N supported · M partial · K unsupported`, `<details>` per-capability list with status classes, checkbox toggle, remove button); install button; error banner on rejected installs; re-render on `onExtensions` and after actions.
- `menu.html`/`menu.ts`: add `extensions` row (`data-action="extensions"`) and treat it as a panel-switching action.
- `env.d.ts`: `type ExtensionInfo = import('../shared/types').ExtensionInfo;`
- `scripts/copy-assets.js`: add `extensions.html`.

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: the new extensions panel checks PASS and no earlier check regresses.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "add extensions panel with IPC wiring"
```

---

### Task 6: Drag-and-drop installation

**Files:**
- Modify: `src/preload/preload.ts` (`getFilePath(file: File): string` using `webUtils.getPathForFile`)
- Modify: `src/renderer/extensions.ts` and `extensions.html` (drop handling)
- Modify: `tests/renderer-test.js`

**Interfaces:**
- Consumes: `installExtension(source: string)` from Task 5.
- Produces: `getFilePath(file: File): string` on `JaklynApi`.

- [ ] **Step 1: Write the failing test**

```js
  // inside extensionsPanelTest, after the install button check:
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  const droppedFile = new window.File(['x'], 'ext.zip');
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [droppedFile] } });
  doc.querySelector('.dropzone').dispatchEvent(drop);
  await tick();
  check('extensions: dropping a file installs it', calls.some((c) => c[0] === 'installExtension' && c[1] === '/fake/ext.zip'));
```

The mock adds `getFilePath: (file) => '/fake/' + file.name`, `installExtension: (p) => { calls.push(['installExtension', p]); return Promise.resolve(info); }`.

- [ ] **Step 2: Run to verify it fails**

Run: `npm test`
Expected: FAIL - `installExtension` never called.

- [ ] **Step 3: Implement**

- Preload: `const { webUtils } = require('electron')`... webUtils is part of the electron import; `getFilePath: (file: File) => webUtils.getPathForFile(file)`.
- `extensions.ts`: on `dragover` preventDefault + add `.dragging`; on `drop` preventDefault, take `event.dataTransfer.files[0]`, call `api.getFilePath(file)` then `api.installExtension(path)`, catching errors into the banner.

- [ ] **Step 4: Run to verify it passes**

Run: `npm test`
Expected: all checks PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "add drag and drop extension install"
```

---

### Task 7: End-to-end check, docs and release build

**Files:**
- Modify: `tests/app-test.js`
- Modify: `README.md`, `AGENTS.md`
- Modify: `release/` (new AppImage)

- [ ] **Step 1: Add the harness checks in `tests/app-test.js`**

```js
  // Extensions: install the fixture through the real IPC, see it, remove it.
  const fixtureDir = path.join(__dirname, 'fixtures', 'extensions', 'simple-mv3');
  const installed = await chrome.executeJavaScript(
    `window.jaklyn.installExtension(${JSON.stringify(fixtureDir)}).then((e) => e.name)`,
  );
  check('extension installs via IPC', installed === 'Simple Test Extension', installed);
  const listed = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l.length)');
  check('extension listed', listed === 1, String(listed));

  await chrome.executeJavaScript("window.jaklyn.setOpenPanel('extensions')");
  await sleep(1000);
  const extensionsView = win.contentView.children.find(
    (v) => typeof v.webContents !== 'undefined' && v.webContents.getURL().includes('extensions.html'),
  );
  check('extensions panel opened', !!extensionsView);

  const extensionId = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l[0].id)');
  await chrome.executeJavaScript(`window.jaklyn.removeExtension(${JSON.stringify(extensionId)})`);
  await sleep(500);
  const afterRemove = await chrome.executeJavaScript('window.jaklyn.getExtensions().then((l) => l.length)');
  check('extension removed', afterRemove === 0, String(afterRemove));
```

- [ ] **Step 2: Run to verify the harness fails before packaging**

Run: `npm run test:app`
Expected: FAIL first on `extension installs via IPC` if wiring is incomplete; after Task 5 it should pass. If `session.loadExtension` refuses headless loading, record the exact error in the harness output and fall back to asserting the compat report through `analyzeExtension` in the unit tests (never delete the check silently).

- [ ] **Step 3: Update docs**

- README features: "Extensions - install unpacked Chromium extensions from .zip/.crx/folder with a compatibility report".
- README shortcuts/notes: extensions panel is in the ⋮ menu.

- [ ] **Step 4: Run everything and package**

Run:
```bash
npm test
npm run test:app
npm run dist
```
Expected: all tests pass and `release/Jaklyn-Browser-0.3.0-x86_64.AppImage` is rebuilt.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "extensions: end-to-end tests, docs and release build"
```
