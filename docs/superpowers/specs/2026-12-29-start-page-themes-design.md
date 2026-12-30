# Start Page Themes & Custom CSS — Design

**Date:** 2026-12-29 · **Status:** Approved · **Branch:** `feature/start-page-themes`

## Intent

Rework the new-tab start page (`src/renderer/start.html`) from one fixed layout to a themeable, CSS-driven canvas:

- Built-in themes: **Clean** (new default, user's sketch — flat black, `Jaklyn.` + wide white pill search low-center), **Classic** (today's tile-grid layout), **Minimal** (top-aligned, sparse).
- Optional **custom `.css` upload** layered on top of the chosen theme, so users control "where things go" (block order/spacing/alignment) via CSS alone — the user-approved CSS-driven model (not drag-anywhere, not zone reordering).
- Pill tabs / pill URL bar in chrome come with the Clean theme; other themes keep current chrome.

## Why

The start page is the most-seen surface; users value modularity and control (per AGENT_HANDOFF §12). A single fixed layout forces one opinion; hashable CSS hooks let users restyle without us shipping every variant.

## Current state (grounding)

- `start.html`: centered flex column — `h1` wordmark, search form, tip footer, shortcuts row (feature-gated). CSS is inline + query params from main (`accent`, `search`, `wallpaper`, `shortcuts`, `googleIcons`) via `getStartPageQuery` in `src/main/main.ts`. Wallpaper (image/gif/video) + shade divs already exist.
- Settings already upload fonts and wallpapers as files (`SettingsStore.saveFont/saveWallpaper`, IPC `settings:upload-font`/`settings:upload-wallpaper`), stored under `userData/fonts`, `userData/wallpapers`. Custom CSS reuses this exact pattern.
- `Settings` interface lives in `src/shared/types.ts`; persisted by `SettingsStore` to `settings.json` with per-field validation in constructor load and in `update()`. Fresh-reset wipes by explicit path list (`src/main/fresh-reset.ts`).
- Shortcut tiles resolve icons Google `sz=128` (only when `googleIcons=1`) → site `favicon.ico` → hostname-letter SVG; `+` tile uses `var(--accent)`. Saving goes through the start-page-only `window.jaklynShortcuts` bridge; main re-verifies sender is a start-page tab. **No user JS ever runs on the start page** — custom CSS must stay CSS-only.

## Goals

1. Three built-in themes selectable in Settings → Appearance; choice persists and broadcasts to open windows (reload start pages, like accent changes).
2. Custom CSS upload/removal mirroring font/wallpaper UX; stored at `userData/start-page.css`; applied **last** so it overrides the theme.
3. "Change where things go" via documented CSS hooks: stable block IDs — `#jaklyn-logo`, `#jaklyn-search`, `#jaklyn-shortcuts`, `#jaklyn-tip` (plus existing classes) — CSS controls `order`, margins, alignment, colors, fonts.
4. Escape hatch: remove custom CSS → back to theme default. Theme switch always available.
5. Pill chrome styling under Clean theme (tabs/toolbar pills matching sketch).

## Non-goals

- No drag-anywhere canvas, no zone editor UI.
- No user JavaScript on the start page (CSS only).
- No change to shortcut tile data model or icon resolution.

## Approaches considered

| Approach | Trade-off | Disposition |
|---|---|---|
| Zones + reorder UI | Guided, but constrains layout; new UI surface | Rejected by user (chose CSS-driven) |
| Drag anywhere | Most flexible; most code; easiest to break | Rejected by user |
| **CSS-driven blocks + upload** | Power-user friendly; reuses proven upload pattern; zero new drag code | **Chosen** |
| Built-in themes only | Safest; least flexible | Rejected by user (chose Both) |
| **Both: themes + custom CSS upload** | Defaults for everyone, escaping for tinkerers; template must document carefully | **Chosen** |

## Design

### Settings model (`src/shared/types.ts`, `src/main/settings.ts`)

- `Settings.startPageTheme: StartPageTheme` (`'clean' | 'classic' | 'minimal'`) — **default `'clean'` for everyone, including upgrades** (field absent on load → `'clean'`, so existing users migrate to Clean + pill chrome in one step; user decision 2026-12-29). Validated on load (unknown → `'clean'`) and in `update()` (allowlist only).
- `Settings.customCssName: string | null` — public mirror like `customFontName`: display name only (original file's `path.basename`); stored content is always the constant `start-page.css` in `userData`. `StoredSettings` gains `customCssName: string | null` (no `{name, file}` object — a root singleton makes `file` meaningless; builder-check #4). On load, existence of the constant path is checked; missing → `null`.
- Methods: `saveCss(name, data)`, `removeCss()`, `cssPath()` (absolute path or `null`, mirroring `wallpaperPath()`). Extension check is case-insensitive (`.CSS` allowed); non-`.css` or non-string name rejected with the same error style as font/wallpaper. Re-save overwrites the single file (no directory wipe — fonts/wallpapers wipe their whole dir, CSS must NOT copy that pattern for a root file). `save()` never throws; load validation mirrors font handling. `fresh-reset.ts` adds `start-page.css` to the wipe allowlist **and** Danger Zone copy in `settings.html` is updated to mention it.
- `SettingsStore.update()` accepts `startPageTheme` patch; theme broadcasts call `broadcastSettings()` (already reloads start pages in all windows). **Both new fields must be added in all five places:** `DEFAULTS`, constructor load, `get()` explicit field list, `update()`, **and** the renderer's `DEFAULTS` in `src/renderer/settings.ts` (Reset appearance must reset the theme to `'clean'` — builder-check #8).
- New `StartPageTheme` union is exported from `types.ts` and aliased bare in `src/renderer/env.d.ts` (like `ToolbarPosition`), so `settings.ts` can reference it without imports.
- `SettingsStore` tests live in `tests/renderer-test.js:961-1011` (not `main-test.js`, which only covers context-menu/urls) — builder-check #7.

### IPC (following PROJECT_GUIDE §5.1 exactly)

Existing settings handlers are **global, not window-scoped** — they do not use `windowFor(event.sender)` (`main.ts:992-1019`). The new handlers follow the font handlers exactly, including the `new Uint8Array(data)` conversion (builder-check #10):

- `uploadStartPageCss(name: string, data: ArrayBuffer): Promise<Settings>` → `settings:upload-css` → `settings.saveCss(name, new Uint8Array(data))` then `broadcastSettings()`.
- `removeStartPageCss(): Promise<Settings>` → `settings:remove-css` → `settings.removeCss()` then `broadcastSettings()`.
- Theme itself rides the existing `settings:update` path (`{ startPageTheme }`).
- `getStartPageQuery` extended with `theme=<id>` and, when `customCss` exists, `css=<file:// URL to userData/start-page.css>` — mirroring the existing `wallpaper` query param pattern exactly. Empty signals absence (like `wallpaper: ''`).

### Start page (`src/renderer/start.html`)

**DOM sketch (exact nesting, builder-check #5):**

```
<body>
  <div id="jaklyn-logo"><h1>Jaklyn<span>.</span></h1></div>
  <div id="jaklyn-search">
    <form id="search"><input id="q" ...></form>
    <p id="jaklyn-hint">Ctrl+T new tab · Ctrl+W close tab · Ctrl+L address bar</p>
  </div>
  <div id="jaklyn-shortcuts">
    <div id="shortcuts" class="hidden">
      <div id="shortcut-row"></div>
      <form id="shortcut-form" class="hidden">...</form>
    </div>
  </div>
  <footer id="jaklyn-tip"><div id="tip-footer"><div id="tip-text"></div></div></footer>
  <script>... (existing body-end script, unchanged behavior)</script>
</body>
```

- `data-theme` lives on `<html>` (`document.documentElement.dataset.theme`), set **before first paint** by a tiny early `<head>` script reading the `theme` query param (default `clean`). Existing IDs (`search`, `q`, `shortcuts`, `shortcut-row`, `tip-footer`, `tip-text`) keep working; these wrappers do not alter their semantics. The hint `<p>` gains `#jaklyn-hint` (previously unhooked).
- Feature-off behavior: when `startShortcuts` is off, main sends `shortcuts=''` and the page hides `#shortcuts` (existing `start.html:395-398`) — `#jaklyn-shortcuts` wrapper simply wraps the hidden element; no layout difference.
- **Cascade / FOUC (builder-check #2):** the early head script also inserts `<link rel="stylesheet" href="<css param>">` into `<head>` before the theme `<style>` paints, so custom CSS is in the cascade from first paint and wins at equal specificity without `!important`. One-time flash is eliminated for theme+CSS; wallpaper video still fades in via `loadeddata` as today.
- **Inline styles that beat external CSS:** move the `#tip-footer` inline `style` attribute (`start.html:180`) into the theme stylesheet (so custom CSS can override it), and set `--accent` via stylesheet cascade where possible; JS-set `backgroundImage` for wallpapers stays (wallpaper is a background layer, custom CSS may override it intentionally — documented).
- Themes implemented as `[data-theme="clean"]` / `classic` / `minimal` selector blocks in the inline stylesheet:
  - **Clean:** near-black background (`#0b0c0e`-family), wordmark + search group positioned low-center, wide white pill search matching the sketch, tiles small/quieter, hint/tip de-emphasized (hideable via CSS).
  - **Classic:** today's tile-grid look (current inline styles), unchanged behavior.
  - **Minimal:** top-aligned sparse layout, logo + search only prominent, tiles below.
- **Stylesheet loading (builder-check #1):** proven in the app harness before relying on it — a `file://` `<link>` from the start page must load in both normal and private (`jaklyn-private` in-memory) sessions. If private-session loading fails (opaque-origin block), fallback: main reads the CSS file and passes its text through a `cssText` query param, injected as a `<style>` element by the head script (CSP-safe, no network). The harness decides which mechanism ships; the design does not assume same-origin.
- **CSP / remote imports:** add a restrictive CSP meta to `start.html` (`default-src 'none'` with explicit allowances for `style-src 'self' <file:>` if the link mechanism survives, `img-src` for favicons/wallpaper, `script-src 'unsafe-inline'` for the existing inline script). Remote `@import`/beaconing from uploaded CSS is denied by `connect-src`/`img-src` rules rather than merely "recommended against" — builder-check #1's security call. If `cssText` fallback ships, `style-src 'unsafe-inline'` is required for the injected style element (accepted, documented).
- Wallpaper behavior unchanged: image/gif → body background; video → `<video>` on `loadeddata`, removed on `error`; shade div still inserted. Custom CSS applies over/around wallpaper layers (documented layering: wallpaper z-index -2, shade -1, content above, then custom CSS can restyle any).
- Query-param parsing stays defensive (any bad/missing param → defaults), matching existing style.

### Chrome pills (Clean theme)

- When `settings.startPageTheme === 'clean'` (the full `Settings` object already arrives via `broadcastSettings()`, `main.ts:762-771` — there is no separate `settings.theme`), the chrome renderer adds a `theme-clean` body class in `applySettings` (`renderer.ts:617-621` pattern, alongside `tabs-left`/`toolbar-bottom`):
  - Tabs and nav buttons get full pill radii (`border-radius: 999px`) matching the sketch; the **address bar is already a full pill** (`style.css:515`) so it is unchanged.
  - Works in horizontal-strip mode (top/bottom toolbar); in `tabs-left` mode pills stack vertically — radii still apply, width unchanged. Interactions with `body.private-window` (purple accent) compose independently (private tint wins for colors; pill radii are shape-only).
- Other themes → existing chrome (no class). Existing users migrating to Clean (default decision above) also get pill chrome in the same step — called out in release notes.
- Caution flagged for implementation: `chromeInsets()` sizes are shared constants (`types.ts:4-7`); pill radii are purely visual and must not change layout insets.

### Settings UI (`src/renderer/settings.ts` + `settings.html`)

Appearance tab gains, following the wallpaper row pattern exactly:
- "Start page theme" — a `<select id="start-theme">` (clean/classic/minimal) using the debounced `queueUpdate` (`settings.ts:132-145`) and set in `render()` (`:109-130`), following the `toolbar-position` precedent. Adding a `startPageTheme` field also requires updating the renderer's `DEFAULTS` (Reset appearance) — builder-check #8.
- "Start page CSS" — file input (`accept=".css"`) + upload button, status line showing current custom CSS name (or "none"), and "Remove custom CSS" button (hidden when none). **New explicit work (builder-check #3):** there is no existing status/error element — add one (e.g. `<p id="start-css-status">`), wire `.catch` on upload/remove promises, and clear the file input on failure so a bad `.txt` upload shows an error instead of silently rejecting (font/wallpaper handlers currently lack this and fail silently — do not copy that gap). No JS execution of uploaded content — stored as a file, loaded as a stylesheet only.

### Docs

- README: download/install sections untouched; add a short "Start page customization" note under Features or Development describing themes, CSS hooks (block IDs, including `#jaklyn-hint`), the `file://` vs `cssText` mechanism actually shipped, and the reset path. **Danger Zone copy** in `settings.html` ("fonts and wallpapers") is updated to include "start page CSS" so the wipe description stays truthful.
- AGENTS.md Conventions: one bullet documenting theme + CSS file location and the `css`/`theme` query params.

## Testing

- **Store unit** (`tests/renderer-test.js:961-1011`, where `SettingsStore` tests actually live; `main-test.js` covers only context-menu/urls): theme default `clean`, invalid theme on load → `clean`, invalid patch ignored, absent field on load (upgrade) → `clean`; css save/remove round-trip (constant `start-page.css` written under temp userData, `cssPath()` resolves or `null`, remove clears, re-save replaces); `.txt`/non-string name rejected; display name is `basename`.
- **Renderer jsdom** (`tests/renderer-test.js`): start page with `theme` param sets `documentElement.dataset.theme`; with `css` param a stylesheet link (or style element, per shipped mechanism) exists **after** the theme `<style>` in DOM order — asserted as DOM order only, not computed cascade (jsdom does not load external `file://` stylesheets; harness `makeDom` loads a sibling `.js`, start page tests use raw `JSDOM` with `runScripts: 'dangerously'` `:343-348`); without `css` param no link/style injected; settings panel shows theme select + CSS upload/remove rows (incl. the new status line) and wiring calls the new API. Renderer check count is taken from live `npm test` output, not the handoff's stale 193 snapshot.
- **App harness** (`tests/app-test.js`): settings round-trip persists theme + css name; start page reflects theme attribute AND proves the custom stylesheet actually applied (`getComputedStyle` on a hooked element reflects a custom rule) in both normal and private sessions — this is also the builder-check #1 load proof deciding `<link>` vs `cssText` mechanism. The `window.jaklynShortcuts` save path demo in harness stays valid.

Test-first per AGENT_HANDOFF §7/§13: add failing tests, watch fail, implement, `npm run build` + `npm test` + `npm run test:app` green before finishing.

## Constraints & risks

- Custom CSS can hide controls or break the page visually — mitigated by reset button + theme fallback; acceptable per hand-off philosophy (user-owned profile data). Inline styles that would defeat custom CSS are removed/moved to the theme sheet (see Start page section).
- `file://` subresource loading from the start page is **not proven** for stylesheets (opaque origins; private in-memory session) and will be proven or replaced by the `cssText` fallback in the app harness before shipping (builder-check #1). Remote `@import`/beaconing is denied by the start page CSP, not merely discouraged.
- Query params are the only channel to the start page (no new IPC from pages) — mirrors wallpaper/shortcuts flow; keep sender verification for shortcut saves untouched.
- Upgrading installs migrate to Clean theme + pill chrome automatically (user decision); release notes call this out.
