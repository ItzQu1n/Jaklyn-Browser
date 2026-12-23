#!/usr/bin/env node
// The `jaklyn` command: talks to a running Jaklyn browser over its local bridge.
// Enable it in Jaklyn under Settings -> Features -> AI tools bridge.
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

function socketPath() {
  if (process.env.JAKLYN_BRIDGE_SOCKET) return process.env.JAKLYN_BRIDGE_SOCKET;
  if (process.platform === 'win32') return '\\\\.\\pipe\\jaklyn-bridge';
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(configHome, 'Jaklyn Browser', 'bridge.sock');
}

let nextId = 1;

/** One request over the bridge: newline-delimited JSON, fixed method names only. */
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const socket = net.connect(socketPath());
    let buffer = '';

    socket.setEncoding('utf8');
    socket.setTimeout(10_000, () => {
      socket.destroy();
      reject(new Error('Jaklyn did not answer (is the AI tools bridge enabled?)'));
    });
    socket.on('connect', () => socket.write(`${JSON.stringify({ id, method, params })}\n`));
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index < 0) return;
      socket.end();
      try {
        const response = JSON.parse(buffer.slice(0, index));
        if (response.id !== id) reject(new Error('Unexpected bridge response'));
        else if (response.ok) resolve(response.result);
        else reject(new Error(response.error || 'Bridge error'));
      } catch (error) {
        reject(error);
      }
    });
  });
}

const COMMANDS = {
  status: {
    describe: 'Show the browser version and tab count',
    run: () => call('status'),
  },
  tabs: {
    describe: 'List open tabs',
    run: () => call('tabs.list'),
  },
  read: {
    describe: 'Read the text of a tab (default: the active one)',
    run: (args) => call('tab.read', args[0] ? { id: Number(args[0]) } : {}),
  },
  open: {
    describe: 'Open a URL in a new tab',
    run: (args) => {
      if (!args[0]) throw new Error('Usage: jaklyn open <url>');
      return call('tab.open', { url: args[0] });
    },
  },
};

function format(command, result) {
  if (command === 'tabs' && Array.isArray(result)) {
    if (result.length === 0) return 'No tabs open.';
    return result
      .map((tab) => {
        const pin = tab.pinned ? ' [pinned]' : '';
        return `#${tab.id}${pin} ${tab.title || '(untitled)'} - ${tab.url || 'about:blank'}`;
      })
      .join('\n');
  }
  return JSON.stringify(result, null, 2);
}

function usage() {
  const lines = ['Usage: jaklyn <command> [args]', '', 'Commands:'];
  for (const [name, entry] of Object.entries(COMMANDS)) {
    lines.push(`  ${name.padEnd(8)} ${entry.describe}`);
  }
  return lines.join('\n');
}

async function main() {
  const [command = 'status', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help') {
    console.log(usage());
    return;
  }

  const entry = COMMANDS[command];
  if (!entry) {
    console.error(`Unknown command: ${command}\n\n${usage()}`);
    process.exitCode = 2;
    return;
  }

  try {
    console.log(format(command, await entry.run(args)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

void main();
