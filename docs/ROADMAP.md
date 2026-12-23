# Jaklyn Roadmap (locked)

> Written 2026-12-23. This is the agreed roster after sorting the idea bag in
> `jaklyn-ideas.md` against `docs/CONCEPTS.md`. Every item below is decided:
> keeps are in, everything else is cut with a reason. Effort: **S** hours,
> **M** days, **L** weeks, **XL** months.

## Decision principles

1. Does it fit the minimal identity - would it make the browser calmer or busier?
2. Would it be used daily, or once?
3. Does the codebase make it cheap or expensive?

Opt-in toggles change the answer to (1): a feature behind a toggle never bothers
anyone who doesn't want it, so anything merely "busy" can be kept as a toggle.

---

## U - Everyday tabs (10)

| ID | Idea | Effort |
| --- | --- | --- |
| U2 | Tab hover cards - thumbnail + full URL | S |
| U3 | Audio indicators - speaker per tab, click to mute | S |
| U4 | Sleeping tabs - suspend background tabs, wake on click | M |
| U5 | Recently closed list - last 10 with titles | S |
| U8 | Scroll memory - restore scroll position, not just URL | S |
| U9 | Quit guard - confirm before closing many tabs | S |
| U10 | Duplicate tab - keeps history | S |
| U13 | Shortcut editor - remap with conflict warnings; also centralizes the shortcut maps | M |
| U15 | Window title = active tab title | S |

Already done: **U1** sidebar/vertical tabs.

## N - Search & navigation (9)

| ID | Idea | Effort |
| --- | --- | --- |
| N1 | Omnibox commands - `>` for actions | S |
| N2 | Keyword engines - `gh`, `yt`, `md`, user-editable | S |
| N3 | Frecency history suggestions - needs a suggestions system first | M |
| N4 | Clipboard URL hint on the new tab page | S |
| N5 | Cross-window quick switcher | M |
| N6 | Clean URL copy - strip `utm_*` and friends | S |
| N7 | Search engine manager - add/remove/reorder | S |
| N8 | Alt+Enter opens the suggestion in a new tab (after N3) | S |
| N10 | Suggestions toggle - remote suggestions off by default | S |

## R - Reading (5)

| ID | Idea | Effort |
| --- | --- | --- |
| R1 | Reader mode - extraction, width/font/theme controls | M |
| R2 | Read aloud - speechSynthesis with speed control | S |
| R4 | Auto-scroll - adjustable speed, space to pause | S |
| R5 | Screenshot tool - region or full page, copy or save PNG | M |
| R9 | Distraction-free reading - fullscreen + reader on one key (after R1) | S |

## P - Privacy & security (6)

| ID | Idea | Effort |
| --- | --- | --- |
| P1 | HTTPS-first with per-site exceptions | S |
| P2 | Script blocking per site - shares a per-site policy store with P4 | M |
| P4 | Forget-on-exit per site - same store | S |
| P7 | about:sandbox - what isolation is actually on | S |
| P9 | Site info popover - permissions, zoom, storage in one place | M |
| P11 | Clear this site's data - one button in the popover (with P9) | S |

## T - Personalization (7)

All of these are opt-in toggles where they change the look.

| ID | Idea | Effort |
| --- | --- | --- |
| T1 | Theme files - export/import a theme as JSON | S |
| T3 | Live theme variable editor - instant preview | M |
| T4 | New tab widgets - clock, quote, weather (opt-in), drag-and-drop | M |
| T5 | Density toggle - compact or cozy | S |
| T8 | Auto light/dark - follow the system | S |
| T10 | Accent color from wallpaper | S |
| T12 | Custom start page - your own HTML/CSS/JS file as the new tab page | M |

## X - Extension platform (5)

| ID | Idea | Effort |
| --- | --- | --- |
| X1 | Install permission prompt - "can read every page" | M |
| X2 | Per-extension / per-process usage - merged with E9 into a Task manager panel | M |
| X3 | Dev mode - reload, error console, manifest validator | M |
| X6 | Popup back/history | S |
| X9 | Extension update notifier | S |

## E - Engine (6)

| ID | Idea | Effort |
| --- | --- | --- |
| E1 | about:engine - build config, patch list, version, commit | S |
| E2 | Low-RAM mode - V8 flags tuned for memory | M |
| E4 | Kill the Google component updater at runtime - finish what the Google switch starts | M |
| E5 | Media codec audit - enable AVIF/JPEG XL if present | S |
| E7 | Experimental flags UI - guarded page for Chromium switches | M |
| E9 | about:memory-lite - per-process memory; merged with X2 into Task manager | M |

## V - Developer tools (4)

| ID | Idea | Effort |
| --- | --- | --- |
| V5 | Mobile emulation toggle per tab - viewport, UA, touch (for web development) | S |
| V8 | JSON/XML pretty viewer | S |
| V9 | Page source viewer with syntax highlighting | S |
| V10 | Local files as tabs | S |

## S - Distribution & tooling (5)

| ID | Idea | Effort |
| --- | --- | --- |
| S1 | `jaklyn` CLI + native debug tools - open/list tabs and windows, dump state, per-process memory, fire whitelisted IPC, tail logs; local socket only | M |
| S2 | Portable mode - profile folder next to the binary | S |
| S7 | "What's new" page after an update | S |
| S8 | Report-a-bug menu item - prefilled GitHub issue | S |
| S9 | Import from Chrome/Firefox - a setup-wizard step | M |

## M - Larger projects (4)

| ID | Idea | Effort |
| --- | --- | --- |
| M1 | Split view - two tabs side by side, draggable divider | L |
| M8 | Focus mode - content only, one tab, optional pomodoro | S |
| M19a | Music player (side panel) - local audio files | M |
| M19b | Music player (side panel) - Spotify web player hosted in a panel | S |

## D - Delight (9)

| ID | Idea | Effort |
| --- | --- | --- |
| D1 | Animated tab close (the undo toast already exists) | S |
| D2 | Letter-tile favicon fallback, stable color per domain | S |
| D3 | Loading bar in the accent color | S |
| D6 | Copy link as Markdown - `[title](url)` | S |
| D8 | Double-click the empty tab strip = new tab | S |
| D9 | Favicon spin while a page loads | S |
| D10 | Shortcut cheat sheet on `Ctrl+/` | S |
| D11 | about:jaklyn - credits page | S |
| D13 | Rotating tip in the new tab footer | S |

---

## Cut, and why

- **U6** tear-off (cross-window drag for a rare action) · **U7** workspaces (tab groups + session restore) · **U11** strip filter (N5 covers it) · **U12** reopen window · **U14** per-window zoom (fights per-site zoom)
- **N9** inline autocomplete (fights typing; the dropdown is enough)
- **R3** highlights (L, needs design) · **R6** clipper (L, overlaps V3) · **R7** translate (needs a privacy decision and a backend) · **R8** copy as Markdown (needs a page-side walker; D6 covers the common case) · **R10** TTS queue (needs a reading list)
- **P3** reject-all injection (brittle) · **P5** permission log (no persistence yet) · **P6** private tab (redesigns private mode) · **P8** tracker counter (nothing to count until blocking) · **P10** cookie editor (sensitive, niche) · **P12** proxy UI · **P13** password bridge (L)
- **T2** playlists (needs workspaces) · **T6** time tint · **T7** sounds · **T9** icon packs · **T11** start presets (needs widgets)
- **X4** shortcut UI · **X5** signer card · **X7** registry mirrors (L) · **X8** storage inspector
- **E3** memory-pressure trimming · **E6** symbol server · **E8** cache control
- **V1** userscripts (L) · **V2** vim mode · **V3** save as Markdown · **V4** devtools per tab · **V6** HAR export · **V7** UserCSS
- **S3** profile sync · **S4** update channels (needs auto-update) · **S5** package builds · **S6** store site
- **M2** local LLM panel (XL, hardware-dependent) · **M3** session timeline · **M4** PDF annotator · **M5** RSS · **M6** notes · **M7** localhost dashboard · **M9** kids mode · **M10** QR · **M11** LAN send · **M12** mini-apps (M19a is the first) · **M13** archive save · **M14** screenshot annotator (overlaps R5) · **M15** offline queue · **M16** time dashboard · **M17** containers · **M18** bookmark tagger · **M20** git notes
- **D4** random bookmark (needs a reading list) · **D5** download chime · **D7** privacy glance (needs blocking) · **D12** pin bounce

Nothing is deleted - the cut list lives here so an idea can be re-opened when the thing it depended on exists.

---

## Suggested order

1. **Cheap daily wins** - D2, D3, D6, D8, D9, D10, D11, D13, U15, U10, N6, U9, R4.
2. **Feel** - U4 sleeping tabs, U13 shortcut editor, N1+N2 omnibox, R1 (+R9, R2), P1 HTTPS-first, T5, T8, V8, V9, V10.
3. **Trust** - X1, X3, X6, X9, P7, P9+P11.
4. **Foundations** - the suggestions system (N3, then N8, N10), N5, N7, U2, U3, U5, U8, the per-site policy store (P2+P4).
5. **Engine & tooling** - E1, E5, E7, E2, E4, Task manager (X2+E9), `jaklyn` CLI (S1).
6. **Bigger projects** - M1 split view, music player (M19a, M19b), T1/T3/T4/T12, R5, S9, S2, S7, S8, M8.

Dependencies worth remembering: R9 after R1 · N8/N10 after N3 · P11 after P9 · P4 after the policy store from P2 · M19b after the panel hosting works (it already does) · T11 after T4 · M19c (native Spotify player) only if M19b feels wrong.
