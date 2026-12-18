'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { UpdateManager } = require('./update-manager.cjs');
test('packaged bootstrap selects the new installer before loading an older downloaded native host', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timsys-bootstrap-baseline-'));
  const resources = path.join(root, 'resources'), platform = path.join(resources, 'platform');
  const profile = path.join(root, 'profile'), older = path.join(profile, 'updates/bundles/platform/older');
  fs.mkdirSync(platform, { recursive: true }); fs.mkdirSync(older, { recursive: true });
  fs.writeFileSync(path.join(platform, 'installed-baseline.json'), JSON.stringify({ schemaVersion: 1, bundles: { platform: { version: '1.1.0', publishedAt: '2026-12-18T00:00:00Z' } } }));
  const state = JSON.stringify({ schemaVersion: 1, bundles: { platform: { version: 'a'.repeat(16), publishedAt: '2026-11-15T00:00:00Z', path: older } } });
  fs.writeFileSync(path.join(profile, 'updates/state.json'), state);
  const original = Module._load, descriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  let selected;
  const bootstrap = path.resolve(__dirname, '../../../apps/launcher/electron/main.cjs');
  Module._load = function(id, parent, main) {
    if (id === 'electron') return { app: { isPackaged: true, getPath: () => profile, getVersion: () => '1.1.0' } };
    if (id === path.join(platform, 'native/desktop/update-manager.cjs')) return { UpdateManager };
    if (id === path.join(platform, 'native/desktop/central-bundles.cjs')) return { compatibleRoots: roots => roots };
    if (id.endsWith(path.join('native', 'desktop', 'main.cjs')) && id !== bootstrap) { selected = id; return {}; }
    return original.call(this, id, parent, main);
  };
  Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true });
  try {
    delete require.cache[bootstrap]; require(bootstrap);
    assert.equal(selected, path.join(platform, 'native/desktop/main.cjs'));
    assert.equal(fs.readFileSync(path.join(profile, 'updates/state.json'), 'utf8'), state);
  } finally {
    Module._load = original; delete require.cache[bootstrap];
    if (descriptor) Object.defineProperty(process, 'resourcesPath', descriptor); else delete process.resourcesPath;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
