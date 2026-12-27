# Jaklyn Browser - Everything About the Project

A single, detailed account of what Jaklyn is, what it's built from, what inspires
it, and how it is made. For the day-to-day engineering rules see
[PROJECT_GUIDE.md](PROJECT_GUIDE.md); for the engine's build state see
[ENGINE_PROGRESS.md](ENGINE_PROGRESS.md); for the idea backlog see
[CONCEPTS.md](CONCEPTS.md).

---

## 1. What it is

Jaklyn Browser is a minimal, hackable desktop web browser: an Electron shell
around Chromium, written in TypeScript, with real tabs, a searchable address bar,
downloads, history, bookmarks, private mode, a themable dark UI, Chromium
extension support and its own first-run setup.

It is not trying to be Chrome. It is a small browser that does the everyday
things well, looks calm, and is fully understandable by one person - the whole
browser (not the engine) is a few thousand lines across a handful of folders.

Two repositories and one engine make up the project:

| Part | Where | What |
| --- | --- | --- |
| The browser | [ItzQu1n/Jaklyn-Browser](https://github.com/ItzQu1n/Jaklyn-Browser) | Electron app, UI, stores, packaging |
| The extension framework | [ItzQu1n/jaklyn-ext-compat](https://github.com/ItzQu1n/jaklyn-ext-compat) | Manifest handling, shims, registry, signing |
| The engine | [ItzQu1n/jaklyn-electron](https://github.com/ItzQu1n/jaklyn-electron) | Our fork of Electron (Chromium), the "Jaklyn Engine" |

---

## 2. Why it exists

The goal has been consistent from the start: **a browser you fully control.**

- You can read every line that makes up the shell.
- You can change how it looks (colors, font, wallpaper, layout).
- You can turn off what you don't want (the feature toggles).
- You can decide how much Google gets (the Google-services switch).
- The engine underneath is ours too, so even the Chromium build is something
  we can patch rather than only embed.

The trade-off was made deliberately: instead of writing a rendering engine from
scratch (a many-year, many-engineer effort), Jaklyn embeds Chromium through
Electron and owns everything above and around it - the shell, the extension
layer, the packaging, and now the Electron build itself.

The developer behind Jaklyn enjoys **modularity and quality**: small focused
modules with clear boundaries, types that say what they mean, and code that is
tested and kept consistent with the rest of the repo. The browser is meant to be
pleasant to read and change, not only to use - which is why the extension
framework lives in its own package, stores all follow one pattern, and every
behavior change comes with a test.

---

## 3. What inspires it

### Helium - the feel
[Helium](https://helium.computer) (by Imput) is the closest spirit: a
privacy-first browser that "gets out of your way". Its pitch - blocks ads,
trackers, cookie banners and fingerprinting by default, no data collection, no
background requests without consent, compact UI with layout options and a
frameless mode - is the same instinct Jaklyn follows: a calm, minimal browser
that respects the user. Helium is a hard fork of Chromium on top of
ungoogled-chromium (GPL-3.0); Jaklyn takes the *feel* and the *defaults* from
that idea, not the code.

### Chromium and Electron - the platform
Chromium is the engine everyone embeds, and Electron packages it with a Node.js
main process and a straightforward multi-process model. Jaklyn's tab model is
Electron's `WebContentsView`, its extensions are Chromium's, and its security
model is Electron's (`contextIsolation`, sandboxed preloads, no node in pages).

### Firefox - the extension direction
Firefox's openness to extensions is the model for the extension work: accept
what people actually use, be honest about compatibility, and widen the pool
(manifest normalization and a `browser.*` polyfill rather than a new engine).
Jaklyn's own first-run wizard also follows the Firefox/Helium onboarding shape.

### Ladybird - the ambition
[Ladybird](https://ladybird.org) is the independent browser with its own engine
(LibWeb), grown out of SerenityOS, BSD-2-licensed, currently alpha. Its
relevance to Jaklyn is architectural: it splits the browser into a UI process,
per-site renderers, a networking RequestServer and image decoders, each
sandboxed - the principled version of the "isolate the network" workaround
Jaklyn needed when browser-side requests crashed Chromium with extensions
loaded. Jaklyn does not use Ladybird's code (a different engine, a different
architecture); it borrows the *idea* that the network and the renderer should
not share a failure domain.

### ungoogled-chromium - the privacy posture
The "Google services" switch follows the same thinking as ungoogled-chromium:
background networking, telemetry, component updates and ad/analytics hosts are
things a user should be able to turn off. Because those removals are mostly
compile-time in Chromium, Jaklyn does what can be done at runtime (switches,
prefs, request blocking) and leaves the rest to the engine-build decision.

### The web platform itself
Jaklyn is a browser, so ultimately the thing it serves is the open web: HTML,
CSS, JavaScript, and the standards that keep them portable. Its job is to get
out of the way of that.

---

## 4. What it does

- **Tabs** - open, close, switch, middle-click to close, `Ctrl+T`/`Ctrl+W`,
  reopen closed tab with `Ctrl+Shift+T`.
- **Tab groups** - right-click a tab to pin it or put it in a colored group;
  click the group pill to collapse, double-click to rename. Groups are
  per-window and session-only.
- **Session restore** - open tabs come back on the next launch.
- **Find in page** - `Ctrl+F`, match counter, next/previous.
- **Zoom** - `Ctrl+=`/`Ctrl+-`/`Ctrl+0`, remembered per site.
- **Print to PDF** - `Ctrl+P`.
- **Address bar** - URL or search with the chosen engine.
- **Downloads** - floating panel with progress, pause/resume/cancel, open file,
  show in folder.
- **Bookmarks** - star a page (`Ctrl+D`); panel, bar under the address bar, or
  both.
- **Private mode** - `Ctrl+Shift+N` flips the window into the shared in-memory
  session: nothing is written to history and the session is wiped when it is
  switched off.
- **History** - every visit recorded and persisted, searchable, clearable.
- **Wallpaper** - image, GIF or MP4/WebM video behind the new-tab page.
- **Clear browsing data** - history, cookies/site data, cache and downloads.
- **Context menu** - spelling suggestions, clipboard actions, link and media
  actions, navigation, inspect element.
- **Media pop-out** - Picture-in-Picture from a hover button on videos.
- **Fullscreen** - `F11`, including HTML5 fullscreen.
- **Settings** - Appearance / Layout / Search / Features tabs: colors, font
  (system or uploaded), search engine, toolbar and tab-strip position, bookmarks
  display, Google services, feature toggles and "Run setup again".
- **Extensions** - install unpacked Chromium extensions from folder, `.zip` or
  `.crx`; compatibility report; enable/disable/remove; toolbar actions with
  popups; an extension store backed by a signed registry.
- **First-run setup** - a skippable, re-runnable wizard: Google services, search
  engine, appearance, features, summary, then **Restart to confirm changes**.

Keyboard shortcuts are listed in the [README](../README.md).

---

## 5. How it is built

### 5.1 Process model

```
BrowserWindow (chrome renderer: tab strip + toolbar)
 ├─ WebContentsView  (tab 1, child index 0 - lowest)
 ├─ WebContentsView  (tab N ...)
 └─ WebContentsView  (overlay panel - always on top)
```

- The **main process** (`src/main/`) owns windows, tabs, stores and IPC.
- The **preload** (`src/preload/`) is the only bridge between renderers and main.
- **Renderers** (`src/renderer/`) are the browser chrome and the overlay panels,
  written as plain scripts (no imports/exports - a runtime import makes tsc emit
  CommonJS and crashes the page).
- **Shared** (`src/shared/types.ts`) holds cross-process types, layout constants
  and the `JaklynApi` shape.

Each window is an `AppWindow` record (window, `TabManager`, panel view, private
flag, extension popup state). Multiple windows are supported.

### 5.2 The overlay panel

There is exactly one panel `WebContentsView` per window. `PanelMode` selects its
page - `downloads`, `history`, `settings`, `bookmarks`, `find`, `menu`,
`extensions`, `store`, `cleardata`, `extension-popup`, `setup` - and
`setOpenPanel(state, mode)` loads and sizes it. The setup wizard is the one mode
that covers the whole window instead of a corner panel.

### 5.3 Layout math

`chromeInsets({ toolbarPosition, tabStripPosition })` in `src/shared/types.ts`
returns the space the chrome takes. Tab bounds and panel positions derive from
it; sizes (`TAB_STRIP_HEIGHT`, `TOOLBAR_HEIGHT`, `TAB_STRIP_WIDTH`,
`BOOKMARKS_BAR_HEIGHT`, panel widths/heights) live there too and are mirrored as
CSS variables in `src/renderer/style.css`. Never hardcode pixel values.

### 5.4 Data on disk

Everything lives in the app's `userData` directory:

| File / folder | Contents |
| --- | --- |
| `settings.json` | appearance, search engine, layout, Google services, feature toggles, setup state |
| `history.json` | visit history |
| `bookmarks.json` | bookmarks |
| `zoom.json` | per-origin zoom levels |
| `session.json` | restored tab session |
| `extensions.json` + `extensions/` | installed extensions and their state |
| `fonts/` | uploaded custom font |
| `wallpapers/` | uploaded wallpaper |

Stores follow one pattern: JSON file, load in the constructor inside a
`try/catch` that starts empty, validate every field on load, save synchronously
and log (never throw) on failure.

### 5.5 Security model

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for tab
  views.
- Preloads expose the smallest possible API - no raw `ipcRenderer`, no
  arbitrary channel names.
- Everything crossing IPC is validated: URLs, settings patches, registry
  entries, file paths.
- Registry downloads are SHA-256 pinned, and the registry index is signed
  (Ed25519) and verified against a public key embedded in the app.
- Page content is untrusted: page-supplied strings are never executed in main.
- The chrome renderer has no remote content (`default-src 'self'`).

---

## 6. The extension platform

Extension support is the `jaklyn-ext-compat` package (consumed as a pinned git
dependency, never a local copy). It:

- unpacks `.zip`/`.crx`/folders, finds the manifest root (even in a wrapping
  folder), validates the manifest and produces a compatibility report;
- injects shims into the extension's background context for APIs Electron does
  not implement natively - `action` (badges are stubbed), `contextMenus`,
  `notifications`, `declarativeNetRequest`, `webNavigation` and gap fillers;
- hosts the registry format: `registry/index.json` (signed as
  `index.json.sig`), extension packages with SHA-256 hashes, and icons - built
  and signed by `scripts/build-registry.js` with an Ed25519 key that stays
  offline (`~/.config/jaklyn/registry-signing-key.pem`).

The browser side of extensions is ours: `ExtensionManager` installs and loads,
toolbar actions are read from `session.getAllExtensions()`, icons are inlined as
data URLs, and popups open in the overlay panel with auto-sizing.

A known engine bug shaped this: **browser-side network requests can segfault
Chromium while extensions are loaded.** Registry downloads therefore use Node's
`https` module, not Chromium's network stack.

---

## 7. The Jaklyn Engine

The engine is our fork of Electron 33.4.11 in `ItzQu1n/jaklyn-electron` (branch
`jaklyn`). It is a full Chromium/Electron build, not a wrapper.

- **Linux build**: done. Chromium checkout in `~/electron-src`, sysroot in
  `~/electron-build`, `env.sh` for the environment, `jaklyn/build.sh` as the
  one-command build (`gn gen` + `ninja` + optional pruning).
- **Config**: `symbol_level = 0`, `blink_symbol_level = 0`, `use_thin_lto = false`,
  `treat_warnings_as_errors = false`.
- **Pruning**: `scripts/make-runtime-dist.sh` strips the engine binary
  (282 MB → 176 MB, harness still 56/56) and keeps 14 locales; the runtime dist
  is 234 MB and the resulting AppImage is ~90 MB - smaller than the stock
  Electron build.
- **Packaging**: `npm run dist:engine` feeds `~/electron-build/dist-runtime` to
  electron-builder via `electronDist`. The packaged binary's SHA-256 matches
  `out/Release/electron`.
- **Status**: no Jaklyn-authored patches yet. The value so far is ownership and
  a working patch loop, not new behavior.

### 7.1 Environment fixes (recorded so they can be repeated)

Linux: sysroot integration without sudo, pristine sysroot, no Fedora libraries
shadowing Debian's, normalized `.pc` prefixes, gperf from the sysroot, and a
gperf fallthrough patch.

Windows (VM `win11`, libvirt, 10 vCPUs, 12 GiB RAM): PGO off, VS detection
pointed at Build Tools, `DEPOT_TOOLS_WIN_TOOLCHAIN=0`, SDK version pinned,
Debugging Tools skip, Node modules installed, Chromium's own `rc.exe`, the ATL
component, clang header patches (`rtmintrin.h`/`intrin.h`), a D3D enum case for
the newer SDK, `DAWN_VERSION`, and cleanup of half-written outputs after an
interrupted build. Resume with:

```
ninja -j 5 -C C:\electron-src\src\out\Release electron
```

---

## 8. Testing

Three headless layers:

| Layer | Command | Use it for |
| --- | --- | --- |
| jsdom renderers + stores | `npm test` | DOM logic, pure functions, stores with `electron` stubbed |
| main-process units | `npm run test:main` | Electron-free modules |
| real app harness | `npm run test:app` | IPC wiring, panels, extensions, sessions, layout |

The harness runs the real `dist/main/main.js` under Electron with offscreen
rendering, stubs native UI (menus, dialogs, `https`) through `Module._load`, and
drives the real chrome renderer with `executeJavaScript`. It must never touch
the user's real profile - use `app.setPath('userData', <scratch dir>)`.

The engine build was validated by running this same harness against the custom
runtime: 56/56 checks on Linux.

---

## 9. Building and releasing

```bash
npm install
npm start              # build and launch
npm run build          # tsc + copy renderer assets
npm test               # renderer + store tests
npm run test:app       # headless real-app tests
npm run dist           # Linux AppImage
npm run dist:engine    # Linux AppImage on the custom engine
npm run dist:win       # Windows portable exe
npm run dist:win:setup # Windows installer
```

- Primary target: **Linux AppImage** (Fedora host); Windows exe/installer on
  request. Output goes to `release/`, binaries tracked with Git LFS.
- Branch model: `main` = stable/released, `dev` = integration, `feature/<name>`
  per addition. Features merge into `dev` with `--no-ff`; releases merge `dev`
  into `main`.
- Release: bump version, build, replace binaries in `release/`, merge to
  `main`, `gh release create vX.Y.Z ... --target main`.

Version history: 0.1.0 (first public exe), 0.5.0 (extensions, groups, private
mode, custom engine AppImage), 0.6.0 (first-run setup, feature toggles, Google
services switch - in progress).

---

## 10. Where it could go

The [CONCEPTS.md](CONCEPTS.md) backlog groups the ideas:

- **Engine** - startup optimization, binary slimming, native extension APIs,
  the native network-crash fix, a first Rust module, engine identity, PGO/ThinLTO
  tuning.
- **Browser features** - profiles, built-in ad/tracker blocking, reading list,
  command palette, auto-update, bookmark import/export, per-site permissions,
  accessibility.
- **Extension platform** - badges and click events, Firefox-format extensions,
  real context menus, registry updates, signed index (done), options pages.
- **Distribution** - CI, crash reporting, the Windows engine build.

---

## 11. License

The browser is [MIT](../LICENSE). The engine is a fork of Electron/Chromium and
carries their licenses (Chromium is BSD-style; Electron is MIT); extension
code from third parties keeps its own license.
