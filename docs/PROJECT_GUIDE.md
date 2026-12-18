# Jaklyn Browser - Engineering Guide

The single source of truth for working on this project. Read this before writing
code; it records the conventions, the architecture, the test strategy and the
mistakes that have already cost us time. The goal: any engineer or model produces
code that looks and behaves like the rest of the repo.

---

## 1. What this is

A minimal tabbed desktop web browser built on Electron 33 and TypeScript.

- Main process: `src/main/` - owns windows, tabs, stores, IPC.
- Preload: `src/preload/` - the only bridge between renderers and main.
- Renderers: `src/renderer/` - the browser chrome and overlay panels (plain scripts).
- Shared: `src/shared/types.ts` - cross-process types, constants and the public API shape.

Extension support lives in a separate package: `jaklyn-ext-compat`
(github:ItzQu1n/jaklyn-ext-compat).

---

## 2. Golden rules (never break these)

1. **Renderer scripts stay plain scripts.** No `import`/`export` in any
   `src/renderer/*.ts` file (except type-only imports in `env.d.ts`). A runtime
   import makes tsc emit `Object.defineProperty(exports, "__esModule", ...)`,
   which crashes every renderer script on line 2 (`exports is not defined`) and
   silently kills the whole UI. Types come from `src/renderer/env.d.ts`.
2. **Preloads run sandboxed.** They may only `require('electron')` (plus a few
   builtins). Never import project modules at runtime from a preload; expose data
   over IPC instead. Type-only imports are fine (they are erased).
3. **Pages never talk to main directly.** Everything goes through the preload
   API defined in `JaklynApi` (`src/shared/types.ts`), implemented in
   `src/preload/preload.ts`, handled in `src/main/main.ts`.
4. **Tab page content is untrusted.** Never execute page-supplied strings in
   main. `executeJavaScript` in a tab is only allowed with our own fixed code
   (`POP_OUT_SCRIPT`) and `userGesture: true` for gesture-only APIs.
5. **One overlay at a time.** The panel `WebContentsView` hosts exactly one page
   at a time; opening another panel replaces it.
6. **Keep constants in sync.** Chrome sizes live in `src/shared/types.ts` and are
   mirrored as CSS variables in `src/renderer/style.css`.
7. **Every behavior change gets a test** in one of the three layers (section 8).

---

## 3. Architecture

```
BrowserWindow (chrome renderer: tab strip + toolbar)
 ├─ WebContentsView  (tab 1, index 0 - lowest)
 ├─ WebContentsView  (tab N ...)
 └─ WebContentsView  (overlay panel - always on top)
```

- **Tab views** are created by `TabManager` (`src/main/tabs.ts`) and inserted at
  child index `0` so overlays stay above them.
- **The overlay panel** is one `WebContentsView` per window; `PanelMode` selects
  its page (`downloads`, `history`, `settings`, `bookmarks`, `find`, `menu`,
  `extensions`, `extension-popup`). `setOpenPanel(state, mode)` loads the page
  and sizes it via `PANEL_SIZES`.
- **The chrome renderer** fills the whole window; the tab views are laid out on
  top of it according to `chromeInsets()`.
- **Fullscreen** hides the chrome by giving the tab view the whole window.
- **Multiple windows** are supported; per-window state lives in `AppWindow`
  records in `src/main/main.ts`, keyed by their webContents.

### Layout math

`chromeInsets({ toolbarPosition, tabStripPosition })` returns the space the
chrome takes (`top`, `bottom`, `left`, `right`). Tab bounds and panel positions
are derived from it - never hardcode 86px anywhere.

CSS mirrors the same sizes with `--tabs-h`, `--tools-h`, `--tabs-w` and grid
areas (`body.toolbar-bottom`, `body.tabs-left`, both combinable).

---

## 4. File map

| File | Responsibility |
| --- | --- |
| `src/main/main.ts` | App lifecycle, windows, panels, IPC handlers, context menus, downloads routing |
| `src/main/tabs.ts` | Tab/group/zoom/find/fullscreen management per window |
| `src/main/history.ts` | Visit history store (`history.json`) |
| `src/main/bookmarks.ts` | Bookmark store (`bookmarks.json`) |
| `src/main/settings.ts` | Settings + custom font store (`settings.json`, `fonts/`) |
| `src/main/zoom.ts` | Per-origin zoom levels (`zoom.json`) |
| `src/main/downloads.ts` | Download tracking per session |
| `src/main/context-menu.ts` | Pure builder for the page right-click menu |
| `src/main/urls.ts` | Address input -> URL/search |
| `src/preload/preload.ts` | Context bridge API (chrome, panels) |
| `src/preload/media-overlay.ts` | Tab preload: video PiP overlay + page click reporting |
| `src/shared/types.ts` | Cross-process types, constants, `JaklynApi` |
| `src/renderer/renderer.ts` | Chrome UI: tabs, toolbar, address bar, theme |
| `src/renderer/*.html` + `*.ts` | One pair per overlay panel (own CSS inline in HTML) |
| `src/renderer/start.html` | New-tab page (self-contained) |
| `src/renderer/style.css` | Chrome styles |
| `src/renderer/env.d.ts` | Global types for renderer scripts |
| `scripts/copy-assets.js` | Copies HTML/CSS into `dist/` after tsc |
| `tests/renderer-test.js` | jsdom tests for renderers, stores, pure helpers |
| `tests/main-test.js` | Electron-free main-process unit tests |
| `tests/app-test.js` | Headless integration harness driving the real app |
| `tests/fixtures/` | Extension fixtures used by the tests |

---

## 5. Recipes

### 5.1 Add an IPC method (end to end)

1. `src/shared/types.ts` - add to `JaklynApi`:
   ```ts
   doThing(value: string): Promise<Result>;
   ```
   and any new types. Define constants next to related ones.
2. `src/main/main.ts` - add the handler inside `registerIpc()`:
   ```ts
   ipcMain.handle('thing:do', (event, value: string) => windowFor(event.sender)?.tabs.doThing(value));
   ```
   Use `windowFor(event.sender)` for anything window/tab/panel scoped.
3. `src/preload/preload.ts`:
   ```ts
   doThing: (value: string) => ipcRenderer.invoke('thing:do', value) as Promise<Result>,
   ```
   Event channels get an `onThing(cb)` that wraps `ipcRenderer.on`.
4. Renderer: call `api.doThing(...)`. Types are globally available via
   `env.d.ts` (`type Result = import('../shared/types').Result;`).

Channel naming: `<area>:<action>` - `tab:new`, `nav:go`, `downloads:pause`,
`settings:update`, `extensions:registry:install`, `group:toggle`.

### 5.2 Add an overlay panel

1. `src/shared/types.ts`: add the name to `PanelMode` and `XXX_PANEL_WIDTH/HEIGHT`.
2. `src/main/main.ts`: add the page to `PANEL_PAGES` and the size to `PANEL_SIZES`.
3. Create `src/renderer/mypanel.html` (inline `<style>`, dark theme, `--accent`
   variable) and `src/renderer/mypanel.ts` wrapped in an IIFE:
   ```ts
   (() => { ... })();
   ```
   Start it with accent theming:
   ```ts
   api.getSettings().then((s) => document.documentElement.style.setProperty('--accent', s.accentColor));
   api.onSettings((s) => document.documentElement.style.setProperty('--accent', s.accentColor));
   ```
   Handle `Escape` -> `api.setOpenPanel('none')`.
4. `scripts/copy-assets.js`: add the HTML file to the copied list.
5. Open it with `api.setOpenPanel('mypanel')` from a button or the menu.

### 5.3 Add a persisted store

Copy the shape of `history.ts` / `bookmarks.ts` / `zoom.ts`:

- JSON file in `app.getPath('userData')`.
- Load in the constructor with a `try/catch` that silently starts empty.
- Validate every field on load; never trust the file.
- `save()` writes synchronously and logs (never throws) on failure.
- Debounce writes only if the data is large (history does; bookmarks/zoom don't).

### 5.3b Settings

`SettingsStore` (`settings.ts`) is the single source for user preferences.
Adding one requires: the field in `Settings`, a default in `DEFAULTS`, validation
on load, validation in `update()`, and (if it affects layout) a `relayout()` in
`broadcastSettings()`. Renderer changes arrive through `settings:update`.

### 5.4 Add chrome UI

- Markup in `src/renderer/index.html`, styles in `style.css`, logic in
  `renderer.ts`. Keep elements lookups in the `els` object.
- Any new toolbar button must be added to the outside-click exemption in the
  `document` click handler if clicking it should not close an open panel.
- Shortcuts are handled twice: in the chrome `keydown` handler and in
  `TabManager`'s `before-input-event` (for when the page has focus).

### 5.5 Tab features

All per-window tab state lives in `TabManager`: `tabs` map, `order` array,
`groups` map, `activeId`. Any mutation ends with `this.emit()`, which sends
`{ tabs, groups, activeId }` to the chrome renderer. `TabState` additions must
be added in `getStates()`.

### 5.6 Theming

Only the accent color is global: CSS uses `var(--accent)`, pages get it from
`getSettings()` + `onSettings`, and the start page receives it as a query
parameter. Never hardcode `#7cc4ff` in new CSS - define it once as the
fallback in `:root`.

---

## 6. Security rules

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for tab
  views. Never loosen a webPreferences without a written reason.
- Preloads expose the smallest possible API. No `ipcRenderer` itself, no
  arbitrary channel names passed from the renderer.
- Validate everything crossing IPC: URLs (`toUrl`), settings patches
  (`SettingsStore.update`), registry entries (`parseRegistry`), paths.
- Registry downloads are hash-pinned (SHA-256) before install.
- Do not add remote content loading to the chrome renderer (CSP
  `default-src 'self'`).

---

## 7. Extensions

- The framework is the external `jaklyn-ext-compat` package - never re-add a
  local copy under `src/main/extensions/`.
- `ExtensionManager.install()` handles unpack, manifest validation, shim
  patching and load. Shims (`action`, `contextMenus`, `notifications`,
  `declarativeNetRequest`, `webNavigation`, `gaps`) are injected into the
  extension's background context by the package.
- Toolbar actions and hosted popups are ours: `extensionActions()` in
  `main.ts` reads `session.getAllExtensions()`, icons are inlined as data URLs,
  and popups load `chrome-extension://<id>/<popup>` into the overlay panel with
  auto-sizing.
- Registry traffic uses Node's `https`, **not** Chromium's network stack -
  browser-side requests can crash Electron while extensions are loaded.

---

## 8. Testing

Three layers, all headless:

| Layer | Command | Use it for |
| --- | --- | --- |
| jsdom renderers + stores | `npm test` (runs build, `tests/renderer-test.js`, `tests/main-test.js`) | DOM logic, pure functions, stores with `electron` stubbed |
| main-process units | `npm run test:main` | Electron-free modules (`context-menu.ts`, `urls.ts`) |
| real app harness | `npm run test:app` | IPC wiring, panels, extensions, sessions, layout |

### Writing jsdom tests (`tests/renderer-test.js`)

- `makeDom(htmlFile, apiFactory)` loads a compiled page with a mocked
  `window.jaklyn` and returns `{ window, doc, calls }`.
- Mocks must return real shapes for anything the page reads:
  `getSettings` must return a full settings object or the page throws.
- Await `tick()` after actions that resolve promises.
- Store tests stub `Module._load` to return `{ app: { getPath } }`, write into a
  scratch directory, and clean it up.
- Prefer asserting on observable behavior (text, classes, calls), not internals.

### Writing the app harness (`tests/app-test.js`)

- Runs the real `dist/main/main.js` under Electron with offscreen rendering
  (`--ozone-platform=headless`) and patches `electron` through
  `Module._load` to force offscreen windows/views and to stub `Menu`, `dialog`,
  `https`.
- Native UI is stubbed: menus are captured as templates (`lastMenuTemplate`),
  dialogs return fixed paths.
- Drive the UI through the real chrome renderer with
  `webContents.executeJavaScript(...)`; inspect panels by finding the child
  view whose URL matches the panel page.
- **Never mutate the user's real profile.** Use
  `app.setPath('userData', <scratch dir>)` for anything that installs
  extensions, changes settings or downloads. Clean up anything you install.
- Prefer `waitFor(condition)` over fixed sleeps; flaky timing has bitten us.
- If a check depends on real network access, remember the sandbox may be
  captcha-walled (Google search) - assert on the URL, not the page.

### Debugging the engine

- Native crashes print `exited with signal SIGSEGV` with no JS stack. Bisect by
  loading pages/modules one at a time and checking `render-process-gone`.
- For renderer JS errors, attach `webContents.debugger`, `Runtime.enable` and
  reload: exception details include file/line.
- Extension background pages are ordinary pages - open their URL in a view and
  read the console.

---

## 9. Toolchain quirks (this sandbox)

- No system Node. Install a local toolchain:
  ```bash
  mkdir -p /tmp/opencode/toolchain && cd /tmp/opencode/toolchain
  curl -fsSL https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-x64.tar.xz -o node.tar.xz
  tar xf node.tar.xz && mv node-v22.23.4-linux-x64 node
  export PATH=/tmp/opencode/toolchain/node/bin:$PATH
  ```
  `/tmp` is periodically wiped - reinstall when `node` disappears.
- Wine is a Flatpak. Windows builds need a wrapper on PATH and home access:
  ```bash
  printf '#!/bin/sh\nexec flatpak run --command=wine org.winehq.Wine "$@"\n' > /tmp/opencode/toolchain/bin/wine
  cp /tmp/opencode/toolchain/bin/wine /tmp/opencode/toolchain/bin/wine64
  chmod +x /tmp/opencode/toolchain/bin/wine /tmp/opencode/toolchain/bin/wine64
  flatpak override --user --filesystem=home org.winehq.Wine
  # build...
  flatpak override --user --nofilesystem=home org.winehq.Wine   # revert afterwards
  ```
- No display: GUI checks run through the harness with offscreen rendering; the
  actual window can only be verified by the user.
- Git LFS is needed to commit `release/` binaries (`~/.local/bin/git-lfs`).

---

## 10. Git and releases

- Branch model: `main` = stable/released, `dev` = integration, `feature/<name>`
  per addition. Feature work merges into `dev` with `--no-ff`; releases merge
  `dev` into `main`.
- `release/` holds only the final binaries (`.AppImage`, `.exe`); everything
  else there is gitignored. Binaries are tracked with Git LFS.
- Cutting a release:
  1. bump `version` in `package.json` + `npm install --package-lock-only`
  2. `npm run dist` (AppImage) and `npm run dist:win` / `dist:win:setup`
  3. remove the previous binaries from `release/`, commit on `dev`
  4. merge `dev` into `main`, push
  5. `gh release create vX.Y.Z <assets> --target main --title ... --notes ...`

---

## 11. Case studies (mistakes already made)

- **Renderer crashed at startup** - a runtime import in a renderer TS file
  compiled to CommonJS. Rule 1 exists because of this.
- **Every button died** - the preload required `../shared/types`; sandboxed
  preloads cannot require project modules. Rule 2.
- **uBlock would not install** - its zip wraps files in a top-level folder; the
  framework now finds the manifest root.
- **Popup clipped** - the popup panel was fixed-size; it now measures the
  extension page (width + height, twice for late rendering).
- **Whole window crashed on opening Extensions** - browser-side network
  requests segfault with extensions loaded; registry traffic moved to Node
  `https`.
- **Installed list invisible** - two flex sections competed for height; both
  now share one scroll area.
- **Test flakiness** - fixed sleeps raced real IPC; use `waitFor`.
- **User data polluted by tests** - a harness cleanup removed the user's real
  extensions. Always isolate `userData`.

---

## 12. Definition of done

- [ ] `npm run build` clean under strict TypeScript
- [ ] Tests added for the new behavior in the right layer
- [ ] `npm test` and `npm run test:app` pass
- [ ] New renderer HTML added to `scripts/copy-assets.js`
- [ ] Docs updated (`README.md` features, this guide if a convention changed)
- [ ] AppImage rebuilt if the user is meant to run it
- [ ] Committed on a feature branch and merged into `dev`
