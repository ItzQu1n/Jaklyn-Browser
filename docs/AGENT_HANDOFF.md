# Jaklyn Browser — Complete Agent Handoff

> **Read this first on a new machine.** This document is the single
> everything-you-need-to-know briefing for an AI agent (or human) taking over
> Jaklyn Browser. It supplements — never replaces —
> [`PROJECT_GUIDE.md`](PROJECT_GUIDE.md) (engineering rules/recipes) and
> [`ROADMAP.md`](ROADMAP.md) (locked feature roster). Where this file and the
> code disagree, trust the code and fix this file.
>
> Last verified against the tree on 2026-12-26: version **0.6.0**,
> `main` = `c4c2b9a` locally (+ handoff commit), `npm test` 193/193 renderer +
> 25/25 main, app harness passing.

---

## 0. ⚠️ Moving computers — do these BEFORE wiping the old machine

The GitHub repos do **not** contain everything. Checklist:

- [ ] **Push the local branches.** At handoff time `main` is 86 commits ahead
      of `origin/main` and `dev` is 60 ahead of `origin/dev` — both local-only.
      Run `git push origin main dev` (needs GitHub auth for `ItzQu1n`).
      Verify with `git status -sb` showing no `[ahead N]`.
- [ ] **Clone all three repos** (see §1) with **Git LFS** installed
      (`git lfs install`) — `release/` binaries are LFS objects.
- [ ] **Copy the registry signing private key**:
      `~/.config/jaklyn/registry-signing-key.pem` — **not in any repo.**
      Without it nobody can sign registry updates. The matching public key is
      vendored in the browser (`~/electron-build/registry-public-key.pem` on
      the old machine; the pubkey is also embedded/configured in the app).
- [ ] **Copy the VM SSH key** `~/.ssh/jaklyn_vm{,.pub}` (only needed for the
      paused Windows engine build, §9).
- [ ] **Copy OpenCode config** `~/.config/opencode/opencode.json` and fix the
      plugin path inside it to the new machine's absolute repo path (§8).
- [ ] **Copy the private notes that are intentionally NOT in the repo:**
      - `~/jaklyn-for-william.md` — the long explainer for William.
        **The user explicitly does not want this committed/pushed.**
      - `~/jaklyn-ideas.md` — raw idea bag the roadmap was sorted from.
- [ ] **Copy the user profile if continuity matters**:
      `~/.config/Jaklyn Browser/` (settings, history, bookmarks, session,
      scroll/zoom stores, `fonts/`, `wallpapers/`, extensions). Delete
      `bridge.sock` and `Singleton*` files after copying.
- [ ] **Optional, only if rebuilding the custom engine on the new machine:**
      `~/electron-build/` (sysroot + pruned `dist-runtime`, ~239 MB) and the
      `~/electron-src` checkout (~123 GB — re-downloadable via gclient, see §9).
- [ ] **VM image** (only for Windows engine work):
      `/var/lib/libvirt/images/win11.qcow2` (+ install ISOs).
- [ ] The current AppImage also lives in `~/Dropbox/` — a standing mirror,
      not a substitute for pushing git.

---

## 1. The three repositories

| Repo | Remote | Local path (old machine) | Role |
| --- | --- | --- | --- |
| Browser | `github.com/ItzQu1n/Jaklyn-Browser` | `~/Jaklyn Browser` | The Electron app (this repo) |
| Extension framework | `github.com/ItzQu1n/jaklyn-ext-compat` | `~/jaklyn-ext-compat` | Manifest handling, shims, registry, signing; consumed as a pinned git dependency (`#5c0eee6…` in `package.json`) |
| Engine | `github.com/ItzQu1n/jaklyn-electron` | `~/electron-src` (`src/` = Chromium checkout) | Fork of Electron v33.4.11, branch `jaklyn` |

Never re-add a local copy of `jaklyn-ext-compat` under `src/main/extensions/`.

## 2. New-machine setup (Linux/Fedora target)

```bash
# 1. Toolchain: git + Git LFS + Node 22+ (dev machine ran Node v26 from a
#    local toolchain tarball; any Node >= 22 works)
sudo dnf install -y git git-lfs nodejs
git lfs install

# 2. Repos
git clone https://github.com/ItzQu1n/Jaklyn-Browser.git "Jaklyn Browser"
cd "Jaklyn Browser" && git switch main      # main = current release state
npm install                                  # pulls jaklyn-ext-compat from GitHub

# 3. Verify everything works before changing anything
npm test                                     # 193 renderer + 25 main checks
npm run test:app                             # headless real-app harness (88 checks)

# 4. Run it
npm start                                    # build + launch
```

Gotchas:

- **Repo dir contains a space** (`Jaklyn Browser`) — quote paths in scripts.
- `npm run dist:engine` defaults to a hard-coded old-machine path:
  `-c.electronDist=${JAKLYN_ELECTRON_DIST:-/home/sebastianq/electron-build/dist-runtime}`.
  On the new machine either export `JAKLYN_ELECTRON_DIST` pointing at a
  pruned runtime dist (§9) or use plain `npm run dist` (stock Electron).
- The app harness (`tests/app-test.js`) runs the **real** profile dir
  (`~/.config/Jaklyn Browser`) — it deletes `session.json` at startup so
  consecutive runs don't restore harness tabs. Never run two instances.

## 3. Branch model & release flow

- `main` = stable/released. `dev` = integration. `feature/<name>` per addition,
  merged into `dev` with `--no-ff`, branch deleted after merge.
- Releases: merge `dev` → `main`, bump `version` in `package.json`
  (`npm install --package-lock-only` to refresh the lockfile), commit the
  binaries in `release/` (LFS), push, then
  `gh release create vX.Y.Z … --target main`.
- **Standing rule: after every packaged build, copy the AppImage to
  `~/Dropbox/`** and verify both copies with `sha256sum`. Keep only the
  current release's binaries in `release/` (old 0.5.0 `.exe`s were still there
  at handoff — tidy when convenient).
- `dev` and `main` were in sync at handoff (`main` tip = merge of `dev` +
  `c4c2b9a Add the 0.6.0 AppImage`).

## 4. Architecture in one page

```
BrowserWindow (chrome renderer: tab strip + toolbar, src/renderer/index.html)
 ├─ WebContentsView × N  (tab pages, child index 0 = lowest)
 └─ WebContentsView      (ONE overlay panel, always on top)
```

- **Main process** (`src/main/`): windows, tabs, panels, IPC, menus, stores,
  downloads, bridge server. `main.ts` is the wiring hub; per-window state is
  `AppWindow { win, tabs, panelView, panelMode, isPrivate, … }`.
- **Preloads** (`src/preload/`): `preload.ts` exposes `window.jaklyn`
  (`JaklynApi` in `src/shared/types.ts`) to chrome/panels; `media-overlay.ts`
  runs in every tab page (PiP button, click/scroll reporting, and a
  start-page-only `window.jaklynShortcuts` bridge).
- **Renderers** (`src/renderer/`): plain scripts only (see Golden Rules).
  One `.html`+`.ts` pair per panel: downloads, history, settings, bookmarks,
  find, menu, extensions, store, cleardata, setup. `start.html` is the
  self-contained new-tab page.
- **TabManager** (`tabs.ts`): tabs/groups/order/active, zoom, find, audio
  mute, duplicate, reopen-closed, mobile emulation, view-source, JSON viewer,
  AI read/click/type helpers. Every mutation ends with `emit()` →
  `state:update` IPC with `{tabs, groups, activeId}`.
- **Chrome sits UNDER tab views.** Only the chrome's own band (tab strip +
  toolbar) is visible above pages. Anything painted in chrome outside that
  band (hover cards etc.) must be positioned inside it. Layout comes from
  `chromeInsets()` in `shared/types.ts`; mirror sizes in `style.css`
  (`--tabs-h`, `--tools-h`, `--tabs-w`). Never hardcode pixels.
- **Panels:** exactly one at a time in the panel view. Sizes are constants in
  `shared/types.ts`; `setOpenPanel(state, mode)` in `main.ts`.
- **Single-instance lock** (`app.requestSingleInstanceLock()`): a second copy
  would race on `settings.json`/`session.json`. The harness stubs it to `true`.

### Golden rules (full version in PROJECT_GUIDE.md §2/§6)

1. Renderer `.ts` files: **no runtime import/export** (plain scripts) or tsc
   emits CommonJS and the UI dies. Types live in `src/renderer/env.d.ts`.
2. Preloads are sandboxed: runtime-`require('electron')` only. Type-only
   imports erased by tsc are fine.
3. Pages never talk to main directly — everything via `JaklynApi` IPC.
   Recipe for a new method: types.ts → preload.ts → `registerIpc()` in
   main.ts (use `windowFor(event.sender)`) → renderer call. PROJECT_GUIDE §5.1.
4. Tab page content is untrusted: validate every URL/number/list crossing IPC;
   the only page scripts main may run are fixed templates with validated
   values (e.g. the scroll-restore `window.scrollTo(0, <int>)`).
5. UserData stores: JSON file, `try/catch` load with per-field validation,
   save logs errors and **never throws**. Copy `history.ts`/`zoom.ts` shape.
6. Every behavior change gets a test (see §7). Run the full suite before
   claiming done. **Evidence before synthesis** — never report success
   without command output.

## 5. Profile data (`~/.config/Jaklyn Browser/` on Linux)

| Path | Owner | Contents |
| --- | --- | --- |
| `settings.json` | `settings.ts` | appearance, search engine, layout, Google services, feature toggles, setup state, start shortcuts, custom font ref |
| `session.json` | `session-store.ts` | last session URLs + active URL (debounced writes, flush on window close/quit) |
| `scroll.json` | `scroll.ts` | per-URL vertical scroll offset, 500-entry LRU cap |
| `zoom.json` | `zoom.ts` | per-origin zoom level |
| `history.json` | `history.ts` | visits (not recorded in private windows) |
| `bookmarks.json` | `bookmarks.ts` | bookmarks |
| `extensions.json` + `extensions/` | `jaklyn-ext-compat` | installed extensions |
| `fonts/` | `settings.ts` | uploaded custom font file |
| `wallpapers/` | `settings.ts` | `wallpaper.<ext>` (png/jpg/gif/webp/mp4/webm) |
| `bridge.sock` | `bridge.ts` | AI bridge socket (ephemeral; removed on quit) |

**Session-restore ordering bug (fixed, do not regress):** `main.ts` reads
`sessionStore.load()` *before* `createWindow()`, because opening a window
schedules a save of the fresh empty session which would overwrite the file.

## 6. Feature inventory (what exists at handoff)

### Core chrome
Tabbed browser; horizontal or vertical (left) tab strip; toolbar top/bottom;
tab groups (colored pills, collapse/rename, session-only per window); pinned
tabs; hover cards (clamped inside chrome band, URL wraps); audio indicator
with click-to-mute; duplicate tab; recently-closed (Ctrl+Shift+T + right-click
empty strip); per-site zoom memory; find bar; print to PDF; downloads panel;
bookmarks (panel/bar/both); history panel; window title = active tab title;
multi-window; private mode per window (in-memory `jaklyn-private` partition,
no history, downloads routed to private manager, session wiped on exit);
fullscreen (F11 / page-requested); double-click empty tab strip = new tab (D8);
loading bar in accent color (D3); favicon spinner while loading (D9);
copy link as Markdown toolbar button copies `[title](url)` (D6);
`Ctrl+/` cheat-sheet overlay listing shortcuts (D10 — handled in the chrome
keydown handler; note the rename-field handler also catches it, harmless).

### First-run setup & settings
- Setup wizard (panel, full-area): Google services → search engine →
  appearance → features → summary → **Restart to confirm changes**.
  Skippable, re-runnable from Settings ("Run setup again") and in setup.
- Settings tabs: **Appearance** (colors, font upload, wallpaper upload/remove,
  reset appearance), **Layout**, **Search**, **Features** (toggles below),
  **Danger Zone!!** (below).
- **Feature toggles** (`FeatureSettings`, all default on except `aiBridge`):
  tabGroups, verticalTabs, sessionRestore, bookmarks, downloads, history,
  extensions, privateMode, findBar, zoomMemory, **scrollMemory**,
  **quitGuard**, **startShortcuts**, aiBridge (default **off**),
  devViewSource, devLocalFiles, devMobileEmulation, devJsonViewer.
  Enforced in main (`can('…')` = `featureEnabled(...)`) and hidden in UI.
  Adding one: types.ts (interface + defaults) → settings.html row id
  `feature-<name>` → settings.ts `FEATURE_INPUTS` → setup.ts `FEATURE_LABELS`.
- **Google services = off**: applies Chromium switches at startup (no
  background networking/component update/metrics/pings/Safe Browsing…) and
  blocks Google telemetry/ad hosts via `webRequest`. Needs restart.
- **Session restore** three-way setting: Restore automatically / Ask on
  startup (native dialog) / Off.
- **Scroll memory (U8):** tab preload reports `window.scrollY` throttled
  (200 ms) + on `pagehide`, tagged with the reporting page's own URL (a
  pagehide report can land after navigation — keying by tab URL was a real
  bug). Main validates finite/≥0/http(s), stores per URL, restores on
  `did-finish-load` (main-frame navigate only, not in-page/SPA). Private
  windows neither save nor restore. Toggle: `scrollMemory`.
- **Quit guard (U9):** closing a window with ≥5 http(s) tabs prompts
  (native dialog, `shouldConfirmClose` in `quit-guard.ts`); <5 closes
  silently. Confirm sets `AppWindow.closeConfirmed` so it asks once.
  Restart path bypasses. Toggle: `quitGuard`.
- **Danger Zone!! → Fresh reset:** native confirmation dialog, then
  `wipeFreshResetData()` (`src/main/fresh-reset.ts`) deletes settings.json,
  session.json, scroll.json, zoom.json, history.json, bookmarks.json,
  extensions.json, `extensions/`, `fonts/`, `wallpapers/` — **only those**
  (cookies/cache survive), then `app.relaunch()` + `app.exit(0)`.
  Only the settings panel sender is accepted. Shortcut tiles/start page
  unaffected otherwise.

### Start page (`src/renderer/start.html`)
Search box + manual shortcut tiles + rotating tip footer (D13, cycles every
3 s; timer cleared on `pagehide`; renderer test closes its jsdom windows so
the interval doesn't hang `npm test`).
- Tiles: favicon from Google `sz=128` service **only when the
  `googleIcons` query param is `1`** (i.e. Google services on; main sets it
  in `getStartPageQuery`), else the site's own `/favicon.ico`, else a
  letter tile (hostname-hash color circle + initial, inline SVG, 28 px).
  `+ Add shortcut` tile is painted `var(--accent)`.
- Tiles edited on-page (+ form, right-click → edit/remove). Saved via the
  start-page-only preload bridge `window.jaklynShortcuts.save(list)` → IPC
  `start-shortcuts:set`; main re-verifies the sender is a start-page tab
  (`TabManager.isStartPageTab`) and validates with
  `normalizeStartShortcuts` (max 24, http(s) normalized hrefs, name ≤40).
- Wallpaper: `wallpaper` query param is a `file://` URL into
  `wallpapers/`. mp4/webm → `<video>` (muted, loop, playsInline, shown only
  after `loadeddata`, removed on `error`); image/gif → CSS background. Dark
  `#16171b` behind everything so there's never a white box.

### Developer tools
View page source (`view-source:` tab — listens but can't be scripted via
`executeJavaScript`), open local file as tab, per-tab mobile emulation
(viewport/UA/touch), JSON pretty-printer. Menu entries + IPC `dev:*`.
Toggles: `devViewSource`, `devLocalFiles`, `devMobileEmulation`, `devJsonViewer`.

### Extensions (`jaklyn-ext-compat`, external package)
Chromium extensions: unpack zip/crx/folder, find manifest root, validate,
compat report, shims for `action`/`contextMenus`/`notifications`/
`declarativeNetRequest`/`webNavigation`/gaps. Registry
(`registry/index.json` + `.sig`) is Ed25519-signed; packages SHA-256 pinned.
**Registry downloads go through Node `https`, never Chromium's network
stack** (browser-side requests segfault Chromium with extensions loaded).
Signing key: `~/.config/jaklyn/registry-signing-key.pem` (copy it! §0).
Build/sign: `scripts/build-registry.js` in the ext-compat repo.

### AI bridge + CLI + OpenCode plugin
- **Bridge** (`src/main/bridge.ts`): local Unix socket `0600`
  (`~/.config/Jaklyn Browser/bridge.sock`, override `JAKLYN_BRIDGE_SOCKET`),
  newline-delimited JSON. Allowlist only: `status`, `tabs.list`, `tab.read`,
  `tab.open`, `tab.navigate`, `tab.close`, `tab.click`, `tab.type` — params
  validated (URL ≤8192, selector ≤1024, text ≤100k); click/type use fixed
  scripts with JSON-escaped args; **there is no eval method**. Toggle
  `aiBridge`, default off. Socket removed on quit. Full protocol: `docs/CLI.md`.
- **CLI** (`integrations/jaklyn-cli/jaklyn.js`, executable in git):
  `jaklyn status|tabs|read [id]|open <url>|help`. Old-machine install:
  symlink at `~/.local/bin/jaklyn` → redo on new machine.
- **OpenCode plugin** (`integrations/opencode-jaklyn/`): server tools
  `jaklyn.status/tabs/read_page/open/click/type` (actions gated by
  `ctx.permission.assert`), RPC contract `src/rpc.ts`, GUI side panel
  (`gui/plugin.toml` + `gui/init.ts`, `mod+shift+J`, contract 1.22).
  Install: `npm install` inside the folder, add its **absolute path** to the
  `"plugin"` array in `~/.config/opencode/opencode.json` (back the file up
  first). GUI panel verified by protocol, **not yet visually verified** in
  OpenCode Desktop.

## 7. Testing (non-negotiable before “done”)

| Layer | Command | Proves |
| --- | --- | --- |
| jsdom renderers + stores | `npm test` | DOM logic, stores (electron stubbed), pure helpers — **193 checks** |
| main units | `npm run test:main` (also inside `npm test`) | Electron-free modules — **25 tests** |
| real app harness | `npm run test:app` | IPC, panels, sessions, shortcuts, quit guard, layout in real Electron — **88 checks**, `ALL APP CHECKS PASSED` |

Workflow is test-first: failing test → watch it fail → implement → suite green
→ commit on `feature/<name>` → merge `--no-ff` to `dev`.
Harness notes: runs real `dist/main/main.js` headless/offscreen; stubs Menu
(captured templates), dialog (configurable `showMessageBox`), https, and the
single-instance lock; clears `session.json` in the real profile at startup so
runs can't pollute each other (quit-guard checks close the window, which
flushes a session). Prefer `waitFor` over sleeps.

## 8. Build & release commands

```bash
npm start                 # build (tsc + copy assets) and launch
npm run build             # tsc strict + scripts/copy-assets.js
npm test                  # renderer + main suites
npm run test:app          # headless Electron harness (needs no display)
npm run dist              # stock-Electron Linux AppImage → release/
npm run dist:engine       # AppImage on the custom Jaklyn engine runtime
npm run dist:win          # Windows portable exe (signing/edit disabled)
npm run dist:win:setup    # Windows NSIS installer
```

Every packaged build: copy AppImage to `~/Dropbox/`, compare `sha256sum`s,
keep only the current version's binaries in `release/`.

## 9. The Jaklyn Engine (custom Electron)

Repo `ItzQu1n/jaklyn-electron`, branch `jaklyn`, Electron 33.4.11.
Full state: [`ENGINE_PROGRESS.md`](ENGINE_PROGRESS.md). Highlights:

- Linux engine **works**: build script `jaklyn/build.sh` in that repo;
  release config = no symbols, no ThinLTO, warnings not fatal.
- Pruning (`scripts/make-runtime-dist.sh`): stripped binary 282→176 MB,
  14 locales kept; runtime dist ~239 MB at `~/electron-build/dist-runtime`;
  AppImage ~96–114 MB. `npm run dist:engine` feeds it via
  `${JAKLYN_ELECTRON_DIST:-/home/sebastianq/electron-build/dist-runtime}`.
- **No Jaklyn-authored patches yet** — value so far is ownership + a working
  patch loop. First real patch is milestone 11 (see ENGINE_PROGRESS).
- Environment fixes (sysroot no-clobber merge, gperf patch, `.pc` prefixes,
  Fedora libs shadowing) are documented in ENGINE_PROGRESS §"Environment
  fixes" — a fresh sync will need them again.
- **Windows engine build is PAUSED** (no user-visible benefit until a real
  patch exists). VM `win11` (libvirt `qemu:///system`, 10 vCPU, 12 GiB,
  disk `/var/lib/libvirt/images/win11.qcow2`, host 15 GiB total — cap the VM,
  don't exceed ~12 GiB). SSH: `ssh -i ~/.ssh/jaklyn_vm basti@192.168.122.79`.
  Resume: boot VM → `ninja -j 5 -C C:\electron-src\src\out\Release electron`.
  Known in-checkout patches (SDK 10.0.26100 pin, rc.exe from
  chromium-browser-clang, ATL installed, D3D enum fix, DAWN_VERSION, clang
  header patches, cleaning half-written outputs) are in ENGINE_PROGRESS and
  the conversation summary; expect more environment fights.
- No Mac build (needs macOS + Apple developer account). No Android port of
  this app — [`ANDROID.md`](ANDROID.md) is a separate on-hold proposal.

## 10. Roadmap status & what's next

Locked roster with cut list: [`ROADMAP.md`](ROADMAP.md). Done so far:
setup wizard + toggles + Google-services switch; session-restore modes;
U1/U2/U3/U5/U10/U15; U8 scroll memory; U9 quit guard; V batch (view-source,
local files, emulation, JSON viewer); S1 CLI; AI bridge + OpenCode plugin;
start-page shortcuts (user-requested, not a roadmap ID); D2/D3/D6/D8/D9/D10/D13.

**Suggested next (in roadmap order):**
1. **N1 + N2** — omnibox `>` commands + keyword engines (`gh`/`yt`/`md`). Cheap, daily-use.
2. Cheap leftovers if desired: U4 sleeping tabs (M), U13 shortcut editor (M — the *keyboard* remapper; D10 cheat sheet already exists), N6 clean-URL copy, R4 auto-scroll.
3. **R1** reader mode (+R9, R2), then P1 HTTPS-first, T5/T8, then Trust batch (X1, X3, P7, P9+P11), suggestions system (N3→N8/N10), per-site policy store (P2+P4), engine items (E1/E5), S leftovers (S2/S7/S8/S9), M big projects (M1 split view…).

## 11. Known issues / watch-outs at handoff

- **User reported (unresolved): start page white on fresh window/restart and
  mp4 wallpaper “broken”.** At handoff the profile had
  `settings.json: wallpaper="wallpaper.mp4"`, the file existed, and the
  code paths (`getStartPageQuery` → `start.html` video branch) looked right;
  the harness wallpaper checks pass. If reported again: reproduce with the
  user's real profile first (check `googleServices` — with Google off, tile
  icons use the site's own favicon; wallpaper should be unaffected), check
  for a JS error in `start.html`, and verify in the running app via the
  bridge (`jaklyn tabs`) rather than guessing. A load-watchdog/startup-guard
  fix for hung first loads was built then **reverted at the user's request**
  (commits reverting `feature/load-watchdog` + `feature/session-guards`);
  only the read-session-before-window ordering remains. A hung navigation can
  still spin on a blank page — that was a deliberate scope decision, not an
  oversight. Revisit only if the user re-asks.
- **Windows engine build paused** (§9). Fork deletion of
  `ItzQu1n/electron` is blocked (needs `delete_repo` scope / web UI).
- **OpenCode GUI panel** (`integrations/opencode-jaklyn/gui/`) is implemented
  against contract 1.22 but not yet visually verified on screen.
- `PROJECT_GUIDE.md` is slightly stale (PanelMode list, harness profile
  notes, toolchain section describes the old sandbox). Prefer this file +
  code; update the guide when you touch those areas.
- `release/` still contained old 0.5.0 `.exe` files alongside 0.6.0 at
  handoff, despite the “only current binaries” rule.

## 12. Working agreements with the user

- User values **modularity and quality**, minimal Helium-like feel. Optional
  features get toggles (enforced in main, hidden in UI when off).
- **Evidence before claims**: run the suite, show real output; never say
  “done” without verification. Keep the user informed during long builds.
- Smallest change that satisfies the request; state assumptions in one line.
- Don't commit the private William doc (`~/jaklyn-for-william.md`) — seen by
  nobody. Generic project docs (`docs/ABOUT.md` etc.) are committed.
- Ask before destructive/external actions (push, publish, delete) unless the
  user asked for them. “Commit all to main” ≠ push.
- Package Linux AppImages only for now; mirror to `~/Dropbox/` every build.

## 13. Definition of done (per change)

- [ ] Test added in the right layer, watched failing first
- [ ] `npm run build` clean (strict TS)
- [ ] `npm test` **and** `npm run test:app` pass
- [ ] New renderer HTML added to `scripts/copy-assets.js`
- [ ] Docs updated if behavior/conventions changed (this file included)
- [ ] Feature branch merged `--no-ff` into `dev`; releases merged to `main`
- [ ] If shippable: AppImage rebuilt → `release/` + `~/Dropbox/`, checksums match

## 14. Quick reference — env vars, paths, ports

| Thing | Value |
| --- | --- |
| Bridge socket | `~/.config/Jaklyn Browser/bridge.sock` (override `JAKLYN_BRIDGE_SOCKET`) |
| Bridge Windows pipe | `\\.\pipe\jaklyn-bridge` |
| Custom engine dist | `$JAKLYN_ELECTRON_DIST` or `/home/sebastianq/electron-build/dist-runtime` |
| Registry pubkey (tests) | env `JAKLYN_REGISTRY_PUBKEY` |
| Profile dir (Linux) | `~/.config/Jaklyn Browser/` (app name with space) |
| VM SSH | `ssh -i ~/.ssh/jaklyn_vm basti@192.168.122.79` |
| Signing key | `~/.config/jaklyn/registry-signing-key.pem` (**copy it**, §0) |
| Test scratch | `/tmp/opencode/` (preferred temp area on this machine) |
