import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => fs.readFile(path.join(root, file), 'utf8');

test('RTL mobile drawer has an explicit visible open state', async () => {
  const css = await read('apps/desktop/src/styles.css');
  assert.match(css, /:root\[dir="rtl"\]\s+\.sidebar\.mobile-open\s*\{\s*transform:\s*translateX\(0\)/);
});

test('Tauri native HTTP is registered and restricted to HTTPS plus loopback HTTP', async () => {
  const cargo = await read('apps/desktop/src-tauri/Cargo.toml');
  const rust = await read('apps/desktop/src-tauri/src/lib.rs');
  const cap = JSON.parse(await read('apps/desktop/src-tauri/capabilities/default.json'));
  assert.match(cargo, /tauri-plugin-http\s*=\s*\{[^}]*version\s*=\s*"=?2\.10\.0"/);
  assert.match(rust, /tauri_plugin_http::init\(\)/);
  const http = cap.permissions.find((item) => typeof item === 'object' && item.identifier === 'http:default');
  assert.ok(http, 'http:default permission is registered');
  const urls = http.allow.map((item) => item.url);
  assert.ok(urls.includes('https://*'));
  assert.ok(urls.includes('http://localhost:*'));
  assert.ok(urls.includes('http://127.0.0.1:*'));
  assert.ok(!urls.includes('http://*'), 'unencrypted external hosts are not allowed');
});

test('native HTTP dependency is present in the workspace manifest and lockfile', async () => {
  const pkg = JSON.parse(await read('packages/providers/package.json'));
  const lock = JSON.parse(await read('package-lock.json'));
  assert.equal(pkg.dependencies['@tauri-apps/plugin-http'], '2.10.0');
  assert.equal(lock.packages['packages/providers'].dependencies['@tauri-apps/plugin-http'], '2.10.0');
  assert.equal(lock.packages['node_modules/@tauri-apps/plugin-http'].version, '2.10.0');
});

test('mobile settings use one scrollable column when the keyboard is open', async () => {
  const css = await read('apps/desktop/src/styles.css');
  assert.match(css, /height:\s*var\(--visual-viewport-height,\s*100dvh\)/);
  assert.match(css, /\.settings-page-scroll\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.settings-center\s+\.form-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,1fr\)/s);
});
