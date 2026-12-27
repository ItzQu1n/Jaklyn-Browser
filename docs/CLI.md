# The `jaklyn` CLI

A small command-line tool for talking to a running Jaklyn Browser: inspect it,
list its tabs, read page text and open URLs. It is the human-facing half of the
same local bridge that the OpenCode AI plugin uses.

- Source: `integrations/jaklyn-cli/jaklyn.js`
- Runtime: Node.js (the same Node used to develop the browser)
- Protocol: newline-delimited JSON over a local socket (see [Protocol](#protocol))

---

## 1. Requirements

1. **Jaklyn must be running.** The CLI talks to a live browser; there is no
   offline mode.
2. **The AI tools bridge must be on**: Jaklyn -> Settings -> Features ->
   **AI tools bridge**. This starts the local socket. Nothing listens while it
   is off, and the CLI then fails with a clear error instead of hanging.
3. Node.js available (`node --version`). No npm packages are needed - the CLI
   uses only `node:net`, `node:os` and `node:path`.

## 2. Running it

From the repository:

```bash
node integrations/jaklyn-cli/jaklyn.js status
```

Or put it on your PATH once:

```bash
chmod +x integrations/jaklyn-cli/jaklyn.js
ln -s "$PWD/integrations/jaklyn-cli/jaklyn.js" ~/.local/bin/jaklyn
jaklyn status
```

## 3. Finding the browser

The CLI and the browser must agree on where the socket is. In order:

1. `$JAKLYN_BRIDGE_SOCKET` - an explicit path, useful for tests or a second
   profile.
2. Windows: the named pipe `\\.\pipe\jaklyn-bridge`.
3. Linux/macOS: `<config dir>/Jaklyn Browser/bridge.sock`, where the config dir
   is `$XDG_CONFIG_HOME` if set, otherwise `~/.config`.

So the default on this machine is
`~/.config/Jaklyn Browser/bridge.sock`.

## 4. Commands

Usage: `jaklyn <command> [args]`. Running with no command is the same as
`jaklyn status`.

### `status`

Show the browser name, version, number of open tabs and the active tab id.

```bash
$ jaklyn status
{
  "name": "Jaklyn Browser",
  "version": "0.6.0",
  "tabs": 3,
  "activeId": 3
}
```

### `tabs`

List every open tab, one per line: id, `[pinned]` when pinned, title and URL.

```bash
$ jaklyn tabs
#1 (2282) YouTube - https://www.youtube.com/
#2 twitch at DuckDuckGo - https://duckduckgo.com/?q=twitch&ia=web
#3 Hola at DuckDuckGo - https://duckduckgo.com/?q=Hola&ia=web
```

With no tabs open it prints `No tabs open.`

### `read [id]`

Read a tab's title, URL and visible text (up to 20,000 characters). Without an
id it reads the active tab.

```bash
$ jaklyn read
{
  "id": 3,
  "title": "Hola at DuckDuckGo",
  "url": "https://duckduckgo.com/?q=Hola&ia=web",
  "text": "DuckDuckGo ..."
}

$ jaklyn read 1     # a specific tab by id
```

The text is what `document.body.innerText` returns - the page as a person sees
it, without markup.

### `open <url>`

Open a URL in a new tab and print its tab id.

```bash
$ jaklyn open https://example.com
4
```

A bare domain works too - the browser applies the same address-bar rules as
typing it there (https:// is added, plain words become a search).

### `help`

Print the command list.

## 5. Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | The bridge refused or the browser could not be reached (message on stderr) |
| 2 | Unknown command (usage printed) |

## 6. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `connect ENOENT .../bridge.sock` | Jaklyn is not running, or the AI tools bridge is off | Start Jaklyn and enable Settings -> Features -> AI tools bridge |
| `Jaklyn did not answer (is the AI tools bridge enabled?)` | The socket exists but nothing answered within 10 s | Restart Jaklyn; check it is not frozen |
| `Unknown command: xyz` | Typo | `jaklyn help` |
| `Invalid url` | The browser rejected the URL (empty or longer than 8192 chars) | Pass a real URL |
| Connection works but the panel is stale | You are talking to a different instance | Only one Jaklyn instance runs; check the socket path |

## 7. Protocol

For tool authors, the CLI is a thin client over this protocol:

- Transport: `AF_UNIX` stream socket (or a named pipe on Windows), mode
  `0600`, created by the browser in its data folder.
- Framing: one JSON object per line (`\n`-terminated), request then response.
- Request: `{"id": <number>, "method": "<name>", "params": {...}}`
- Response: `{"id": <number>, "ok": true, "result": ...}` or
  `{"id": <number>, "ok": false, "error": "<message>"}`

Methods (a fixed allowlist - there is no "run this JavaScript" method):

| Method | Params | Result |
| --- | --- | --- |
| `status` | - | `{ name, version, tabs, activeId }` |
| `tabs.list` | - | `TabState[]` (id, title, url, favicon, loading, pinned, groupId, audible, muted, ...) |
| `tab.read` | `{ id? }` | `{ id, title, url, text }` |
| `tab.open` | `{ url }` | new tab id |
| `tab.navigate` | `{ id?, url }` | - |
| `tab.close` | `{ id }` | - |
| `tab.click` | `{ id?, selector }` | `clicked` / `not-found` / `no-tab` / `error: ...` |
| `tab.type` | `{ id?, selector, text }` | `typed` / `not-found` / `no-tab` / `error: ...` |

Limits: requests up to 1 MiB, URLs up to 8192 chars, selectors up to 1024,
typed text up to 100,000.

## 8. Security

- The socket is local-only (`0600`) - no TCP port, nothing reachable from the
  network.
- The browser enforces the method allowlist and validates every parameter;
  malformed requests get an error response, never code execution.
- `tab.click`/`tab.type` run fixed scripts with JSON-escaped parameters: the
  caller supplies a selector and text, never code.
- Anything that can run as your user can talk to the socket, like any local
  tool. Turn the bridge off when you do not need it.

## 9. Related

- AI tools for OpenCode: `integrations/opencode-jaklyn/` (uses the same bridge)
- The roadmap entry for the CLI: `docs/ROADMAP.md` (S1)
