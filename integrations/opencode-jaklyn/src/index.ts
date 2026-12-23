import { Plugin } from '@opencode/plugin';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

/**
 * OpenCode tools for the Jaklyn browser.
 *
 * Jaklyn listens on a local socket only while its "AI tools bridge" feature is
 * on (Settings -> Features). This plugin never starts the browser itself - it
 * connects to the running one, so nothing here can open a socket on its own.
 */

function bridgeSocketPath(): string {
  if (process.env.JAKLYN_BRIDGE_SOCKET) return process.env.JAKLYN_BRIDGE_SOCKET;
  if (process.platform === 'win32') return '\\\\.\\pipe\\jaklyn-bridge';
  const configHome = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config');
  return path.join(configHome, 'Jaklyn Browser', 'bridge.sock');
}

let nextId = 1;

/** One request over the bridge: newline-delimited JSON, fixed method names only. */
function call(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const socket = net.connect(bridgeSocketPath());
    let buffer = '';

    socket.setEncoding('utf8');
    socket.setTimeout(10_000, () => {
      socket.destroy();
      reject(new Error('Jaklyn did not answer (is the AI tools bridge enabled?)'));
    });
    socket.on('connect', () => socket.write(`${JSON.stringify({ id, method, params })}\n`));
    socket.on('error', reject);
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index < 0) return;
      socket.end();
      try {
        const response = JSON.parse(buffer.slice(0, index)) as {
          id: number | null;
          ok: boolean;
          result?: unknown;
          error?: string;
        };
        if (response.id !== id) reject(new Error('Unexpected bridge response'));
        else if (response.ok) resolve(response.result);
        else reject(new Error(response.error ?? 'Bridge error'));
      } catch (error) {
        reject(error);
      }
    });
  });
}

export default Plugin.define({
  id: 'opencode-jaklyn',
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: 'jaklyn',
        description: 'The Jaklyn browser running on this machine',
      });

      editor.add({
        name: 'status',
        description:
          'Check whether Jaklyn is reachable and how many tabs are open. Use it before other jaklyn tools.',
        input: { type: 'object', properties: {}, additionalProperties: false },
        options: { namespace: 'jaklyn' },
        execute: async () => ({ content: JSON.stringify(await call('status')) }),
      });

      editor.add({
        name: 'tabs',
        description: 'List the open tabs of the Jaklyn browser (id, title, url, active).',
        input: { type: 'object', properties: {}, additionalProperties: false },
        options: { namespace: 'jaklyn' },
        execute: async () => ({ content: JSON.stringify(await call('tabs.list')) }),
      });

      editor.add({
        name: 'read_page',
        description:
          'Read the visible text of a tab (default: the active tab) together with its title and URL.',
        input: {
          type: 'object',
          properties: { id: { type: 'number', description: 'Tab id from jaklyn.tabs' } },
          additionalProperties: false,
        },
        options: { namespace: 'jaklyn' },
        execute: async (input) => {
          const id = (input as { id?: number }).id;
          return { content: JSON.stringify(await call('tab.read', id === undefined ? {} : { id })) };
        },
      });
    });
  },
});
