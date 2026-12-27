# U8 Scroll Memory, U9 Quit Guard, Manual Start Shortcuts — Design

Date: 2026-12-23. Approved by the project owner in conversation ("ok yea looks right lets start").
Roadmap items: **U8** (scroll memory), **U9** (quit guard) in `docs/ROADMAP.md`, plus
start-page shortcuts modeled on the Helium new-tab page (manual tiles, not a roadmap
item; nearest roadmap neighbors are T4 widgets and T12 custom start page). This design
is **not** U13 (keyboard shortcut remapping) — explicitly out of scope.

## Intent

Three small daily-use wins, each behind its own feature toggle, changed behavior
covered by tests, following existing patterns (ZoomStore, SessionStore, SettingsStore,
existing native dialogs, existing start-page query passing).

## Goals / non-goals

Goals:
- U8: return to the same scroll position when a page URL is revisited — navigating
  away and back in a tab, reopening a closed tab, and after an app restart via
  session restore.
- U9: confirm before closing a window that holds many real tabs, so one misclick
  cannot wipe the window's work. Never prompt for few tabs.
- Shortcuts: manual tiles on the start page, edited on the page itself, persisted
  in `settings.json`, Helium-like (`[YouTube] [Settings] [+ Add shortcut]`).

Non-goals:
- No in-page scroll containers (only the window's own scroll), no scroll anchoring
  for lazy-loading pages, no drag-to-reorder (remove + re-add reorders), no
  most-visited auto-population, no Settings-panel shortcut editor, no keyboard
  shortcut remapping (U13).

## Approaches considered

**U8 capture:** (a) tab preload reports `window.scrollY` throttled — chosen: always
current, no async race at close/navigation, reuses the preload's existing scroll
listener pattern; (b) main-process `executeJavaScript` captures at switch/close/
navigate moments — rejected: async races at close and quit; (c) in-memory only —
rejected: lost on restart, which is the main case.

**U8 storage:** persisted per-URL map in `scroll.json` modeled on `zoom.ts` — chosen.
Per-tab data inside `session.json` — rejected: invasive schema change, lost when a
tab closes or a URL is revisited later outside a session.

**U9 prompt:** native `dialog.showMessageBox` on window `close` (same pattern as the
session-restore-ask dialog) with `preventDefault()` — chosen. Custom in-chrome modal
— rejected: chrome sits under tab views, only its band is visible.

**Shortcuts display data:** passed to the start page via the existing start-page
query mechanism (`getStartPageQuery`: accent/search/wallpaper today) as a JSON
parameter — chosen; no new data channel for display.

**Shortcuts editing:** inline form on the start page itself, saving through a narrow
preload API (`window.jaklynShortcuts`) exposed **only** when the page URL is the
local `start.html`, plus a main-process IPC handler that independently verifies the
sender is a start-page tab before accepting — chosen (matches Helium's "Add
shortcut" tile). Settings-panel-only editing — rejected: the start page cannot open
the panel and it does not match the reference UX. `localStorage` on the file origin
— rejected: invisible to settings, lost in private windows, duplicates the settings
concept.

## Decisions

### Feature toggles

New `FeatureSettings` entries, all default `true`, added to Settings → Features and
the setup wizard feature list (same pattern as `zoomMemory`):
- `scrollMemory`
- `quitGuard`
- `startShortcuts`

Enforced in the main process, hidden in the UI when off.

### U8 — Scroll memory

- New `src/main/scroll.ts`: `ScrollStore` modeled on `ZoomStore` but constructed
  with a file path (like `SessionStore`) for testability. Persists
  `scroll.json`: `Record<string, number>` of full URL → vertical offset (px).
  - `get(url): number | undefined` — validated finite, `>= 0`; `undefined` for
    non-http(s) URLs.
  - `set(url, y): void` — rounds, clamps `>= 0`; `y === 0` deletes the entry
    (top is the default anyway); capped at **500** entries, oldest evicted
    (insertion order; re-setting an existing key refreshes its position).
  - Corrupt/unreadable file → start empty. Save failures log, never throw.
- Capture: `media-overlay` preload adds a throttled (200 ms) window-scroll listener
  plus a `pagehide` report, sending `ipcRenderer.send('tab-scrolled', y)` with the
  preload-read `window.scrollY`. Main maps the sender to its tab, verifies the tab's
  current URL is http(s), and stores it. Disabled when the window is private or the
  toggle is off (store passed as `undefined`, same as `zoomStore` gating).
- Restore: on main-frame `did-finish-load`, if a stored offset `> 0` exists for the
  tab's URL, run the fixed script `window.scrollTo(0, <integer>)` (integer-clamped
  value interpolated; tab page content never supplies code). Not on
  `did-navigate-in-page` (SPA/hash navigation must not fight the user).
- Private windows neither save nor restore (`TabManagerOptions.isPrivate` callback;
  main passes `() => state.isPrivate`).

### U9 — Quit guard

- Pure helper in new `src/main/quit-guard.ts`:
  `QUIT_GUARD_MIN_TABS = 5` and
  `shouldConfirmClose(tabCount: number, enabled: boolean): boolean`
  (`enabled && tabCount >= 5`).
- Tab count = tabs whose URL is http(s) (start pages cost nothing to lose).
- Wiring in `createWindow`: replace `win.on('close', ...)` flush-only handler.
  On close, if `can('quitGuard')`, count >= 5, window not already confirmed, and the
  app is not restarting: `event.preventDefault()`, flush session, then
  `dialog.showMessageBox` with buttons `['Close tabs', 'Cancel']`,
  `defaultId: 1`, `cancelId: 1`, message `Close N tabs?`. On confirm, mark the
  window confirmed and call `win.close()` again. `AppWindow` gains
  `closeConfirmed: boolean`.
- Closing the last tab via Ctrl+W goes through `win.close()` with a count of 0 real
  tabs remaining, so it never prompts — intended.
- No "don't ask again" checkbox in v1; the Settings toggle is the off switch.

### Manual start shortcuts

- Types (`src/shared/types.ts`):
  - `StartShortcut { name: string; url: string }`
  - `Settings.startShortcuts: StartShortcut[]` (default `[]`)
  - Pure `normalizeStartShortcuts(raw: unknown): StartShortcut[]`:
    non-array → `[]`; keep at most **24** entries; `name` trimmed, empty dropped,
    truncated to 40 chars; `url` trimmed, <= 8192 chars, must become http(s):
    parse as-is, else prepend `https://` when it looks host-like
    (same host/localhost shapes as `urls.ts`), store the normalized `URL.href`;
    anything else dropped. Dedupe by normalized URL, first wins.
- `SettingsStore`: loads via `normalizeStartShortcuts`, `get()` returns a copy,
  `update()` accepts `startShortcuts` only when it is an array (else keeps the old
  list), persisted through the existing `save()`.
- Display: `getStartPageQuery` adds `shortcuts` = JSON of the list (empty string
  when the `startShortcuts` feature is off or the list is empty).
- `start.html` renders a tile row under the search box: one tile per shortcut
  (site favicon `<img>` over a stable letter tile derived from the host —
  letter shown if the icon fails to load), then an **Add shortcut** tile.
  Clicking **+** opens an inline form (name, address; Save/Cancel). Right-clicking
  a tile opens the same form prefilled with a **Remove** button. Saving sends the
  full new list through `window.jaklynShortcuts.save(list)`; the main process then
  reloads all start pages so every window re-renders from the query. Empty list →
  only the **+** tile. Feature off → no row at all.
- Preload (`media-overlay.ts`): only when `location` is a `file:` URL whose pathname
  ends with `/start.html`, expose via `contextBridge`:
  `jaklynShortcuts.save(shortcuts)` → `ipcRenderer.invoke('start-shortcuts:set', shortcuts)`.
  Web pages never get this object.
- Main IPC `start-shortcuts:set`: find the sender's window/tab and require the tab
  URL to be the local start page (`TabManager.isStartPageTab(wc)`); otherwise ignore
  and return the current list. On accept: `settings.update({ startShortcuts })`,
  broadcast settings, reload start pages in all windows
  (`tabs.reloadStartPages()` exists), return the stored list.

## Constraints (project rules that bind this work)

- Renderer scripts stay plain scripts; `start.html` inline script follows its
  existing style. Preloads stay sandboxed, runtime-require only `electron`.
- Tab page content is untrusted: main validates every number/list crossing IPC;
  the only executed page script is the fixed `scrollTo` template with an integer.
- Chrome sizes/constants live in `shared/types.ts`; no new chrome layout constants.
- Stores: JSON in userData, `try/catch` load with field validation, save logs and
  never throws.
- Test-first: unit tests for `ScrollStore`, `shouldConfirmClose`,
  `normalizeStartShortcuts`, SettingsStore round-trip; app harness checks for
  scroll restore, quit-guard dialog (stubbed), and shortcut save/reload/reject.
  Run `npm test` and `npm run test:app` before merging each branch.

## Execution shape

Three sequential feature branches off `dev`, each merged with `--no-ff`:
`feature/scroll-memory` (U8), `feature/quit-guard` (U9),
`feature/start-shortcuts`, then a final AppImage build (`npm run dist:engine`)
copied to `release/` and `~/Dropbox/` with checksum comparison, per standing rules.

## Left to the builder

- Exact throttle/flush details of the preload scroll report.
- Tile CSS sizes (must sit inside the start page's own layout; no shared constants).
- Whether the harness quit-guard check drives a real `win.close()` (preferred) —
  the harness dialog stub gains a configurable `showMessageBox`.
