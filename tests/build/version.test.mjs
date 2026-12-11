import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { versionCode } from '../../scripts/version.mjs';
const root = fileURLToPath(new URL('../..', import.meta.url));
test('Android and MSI version bounds, monotonic encoding', () => {
  assert.equal(versionCode('0.1.0'), 1000);
  assert.equal(versionCode('1.2.3'), 1002003);
  assert.ok(versionCode('1.3.0') > versionCode('1.2.999'));
  for (const value of ['0.0.0', '1.256.0', '1.0.1000', '01.2.3', '1.2.3-beta', '1.2']) assert.throws(() => versionCode(value));
});
test('version bump synchronizes manifests and both lockfiles without changing dependency versions', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-version-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const files = ['scripts/version.mjs', 'package.json', 'package-lock.json', 'apps/desktop/package.json', 'apps/desktop/src-tauri/tauri.conf.json', 'apps/desktop/src-tauri/Cargo.toml', 'apps/desktop/src-tauri/Cargo.lock'];
  for (const file of files) { await fs.mkdir(path.dirname(path.join(tmp, file)), { recursive: true }); await fs.copyFile(path.join(root, file), path.join(tmp, file)); }
  const load = async file => JSON.parse(await fs.readFile(path.join(tmp, file), 'utf8'));
  const old = await load('package-lock.json');
  const version = (await load('package.json')).version;
  const next = `${Number(version.split('.')[0]) + 1}.0.0`;
  const run = (...args) => spawnSync(process.execPath, ['scripts/version.mjs', ...args], { cwd: tmp, encoding: 'utf8' });
  const bump = run('bump', next); assert.equal(bump.status, 0, bump.stderr);
  assert.equal(run('check', next).status, 0);
  assert.notEqual(run('bump', next).status, 0);
  const updated = await load('package-lock.json');
  old.version = next; old.packages[''].version = next; old.packages['apps/desktop'].version = next;
  assert.deepEqual(updated, old);
  assert.equal((await load('apps/desktop/src-tauri/tauri.conf.json')).version, next);
});
