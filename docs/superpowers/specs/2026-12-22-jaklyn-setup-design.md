# First-run setup flow

## Intent and why

Jaklyn opens today with no first-run experience and a fixed feature set. The setup
flow lets a new user configure the browser before using it - privacy posture,
search engine, appearance, and which features they want - so the browser fits
them from the start. It is re-runnable later, so it doubles as a guided
configuration tour.

## Goals

- A first-run wizard: Google services, search engine, appearance, features, summary.
- Skippable: every step has a default and "Next" always works.
- Re-runnable from settings ("Run setup again"), preloading current choices.
- Feature toggles that fully disable a feature (no half-working toggles).
- Google services default **on**; turning it off is an explicit choice.

## Non-goals

- No compile-time "ungoogled" build variant or binary selection (separate project).
- No per-toggle binaries; no new browser features beyond the toggles.
- No account, sync or online step anywhere in setup.

## Anti-goals

- A setup that blocks browsing until finished, or that changes behavior without the
  user being able to see the choice in the summary.
- Toggles for core things (tabs themselves) - the tab model is never optional.

## Constraints

- Setup is a page in the existing panel `WebContentsView` (the one hosting settings,
  history, bookmarks, find), shown full-area on first run.
- Renderer scripts stay plain scripts; preload stays sandboxed and talks via IPC.
- All choices persist in `settings.json` through `SettingsStore`.

## Approaches considered

1. **Full-page overlay in the existing panel view** (chosen) - reuses panel plumbing,
   preload, IPC and sizing; feels like in-window onboarding (Firefox/Helium).
2. Separate first-run window - isolated but detached; awkward with multi-window and
   with a window closed before finishing.
3. Reuse the start page - cheapest, but cramped for four steps plus a summary.

Why not 2 or 3: the panel view already provides everything the wizard needs, and the
wizard belongs in the window the user will actually use.

## Design

### Data

`Settings` gains:

- `setupComplete: boolean` (default `false`)
- `googleServices: boolean` (default `true`)
- `features: { tabGroups, verticalTabs, sessionRestore, bookmarks, downloads,
  history, extensions, privateMode, findBar, zoomMemory }` - all default `true`,
  preserving today's behavior.

### Flow

1. **Google services** - one master switch with a one-line explanation of what off does.
2. **Search engine** - reuses `SEARCH_ENGINES`.
3. **Appearance** - colors, font (with upload), wallpaper, layout positions.
4. **Features** - the ten toggles above, grouped and each with a short description.
5. **Summary** - every choice in plain language, with links back to each step and a
   big full-width **"Restart to confirm changes"** button. A "Skip setup" link
   finishes with defaults.

Choices are held in memory until the summary. Pressing "Restart to confirm changes"
writes them to `settings.json` (with `setupComplete: true`) and then relaunches the
app - the write must happen before the restart so the choices survive it, and the
restart is what applies the startup switches (Google services) and drops the browser
into its configured state. Skip writes defaults without a restart, since there is
nothing to confirm. Quitting mid-way leaves the browser on defaults. Re-running from
settings preloads the saved choices and ends in the same summary + restart.

### Enforcement

- Renderer: hide UI entry points for disabled features (menus, panels, buttons).
- Main: refuse the work as well - no history writes, no downloads panel, no extension
  manager, no zoom persistence - so a toggle is a real disable, not just hidden UI.
- Google services off applies Chromium startup switches (background networking,
  component updater, metrics/telemetry, pings, Safe Browsing, Google service
  endpoints). Startup switches only take effect on a fresh launch, so changing this
  from settings later prompts for a restart; during first-run setup that is moot.

### First run

When `!setupComplete`, the initial tab shows the setup page instead of the start page.

## What is left to the builder

- Exact switch list for "Google services off", verified against the engine.
- Visual design of the setup page (consistent with the settings panel).
- Test coverage: settings round-trip, gating per feature, setup skip/finish paths.
