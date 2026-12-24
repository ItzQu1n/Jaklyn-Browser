# U8 Scroll Memory, U9 Quit Guard, Start Shortcuts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship roadmap U8 (persisted per-URL scroll memory), U9 (quit guard at 5+ tabs), and manual Helium-style start-page shortcut tiles, each behind a feature toggle.

**Architecture:** Three independent feature branches off `dev`, merged `--no-ff` in order. U8 adds a `ScrollStore` (zoom.ts pattern) fed by throttled preload scroll reports and restored on `did-finish-load`. U9 adds a pure threshold helper plus a `preventDefault` + native dialog `close` handler. Shortcuts store a validated list in `SettingsStore`, pass it to the start page through the existing start-page query, and save through a start-page-only preload bridge gated again in main.

**Tech Stack:** TypeScript (strict), Electron 33 APIs (`WebContentsView`, `ipcMain`, `contextBridge`, `dialog`), Node test runner + jsdom renderer tests + headless Electron app harness.

**Spec:** `docs/superpowers/specs/2026-12-23-u8-u9-start-shortcuts-design.md`

## Global Constraints

- Renderer scripts stay plain scripts (no runtime import/export); preloads sandboxed, runtime-require only `electron`.
- Tab page content is untrusted: main validates every number/list crossing IPC; the only executed page script is the fixed `window.scrollTo(0, <integer>)` template.
- Stores: JSON in userData, `try/catch` load with per-field validation, save logs and never throws.
- Feature toggles `scrollMemory`, `quitGuard`, `startShortcuts` all default `true`, enforced in main, mirrored in Settings → Features and the setup wizard list.
- Test-first per task: `npm test` and `npm run test:app` green before merging. Branch `feature/<name>` off `dev`, merge `--no-ff`, delete branch.

## Review Focus

- Private window: its scroll positions must never reach `scroll.json` (Task 1 app-test check).
- Quit threshold boundary: 4 real tabs closes silently, 5 prompts (Task 2 app-test check).
- A web page must have no `window.jaklynShortcuts`; the start page must (Task 3 app-test check).
- Malicious/broken shortcut lists (`javascript:` URLs, empty names, >24 entries) are dropped/capped, never stored (Task 3 unit tests).
- Corrupt `scroll.json` starts empty and stays usable (Task 1 unit test).

---

### Task 1: U8 Scroll memory (`feature/scroll-memory`)

**Files:**
- Create: `src/main/scroll.ts`
- Modify: `src/shared/types.ts` (toggle), `src/main/tabs.ts`, `src/preload/media-overlay.ts`, `src/main/main.ts`, `src/renderer/settings.html`, `src/renderer/settings.ts`, `src/renderer/setup.ts`
- Test: `tests/main-test.js`, `tests/app-test.js`

**Interfaces:**
- Produces: `class ScrollStore { constructor(file: string); get(url: string): number | undefined; set(url: string, y: number): void }` (500-entry cap, oldest evicted; `set(url, 0)` deletes; non-http(s) ignored by both methods).
- Produces: `TabManagerOptions.scrollStore?: { get(url: string): number | undefined; set(url: string, y: number): void }` and `isPrivate?: () => boolean`; `TabManager.reportScroll(wc: WebContents, y: unknown): void`.
- Produces: IPC channel `tab-scrolled` (preload → main, `send` with a number).
- Consumes: existing `zoomStore` gating pattern in `createWindow`.

- [ ] **Step 1: Write failing unit tests** in `tests/main-test.js`: round-trip set/get; `set(url, 0)` deletes; negative/NaN ignored or clamped to delete; `file:`/`about:` URLs ignored; 501st distinct URL evicts the oldest while re-setting refreshes position; corrupt JSON file → `get` returns `undefined` and `set` then works. Assert `normalizeFeatures(undefined).scrollMemory === true` and `scrollMemory: false` survives.
- [ ] **Step 2: Run and watch them fail.** Run: `npm run build && npm run test:main`. Expected: `scroll.js` missing / toggle assertions fail.
- [ ] **Step 3: Implement `ScrollStore`** in `src/main/scroll.ts` modeled on `src/main/zoom.ts` (constructor takes the file path, like `SessionStore`).
- [ ] **Step 4: Wire capture/restore.** Preload: throttled (200 ms) window-scroll listener + `pagehide` report sending `tab-scrolled`. Main: `ipcMain.on('tab-scrolled', ...)` → owning window's `tabs.reportScroll(sender, y ignore validation inside)`. `reportScroll` ignores non-finite/negative values, non-http(s) tab URLs, private windows, and absent store. `wireTab`: on main-frame `did-finish-load`, when store yields `y > 0` and not private, `executeJavaScript(\`window.scrollTo(0, ${y})\`)` with integer `y`. Add `scrollMemory` toggle (types, Settings row `feature-scrollMemory`, settings.ts `FEATURE_INPUTS`, setup.ts `FEATURE_LABELS`); pass `scrollStore` only when `can('scrollMemory')`, `isPrivate: () => state.isPrivate`.
- [ ] **Step 5: Add app-harness check.** In `tests/app-test.js`: write a tall fixture page (own scroll height ≥ 3000px) under the harness temp dir, open it, `scrollTo(0, 1200)`, wait ≥ 300 ms for the throttled report, navigate the tab to `https://example.com/`, navigate back to the fixture URL, wait for load, assert `window.scrollY > 1000`. Privacy check: repeat the scroll in a private window (existing private-mode toggle path) and assert its URL is absent from the harness profile's `scroll.json`.
- [ ] **Step 6: Run full suite.** `npm test` (expect 189/189-style pass including new checks, 0 fail) and `npm run test:app` (`ALL APP CHECKS PASSED`).
- [ ] **Step 7: Commit + merge.**
  ```bash
  git switch -c feature/scroll-memory
  git add src/main/scroll.ts src/main/tabs.ts src/main/main.ts src/preload/media-overlay.ts src/shared/types.ts src/renderer/settings.html src/renderer/settings.ts src/renderer/setup.ts tests/main-test.js tests/app-test.js
  git commit -m "Add per-URL scroll memory (U8)"
  git switch dev && git merge --no-ff feature/scroll-memory -m "Merge branch 'feature/scroll-memory' into dev"
  git branch -d feature/scroll-memory
  ```

### Task 2: U9 Quit guard (`feature/quit-guard`)

**Files:**
- Create: `src/main/quit-guard.ts`
- Modify: `src/main/main.ts`, `src/shared/types.ts`, `src/renderer/settings.html`, `src/renderer/settings.ts`, `src/renderer/setup.ts`
- Test: `tests/main-test.js`, `tests/app-test.js`

**Interfaces:**
- Produces: `QUIT_GUARD_MIN_TABS = 5`; `shouldConfirmClose(tabCount: number, enabled: boolean): boolean`.
- Produces: `AppWindow.closeConfirmed: boolean`; window `close` handler prompts via `dialog.showMessageBox` (`buttons: ['Close tabs', 'Cancel']`, `defaultId: 1`, `cancelId: 1`, message `Close ${n} tabs?`) only when `can('quitGuard')`, http(s) tab count ≥ 5, not confirmed, not `restarting`; confirm sets `closeConfirmed` and re-calls `win.close()`. Session flush still happens on close.
- Consumes: Task 1's `quitGuard` toggle pattern (`can('quitGuard')` helper already exists in main).

- [ ] **Step 1: Write failing unit tests**: `shouldConfirmClose(4, true) === false`, `(5, true) === true`, `(9, false) === false`, `(0, true) === false`; `normalizeFeatures(undefined).quitGuard === true`.
- [ ] **Step 2: Run and watch them fail.** `npm run build && npm run test:main`.
- [ ] **Step 3: Implement** `src/main/quit-guard.ts` and the `main.ts` close handler (count via `state.tabs.getStates()` filtered to `/^https?:/i`), plus the `quitGuard` toggle everywhere it belongs (`feature-quitGuard` row).
- [ ] **Step 4: Extend the harness dialog stub**: `showMessageBox` returns a configurable response and records calls (module-scope variables in `tests/app-test.js`).
- [ ] **Step 5: Add app-harness checks at the end of the harness run** (after existing checks, so a real close cannot strand later assertions): attach a harness `win.on('close', e => e.preventDefault())` guard so test closes never destroy the window mid-run; open tabs to exactly 4 http(s) → `win.close()` records **no** message box; open a 5th → `win.close()` with stub answering Cancel records one message box (`Close 5 tabs?`) and the window still exists; remove the harness guard, stub answers Close tabs, `win.close()` again and wait, then assert the window is destroyed. Final app exit stays as the harness already does it.
- [ ] **Step 6: Run full suite** (`npm test`, `npm run test:app`).
- [ ] **Step 7: Commit + merge** as `feature/quit-guard` with message `Confirm before closing a window with many tabs (U9)`.

### Task 3: Manual start shortcuts (`feature/start-shortcuts`)

**Files:**
- Modify: `src/shared/types.ts`, `src/main/settings.ts`, `src/main/main.ts`, `src/main/tabs.ts`, `src/preload/media-overlay.ts`, `src/renderer/start.html`, `src/renderer/settings.html`, `src/renderer/settings.ts`, `src/renderer/setup.ts`
- Test: `tests/main-test.js`, `tests/app-test.js` (renderer-test only if a relevant pattern exists for static pages)

**Interfaces:**
- Produces: `StartShortcut { name: string; url: string }`; `Settings.startShortcuts: StartShortcut[]`; `normalizeStartShortcuts(raw: unknown): StartShortcut[]` (max 24; name trimmed ≤ 40 chars, empty dropped; URL ≤ 8192 chars, http(s) after parsing or `https://` host-like prefix, stored as normalized `href`; dedupe by URL first-wins).
- Produces: `SettingsStore.get()` returns a copy of the list; `update()` applies it only when the patch value is an array.
- Produces: start-page query key `shortcuts` (JSON string, `''` when feature off/empty); preload API `window.jaklynShortcuts.save(list: StartShortcut[]): Promise<StartShortcut[]>` (start page only); IPC `start-shortcuts:set`; `TabManager.isStartPageTab(wc: WebContents): boolean`.
- Consumes: `reloadStartPages()` (tabs.ts), `broadcastSettings()` (main.ts), `can('startShortcuts')`.

- [ ] **Step 1: Write failing unit tests**: normalize cases — valid pair kept with normalized href; `youtube.com/watch` gains `https://`; `javascript:alert(1)`, empty/whitespace name, non-object entries, and non-array input dropped/`[]`; 30 entries capped at 24; duplicate URLs keep first; 41-char name truncated to 40. SettingsStore: list persists across store instances; invalid patch (non-array) leaves the stored list unchanged. `normalizeFeatures(undefined).startShortcuts === true`.
- [ ] **Step 2: Run and watch them fail.** `npm run build && npm run test:main`.
- [ ] **Step 3: Implement types + store** (`shared/types.ts`, `settings.ts` load/update/get).
- [ ] **Step 4: Implement display.** `getStartPageQuery` adds `shortcuts`. `start.html`: tile row under the search form; favicon `<img>` over a stable letter tile (host-derived); `+ Add shortcut` tile; inline form (name/address; Save/Cancel; Remove only when editing); right-click tile edits; save calls `window.jaklynShortcuts?.save(list)`; feature off (empty param and no API row) renders no row. Keep the existing wallpaper/search behavior untouched.
- [ ] **Step 5: Implement saving.** Preload: only for `file:` URLs ending `/start.html`, `contextBridge.exposeInMainWorld('jaklynShortcuts', { save })`. Main: `ipcMain.handle('start-shortcuts:set')` verifies `isStartPageTab(event.sender)`, else returns current list unchanged; on accept updates settings, broadcasts, reloads start pages in every window, returns stored list. Add `startShortcuts` toggle (`feature-startShortcuts` row etc.).
- [ ] **Step 6: Add app-harness checks**: on the start-page tab, `window.jaklynShortcuts` exists and on `https://example.com/` it is `undefined`; save `[{name:'Example', url:'example.com'}]` → stored/normalized to `https://example.com/`; after reload the start page DOM contains a tile labelled `Example`; a normal web page has no reachable save path (`window.jaklynShortcuts === undefined` there — page JS has no `ipcRenderer`, and the main-side sender check is the second gate); remove via save `[]` → only the `+` tile remains.
- [ ] **Step 7: Run full suite** (`npm test`, `npm run test:app`).
- [ ] **Step 8: Commit + merge** as `feature/start-shortcuts` with message `Add manual start-page shortcuts`.

### Final: Package

- [ ] `npm run dist:engine`; copy `release/Jaklyn-Browser-0.6.0-x86_64.AppImage` to `~/Dropbox/`; `sha256sum` both and confirm identical hashes.
