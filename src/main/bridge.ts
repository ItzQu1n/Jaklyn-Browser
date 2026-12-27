import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';

/**
 * Local control bridge for AI tools (the OpenCode plugin).
 * Listens on a local socket only, speaks newline-delimited JSON and exposes a
 * fixed allowlist of methods - never arbitrary code execution.
 */

export interface BridgeHandlers {
  status(): unknown;
  listTabs(): unknown;
  readTab(id: number | undefined): Promise<unknown>;
  openTab(url: string): unknown;
  navigateTab(id: number | undefined, url: string): unknown;
  closeTab(id: number): unknown;
  clickTab(id: number | undefined, selector: string): Promise<unknown>;
  typeInTab(id: number | undefined, selector: string, text: string): Promise<unknown>;
}

type Params = Record<string, unknown>;

const MAX_URL = 8192;
const MAX_SELECTOR = 1024;
const MAX_TEXT = 100_000;

function requireString(value: unknown, name: string, max: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && value.length === 0)) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

function optionalNumber(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Invalid ${name}`);
  return value;
}

function requireNumber(value: unknown, name: string): number {
  const parsed = optionalNumber(value, name);
  if (parsed === undefined) throw new Error(`Invalid ${name}`);
  return parsed;
}

const METHODS: Record<string, (params: Params, handlers: BridgeHandlers) => unknown> = {
  status: (_params, handlers) => handlers.status(),
  'tabs.list': (_params, handlers) => handlers.listTabs(),
  'tab.read': (params, handlers) => handlers.readTab(optionalNumber(params.id, 'id')),
  'tab.open': (params, handlers) => handlers.openTab(requireString(params.url, 'url', MAX_URL)),
  'tab.navigate': (params, handlers) =>
    handlers.navigateTab(optionalNumber(params.id, 'id'), requireString(params.url, 'url', MAX_URL)),
  'tab.close': (params, handlers) => handlers.closeTab(requireNumber(params.id, 'id')),
  'tab.click': (params, handlers) =>
    handlers.clickTab(
      optionalNumber(params.id, 'id'),
      requireString(params.selector, 'selector', MAX_SELECTOR),
    ),
  'tab.type': (params, handlers) =>
    handlers.typeInTab(
      optionalNumber(params.id, 'id'),
      requireString(params.selector, 'selector', MAX_SELECTOR),
      requireString(params.text, 'text', MAX_TEXT, true),
    ),
};

/** Run one allowlisted method; anything else is refused. */
export async function dispatchBridge(
  method: string,
  params: Params,
  handlers: BridgeHandlers,
): Promise<unknown> {
  const handler = Object.prototype.hasOwnProperty.call(METHODS, method) ? METHODS[method] : undefined;
  if (!handler) throw new Error(`Unknown method: ${method}`);
  return handler(params ?? {}, handlers);
}

/** Unix socket on Linux/macOS, named pipe on Windows. */
export function bridgeSocketPath(userData: string): string {
  return process.platform === 'win32'
    ? '\\\\.\\pipe\\jaklyn-bridge'
    : path.join(userData, 'bridge.sock');
}

/** Largest accepted request line, so a runaway client cannot eat memory. */
const MAX_MESSAGE = 1024 * 1024;

export async function startBridge(
  socketPath: string,
  handlers: BridgeHandlers,
): Promise<net.Server> {
  if (process.platform !== 'win32') {
    try {
      fs.rmSync(socketPath, { force: true });
    } catch {
      // A stale socket we cannot remove will fail on listen, which is honest.
    }
  }

  const server = net.createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('error', () => {});
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_MESSAGE) {
        socket.destroy();
        return;
      }
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (line) {
          void handleLine(line, handlers).then((response) =>
            socket.write(`${JSON.stringify(response)}\n`),
          );
        }
        index = buffer.indexOf('\n');
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once('error', onError);
    server.listen(socketPath, () => {
      server.off('error', onError);
      resolve();
    });
  });

  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(socketPath, 0o600);
    } catch {
      // Best effort: the socket lives in the user's own data folder anyway.
    }
  }
  return server;
}

async function handleLine(line: string, handlers: BridgeHandlers): Promise<Record<string, unknown>> {
  let request: { id?: unknown; method?: unknown; params?: unknown };
  try {
    request = JSON.parse(line) as typeof request;
  } catch {
    return { id: null, ok: false, error: 'Invalid JSON' };
  }

  const id = request.id ?? null;
  try {
    if (typeof request.method !== 'string') throw new Error('Missing method');
    const params =
      request.params && typeof request.params === 'object'
        ? (request.params as Params)
        : {};
    const result = await dispatchBridge(request.method, params, handlers);
    return { id, ok: true, result };
  } catch (error) {
    return { id, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
