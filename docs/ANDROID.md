# Jaklyn for Android - Project Explainer

> Status: proposal. Nothing here is built yet. The Android browser would be a
> **separate repository** (`jaklyn-android`) with its own build, release and
> signing - it shares ideas and assets with the desktop browser, not code.

## 1. What it is

A standalone Android web browser: our own UI, our own tab model, our own start
page, bookmarks, history, private mode, settings and updater - built on top of
an existing web engine, because the engine is the one part that cannot be ours.

It is *not* the desktop Jaklyn ported. Electron does not run on Android; the
desktop shell (`WebContentsView` tabs, preload bridge, overlay panels, IPC) has
no Android equivalent. The Android app is a new codebase in Kotlin.

## 2. Why it exists

The same reason as the desktop browser: a browser you fully control, on the
device you use most. Minimal, calm, privacy-respecting, and hackable. The
desktop app is the reference for the *feel*; Android is where a browser is
actually used all day.

## 3. The engine choice (the one decision that isn't ours)

| Option | What you get | What it costs |
| --- | --- | --- |
| **Android WebView** (Chromium) | The system Chromium, updated via the Play Store; zero engine maintenance | No extension support at all; OEM WebView fragmentation; one process per WebView is memory-hungry |
| **GeckoView** (Firefox's engine) | Real engine control; supports extensions (uBlock etc.); privacy features | Heavier APK, smaller ecosystem, Mozilla's release cadence |
| **Chromium for Android** (build it) | Full control, extensions possible | Months of engine work on top of the desktop engine effort - not realistic now |

**Recommendation: start with Android WebView.** It is the smallest honest path
to a working standalone browser, it renders the modern web well, and the UI we
build on top is the part that makes it Jaklyn. GeckoView stays as the option if
extensions become non-negotiable.

## 4. Stack

- **Language**: Kotlin.
- **UI**: Android views / Jetpack Compose for chrome, WebView for pages.
- **Storage**: Room (bookmarks, history) + DataStore/SharedPreferences
  (settings, session).
- **Build**: Gradle, Android SDK, JDK 17.
- **Min SDK**: to decide (28+ keeps WebView sane; 26 covers more devices).
- **Tests**: JUnit + Robolectric for units, instrumented tests on an emulator.
- **Release**: signed APK/AAB. Sideloading first; F-Droid or Play Store later
  (Play needs a one-time $25 developer account, F-Droid needs reproducible
  builds and no proprietary blobs).

## 5. Architecture sketch

```
MainActivity (chrome UI)
 ├─ TabSwitcher / tab strip
 ├─ Toolbar (address bar, back/forward, menu)
 └─ Tab container
     ├─ WebView (tab 1)
     ├─ WebView (tab 2)
     └─ ...

TabsRepository  - tab list, active tab, session persistence
SettingsStore   - shared shape with desktop settings.json where sensible
BookmarksStore / HistoryStore (Room)
Downloads       - Android DownloadManager
```

- Each tab owns a WebView (or a small pool) with its own `WebViewClient` /
  `WebChromeClient`; the UI talks to a `TabsRepository` singletons, never to a
  WebView directly.
- Private mode uses a separate in-memory store and clears on exit (same
  behavior as desktop).
- The start page is our existing HTML - it is plain HTML/CSS/JS and runs in
  WebView unchanged.
- The settings UI can reuse the desktop HTML panels inside a WebView for the
  first version, then become native Compose screens where it matters.

## 6. Feature scope

**v0.1 (a browser you can use):** tabs (open/close/switch), address bar with
search, back/forward/reload, bookmarks, history, private mode, downloads,
settings (search engine, start page), session restore.

**Later, from the desktop roadmap where the idea carries over:** tab groups,
find in page, zoom memory, reader mode, HTTPS-first, theme files, task manager,
hover-equivalent tab cards (long-press), sleeping tabs (Android kills
background tabs anyway), split view.

**Does not carry over:** Chromium extensions (WebView has none), the extension
registry, overlay panels, the custom engine, the `jaklyn` CLI.

## 7. What is shared with the desktop project

- **Assets**: `start.html` (plus its wallpaper/accent parameters), the visual
  language (dark palette, accent color), the feature-toggle idea.
- **Docs**: this file, the roadmap, the design principles.
- **Data formats**: settings shape, bookmarks/history JSON shapes, so a profile
  could be exported/imported between them later (not in scope for v0.1).
- **Not shared**: any TypeScript/Electron code, the engine, the tests.

## 8. Milestones

| # | Milestone | Effort |
| --- | --- | --- |
| 0 | Repo, Gradle project, empty activity that shows the start page in a WebView | S |
| 1 | Tab model: open/switch/close, session restore | M |
| 2 | Toolbar: address bar, navigation, menu | M |
| 3 | Bookmarks + history (Room) | M |
| 4 | Private mode + downloads | S |
| 5 | Settings screen + feature toggles | M |
| 6 | Tab groups, find in page, reader mode | M |
| 7 | Release pipeline: signed APK, versioning, changelog | M |
| 8 | Optional: GeckoView evaluation, sync with desktop | L |

## 9. Risks

- **WebView fragmentation**: OEMs ship different WebView versions; test on the
  oldest supported one.
- **Memory**: many WebViews is how Android browsers die - cap open tabs and
  destroy background ones.
- **No extension support**: WebView cannot run them; if that is a deal-breaker,
  GeckoView is the answer.
- **No engine ownership**: unlike desktop, we cannot patch the engine here.
- **Toolchain**: an Android SDK + Gradle build needs several GB and a JDK; the
  build machine has to be set up for it.

## 10. Open questions

1. WebView or GeckoView for the long run? (extensions vs. simplicity)
2. Min SDK - how old a phone do we care about?
3. Distribution: sideload only, F-Droid, or Play Store?
4. Do bookmarks/history ever sync with the desktop app, or stay separate?
