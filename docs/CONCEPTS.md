# Concepts We Could Do Next

A menu of ideas for Jaklyn Browser and the Jaklyn Engine, grouped by area.
Effort estimates: **S** (hours), **M** (days), **L** (weeks), **XL** (months).
Nothing here is committed to - pick what sounds interesting.

---

## First engine patches (shortlist)

A good first patch to our Electron fork is: small, low-risk, measurable, and
provable with a test that fails on stock Electron. Ranked candidates:

| Rank | Patch | Why it's a good first patch | Effort |
| --- | --- | --- | --- |
| 1 | **Engine identity and versioning** (A6) | Touches branding/version only; proves the patch → rebuild → test loop end to end with near-zero risk. | S |
| 2 | **Startup measurement + first startup patch** (A1) | Real user-visible win, and the benchmark becomes the harness for every later optimization. | M |
| 3 | **Feature pruning pass** (A2) | Build-config change, no C++ behavior risk; size/memory win is easy to prove. | M |
| 4 | **ThinLTO/PGO comparison** (A7) | Pure build-config experiment; keeps the fastest config that fits RAM. | M |
| 5 | **Native fix for the extension network crash** (A4) | Higher value but needs a symbols build, gdb and real debugging - do it once the patch loop is warm. | M |
| 6 | **Native extension API: contextMenus** (A3 slice) | First real C++ feature patch; pick one API, not the whole layer. | L (slice: M) |

The rest (Rust module A5, full native extension layer A3, Firefox compatibility
C2, profiles B2) are follow-ups once the patch loop is proven.

---

## A. Engine work (jaklyn-electron)

### A1. Startup optimization pass
**What:** Measure how long the browser takes to show its first window, profile it, and remove or defer the slowest initialization work.
**Why:** Startup is the most noticeable performance cost for a desktop browser, and it's the one place our own build can beat stock Electron's defaults.
**How:** Instrument `app.whenReady` to first paint, capture Chromium traces (`chrome://tracing`-style), then prune unused features via GN args, lazy-load non-critical subsystems, and compare stock vs custom builds with the same harness. Every change is kept only if the benchmark proves a win.
**Effort:** M. **Depends on:** the verified build (done).

### A2. Binary slimming (feature pruning)
**What:** Turn off Chromium components and platforms we never use (other OSes, Android, unused codecs, DevTools pieces we don't ship) and measure the resulting size and memory.
**Why:** Smaller binaries start faster, use less RAM and make the AppImage friendlier to share.
**How:** Audit `gn args` and Chromium's feature flags, rebuild, and run the full harness after each pruning round to catch regressions. Report size before/after.
**Effort:** M. **Depends on:** A1's measurement setup.

### A3. Native extension API layer
**What:** Move the APIs we currently shim in JavaScript (context menus, notifications, windows, alarms, privacy, action/badges) into Electron's own extension implementation in C++.
**Why:** Shims are best-effort: they can't show real menu items or badge numbers, and they break when extensions use APIs in ways we didn't anticipate. Native support is what real browsers have.
**How:** Study `shell/browser/extensions` in the Electron source, port the corresponding API bindings from Chromium's extension layer (where feasible), and keep the JS shims as a fallback. Each API lands with a test extension that exercises it.
**Effort:** L. **Depends on:** the build pipeline being reproducible.

### A4. Fix the extension network crash natively
**What:** Find why browser-side network requests segfault while extensions are loaded, and patch it in the engine.
**Why:** We currently avoid it by routing registry traffic through Node's https. A native fix would let any browser-side request coexist with extensions safely.
**How:** Reproduce with a minimal extension, get a native backtrace (gdb), identify the component, patch, and keep a regression test extension in the harness.
**Effort:** M. **Depends on:** debug symbols in the build (we disabled them - rebuild with symbols for the investigation).

### A5. First Rust module in the engine
**What:** Add a small Rust component (for example a fast URL/domain matcher for the extension rule engine) and wire it in with a GN target.
**Why:** Proves the Rust toolchain path and gives a place to put performance-sensitive code safely.
**How:** Add a `rust_static_library` target, expose a C ABI to C++, add a unit test that runs both implementations against the same inputs, and benchmark.
**Effort:** M. **Depends on:** A3 or the DNR work needing it.

### A6. Engine identity and versioning
**What:** Give the engine its own name, version scheme and `--version` output instead of `v0.0.0-no-git-tag-found`.
**Why:** It's now a product of ours; the browser should be able to report which engine build it runs.
**How:** Fetch git tags in the checkout, set branding in GN args, and surface the version in the browser's about/settings panel.
**Effort:** S.

### A7. Compiler-level tuning (PGO / BOLT / ThinLTO)
**What:** Compare build configurations for speed: our current no-LTO build vs ThinLTO vs the shipped PGO profile, and optionally BOLT.
**Why:** These are "free" performance wins that don't require touching a line of code.
**How:** Build each configuration, run a fixed benchmark (startup, page load of a local test page, harness timing), and keep the fastest one that stays under the RAM limit.
**Effort:** M (each build is hours).

---

## B. Browser features

### B1. Session restore and reopen closed tab
**What:** Remember open tabs when the browser quits and restore them on launch; `Ctrl+Shift+T` reopens the last closed tab.
**Why:** The most-missed "normal browser" behavior; also makes crashes non-destructive.
**How:** Persist the per-window tab list (URL, title, active, pinned, group) on changes, restore on startup behind a setting, and keep a per-window stack of closed tabs.
**Effort:** S. **Depends on:** nothing.

### B2. Profiles
**What:** Multiple named profiles, each with its own windows, cookies, history, bookmarks, settings and extensions - like Chrome's profile switcher.
**Why:** Separates work/personal, and lets several people use the same machine without mixing data.
**How:** One session partition per profile plus a profile registry; the main window opens with the last-used profile; a small profile switcher in the menu. Our multi-window `AppWindow` architecture already does most of the plumbing.
**Effort:** M-L.

### B3. Ad and tracker blocking
**What:** Built-in blocking of known ad/tracker domains, on by default with a toggle and a count badge.
**Why:** A browser feature people actually choose a browser for.
**How:** A small blocklist evaluated in `webRequest.onBeforeRequest` in the engine session, or through the DNR shim we already wrote for extensions. Start with a curated list and a per-site allowlist.
**Effort:** M.

### B4. Reading list
**What:** Save pages to read later, separate from bookmarks, with a panel and read/unread state.
**Why:** Cheap to build on our existing panel/store pattern and genuinely useful.
**Effort:** S.

### B5. Command palette (tab search)
**What:** `Ctrl+Shift+A` opens a fuzzy search over open tabs, bookmarks, history and menu actions.
**Why:** The fastest way to navigate once you have many tabs; feels modern.
**How:** Reuse the overlay panel with a combined index fed over IPC.
**Effort:** M.

### B6. Auto-update
**What:** The browser checks the GitHub releases for a newer version and offers to update (AppImage: replace the file / relaunch; Windows: run the installer).
**Why:** Without it, every user runs an old build.
**How:** `electron-updater` with a GitHub provider for the Windows installer; for the AppImage, a small helper that downloads the new file next to the old one and asks to relaunch.
**Effort:** M.

### B7. Bookmarks import/export
**What:** Import bookmarks (and maybe history) from Chrome/Firefox HTML exports and export ours.
**Why:** Nobody switches browsers if they lose their bookmarks.
**Effort:** S.

### B8. Clear browsing data
**What:** A panel to wipe history, cookies/cache, downloads list and site data, optionally for a time range.
**Why:** Privacy hygiene; pairs with private mode.
**Effort:** S.

### B9. Per-site permissions
**What:** A UI for camera, microphone, location and notification permissions per site, with remembered decisions.
**Why:** Extensions and pages ask for these; today there is no way to see or revoke them.
**Effort:** M.

### B10. Accessibility pass
**What:** Keyboard navigation of all chrome elements, focus rings, screen-reader labels, and honoring reduced-motion.
**Why:** A browser should be usable by everyone, and it's the kind of quality that's hard to add later.
**Effort:** M.

---

## C. Extension platform

### C1. Badges and extension click events
**What:** Show the badge number/color that extensions set on their toolbar icon, and deliver `onClicked` when an extension has no popup.
**Why:** Ad blockers, mail checkers and others display their state there; today we stub it.
**How:** The action shim already records badge state in the extension context. A channel from the extension to the browser is needed: either implement it natively in the engine (A3) or inject a bridge in the shim that talks to the browser over an allowed API (e.g. storage + polling).
**Effort:** M.

### C2. Firefox-format extension support
**What:** Accept `.xpi`/Firefox-style packages by normalizing the manifest and injecting a `browser.*` polyfill, so cross-browser extensions install.
**Why:** Widens the pool of usable extensions without a Gecko engine.
**How:** As described in `docs/extension-compat-notes.md`: format detection, manifest normalization, polyfill injection, honest report.
**Effort:** L.

### C3. Full `contextMenus` UI for extensions
**What:** Actually render extension menu items in the right-click menu (today the API is stubbed so extensions don't crash).
**Why:** Many extensions are only useful through their context menu actions.
**How:** A content-script half that draws the menu, a background registry, and message routing. Or implement it natively in the engine (A3).
**Effort:** M.

### C4. Extension updates from the registry
**What:** Detect when a hosted registry extension has a newer version than the installed one and offer an update.
**Why:** Makes the store useful long-term instead of one-shot installs.
**Effort:** M.

### C5. Signed registry index
**What:** Sign `registry/index.json` so a compromised repo can't push malicious updates.
**Why:** The SHA-256 pins protect individual packages, but the index itself is trusted as served.
**Effort:** M.

### C6. Host extension options pages
**What:** Open an extension's `options_page`/`options_ui` from its card in the Extensions panel.
**Why:** Many extensions are configured there.
**Effort:** S.

---

## D. Distribution and process

### D1. Cut v0.5.0
**What:** Release the current `dev` state (context menu, faster search, docs, etc.) with fresh binaries.
**Effort:** S.

### D2. CI on GitHub Actions
**What:** Run the jsdom and harness suites on every push (Linux runner with xvfb).
**Why:** Catches regressions before they reach a release.
**Effort:** M.

### D3. Crash reporting
**What:** Collect renderer/main crashes into a local log and optionally send them to a simple endpoint.
**Why:** Without it we can't fix what we don't see.
**Effort:** M.

### D4. Windows engine build
**What:** Cross-compile or CI-build the custom engine for Windows so both platforms run our runtime.
**Why:** Today only the AppImage carries it; the Windows exe still uses stock Electron.
**How:** Electron supports cross-compiling from Linux with additional toolchain setup, or build on a Windows runner in CI.
**Effort:** XL.

---

## Suggested order

1. **First patches:** A6 (identity) -> A1 (startup) -> A2 (pruning) -> A7 (tuning) - see the shortlist above.
2. **A4** (network crash fix) once the patch loop is warm.
3. **B1 + B4 + B8** (session restore, reading list, clear data) - cheap, high user value.
4. **C3 or A3** (extension menus, shim or native) - unblocks a big class of extensions.
5. **B2 profiles** - the big architectural feature.
