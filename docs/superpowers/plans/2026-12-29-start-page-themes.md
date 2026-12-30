# Start Page Themes & Custom CSS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the start page themeable (Clean/Classic/Minimal) with an optional user-uploaded CSS override, CSS-driven block layout, and pill chrome under the Clean theme.

**Architecture:** Add `startPageTheme` + `customCssName` to the persisted `Settings`; store uploaded CSS as the constant file `userData/start-page.css` via new IPC handlers following the font/wallpaper pattern; main passes `theme`/`css` query params to `start.html` (mirroring `wallpaper`); the page applies `data-theme` and a last-in-cascade stylesheet from a pre-paint head script; chrome gets a `theme-clean` body class for pill styling.

**Tech Stack:** TypeScript strict, Electron 33 (main/preload/renderer), plain-CSS themes in `start.html` inline `<style>`, jsdom renderer tests, Electron app harness. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-29-start-page-themes-design.md`
**Builder-check:** `docs/superpowers/specs/2026-12-29-start-page-themes-builder-check.md` (items 1–10 decided in the spec amendments)

## Global Constraints

- Renderer scripts stay **plain scripts** (no runtime import/export in `src/renderer/*.ts`); shared types via `src/renderer/env.d.ts`. Preloads are sandboxed (runtime `require('electron')` only).
- **No user JavaScript on the start page ever** — custom CSS is CSS only; the `window.jaklynShortcuts` bridge stays unreachable from CSS.
- Theme default is `'clean'` for everyone including upgrades (absent field on load → `'clean'`).
- Custom CSS file is always the constant `start-page.css` in `userData`; display name is `path.basename` only. No `{name, file}` object.
- `.css` extension check is case-insensitive; non-string name or wrong extension throws the same error style as font/wallpaper.
- `save()` never throws; load validation mirrors font handling (`basename` + existence check).
- Every behavior change gets a failing-first test in the right layer (`npm test` and `npm run test:app` green before done). Branch: `feature/start-page-themes` off `main`, merge `--no-ff` into `dev` when done.
- After a packaged build (only if this becomes a release): copy all binaries to `~/Dropbox/` and verify `sha256sum` (standing rule) — not expected in this plan's scope.

## Review Focus

1. **Private-mode stylesheet load:** user uploads CSS, opens a private window new tab — expect custom CSS applied there too (or graceful fallback); never a broken/unstyled page. Pinned in Task 6 harness check.
2. **Hostile/broken custom CSS** (syntax errors, `display:none` on everything, remote `@import`): expect page still usable via Remove CSS; remote URLs must not be fetched (CSP). Pinned in Tasks 5–6.
3. **Upgrade migration:** existing `settings.json` without the new fields → theme `clean`, no crash, pill chrome appears. Pinned in Task 1.
4. **Wallpaper + custom CSS together:** video wallpaper still plays; custom CSS restyles content blocks without killing the video layer. Pinned in Task 6 harness check.
5. **CSS upload failure** (`.txt` file, oversized/garbled content): Settings shows an error, previous CSS (if any) stays intact, file input clears so retry works. Pinned in Tasks 2 + 4.

---

### Task 1: Settings model — theme + custom CSS fields

**Files:**
- Modify: `src/shared/types.ts` (Settings fields, `StartPageTheme` union)
- Modify: `src/renderer/env.d.ts` (bare alias)
- Modify: `src/main/settings.ts` (DEFAULTS, load, `get()`, `update()`, `saveCss`/`removeCss`/`cssPath`)
- Modify: `src/main/fresh-reset.ts` (wipe allowlist + `start-page.css`)
- Test: `tests/renderer-test.js` (SettingsStore section ~961–1011)

**Interfaces:**
- Consumes: existing `SettingsStore` font/wallpaper patterns.
- Produces: `Settings.startPageTheme: StartPageTheme` (`'clean'|'classic'|'minimal'`, default `'clean'`), `Settings.customCssName: string | null`; `SettingsStore.saveCss(name: string, data: Uint8Array): Settings`, `SettingsStore.removeCss(): Settings`, `SettingsStore.cssPath(): string | null`.

- [ ] **Step 1: Write the failing tests**

Add to the SettingsStore test block in `tests/renderer-test.js` (matching existing style — store tests stub `Module._load` for `app.getPath` and use a scratch dir):

```js
check('settings store: start page theme defaults to clean', store.get().startPageTheme === 'clean');
check('settings store: invalid theme on load falls back to clean', /* seed settings.json with startPageTheme:'neon', reload */ store.get().startPageTheme === 'clean');
check('settings store: valid theme patch kept', store.update({ startPageTheme: 'minimal' }).startPageTheme === 'minimal');
check('settings store: invalid theme patch ignored', store.update({ startPageTheme: 'neon' }).startPageTheme === 'minimal');
check('settings store: customCssName defaults null', store.get().customCssName === null);
store.saveCss('My Theme.CSS', new TextEncoder().encode('#jaklyn-search{color:red}'));
check('settings store: css saved with basename display name', store.get().customCssName === 'My Theme.CSS');
check('settings store: cssPath resolves existing file', !!store.cssPath() && store.cssPath().endsWith('start-page.css'));
const cssText = fs.readFileSync(store.cssPath(), 'utf8');
check('settings store: css content written', cssText.includes('#jaklyn-search'));
store.removeCss();
check('settings store: removeCss clears name and file', store.get().customCssName === null && store.cssPath() === null);
```

Also add a rejection check mirroring the existing font/wallpaper error assertions: `saveCss('x.txt', …)` throws `/Unsupported.*css/i` (match the exact message the implementation raises — keep consistent with `Unsupported font type:` / `Unsupported wallpaper type:` phrasing).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run build && node tests/renderer-test.js 2>&1 | grep -E "FAIL.*(theme|css)"`
Expected: FAIL (fields/methods do not exist yet).

- [ ] **Step 3: Implement**

In `types.ts`: add `export type StartPageTheme = 'clean' | 'classic' | 'minimal';` near `BookmarkDisplay`; add `startPageTheme: StartPageTheme` and `customCssName: string | null` to `Settings` (with doc comments). In `env.d.ts`: `type StartPageTheme = import('../shared/types').StartPageTheme;`.
In `settings.ts`: `DEFAULTS.startPageTheme = 'clean'`, `customCssName` is public-only (not stored) — store `customCssName` in `StoredSettings` as `string | null`; load: allowlist theme (`['clean','classic','minimal']`, else `'clean'`), accept `customCssName` string only if constant file exists; `get()` returns both fields; `update()` accepts theme allowlist; add `saveCss`/`removeCss`/`cssPath` next to the wallpaper methods (constant filename, case-insensitive `.css`, `path.basename` for display name, `fs.rmSync(..., {force:true})` for the single file — do **not** wipe a directory).
In `fresh-reset.ts`: append `'start-page.css'` to `FRESH_RESET_PATHS`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test 2>&1 | tail -5`
Expected: all checks pass (new ones included).

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/renderer/env.d.ts src/main/settings.ts src/main/fresh-reset.ts tests/renderer-test.js
git commit -m "Add startPageTheme and customCssName to SettingsStore"
```

---

### Task 2: IPC — upload/remove custom CSS

**Files:**
- Modify: `src/shared/types.ts` (`JaklynApi`)
- Modify: `src/preload/preload.ts`
- Modify: `src/main/main.ts` (`registerIpc()`, next to font handlers ~1001–1019)
- Test: `tests/renderer-test.js` (settings panel test; verify preload channel strings exist in compiled output — extend `preloadSafetyTest` if needed)

**Interfaces:**
- Consumes: Task 1 `saveCss`/`removeCss`; existing `broadcastSettings()`.
- Produces: `uploadStartPageCss(name: string, data: ArrayBuffer): Promise<Settings>`, `removeStartPageCss(): Promise<Settings>`.

- [ ] **Step 1: Write the failing test**

In the settings panel test, assert the wired API: mock `uploadStartPageCss`/`removeStartPageCss` on the fake api, trigger the CSS upload control (Task 4 adds the UI — this task only proves the bridge exists): check `window.jaklyn.uploadStartPageCss` is a function and invoking it routes to channel `settings:upload-css` (assert via compiled `dist/preload/preload.js` string presence, same technique as `preloadSafetyTest`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test 2>&1 | grep FAIL`
Expected: FAIL (methods/channels absent).

- [ ] **Step 3: Implement**

`JaklynApi`: add the two methods with doc comments. `preload.ts`: `uploadStartPageCss: (name, data) => ipcRenderer.invoke('settings:upload-css', name, data)`, `removeStartPageCss: () => ipcRenderer.invoke('settings:remove-css')`. `main.ts`: handlers mirroring font ones exactly (global, no `windowFor`), converting `new Uint8Array(data)` and calling `broadcastSettings()` after save/remove.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test 2>&1 | tail -3`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/shared/types.ts src/preload/preload.ts src/main/main.ts tests/renderer-test.js
git commit -m "Add settings:upload-css / settings:remove-css IPC"
```

---

### Task 3: Start page — themes, hooks, CSP, custom CSS injection

**Files:**
- Modify: `src/renderer/start.html` (DOM wrappers, head script, theme CSS blocks, CSP meta)
- Modify: `src/main/main.ts` (`getStartPageQuery`: add `theme`, `css`)
- Test: `tests/renderer-test.js` (start-page jsdom block ~343), `tests/app-test.js` (real-load proof)

**Interfaces:**
- Consumes: Task 1 `Settings.startPageTheme`, `SettingsStore.cssPath()`; existing `getStartPageQuery` params.
- Produces: page behavior — `data-theme` on `<html>`; custom stylesheet present in cascade last; wallpaper/shortcuts/tip unchanged.

- [ ] **Step 1: Write the failing tests**

Renderer/jsdom (raw `JSDOM` with `runScripts: 'dangerously'`, existing start-page test style):
- With `?theme=minimal`: `document.documentElement.dataset.theme === 'minimal'`.
- With `?css=file:///tmp/x.css`: a `<link rel=stylesheet>` (or `<style data-jaklyn-custom>`, per shipped mechanism decided in Step 3 probe) exists **after** the theme `<style>` element in DOM order.
- Without `css` param: no such element.
- Wrapper IDs `#jaklyn-logo`, `#jaklyn-search`, `#jaklyn-shortcuts`, `#jaklyn-tip`, `#jaklyn-hint` exist.

App harness (`tests/app-test.js`): upload a CSS file via settings API, open a new tab, assert custom rule computed (`getComputedStyle` on `#jaklyn-search input` reflects `color` from custom CSS) in normal **and** private windows; with a video wallpaper set, `video.readyState >= 2` still holds (Task 6 covers the full combo once Settings UI lands — assert the mechanism here).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test 2>&1 | grep FAIL; npm run test:app 2>&1 | grep FAIL`
Expected: FAIL (no theme attr, no css injection).

- [ ] **Step 3: Implement**

1. Probe first (builder-check #1): in a throwaway harness run, verify whether `<link href="file://…/start-page.css">` loads from the start page in normal and private sessions. If it fails in either, ship the `cssText` fallback (main reads file, passes text in `css` param, head script injects `<style>`). Record the decision in the commit body.
2. Restructure `start.html` DOM to the spec sketch (wrappers + `#jaklyn-hint`; move `#tip-footer` inline style into the theme stylesheet).
3. Add early `<head>` script: parse `theme` (allowlist, default `clean`) → set `document.documentElement.dataset.theme`; parse `css` → insert link/style immediately after the theme `<style>`.
4. Add theme CSS blocks `[data-theme="clean|classic|minimal"]` (Clean = sketch: `#0b0c0e` bg, low-center wordmark+search, white pill). Classic = today's styles under `[data-theme="classic"]`.
5. Add CSP meta per spec (deny remote `@import`/beacons; allow file stylesheet or injected style per chosen mechanism).
6. `main.ts getStartPageQuery`: add `theme: currentSettings().startPageTheme` and `css: cssPath ? pathToFileURL(...) : ''` (or `cssText` per probe) — mirror `wallpaper` exactly. Reload-on-settings path already exists (`broadcastSettings` → `reloadStartPages`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test 2>&1 | tail -3 && npm run test:app 2>&1 | tail -3`
Expected: all pass, including cascade proof in real Electron.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/start.html src/main/main.ts tests/renderer-test.js tests/app-test.js
git commit -m "Add start page themes and custom CSS injection"
```

---

### Task 4: Settings UI — theme select + CSS upload/remove with error surfacing

**Files:**
- Modify: `src/renderer/settings.html` (Appearance rows + status line; Danger Zone copy mentions start page CSS)
- Modify: `src/renderer/settings.ts` (wire select via debounced `queueUpdate`, set in `render()`, upload/remove + `.catch` + clear input; `DEFAULTS.startPageTheme = 'clean'` for Reset appearance)
- Test: `tests/renderer-test.js` (settings panel test)

**Interfaces:**
- Consumes: Task 1 `settings.startPageTheme`; Task 2 `uploadStartPageCss`/`removeStartPageCss`.
- Produces: UI controls `#start-theme`, `#start-css-file`, `#start-css-upload`, `#start-css-remove`, `#start-css-status`.

- [ ] **Step 1: Write the failing tests**

In settings panel jsdom test:
- Theme select present with three options; changing it calls `updateSettings({ startPageTheme: 'minimal' })`.
- CSS upload row exists; with mock `uploadStartPageCss` rejecting, `#start-css-status` shows an error and the file input value is cleared.
- Remove button hidden when `customCssName` is null, shown when set; clicking calls `removeStartPageCss`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test 2>&1 | grep FAIL`
Expected: FAIL (controls absent).

- [ ] **Step 3: Implement**

Follow the wallpaper row pattern (`settings.html:215-222`, `settings.ts:182-199`) plus error surfacing: status `<p id="start-css-status">`, `.catch((e) => { status.textContent = e.message; input.value = ''; })`. Theme select uses `queueUpdate` + set in `render()` (`toolbar-position` precedent). Add `startPageTheme: 'clean'` to renderer `DEFAULTS` so Reset appearance resets it. Update Danger Zone copy (settings.html ~352–354) to include "start page CSS".

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test 2>&1 | tail -3`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/settings.html src/renderer/settings.ts tests/renderer-test.js
git commit -m "Add start page theme select and CSS upload to Settings"
```

---

### Task 5: Chrome pills under Clean theme

**Files:**
- Modify: `src/renderer/renderer.ts` (`applySettings`: `theme-clean` body class)
- Modify: `src/renderer/style.css` (pill radii for tabs + nav buttons under `body.theme-clean`)
- Test: `tests/renderer-test.js` (chrome test: body class toggling)

**Interfaces:**
- Consumes: `Settings.startPageTheme` broadcast via existing `onSettings`.
- Produces: visual only; no IPC, no layout inset changes (`chromeInsets` untouched).

- [ ] **Step 1: Write the failing test**

Chrome jsdom test: after settings with `startPageTheme: 'clean'`, `document.body.classList.contains('theme-clean')` is true; with `'classic'` it is false.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test 2>&1 | grep FAIL`
Expected: FAIL (class never applied).

- [ ] **Step 3: Implement**

In `applySettings`: `document.body.classList.toggle('theme-clean', values.startPageTheme === 'clean')`. In `style.css`: under `body.theme-clean`, tabs and nav buttons get `border-radius: 999px` (address bar already a pill — no change). Verify `tabs-left` mode still renders sanely (radii only).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test 2>&1 | tail -3 && npm run test:app 2>&1 | tail -3`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/renderer.ts src/renderer/style.css tests/renderer-test.js
git commit -m "Add pill chrome under the Clean theme"
```

---

### Task 6: App-harness hardening + docs

**Files:**
- Modify: `tests/app-test.js` (end-to-end: theme switch reloads start page with new `data-theme`; CSS upload applies in normal + private; video wallpaper + CSS combo)
- Modify: `README.md` (Start page customization note: themes, CSS hooks, reset path, chosen loading mechanism)
- Modify: `AGENTS.md` (Conventions bullet: theme, `start-page.css` location, `theme`/`css` query params)

**Interfaces:**
- Consumes: Tasks 1–5 complete.
- Produces: verified release-ready feature; no new behavior.

- [ ] **Step 1: Write the failing tests**

App harness checks:
- `settings:update` with `startPageTheme:'minimal'` → open start page → `documentElement.dataset.theme === 'minimal'` and body lacks `theme-clean`.
- Upload CSS via `uploadStartPageCss` → start page computed style reflects custom rule; remove via `removeStartPageCss` → rule gone, theme default returns.
- Private window start page also reflects custom CSS.
- With mp4 wallpaper set + custom CSS: video element present with `readyState >= 2`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test:app 2>&1 | grep FAIL`
Expected: FAIL until harness assertions match shipped behavior (mechanism proof from Task 3).

- [ ] **Step 3: Implement missing behavior + docs**

Fix any gaps the harness exposes (mechanism, reload timing). Write README customization section (hooks list from spec DOM sketch, reset instructions) and AGENTS.md bullet.

- [ ] **Step 4: Run full verification**

Run: `npm run build && npm test && npm run test:app`
Expected: build clean; renderer+main counts ≥ baseline (193+25+handoff, plus new checks — record actual counts); `ALL APP CHECKS PASSED`.

- [ ] **Step 5: Commit**

```bash
git add tests/app-test.js README.md AGENTS.md
git commit -m "Verify start page themes end-to-end and document customization"
```
