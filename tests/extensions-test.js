// Extension compatibility layer tests (Node test runner).
// Each group is added by the task that implements it; see
// docs/superpowers/plans/2026-12-17-extension-compat.md
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const fixture = (name) => path.join(__dirname, 'fixtures', 'extensions', name);
const scratch = (name) => path.join(__dirname, '..', '.test-extensions', name);

/* ---------------- Task 1: manifest ---------------- */

test('reads a valid manifest', () => {
  const { readManifest } = require('../dist/main/extensions/manifest.js');
  const manifest = readManifest(fixture('simple-mv3'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Simple Test Extension');
  assert.equal(manifest.version, '1.0.0');
});

test('rejects a directory without manifest.json', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('no-manifest')), ExtensionError);
});

test('rejects invalid JSON', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('broken-manifest')), ExtensionError);
});

test('rejects a manifest without name or version', () => {
  const { readManifest, ExtensionError } = require('../dist/main/extensions/manifest.js');
  assert.throws(() => readManifest(fixture('no-name')), (error) => {
    assert.ok(error instanceof ExtensionError);
    assert.match(error.message, /name/);
    return true;
  });
});

test('resolves __MSG_ names from _locales', () => {
  const { readManifest, resolveName } = require('../dist/main/extensions/manifest.js');
  const manifest = readManifest(fixture('msg-name'));
  assert.equal(resolveName(fixture('msg-name'), manifest), 'Localized Name');
});

test('falls back to the raw name without _locales', () => {
  const { readManifest, resolveName } = require('../dist/main/extensions/manifest.js');
  const manifest = { ...readManifest(fixture('msg-name')), name: '__MSG_missing__' };
  assert.equal(resolveName(fixture('msg-name'), manifest), '__MSG_missing__');
});

/* ---------------- Task 2: unpacking ---------------- */

const AdmZip = require('adm-zip');

function makeZip(filePath, entries) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const zip = new AdmZip();
  for (const [name, data] of Object.entries(entries)) zip.addFile(name, Buffer.from(data));
  zip.writeZip(filePath);
  return filePath;
}

test('unpacks a folder', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const target = scratch('folder');
  await unpackExtension(fixture('simple-mv3'), target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

test('unpacks a zip', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const zipPath = makeZip(scratch('simple.zip'), { 'manifest.json': '{"name":"x"}' });
  const target = scratch('zip');
  await unpackExtension(zipPath, target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

test('strips the crx header', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const zip = new AdmZip();
  zip.addLocalFolder(fixture('simple-mv3'));
  const zipBuffer = zip.toBuffer();
  const header = Buffer.alloc(12);
  header.write('Cr24', 0);
  header.writeUInt32LE(3, 4);
  header.writeUInt32LE(4, 8);
  const crxPath = scratch('simple.crx');
  fs.writeFileSync(crxPath, Buffer.concat([header, Buffer.from([0, 0, 0, 0]), zipBuffer]));
  const target = scratch('crx');
  await unpackExtension(crxPath, target);
  assert.ok(fs.existsSync(path.join(target, 'manifest.json')));
});

// Builds a stored (uncompressed) zip whose entry name is kept verbatim -
// adm-zip sanitizes names on write, so the evil entry must be handcrafted.
function makeRawStoredZip(filePath, name, data) {
  const zlib = require('node:zlib');
  const nameBuf = Buffer.from(name, 'utf8');
  const dataBuf = Buffer.from(data);
  const crc = zlib.crc32(dataBuf);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(dataBuf.length, 18);
  local.writeUInt32LE(dataBuf.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(dataBuf.length, 20);
  central.writeUInt32LE(dataBuf.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);

  const localPart = Buffer.concat([local, nameBuf, dataBuf]);
  const centralPart = Buffer.concat([central, nameBuf]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.concat([localPart, centralPart, eocd]));
}

test('rejects zip-slip entries', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const zipPath = scratch('evil.zip');
  makeRawStoredZip(zipPath, '../escaped.txt', 'evil');
  const target = scratch('evil-out');
  await assert.rejects(() => unpackExtension(zipPath, target), ExtensionError);
  assert.ok(!fs.existsSync(scratch('escaped.txt')));
});

test('rejects oversized archives', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const zipPath = makeZip(scratch('big.zip'), { 'data.txt': Buffer.alloc(2048) });
  await assert.rejects(() => unpackExtension(zipPath, scratch('big'), { maxBytes: 1024 }), ExtensionError);
});

test('rejects a corrupt archive', async () => {
  const { unpackExtension } = require('../dist/main/extensions/unpack.js');
  const { ExtensionError } = require('../dist/main/extensions/manifest.js');
  const crxPath = scratch('corrupt.crx');
  fs.mkdirSync(path.dirname(crxPath), { recursive: true });
  fs.writeFileSync(crxPath, Buffer.from('not a real archive'));
  await assert.rejects(() => unpackExtension(crxPath, scratch('corrupt')), ExtensionError);
});

/* ---------------- Task 3: compatibility ---------------- */

test('reports supported permissions', () => {
  const { analyzeExtension } = require('../dist/main/extensions/compat.js');
  const report = analyzeExtension(fixture('simple-mv3'));
  const storage = report.capabilities.find((c) => c.name === 'storage');
  assert.equal(storage.status, 'supported');
  assert.equal(report.name, 'Simple Test Extension');
  assert.equal(report.manifestVersion, 3);
});

test('reports unsupported permissions and partial features', () => {
  const { analyzeExtension } = require('../dist/main/extensions/compat.js');
  const report = analyzeExtension(fixture('rich-mv2'));
  const byName = (name) => report.capabilities.find((c) => c.name === name);
  assert.equal(byName('nativeMessaging').status, 'unsupported');
  assert.equal(byName('contextMenus').status, 'unsupported');
  assert.equal(byName('webRequest').status, 'supported');
  assert.equal(byName('action popup').status, 'partial');
  assert.equal(byName('content scripts').status, 'supported');
});

test('reports unknown permissions as unsupported with a note', () => {
  const { analyzeExtension } = require('../dist/main/extensions/compat.js');
  const report = analyzeExtension(fixture('rich-mv2'));
  const unknown = report.capabilities.find((c) => c.name === 'someFutureApi');
  assert.equal(unknown.status, 'unsupported');
  assert.match(unknown.detail, /may still work/);
});

/* ---------------- Task 4: manager ---------------- */

function managerHarness(loadImpl) {
  const { ExtensionManager } = require('../dist/main/extensions/manager.js');
  const base = scratch('manager');
  fs.rmSync(base, { recursive: true, force: true });
  const loaded = [];
  const manager = new ExtensionManager({
    extensionsDir: path.join(base, 'extensions'),
    stateFile: path.join(base, 'extensions.json'),
    load: loadImpl ?? (async (dir) => { loaded.push(dir); return 'ext-1'; }),
    unload: (id) => loaded.splice(loaded.indexOf(id), 1),
  });
  return { manager, loaded, base };
}

test('installs an extension and records it', async () => {
  const { manager } = managerHarness();
  const info = await manager.install(fixture('simple-mv3'));
  assert.equal(info.name, 'Simple Test Extension');
  assert.equal(info.enabled, true);
  assert.equal(manager.list().length, 1);
});

test('restores enabled extensions from disk', async () => {
  const { manager, base } = managerHarness();
  await manager.install(fixture('simple-mv3'));

  const { ExtensionManager } = require('../dist/main/extensions/manager.js');
  const loaded = [];
  const second = new ExtensionManager({
    extensionsDir: path.join(base, 'extensions'),
    stateFile: path.join(base, 'extensions.json'),
    load: async (dir) => { loaded.push(dir); return 'ext-1'; },
    unload: () => {},
  });
  second.restore();
  assert.equal(loaded.length, 1);
  assert.equal(second.list().length, 1);
});

test('disables and re-enables an extension', async () => {
  const { manager, loaded } = managerHarness();
  await manager.install(fixture('simple-mv3'));
  manager.setEnabled('ext-1', false);
  assert.equal(manager.list()[0].enabled, false);
  assert.equal(loaded.length, 0);
  manager.setEnabled('ext-1', true);
  assert.equal(manager.list()[0].enabled, true);
});

test('removes files and record', async () => {
  const { manager, base } = managerHarness();
  const info = await manager.install(fixture('simple-mv3'));
  manager.remove(info.id);
  assert.equal(manager.list().length, 0);
  assert.equal(fs.readdirSync(path.join(base, 'extensions')).length, 0);
});

test('reinstalling replaces instead of duplicating', async () => {
  const { manager } = managerHarness();
  await manager.install(fixture('simple-mv3'));
  await manager.install(fixture('simple-mv3'));
  assert.equal(manager.list().length, 1);
});

test('failed load cleans up', async () => {
  const { manager, base } = managerHarness(async () => {
    throw new Error('boom');
  });
  await assert.rejects(() => manager.install(fixture('simple-mv3')));
  assert.equal(manager.list().length, 0);
  const dirs = fs.existsSync(path.join(base, 'extensions')) ? fs.readdirSync(path.join(base, 'extensions')) : [];
  assert.equal(dirs.length, 0);
});
