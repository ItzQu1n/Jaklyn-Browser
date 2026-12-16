# Jaklyn Browser

A minimal tabbed desktop web browser built with Electron + TypeScript.

## Features

- **Tabs** — open, close, switch, middle-click to close; `+` button or `Ctrl+T`
- **Address bar & navigation** — URL or search input (uses your selected search engine), back/forward/reload/stop
- **Downloads** — floating panel over the page (pause/resume/cancel, open file, show in folder); the progress line disappears once a download finishes
- **History** — visited pages recorded per tab navigation, persisted to disk, with a searchable panel and clear-all
- **Media pop-out** — hover a video for a pop-out button, or use the toolbar ⧉ button, to put it into Picture-in-Picture in its own window
- **Fullscreen** — F11 (also works when a page requests HTML5 fullscreen); the page fills the window and the chrome hides
- **Settings** — top bar and accent colors (the accent applies across the chrome, panels and new-tab page), UI font from popular system fonts or an uploaded .ttf/.otf/.woff/.woff2 file, and a search engine picker (DuckDuckGo, Google, Bing, Brave, Ecosia, Qwant, Startpage, Yahoo) used by the address bar and new-tab page; persisted to disk
- Dark UI with favicons, loading spinners and per-tab titles

## Development

Requires Node.js 20+.

```bash
npm install
npm start        # build and launch
npm run build    # compile TypeScript + copy renderer assets
```

## Packaging (Linux AppImage)

```bash
npm run dist
```

The AppImage is written to `release/Jaklyn-Browser-<version>-x86_64.AppImage`.
Run it with `./release/Jaklyn-Browser-*.AppImage` (needs FUSE; otherwise
`--appimage-extract-and-run` works).

### Windows

```bash
npm run dist:win          # portable single-file exe
npm run dist:win:setup    # installer (setup.exe)
```

- `release/Jaklyn Browser <version>.exe` — portable, no install needed
- `release/Jaklyn Browser Setup <version>.exe` — one-click installer (per-user, adds Start Menu shortcut and uninstaller)

Both are x64 and unsigned, so Windows SmartScreen will warn on first run ("More info" → "Run anyway").
If Wine is available on the build machine, electron-builder also embeds the app icon and metadata into the executables.

## Prebuilt binaries

The `release/` folder in this repository contains the latest builds:
`Jaklyn-Browser-<version>-x86_64.AppImage`, the portable Windows exe and the Windows setup exe.
Large binaries are stored with Git LFS, so install `git-lfs` before cloning if you need them.

## License

[MIT](LICENSE)

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close tab |
| `Ctrl+L` | Focus address bar |
| `Ctrl+R` | Reload |
| `F11` | Toggle fullscreen |
| `Alt+Left/Right` | Back / forward |

## Layout

- `src/main/` — Electron main process: window, tabs (`WebContentsView`), downloads, history and settings stores, URL handling
- `src/preload/` — IPC bridge exposed to the chrome UI and the overlay panels, plus the media overlay preload injected into tab pages
- `src/renderer/` — browser chrome (tab strip, toolbar), the downloads/history/settings overlay panels, and the new-tab page
- `src/shared/` — types shared across processes, chrome/panel size constants
- `build/` — icon resources for packaging
