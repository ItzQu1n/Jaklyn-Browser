# First-Run Setup Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A skippable, re-runnable first-run wizard (Google services, search engine, appearance, features, summary) that confirms with a restart, plus real feature toggles enforced in both processes.

**Architecture:** Setup is a new `'setup'` mode of the existing panel `WebContentsView`, shown full-area on first run and from settings. Choices accumulate in the page and are written once through `SettingsStore` when "Restart to confirm changes" is pressed, followed by `app.relaunch()` + `app.exit(0)`. Feature toggles are read from `settings.json` and enforced in the main process (no history writes, no extension load, etc.) as well as hidden in the UI.

**Tech Stack:** Electron 33, TypeScript (strict), plain-script renderer pages, jsdom + node:test for tests.

**Spec:** `docs/superpowers/specs/2026-12-22-jaklyn-setup-design.md`

## Global Constraints

- TypeScript strict; run `npm run build` after changes.
- Renderer scripts stay plain scripts (no imports/exports); shared types are ambient aliases in `src/renderer/env.d.ts`.
- Preloads are sandboxed: only `require('electron')`; expose data via IPC.
- New static renderer files must be added to `scripts/copy-assets.js`.
- Google services defaults **on**; all ten feature toggles default **on**.
- Core tabs are never optional; toggles only cover the ten listed features.
- Choices are written only at Finish/Skip; quitting mid-setup leaves defaults.

## Review Focus

1. An older `settings.json` without the new fields → defaults load, nothing crashes.
2. Google services off while the user searches with Google → search still works (only telemetry/ad hosts are blocked).
3. Extensions off with extensions already installed → none load, no crash; turning it back on restores them.
4. The restart button pressed twice, or the setup window closed mid-way → one relaunch at most; defaults remain if never finished.
5. Private mode off while the shortcut or menu item is used → clean no-op.

---

### Task 1: Feature settings model

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/main/settings.ts`
- Modify: `tests/main-test.js`
- Modify: `tests/renderer-test.js` (`defaultSettings` gains the new fields)

**Interfaces:**
- Produces:
  - `interface FeatureSettings { tabGroups; verticalTabs; sessionRestore; bookmarks; downloads; history; extensions; privateMode; findBar; zoomMemory }` (all `boolean`)
  - `type FeatureName = keyof FeatureSettings`
  - `const DEFAULT_FEATURES: FeatureSettings` (all `true`)
  - `function normalizeFeatures(patch: Partial<FeatureSettings> | undefined): FeatureSettings`
  - `function featureEnabled(features: FeatureSettings, name: FeatureName): boolean`
  - `Settings` gains `setupComplete: boolean`, `googleServices: boolean`, `features: FeatureSettings`

- [ ] **Step 1: Write the failing test** in `tests/main-test.js`

```js
const { DEFAULT_FEATURES, normalizeFeatures, featureEnabled } = require(
  path.join(__dirname, '..', 'dist', 'shared', 'types.js'),
);

test('normalizeFeatures fills defaults and keeps booleans', () => {
  assert.deepStrictEqual(normalizeFeatures(undefined), DEFAULT_FEATURES);
  const merged = normalizeFeatures({ history: false });
  assert.strictEqual(merged.history, false);
  assert.strictEqual(merged.tabGroups, true);
  assert.strictEqual(normalizeFeatures({ history: 'nope' }).history, true);
  assert.strictEqual(featureEnabled(merged, 'history'), false);
  assert.strictEqual(featureEnabled(merged, 'findBar'), true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && npm run test:main`
Expected: FAIL - `normalizeFeatures` is not a function.

- [ ] **Step 3: Implement** in `src/shared/types.ts`

Add the `FeatureSettings` interface (ten boolean fields, in this order: `tabGroups, verticalTabs, sessionRestore, bookmarks, downloads, history, extensions, privateMode, findBar, zoomMemory`), `FeatureName`, `DEFAULT_FEATURES` (all true), and:

```ts
export function normalizeFeatures(patch: Partial<FeatureSettings> | undefined): FeatureSettings {
  const result = { ...DEFAULT_FEATURES };
  if (!patch || typeof patch !== 'object') return result;
  for (const name of Object.keys(DEFAULT_FEATURES) as FeatureName[]) {
    if (typeof patch[name] === 'boolean') result[name] = patch[name] as boolean;
  }
  return result;
}

export function featureEnabled(features: FeatureSettings, name: FeatureName): boolean {
  return features?.[name] !== false;
}
```

Extend `Settings` with `setupComplete`, `googleServices`, `features`.

- [ ] **Step 4: Persist in `src/main/settings.ts`**

- `DEFAULTS` gains `setupComplete: false`, `googleServices: true`, `features: DEFAULT_FEATURES`.
- Constructor: after the search-engine read, add
  `this.values.features = normalizeFeatures(raw.features as Partial<FeatureSettings> | undefined);`
  `if (typeof raw.googleServices === 'boolean') this.values.googleServices = raw.googleServices;`
  `if (typeof raw.setupComplete === 'boolean') this.values.setupComplete = raw.setupComplete;`
  Missing or invalid fields keep their defaults (this is what makes an older `settings.json` load cleanly).
- `get()` returns `features: { ...this.values.features }` plus the two booleans.
- `update()`:
  `if (patch.features !== undefined) this.values.features = normalizeFeatures({ ...this.values.features, ...patch.features });`
  `if (typeof patch.googleServices === 'boolean') this.values.googleServices = patch.googleServices;`
  `if (typeof patch.setupComplete === 'boolean') this.values.setupComplete = patch.setupComplete;`

Also update the inline fallback in `currentSettings()` (`src/main/main.ts`, ~line 614) and `defaultSettings` in `tests/renderer-test.js` with the three new fields.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && npm run test:main && npm test`
Expected: PASS (renderer tests still pass with the updated `defaultSettings`).

- [ ] **Step 6: Commit**

```bash
git add src/shared/types.ts src/main/settings.ts src/main/main.ts tests/main-test.js tests/renderer-test.js
git commit -m "Add feature settings model"
```

---

### Task 2: Google services switches and host blocking

**Files:**
- Create: `src/main/privacy.ts`
- Modify: `src/main/main.ts`
- Modify: `tests/main-test.js`

**Interfaces:**
- Produces:
  - `function googleServicesSwitches(enabled: boolean): Array<[string, string?]>`
  - `function isGoogleServiceHost(host: string): boolean`
  - `function googleServiceFilterUrls(): string[]`

- [ ] **Step 1: Write the failing test** in `tests/main-test.js`

```js
const { googleServicesSwitches, isGoogleServiceHost, googleServiceFilterUrls } = require(
  path.join(__dirname, '..', 'dist', 'main', 'privacy.js'),
);

test('google services switches', () => {
  assert.deepStrictEqual(googleServicesSwitches(true), []);
  const flags = googleServicesSwitches(false).map(([name]) => name);
  assert.ok(flags.includes('disable-background-networking'));
  assert.ok(flags.includes('no-pings'));
  assert.ok(flags.includes('disable-component-update'));
});

test('google service hosts', () => {
  assert.strictEqual(isGoogleServiceHost('www.google-analytics.com'), true);
  assert.strictEqual(isGoogleServiceHost('google-analytics.com'), true);
  assert.strictEqual(isGoogleServiceHost('www.google.com'), false);
  assert.strictEqual(isGoogleServiceHost('notgoogle.com'), false);
  assert.ok(googleServiceFilterUrls().every((url) => url.startsWith('*://*.')));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && npm run test:main`
Expected: FAIL - cannot find module `dist/main/privacy.js`.

- [ ] **Step 3: Implement `src/main/privacy.ts`**

```ts
export const GOOGLE_SERVICE_HOSTS = [
  'google-analytics.com',
  'googletagmanager.com',
  'googlesyndication.com',
  'doubleclick.net',
  'googleadservices.com',
  'adservice.google.com',
] as const;

export function isGoogleServiceHost(host: string): boolean { /* exact or dot-suffix match */ }

export function googleServiceFilterUrls(): string[] {
  return GOOGLE_SERVICE_HOSTS.map((host) => `*://*.${host}/*`);
}

export function googleServicesSwitches(enabled: boolean): Array<[string, string?]> {
  if (enabled) return [];
  return [
    ['disable-background-networking'],
    ['disable-component-update'],
    ['disable-domain-reliability'],
    ['disable-sync'],
    ['disable-breakpad'],
    ['metrics-recording-only'],
    ['no-pings'],
    ['disable-client-side-phishing-detection'],
    ['safebrowsing-disable-auto-update'],
    ['disable-features', 'Translate,OptimizationHints,MediaRouter,AutofillServerCommunication'],
  ];
}
```

- [ ] **Step 4: Apply them in `src/main/main.ts`**

- Move `settings = new SettingsStore();` to module scope (keep the `let settings` declaration; assign right after it), and delete the construction inside `app.whenReady`.
- Right after that assignment:

```ts
if (!settings.get().googleServices) {
  for (const [name, value] of googleServicesSwitches(false)) {
    if (value === undefined) app.commandLine.appendSwitch(name);
    else app.commandLine.appendSwitch(name, value);
  }
}
```

- In `whenReady`, after both sessions exist:

```ts
if (!currentSettings().googleServices) {
  for (const target of [session.defaultSession, privateSession]) {
    target?.webRequest.onBeforeRequest({ urls: googleServiceFilterUrls() }, (details, callback) => {
      callback({ cancel: isGoogleServiceHost(new URL(details.url).hostname) });
    });
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && npm run test:main`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/main/privacy.ts src/main/main.ts tests/main-test.js
git commit -m "Apply Google services privacy switches"
```

---

### Task 3: Setup panel plumbing and first-run entry

**Files:**
- Modify: `src/shared/types.ts` (`PanelMode` gains `'setup'`; `JaklynApi` gains three methods)
- Modify: `src/preload/preload.ts`
- Modify: `src/main/main.ts`
- Create: `src/renderer/setup.html` (placeholder page, replaced in Task 4)
- Modify: `scripts/copy-assets.js`

**Interfaces:**
- Produces (on `JaklynApi`):
  - `finishSetup(patch: Partial<Settings>): Promise<void>` → IPC `'setup:finish'`
  - `skipSetup(): Promise<void>` → IPC `'setup:skip'`
  - `openSetup(): Promise<void>` → IPC `'setup:open'`

- [ ] **Step 1: Wire the plumbing**

- `src/shared/types.ts`: add `'setup'` to `PanelMode`; add the three methods to `JaklynApi`.
- `src/preload/preload.ts`: map them to `ipcRenderer.invoke('setup:finish', patch)` etc.
- `src/main/main.ts`:
  - `PANEL_PAGES.setup = 'setup.html';` and `PANEL_SIZES.setup = { width: 0, height: 0 };` (full-area, special-cased below).
  - In `layoutPanel`, first: `if (state.panelMode === 'setup') { state.panelView.setBounds({ x: 0, y: 0, width, height }); return; }` - hoist `const { width, height } = win.getContentBounds();` above it.
  - In the panel's `before-input-event` Escape branch, return early when `state.panelMode === 'setup'`.
  - In `tab-page-clicked`, do not close when `state.panelMode === 'setup'`.
  - After `state.tabs.newTab();` in `createWindow`: `if (!currentSettings().setupComplete) setOpenPanel(state, 'setup');`
  - IPC:

```ts
let restarting = false;
ipcMain.handle('setup:finish', (_event, patch: Partial<Settings>) => {
  if (restarting) return;
  restarting = true;
  settings?.update({ ...patch, setupComplete: true });
  app.relaunch();
  app.exit(0);
});
ipcMain.handle('setup:skip', (event) => {
  settings?.update({ setupComplete: true });
  broadcastSettings();
  const state = windowFor(event.sender);
  if (state) setOpenPanel(state, 'none');
});
ipcMain.handle('setup:open', (event) => {
  const state = windowFor(event.sender);
  if (state) setOpenPanel(state, 'setup');
});
```

- `scripts/copy-assets.js`: add `'setup.html'` to the list.
- `src/renderer/setup.html`: minimal page with `<h1>Setup</h1>` and `<script src="setup.js"></script>`; create an empty `src/renderer/setup.ts` so tsc emits `setup.js`.

- [ ] **Step 2: Verify the build and existing tests**

Run: `npm run build && npm test`
Expected: PASS (no new tests yet; this task is plumbing).

- [ ] **Step 3: Commit**

```bash
git add src/shared/types.ts src/preload/preload.ts src/main/main.ts src/renderer/setup.html src/renderer/setup.ts scripts/copy-assets.js
git commit -m "Add the setup panel mode and first-run entry"
```

---

### Task 4: Setup page UI

**Files:**
- Modify: `src/renderer/setup.html`
- Modify: `src/renderer/setup.ts`
- Modify: `src/renderer/env.d.ts` (add `FeatureSettings` and `FeatureName` ambient aliases)
- Modify: `tests/renderer-test.js`

**Interfaces:**
- Consumes: `getSettings`, `getSearchEngines`, `finishSetup`, `skipSetup` from Tasks 1 and 3.
- Produces: a `setup.html` whose steps are `[data-step="google" | "search" | "appearance" | "features" | "summary"]`, with `#step-back`, `#step-next`, `#skip`, `#finish`, `#summary-list`.

- [ ] **Step 1: Write the failing test** (`setupTest()` in `tests/renderer-test.js`)

Mock: `getSettings` resolves settings with `features` all true; `getSearchEngines` resolves `[{ id: 'duckduckgo', name: 'DuckDuckGo', searchUrl: 'https://duckduckgo.com/?q=' }]`; `finishSetup`/`skipSetup` push to `calls`. Assertions:
- after four clicks of `#step-next`, the visible step is `summary` and `#summary-list` text contains `DuckDuckGo`;
- unchecking the history checkbox then clicking `#finish` pushes `['finishSetup', patch]` where `patch.features.history === false`;
- clicking `#skip` pushes `['skipSetup']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL - summary step never appears.

- [ ] **Step 3: Implement `setup.html`**

Style consistent with `settings.html` (dark panel, same palette). Structure:

```html
<nav id="progress"><span class="dot active"></span> × 5</nav>
<section data-step="google">  <label><input id="google-services" type="checkbox" checked /> Use Google services</label> … </section>
<section data-step="search">  <select id="search-engine"></select> </section>
<section data-step="appearance">
  <input id="topbar-color" type="color" /> <input id="accent-color" type="color" />
  <select id="font-family"></select>
  <input id="wallpaper-upload" type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" />
</section>
<section data-step="features"> <div id="feature-list"></div> </section>
<section data-step="summary"> <ul id="summary-list"></ul> <button id="finish">Restart to confirm changes</button> </section>
<footer> <button id="step-back">Back</button> <button id="step-next">Next</button> <button id="skip">Skip setup</button> </footer>
```

- [ ] **Step 4: Implement `setup.ts`**

- `const STEPS = ['google', 'search', 'appearance', 'features', 'summary'] as const;`
- `let draft: Partial<Settings> = {};` `let settings: Settings;`
- `FEATURE_LABELS: Array<{ name: FeatureName; label: string; hint: string }>` (same ten as the spec; duplicated in the page like `FONTS` is in `settings.ts`).
- `showStep(index)` toggles `section.active` and progress dots.
- Feature checkboxes are generated into `#feature-list` as `<label class="row"><input type="checkbox" data-feature="history" checked /> History …</label>`.
- Controls write into `draft` (`googleServices`, `searchEngine`, `topBarColor`, `accentColor`, `fontFamily`, `features`).
- `finish` click: `void api.finishSetup(draft);` - `skip` click: `void api.skipSetup();`
- Wallpaper upload reuses `api.uploadWallpaper(name, data)` immediately (a file is a file, not a draft value).
- Init: `Promise.all([api.getSettings(), api.getSearchEngines()])` → preload controls from saved settings (re-run case).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/setup.html src/renderer/setup.ts src/renderer/env.d.ts tests/renderer-test.js
git commit -m "Build the setup wizard UI"
```

---

### Task 5: Enforce feature toggles in the main process

**Files:**
- Modify: `src/main/main.ts`

**Interfaces:**
- Consumes: `featureEnabled`, `currentSettings().features` from Task 1.

- [ ] **Step 1: Add a helper** near `currentSettings()`:

```ts
const can = (name: FeatureName): boolean => featureEnabled(currentSettings().features, name);
```

- [ ] **Step 2: Gate each feature**

- **history**: in `createWindow`, `onVisit`/`onTitleUpdated` become `if (!state.isPrivate && can('history')) history?…`.
- **sessionRestore**: guard both the save block in `onStateChanged` and the `sessionStore.load()`/`restoreTabs` block in `whenReady`.
- **extensions**: only construct `ExtensionManager` and call `restore()` when `can('extensions')`.
- **downloads**: in `broadcastDownloads`, only auto-open when `can('downloads')`.
- **privateMode**: `togglePrivateMode` returns immediately when `!can('privateMode')`.
- **findBar**: `openFind` returns when `!can('findBar')`.
- **zoomMemory**: pass `zoomStore` to `TabManager` only when `can('zoomMemory')`.
- **tabGroups**: in `showTabMenu`, omit group entries when `!can('tabGroups')`; `group:toggle`/`group:rename` handlers return when disabled.
- **verticalTabs**: in `chromeLayout()`, `tabStripPosition: can('verticalTabs') ? values.tabStripPosition : 'top'`.
- **bookmarks**: `toggleBookmarkForActiveTab` returns when `!can('bookmarks')`; in `chromeLayout()` the bookmarks bar requires `can('bookmarks')`.

- [ ] **Step 3: Verify**

Run: `npm run build && npm test && npm run test:app`
Expected: PASS. Then check the paths that need the real app (`npm start`), editing `settings.json` in userData between runs:
- With an extension installed and `features.extensions: false`: it does not load and nothing crashes; set it back to `true` and it restores.
- With `features.privateMode: false`: `Ctrl+Shift+N` and the menu item do nothing.
- With `setupComplete: false`: the setup panel opens; closing the window mid-way and relaunching shows setup again, and no half-written choices exist in `settings.json`.

- [ ] **Step 4: Commit**

```bash
git add src/main/main.ts
git commit -m "Enforce feature toggles in the main process"
```

---

### Task 6: Hide disabled features in the chrome and menu

**Files:**
- Modify: `src/renderer/renderer.ts`
- Modify: `src/renderer/menu.html`
- Modify: `src/renderer/menu.ts`
- Modify: `tests/renderer-test.js`

**Interfaces:**
- Consumes: `Settings.features` in the settings broadcast (already sent by `broadcastSettings`).

- [ ] **Step 1: Write the failing tests** in `tests/renderer-test.js`

- In `chromeTest`, mock `getSettings` with features all true except `bookmarks: false` and assert `doc.getElementById('bookmark-btn').classList.contains('hidden')` is true.
- New menu assertions: `makeDom('menu.html', …)` with `getSettings` resolving `features.history === false`, then assert the `[data-action="history"]` button has class `hidden` and `[data-action="settings"]` does not.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL.

- [ ] **Step 3: Implement in `renderer.ts`**

- `let features: FeatureSettings | undefined;` updated in `applySettings` from `values.features`, with
  `const featureOn = (name: FeatureName): boolean => features?.[name] !== false;`
- `els.bookmarkBtn.classList.toggle('hidden', !featureOn('bookmarks'));`
- In `applySettings`: `document.body.classList.toggle('tabs-left', featureOn('verticalTabs') && values.tabStripPosition === 'left');`
- In `renderTabs`, skip `groupPill(...)` when `!featureOn('tabGroups')` (treat groups as empty).
- In the keydown handler, ignore `Ctrl+F` when `!featureOn('findBar')` and `Ctrl+Shift+N` when `!featureOn('privateMode')`.
- `api.onExtensions(...)` / the initial `getExtensionActions()` call render nothing when `!featureOn('extensions')`.

- [ ] **Step 4: Implement in `menu.html` / `menu.ts`**

- Add `data-feature="privateMode"` / `"bookmarks"` / `"history"` / `"downloads"` / `"extensions"` / `"findBar"` to the matching `.menu-item` buttons.
- In `menu.ts`:

```ts
void api.getSettings().then((values) => {
  for (const item of document.querySelectorAll<HTMLElement>('[data-feature]')) {
    const name = item.dataset.feature as FeatureName;
    item.classList.toggle('hidden', values.features[name] === false);
  }
});
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run build && npm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/renderer/renderer.ts src/renderer/menu.html src/renderer/menu.ts tests/renderer-test.js
git commit -m "Hide disabled features in the chrome and menu"
```

---

### Task 7: Settings panel - features tab, Google services, run setup again

**Files:**
- Modify: `src/renderer/settings.html`
- Modify: `src/renderer/settings.ts`
- Modify: `tests/renderer-test.js`

**Interfaces:**
- Consumes: `Settings.features`, `Settings.googleServices`, `openSetup()` from Task 3.

- [ ] **Step 1: Write the failing test** in `tests/renderer-test.js`

In `settingsTest`, with `getSettings` resolving all-true features: uncheck `#feature-history` and assert `calls` contains `['updateSettings', { features: { …all true, history: false } }]`; click `#run-setup` and assert `['openSetup']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL - `#feature-history` is null.

- [ ] **Step 3: Implement**

- `settings.html`: a fourth tab `<button class="tab-btn" data-tab="features">Features</button>` and a section with:
  - a Google services checkbox row (`#google-services`) with the hint "Applies on restart.",
  - ten checkbox rows (`#feature-tabGroups`, `#feature-verticalTabs`, … using the exact feature names),
  - `<button id="run-setup" class="button">Run setup again</button>`.
- `settings.ts`: cache the checkbox elements, render their `checked` from `settings`, and on change call
  `queueUpdate({ features: { ...settings.features, [name]: checked } })`.
  Google services: `queueUpdate({ googleServices: checked })`.
  `#run-setup` → `void api.openSetup();`.
- Hide `#tab-strip-position`'s row when `settings.features.verticalTabs` is false (the main process forces `top` anyway).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run build && npm test && npm run test:app`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/settings.html src/renderer/settings.ts tests/renderer-test.js
git commit -m "Add feature controls to the settings panel"
```
