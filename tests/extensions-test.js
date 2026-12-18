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
