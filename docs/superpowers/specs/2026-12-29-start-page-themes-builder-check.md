# Builder-Check Report — Start Page Themes & Custom CSS

**Design reviewed:** `docs/superpowers/specs/2026-12-29-start-page-themes-design.md` (2026-12-29, `feature/start-page-themes`)
**Review method:** Traced every claim in the design against the actual code in `src/shared/types.ts`, `src/main/settings.ts`, `src/main/main.ts`, `src/main/tabs.ts`, `src/renderer/start.html`, `src/renderer/settings.html` / `settings.ts`, `src/renderer/renderer.ts`, `src/renderer/style.css`, `src/main/fresh-reset.ts`, `docs/PROJECT_GUIDE.md`, and the three test layers.
**Verdict:** ⚠️ **Not implementable as-is — 8 blocking decisions needed first.** The overall approach (themes + CSS upload reusing the font/wallpaper pattern) is sound and fits the codebase, but several load-bearing details are asserted incorrectly or left unspecified. Estimated fix: a short design amendment, not a redesign.

---

## Blocking — decide before building

### 1. `file://` stylesheet loading is asserted, not proven — “same-origin” claim is wrong
- **Doc says (§Constraints, line 103):** “loading a local file stylesheet is same-origin file, fine.”
- **Code shows:** `start.html` has no CSP meta (contrast chrome CSP, `src/renderer/index.html:5-8`); tab views run default `webSecurity` (`src/main/tabs.ts:185-191`). File URLs are opaque origins in Chromium, not same-origin. Image/video `file://` subresources are proven (wallpaper), but a `<link rel="stylesheet">` to `userData/start-page.css` — especially from a private-mode in-memory session — is exercised nowhere today. With no CSP, uploaded CSS can also `@import`/beacon remote URLs on every new tab; the doc waves this off (“local files only recommended”).
- **Decision needed:** prove stylesheet load in the real app harness (including private session) before building on it; decide CSP / remote-`@import` policy.

### 2. Cascade guarantee broken by late injection + inline styles
- **Doc says (line 73):** inject `<link>` “after theme styles so author rules win.”
- **Code shows:** all params are parsed in the script at the *end* of `<body>` (`start.html:195`), long after the inline `<style>` (lines 6–172) paints — guaranteed flash of wrong theme. Inline styles also beat any external stylesheet without `!important`: `#tip-footer` inline `style` (`start.html:180`), JS-set `--accent` (`:198`), JS-set body `backgroundImage` for wallpapers (`:225-227`).
- **Decision needed:** early `<head>` script sets `data-theme` and inserts the `<link>` before first paint; strip the inline styles above or document the `!important` requirement.

### 3. “Errors surface via the existing status text” — none exists
- **Doc says (§Settings UI, line 85):** errors surface via the existing status text.
- **Code shows:** no status/error element in `settings.html`; font/wallpaper upload handlers have no `.catch` (`src/renderer/settings.ts:163-199`), while `saveFont`/`saveWallpaper` throw on bad extensions (`src/main/settings.ts:161-163, 235-237`) — a silent unhandled rejection and stale file input.
- **Decision needed:** add error surfacing (status line + `.catch` + clear input on failure) as explicit new work; a `.txt` upload must not fail silently.

### 4. CSS storage model contradicts itself
- **Doc says (lines 53–54):** file is always `userData/start-page.css`, but `StoredSettings` gains `customCss: { name, file }` “mirroring `StoredFont`,” existence-checked with `basename`.
- **Code shows:** fonts store a *variable* file (`custom-font<ext>`) inside `fonts/` (`settings.ts:244-248`) and load checks `fontsDir/basename(file)` (`:103-111`). A root-level singleton makes the `file` field meaningless: if `settings.json` is tampered to `file: "evil.css"`, does `cssPath()` return that or the constant? The doc never says. Font/wallpaper also *delete the whole directory* before writing (`:165-168, 240-242`) — that pattern must not be copied literally for a root file.
- **Decision needed:** drop the `file` field (store display name only, check the constant path) or pin `file` to exactly `'start-page.css'`; specify lower-cased extension check and `path.basename(name)` for the display name.

### 5. `data-theme` target and wrapper DOM unspecified
- **Doc says (lines 68–69):** flex column of blocks `#jaklyn-logo`, `#jaklyn-search`, `#jaklyn-shortcuts`, `#jaklyn-tip`; themes switched by a `data-theme` attribute.
- **Code shows:** `h1` has no ID (`start.html:175`); the Ctrl+T hint `<p>` (`:184`) has no hook in the doc at all; `#search` *is* the form (`:176`), so a `#jaklyn-search` wrapper conflicts with `form { width: min(560px, 80vw) }` (`:41-43`) flex sizing. Which element carries `data-theme` — `<html>` or `<body>`? Behaviour when the `startShortcuts` feature is off (`main.ts:292-295`, `start.html:395-398`)? All undefined.
- **Decision needed:** a small DOM sketch — exact wrapper nesting, `data-theme` host element, a hook for the hint line, and feature-off behaviour.

### 6. Chrome pills: mechanism misdescribed; scope and migration undecided
- **Doc says (line 79):** “main broadcasts `settings.theme` and chrome renderer adds a `theme-clean` body class.”
- **Code shows:** there is no `settings.theme`; `broadcastSettings()` sends the whole `Settings` object (`src/main/main.ts:762-771`) and body classes are toggled in `applySettings` (`src/renderer/renderer.ts:617-621`). Scope is fuzzy: the address bar is *already* a full pill (`style.css:515`), so what exactly changes — tabs? nav buttons (`border-radius: 8px`, `style.css:489`)? Interaction with `body.tabs-left` / `toolbar-bottom` / `private-window` (`style.css:43-65, 435-466`) is unspecified. Bigger: default `'clean'` on load (doc line 52) silently migrates every existing user to a new start page *and* pill chrome on upgrade.
- **Decision needed:** confirm existing users migrate to Clean (vs. Classic fallback when the field is absent); pin which chrome elements pill-ify and in which layout modes.

### 7. Test plan misplaces tests and overpromises jsdom
- **Doc says (line 94):** `SettingsStore` tests in `tests/main-test.js`. They actually live in `tests/renderer-test.js:961-1011`; `main-test.js` covers only context-menu/urls (`tests/main-test.js:1-7`).
- **Doc says (line 95):** jsdom asserts stylesheet link “after theme styles (cascade order asserted).” Feasible only as DOM-order assertion. The jsdom harness `makeDom` (`tests/renderer-test.js:11-22`) loads a sibling `.js` — there is no `start.js`; the existing start-page test uses raw `JSDOM` with `runScripts: 'dangerously'` (`:343-348`). jsdom will not load the external `file://` stylesheet, so *computed* cascade wins cannot be asserted there. “Existing 193 renderer checks” is a stale handoff snapshot, not an invariant.
- **Decision needed:** rewrite test bullets — store tests in `renderer-test.js`; jsdom = attribute/DOM-order only; app harness = link href + `getComputedStyle` proof (including item 1’s load proof); baseline check count from `npm test` output.

### 8. Reset/setup omissions
- `src/renderer/settings.ts:23-31` `DEFAULTS` (Reset appearance) must gain `startPageTheme: 'clean'` or Reset won’t reset the theme — the doc never mentions it.
- Adding `'start-page.css'` to `src/main/fresh-reset.ts:5-16` is correct for the wipe, but the Danger Zone copy at `settings.html:352-354` (“fonts and wallpapers”) should be updated too.

---

## Minor / compile-level

### 9. Type plumbing not spelled out
A new `StartPageTheme` union exported from `types.ts` needs an alias in `src/renderer/env.d.ts:3-23` (renderers reference shared types bare, e.g. `ToolbarPosition`). Both new fields must also be added to the explicit `get()` field list (`settings.ts:133-150`), `DEFAULTS` (`:16-31`), constructor load (`:74-131`), and `update()` (`:188-231`).

### 10. IPC wording
Existing settings handlers do *not* use `windowFor(event.sender)` (`main.ts:992-1019`) — they are global, not window-scoped. New `settings:upload-css` / `settings:remove-css` handlers should follow the font handlers exactly, including the `new Uint8Array(data)` conversion (`main.ts:1001, 1011`) that the doc’s shorthand omits.

---

## Verified fine as designed

- **`SettingsStore` pattern works** (modulo item 4): theme allowlist on load + in `update()` mirrors `toolbarPosition` (`settings.ts:87-89, 204-206`); `customCssName` public mirror mirrors `customFontName` (`types.ts:258`, `settings.ts:138`). `save()` never throws (`:277-284`) — doc claim correct.
- **Query-param flow works:** `theme`/`css` ride `getStartPageQuery` (`main.ts:286-299`) into `loadFile(..., { query })` (`tabs.ts:216-218, 543-545`) exactly like `wallpaper`; empty string = absent. `broadcastSettings()` already reloads start pages (`main.ts:768`), so changes propagate with no new plumbing.
- **Settings UI pattern works** (modulo item 3): `<select>` + file row + remove button mirror wallpaper (`settings.html:215-222`, `settings.ts:182-199`) and font (`settings.html:205-213`); theme select should use the debounced `queueUpdate` (`settings.ts:132-145`) and be set in `render()` (`:109-130`), following `toolbar-position` precedent.
- **Golden Rules (`PROJECT_GUIDE §2`) not violated:** `start.html`’s inline script is already a plain script (no TS-import risk); `settings.ts` stays IIFE/plain with type-only imports erased; preload changes are type-only via `JaklynApi` (sandboxed-safe, `preload.ts:91-96` pattern); CSS-only means no JS execution and the `jaklynShortcuts` bridge (`media-overlay.ts:16-18`) is unreachable from CSS. Chrome CSP (`index.html:7`) is unaffected by a body-class-only pill change.

---

## Bottom line for leadership

The design’s *direction* is right and reuses proven patterns — no architectural blockers. The 8 items above are decisions/clarifications a builder needs before writing code, the riskiest being **#1 (does a `file://` stylesheet actually load, including in private windows?)** and **#2 (FOUC + inline-style cascade)**. Recommended next step: amend the design doc with decisions on items 1–6, correct the test plan (item 7), then proceed test-first as the doc already prescribes.
