# Extension Compatibility Layer - Design

The browser can only load unpacked Chromium extensions through Electron's
`session.loadExtension()`. This layer makes that usable: the user hands us a
`.crx`, `.zip` or folder, we unpack and validate it, explain what will and will
not work, install it and manage it afterwards.

## Goals

- Install an extension from a `.crx`, `.zip` or directory without a terminal.
- Show an honest compatibility report before/after installing.
- Enable, disable and remove extensions from the browser UI.
- Keep everything inside the app's userData folder and survive restarts.

## Non-goals

- Chrome Web Store integration.
- Firefox `.xpi` extensions (Gecko API surface; impossible on Chromium).
- Native messaging and other APIs Electron does not expose.
- Full Manifest V3 parity.

## Phases

1. **P1 - core** (this plan): unpack, validate, analyze, install, manage.
2. **P2 - shims**: injected polyfills for `chrome.action`, `chrome.contextMenus`,
   `chrome.notifications`, and translating `declarativeNetRequest` rules onto
   `webRequest` so modern ad blockers work.
3. **P3 - action hosting**: extension icons in the toolbar with their popup
   rendered in an overlay view.

## Architecture

```
source (.crx | .zip | dir)
        │  unpack.ts        strip Cr24 header, unzip safely
        ▼
userData/extensions/<slug>/  unpacked extension
        │  manifest.ts      validate manifest.json
        │  compat.ts        map permissions/features to a report
        ▼
ExtensionManager (manager.ts)
        │  session.loadExtension() / removeExtension()
        ▼
extensions.json (records)  +  Extensions panel (extensions.html)
```

## Data model

- `CompatReport` - manifest version, name, version, permissions, and a list of
  `CompatCapability { name, status: 'supported' | 'partial' | 'unsupported', detail? }`.
- `ExtensionInfo` - id (assigned by Electron), name, version, enabled, report.
- Persisted record: id, name, version, path, enabled, report.

## Storage

- `userData/extensions/<slug>/` - unpacked files.
- `userData/extensions.json` - installed records.

## Security

- Zip entries are validated against path traversal (`../`, absolute paths) and
  a total-size cap before writing anything.
- The manifest is validated before the extension is loaded.
- The compatibility report surfaces requested permissions to the user.
- Extensions run under Chromium's own extension sandboxing; we only decide
  whether to load them.

## Compatibility model

A static table maps permissions and manifest features to a status. Unknown
permissions are reported as unsupported with a "may still work" note rather
than silently claimed to be fine. Supported today (Electron 33, partial):
`storage`, `runtime`, `tabs`, `webRequest`, `webNavigation`, content scripts,
MV2 background pages. Partial: MV3 service workers, `action` popups (not shown
in P1). Unsupported in P1: `contextMenus`, `notifications`,
`declarativeNetRequest`, `nativeMessaging`, `identity`, `debugger`, `webstore`.

## UI

An Extensions panel in the toolbar overlay stack (opened from the three-dot
menu): install button, drag-and-drop area, per-extension rows with enable
toggle, remove and an expandable compatibility report. Errors are shown inline.

## Testing

- Fixture extensions under `tests/fixtures/extensions/`.
- Unit tests in `tests/extensions-test.js` (jsdom/Node, Electron stubbed).
- End-to-end in `tests/app-test.js` against the real app, headless.
