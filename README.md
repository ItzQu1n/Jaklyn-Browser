# Jaklyn Browser

A fast, minimal desktop web browser with tabs, built on Electron and TypeScript.

![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Platforms: Linux & Windows](https://img.shields.io/badge/platforms-Linux%20%7C%20Windows-informational)
![Built with Electron + TypeScript](https://img.shields.io/badge/built%20with-Electron%20%2B%20TypeScript-2b2f3a)

Jaklyn is a small, hackable Chromium-based browser: real tabs, a searchable address bar,
downloads, history, Picture-in-Picture, fullscreen and a dark UI you can theme.

## Download

Grab the latest build from the [Releases page](https://github.com/ItzQu1n/Jaklyn-Browser/releases)
(or the [`release/`](release) folder in the repository; large files there are stored with Git LFS):

| Platform | File | Notes |
| --- | --- | --- |
| Linux | `Jaklyn-Browser-<version>-x86_64.AppImage` | Portable. Needs FUSE, or run with `--appimage-extract-and-run`. |
| Linux | `jaklyn-browser_<version>_amd64.deb` | Debian/Ubuntu package. Install with `dpkg -i` or add the apt repo (below). |
| Linux | `jaklyn-browser-<version>-1.x86_64.rpm` | Fedora/RHEL package. Install with `rpm -i` or add the dnf repo (below). |
| Linux | `jaklyn-browser-<version>-1-x86_64.pkg.tar.zst` | Arch package. Install with `pacman -U`. |
| Linux | `jaklyn-browser-<version>-linux-x64.tar.xz` | Portable tarball. Extract and run `./jaklyn-browser`. |
| Windows | `Jaklyn Browser Setup <version>.exe` | One-click installer with Start Menu shortcut and uninstaller. |
| Windows | `Jaklyn Browser <version>.exe` | Portable, no install needed. |

### Package repositories

**apt (Debian/Ubuntu):**
```bash
# Add the repo signing key
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://itzqu1n.github.io/Jaklyn-Browser/jaklyn-browser.asc | gpg --dearmor | sudo tee /etc/apt/keyrings/jaklyn-browser.gpg > /dev/null

# Add the repo
echo "deb [signed-by=/etc/apt/keyrings/jaklyn-browser.gpg] https://itzqu1n.github.io/Jaklyn-Browser/ stable main" | sudo tee /etc/apt/sources.list.d/jaklyn-browser.list

# Install
sudo apt update
sudo apt install jaklyn-browser
```

**dnf/yum (Fedora/RHEL):**
```bash
# Add the repo (rpms are not individually signed yet, hence gpgcheck=0)
sudo tee /etc/yum.repos.d/jaklyn-browser.repo <<'EOF'
[jaklyn-browser]
name=Jaklyn Browser
baseurl=https://itzqu1n.github.io/Jaklyn-Browser/rpm/
enabled=1
gpgcheck=0
repo_gpgcheck=0
EOF

# Install
sudo dnf install jaklyn-browser
```

**pacman (Arch/Mugen):**
```bash
# Install from the tarball directly
curl -LO https://github.com/ItzQu1n/Jaklyn-Browser/releases/download/v<version>/jaklyn-browser-<version>-1-x86_64.pkg.tar.zst
sudo pacman -U jaklyn-browser-<version>-1-x86_64.pkg.tar.zst
```

Or download and run the tarball without installing:
```bash
curl -LO https://github.com/ItzQu1n/Jaklyn-Browser/releases/download/v<version>/jaklyn-browser-<version>-linux-x64.tar.xz
tar -xJf jaklyn-browser-<version>-linux-x64.tar.xz
./jaklyn-browser
```

The Windows builds are unsigned, so SmartScreen will warn on first launch:
click **More info** → **Run anyway**.

## Features

- **Tabs** - open, close, switch, middle-click to close, `Ctrl+Shift+T` to reopen the last closed tab; `Ctrl+T` / `Ctrl+W`
- **Session restore** - open tabs come back on the next launch
- **Tab groups** - right-click a tab to pin it or put it in a colored group; click the group pill to collapse, double-click to rename
- **Find in page** - `Ctrl+F` bar with match counter and next/previous
- **Page zoom** - `Ctrl+=` / `Ctrl+-` / `Ctrl+0`, remembered per site
- **Print to PDF** - `Ctrl+P` saves the current page as a PDF
- **Address bar** - go to a URL or search the web with your chosen engine
- **Downloads** - floating panel with progress, pause/resume/cancel, open file, show in folder
- **Bookmarks** - star any page (toolbar or `Ctrl+D`); shown in the bookmarks panel, a bar under the address bar, or both (setting)
- **Private mode** - `Ctrl+Shift+N` (or the menu) switches the current window into an incognito-style session; nothing it does is written to history and the session is wiped when you switch back
- **History** - every visit recorded and persisted, with search and clear-all
- **Wallpaper** - set a static image, GIF or MP4/WebM video as the new-tab background (Settings → Appearance)
- **Start page themes & custom CSS** - pick a Clean/Classic/Minimal start page theme, or upload your own `.css` file to restyle the new-tab page (Settings → Appearance → Start page). Layout is CSS-driven: blocks `#jaklyn-logo`, `#jaklyn-search`, `#jaklyn-shortcuts`, `#jaklyn-tip`, `#jaklyn-hint` can be reordered/resized/restyled from your stylesheet (loaded last, so it wins over the theme). Remove the CSS to fall back to the theme. CSS only — no JavaScript runs from uploaded content. Note: remote `@import`/`fetch` from custom CSS is blocked by the start page CSP, but remote *images* are allowed (the CSP must permit arbitrary favicon hosts), so a stylesheet referencing remote background images could phone home — only upload CSS you trust.
- **Clear browsing data** - wipe history, cookies/site data, cache and the downloads list from a panel in the menu
- **Right-click menu** - spelling suggestions and add-to-dictionary, undo/cut/copy/paste on inputs, copy selection, link and media actions, back/forward/reload, inspect element
- **Media pop-out** - hover a video for a pop-out button (or use the toolbar button) to send it to Picture-in-Picture
- **Fullscreen** - `F11`, including HTML5 fullscreen from pages
- **Settings** - organised in tabs (Appearance / Layout / Search): top bar & accent colors (the accent applies across the chrome, panels and new-tab page), UI font (system fonts or your own uploaded font file), search engine picker (DuckDuckGo, Google, Bing, Brave, Ecosia, Qwant, Startpage, Yahoo), and layout: toolbar on top or bottom, tabs on top or as a left sidebar
- **Extension store** - browse the registry with search and categories; hosted extensions install with a verified hash and update in place, external ones link to their official release
- **Extensions** - install unpacked Chromium extensions from a folder, `.zip` or `.crx` (button or drag & drop), with a compatibility report, enable/disable and remove; extensions that declare a toolbar action get an icon in the toolbar whose popup opens in the browser; an "Available extensions" store lists hosted (`native`) and linked (`external`) extensions from the [jaklyn-ext-compat registry](https://github.com/ItzQu1n/jaklyn-ext-compat), installing hosted ones with a verified SHA-256; API shims cover notifications and declarativeNetRequest
- **Dark UI** - favicons, loading spinners and per-tab titles

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close tab |
| `Ctrl+Shift+T` | Reopen closed tab |
| `Ctrl+L` | Focus address bar |
| `Ctrl+R` | Reload |
| `Ctrl+F` | Find in page |
| `Ctrl+P` | Save page as PDF |
| `Ctrl+=` / `Ctrl+-` | Zoom in / out |
| `Ctrl+0` | Reset zoom |
| `Ctrl+D` | Bookmark / unbookmark the page |
| `Ctrl+Shift+N` | Toggle private mode |
| `F11` | Toggle fullscreen |
| `Alt+Left/Right` | Back / forward |

## Development

Requires Node.js 20+.

```bash
npm install
npm start        # build and launch
npm run build    # compile TypeScript + copy renderer assets
```

### Project layout

- `src/main/` - Electron main process: window, tabs (`WebContentsView`), downloads, history and settings stores, URL handling
- `src/preload/` - IPC bridge for the browser UI and panels, plus the media overlay preload injected into tab pages
- `src/renderer/` - browser chrome (tab strip, toolbar), the downloads/history/settings panels, and the new-tab page
- `src/shared/` - types shared across processes, chrome/panel size constants
- `build/` - app icon

## Building distributables

```bash
npm run dist           # Linux AppImage
npm run dist:win       # Windows portable exe
npm run dist:win:setup # Windows installer (setup.exe)
```

Output goes to `release/`. Building the Windows targets on Linux requires Wine
for icon/metadata embedding (the build still works without it, minus the icon).

## Contributing

Issues and pull requests are welcome. Please run the tests before sending a PR:

```bash
npm test         # renderer + store unit tests (jsdom)
npm run test:app # drives the real app headlessly (needs a Linux box without display needs)
```

See [docs/PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md) for the architecture, conventions and step-by-step recipes.

## License

[MIT](LICENSE)
