# opencode-jaklyn

OpenCode plugin with tools for the [Jaklyn Browser](../../README.md).

The AI lives in OpenCode: these tools let it read and (later) drive the browser,
so there is no separate in-browser AI panel.

## Tools

| Tool | What it does |
| --- | --- |
| `jaklyn.status` | Is Jaklyn reachable, version, tab count, active tab |
| `jaklyn.tabs` | List open tabs (id, title, url, active) |
| `jaklyn.read_page` | Visible text, title and URL of a tab (default: active) |
| `jaklyn.open` | Open a URL in a new tab (permission prompt) |
| `jaklyn.click` | Click an element by CSS selector (permission prompt) |
| `jaklyn.type` | Type into a field by CSS selector (permission prompt) |

## GUI

The package also has a GUI part (`gui/`, `./gui-experimental`): a **Jaklyn** panel in
OpenCode Desktop's side region showing the open tabs and the active page's text, with
a Refresh button. Toggle it with `mod+shift+J` or the "Jaklyn: Open panel" command.

The GUI half has no socket access - it calls the server half over RPC
(`Server.RpcAsync('jaklyn', 'tabs' | 'read')`, declared in `src/rpc.ts`), and the
server half talks to the bridge. The GUI API is experimental (`contract = "1.22"`).

## Setup

1. In Jaklyn: **Settings -> Features -> AI tools bridge** on. The browser then
   listens on a local socket (`bridge.sock` in its data folder, or the
   `jaklyn-bridge` named pipe on Windows; override with `JAKLYN_BRIDGE_SOCKET`).
   Nothing listens while the toggle is off.
2. In `opencode.json(c)`:

```jsonc
{
  "plugins": ["/absolute/path/to/integrations/opencode-jaklyn"]
}
```

3. `npm install` in this folder once, so `@opencode/plugin` is available.

## Safety

- The bridge is a local socket with `0600` permissions - no network listener.
- The browser side exposes a fixed allowlist of methods (`status`, `tabs.list`,
  `tab.read` today); there is no "run this JavaScript" method.
- Action tools (open/click/type) go through OpenCode's permission prompt before
  they touch anything; you can allow once or save a rule per origin/selector.
- Element actions run fixed scripts with JSON-escaped parameters - the model
  supplies a selector and text, never code.
