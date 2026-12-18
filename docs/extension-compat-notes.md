# Extension Compatibility Engine - Notes

Status: **paused** (agreed 2026-12-17). Resume with "resume the extension compatibility engine".

## Direction

Extend `jaklyn-ext-compat` so the browser can ingest Chrome *and* Firefox-style
extensions where they are genuinely compatible:

1. **Format detection** - `.crx`, `.zip`, `.xpi` (a zip with Firefox manifest keys) or folder.
2. **Manifest normalization** - Firefox keys mapped to Chromium equivalents
   (`browser_specific_settings` / `applications` stripped, `browser_action`/`action`
   unified, background scripts/page/worker handled, MV2/MV3 rules).
3. **`browser.*` polyfill injection** - the real "Wine-style" translator: map
   `browser.*` promises onto `chrome.*` callbacks (same idea as webextension-polyfill).
4. **Honest compatibility report** - per API: `supported | emulated | unsupported`,
   tagged Chrome-only / Firefox-only, so Firefox-exclusive features show a clear
   explanation instead of silently breaking.

Expected outcome: most cross-browser extensions run; Firefox-exclusive ones are
reported as unsupported, not crashed.

## Explicit non-goals

- Translating Gecko *engine internals* into Chromium. There is no stable ABI to
  reimplement (unlike Wine/Win32 or Darling/macOS); extension JS runs inside the
  engine. Only the API surface can be translated, and only where Chromium has an
  equivalent.
- Embedding Gecko alongside Chromium to run `.xpi` extensions natively.
- DRM, Firefox add-ons store, Chrome Web Store integration.

## Parked ideas

- **Custom Electron runtime** - building Electron from source with our own patches
  for true engine-level control (e.g. fixing the extension-related network crash
  natively, exposing more extension APIs). Only worth it once the feature set is
  stable; every patch needs maintenance per Electron upgrade.
- **Efficiency pass on the current Electron stack** - tab discarding/memory saver,
  startup trimming, Chromium flags, bundle size. Hours, not months.

## Why not a custom engine

A custom rendering engine is a decade-scale effort and would support neither
Chrome nor Firefox extensions initially. Chromium (via Electron) already provides
the platform; the compatibility layer is where the remaining work lives.
