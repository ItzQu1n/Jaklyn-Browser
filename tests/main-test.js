// Main-process unit tests that do not need Electron.
// Run with: npm run test:main
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { buildPageContextMenu } = require(path.join(__dirname, '..', 'dist', 'main', 'context-menu.js'));

const baseParams = {
  x: 10,
  y: 20,
  linkURL: '',
  srcURL: '',
  mediaType: 'none',
  hasImageContents: false,
  isEditable: false,
  selectionText: '',
  titleText: '',
  misspelledWord: '',
  dictionarySuggestions: [],
  frameCharset: 'utf-8',
  formControlType: 'none',
  editFlags: {
    canUndo: false,
    canRedo: false,
    canCut: false,
    canCopy: false,
    canPaste: false,
    canDelete: false,
    canSelectAll: false,
  },
};

function makeActions() {
  const calls = [];
  const actions = new Proxy({}, {
    get: (_target, name) => (...args) => calls.push([String(name), ...args]),
  });
  return { actions, calls };
}

test('misspelled word shows suggestions and add-to-dictionary', () => {
  const { actions, calls } = makeActions();
  const template = buildPageContextMenu(
    { ...baseParams, misspelledWord: 'helo', dictionarySuggestions: ['hello', 'help'] },
    actions,
  );
  const labels = template.map((item) => item.label).filter(Boolean);
  assert.ok(labels.includes('hello'));
  assert.ok(labels.includes('help'));
  assert.ok(labels.some((label) => label.includes('to dictionary')));

  template.find((item) => item.label === 'hello').click();
  assert.deepEqual(calls[0], ['replaceMisspelling', 'hello']);
  template.find((item) => (item.label || '').includes('to dictionary')).click();
  assert.deepEqual(calls[1], ['addToDictionary', 'helo']);
});

test('misspelled word without suggestions is explained', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu(
    { ...baseParams, misspelledWord: 'zzzz', dictionarySuggestions: [] },
    actions,
  );
  assert.ok(template.some((item) => item.label === 'No spelling suggestions'));
});

test('editable fields get edit actions gated by editFlags', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu(
    {
      ...baseParams,
      isEditable: true,
      editFlags: { ...baseParams.editFlags, canUndo: true, canCopy: true, canPaste: false },
    },
    actions,
  );
  const byRole = (role) => template.find((item) => item.role === role);
  assert.equal(byRole('undo').enabled, true);
  assert.equal(byRole('redo').enabled, false);
  assert.equal(byRole('copy').enabled, true);
  assert.equal(byRole('paste').enabled, false);
});

test('selected text gets a copy item', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, selectionText: 'chosen' }, actions);
  assert.equal(template.filter((item) => item.role === 'copy').length, 1);
});

test('links get open and copy actions', () => {
  const { actions, calls } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, linkURL: 'https://a.dev/x' }, actions);
  template.find((item) => item.label === 'Open link in new tab').click();
  template.find((item) => item.label === 'Copy link address').click();
  assert.deepEqual(calls[0], ['openLink', 'https://a.dev/x']);
  assert.deepEqual(calls[1], ['copyText', 'https://a.dev/x']);
});

test('video gets a pop out item and every menu navigates', () => {
  const { actions } = makeActions();
  const template = buildPageContextMenu({ ...baseParams, mediaType: 'video' }, actions);
  assert.ok(template.some((item) => item.label === 'Pop out media'));
  for (const label of ['Back', 'Forward', 'Reload', 'Inspect element']) {
    assert.ok(template.some((item) => item.label === label), label);
  }
});
