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
}

type Params = Record<string, unknown>;

const METHODS: Record<string, (params: Params, handlers: BridgeHandlers) => unknown> = {
  status: (_params, handlers) => handlers.status(),
  'tabs.list': (_params, handlers) => handlers.listTabs(),
  'tab.read': (params, handlers) =>
    handlers.readTab(typeof params.id === 'number' ? params.id : undefined),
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
