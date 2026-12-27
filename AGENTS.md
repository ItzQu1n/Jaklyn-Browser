# AGENTS.md

## Project

Jaklyn Browser: a minimal tabbed Electron browser in TypeScript.

The full engineering guide (architecture, conventions, recipes, testing) lives in [docs/PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md) - read it before making changes.

## Conventions

- Keep TypeScript strict; run `npm run build` after changes.
- The browser chrome is a CSS grid in `src/renderer/style.css`; its sizes (`TAB_STRIP_HEIGHT`, `TOOLBAR_HEIGHT`, `TAB_STRIP_WIDTH`) live in `src/shared/types.ts`, and `chromeInsets()` there computes the page-area insets for the current toolbar/tab-strip placement. Renderer CSS variables and main-process bounds must stay in sync.
- The downloads panel is a separate `WebContentsView` overlaid on the page (sizes in `src/shared/types.ts`), so it never pushes the page down. Tab views are added at index 0 to stay below overlays. The same view hosts the history, settings, bookmarks and find panels.
- Zoom levels are persisted per origin in `zoom.json` (`src/main/zoom.ts`).
- History is recorded by `src/main/history.ts` from tab navigations and persisted to `history.json` in the app's userData folder. Bookmarks live in `bookmarks.json` (`src/main/bookmarks.ts`).
- The app supports multiple windows, each tracked as an `AppWindow` in `src/main/main.ts`. Private mode is a per-window toggle: it swaps all tabs to the shared in-memory session (`session.fromPartition('jaklyn-private')`, no `persist:` prefix), skips history recording, routes downloads to the private manager, and wipes the session when switched off.
- Tab groups are per-window and session-only (never persisted); group tabs are kept adjacent in the tab order and rendered as colored pills in the chrome.
- Appearance settings (top bar/accent colors, font, uploaded font file) and the search engine choice are persisted by `src/main/settings.ts` to `settings.json` + the `fonts/` folder in userData. Accent changes are broadcast to all renderers and the start page is reloaded with the new accent/search query.
- Renderer scripts must stay plain scripts (no imports/exports), or they compile to CommonJS and crash in the browser context; shared types live in `src/renderer/env.d.ts`.
- Preloads (`preload.ts` for the chrome/panels, `media-overlay.ts` for tab pages) run sandboxed: they may only `require('electron')` (and a few builtins). Never import project modules there at runtime (type-only imports are fine); expose data via IPC instead.
- Extension support comes from the `jaklyn-ext-compat` package (`github:ItzQu1n/jaklyn-ext-compat`); do not re-add a local copy under `src/main/extensions/`.
- Renderer assets are copied into `dist/` by `scripts/copy-assets.js`; add new static files there too.

## Release

- Always package for Linux as an **AppImage** (`npm run dist`), output in `release/`.
- After every packaged build, copy the AppImage to `~/Dropbox/` as well - it is a standing requirement.
- The target platform is Linux (Fedora host); no other installers are needed.
