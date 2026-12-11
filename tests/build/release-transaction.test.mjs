import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const scripts = fileURLToPath(new URL('../../scripts/', import.meta.url));
// No network or real token: the mock is the only gh found on PATH.
const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const state = JSON.parse(fs.readFileSync(process.env.MOCK_STATE, 'utf8'));
const args = process.argv.slice(2);
const save = () => fs.writeFileSync(process.env.MOCK_STATE, JSON.stringify(state));
const fail = () => { save(); process.exit(1); };
const val = key => args[args.indexOf(key) + 1];
const endpoint = args.find(arg => arg.startsWith('repos/')) || '';
const tag = process.env.TAG;
state.calls.push(args.slice(0, 3));
if (args[0] === 'api') {
  const method = args.includes('--method') ? val('--method') : 'GET';
  if (method === 'GET' && endpoint.includes('/releases?')) console.log(JSON.stringify(state.release ? [state.release] : []));
  else if (method === 'GET' && endpoint.includes('/matching-refs/')) console.log(JSON.stringify(state.tag ? [{ref: 'refs/tags/' + tag, object: {sha: state.tag}}] : []));
  else if (method === 'GET' && endpoint.includes('/git/ref/tags/')) { if (!state.tag) fail(); console.log(state.tag); }
  else if (method === 'POST' && endpoint.endsWith('/git/refs')) { if (state.tag) fail(); state.tag = process.env.SOURCE_SHA; }
  else if (method === 'DELETE' && endpoint.includes('/releases/')) { if (!state.release || !state.release.draft || !endpoint.endsWith('/' + state.release.id)) fail(); state.release = null; }
  else if (method === 'DELETE' && endpoint.includes('/git/refs/tags/')) { if (state.release) fail(); state.tag = null; }
  else fail();
} else if (args[0] === 'release' && args[1] === 'create') {
  if (!state.tag || state.release) fail();
  state.release = {id: 42, tag_name: tag, draft: true, name: val('--title'), assets: args.filter(a => a.startsWith('release-assets/')).map(a => ({name: path.basename(a), size: fs.statSync(a).size, state: 'uploaded', digest: 'sha256:' + createHash('sha256').update(fs.readFileSync(a)).digest('hex')}))};
  state.notes = fs.readFileSync(val('--notes-file'), 'utf8');
  if (state.failure === 'upload') fail();
  if (state.failure === 'size') state.release.assets[0].size += 1;
  if (state.failure === 'digest') state.release.assets[0].digest = 'sha256:' + '0'.repeat(64);
  if (state.failure === 'missing-digest') delete state.release.assets[0].digest;
  if (state.failure === 'not-uploaded') state.release.assets[0].state = 'starter';
  if (state.failure === 'moved') state.tag = 'f'.repeat(40);
} else if (args[0] === 'release' && args[1] === 'edit') {
  if (!state.release?.draft || state.tag !== process.env.SOURCE_SHA) fail();
  state.release.draft = false; state.release.name = val('--title');
} else fail();
save();
`;
async function fixture(t, changes = {}) {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-release-'));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const run = (command, args, env = process.env) => spawnSync(command, args, { cwd, env, encoding: 'utf8' });
  const git = (...args) => { const result = run('git', args); assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); };
  git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  git('commit', '--allow-empty', '-qm', 'previous feature'); git('tag', 'v0.1.0');
  git('commit', '--allow-empty', '-qm', 'new feature');
  const sha = git('rev-parse', 'HEAD');
  await fs.mkdir(path.join(cwd, 'bin')); await fs.mkdir(path.join(cwd, 'release-assets'));
  await fs.writeFile(path.join(cwd, 'bin/gh'), fakeGh, { mode: 0o700 });
  const assets = ['ForgeAI-debug.apk', 'ForgeAI.exe'];
  const sums = [];
  for (const asset of assets) {
    await fs.writeFile(path.join(cwd, 'release-assets', asset), asset);
    sums.push(`${createHash('sha256').update(asset).digest('hex')}  ${asset}`);
  }
  await fs.writeFile(path.join(cwd, 'release-assets/SHA256SUMS.txt'), sums.join('\n') + '\n');
  const statePath = path.join(cwd, 'state.json');
  const state = { tag: null, release: null, calls: [], ...changes };
  if (state.tag === 'source') state.tag = sha;
  await fs.writeFile(statePath, JSON.stringify(state));
  const env = { ...process.env, PATH: `${path.join(cwd, 'bin')}:${process.env.PATH}`, MOCK_STATE: statePath, GH_TOKEN: 'offline-fixture', REPO: 'fixture/repo', TAG: 'v0.1.1', VERSION: '0.1.1', SOURCE_SHA: sha, PUSHED_OBJECT: sha, GITHUB_RUN_ID: '123', GITHUB_EVENT_NAME: 'workflow_dispatch', PREVIOUS_TAG: 'v0.1.0' };
  return { cwd, sha, publish: (event = 'workflow_dispatch', verifyOnly = 'false') => run('bash', [path.join(scripts, 'publish-release.sh')], { ...env, GITHUB_EVENT_NAME: event, VERIFY_ONLY: verifyOnly }), rollback: () => run('bash', [path.join(scripts, 'rollback-release-tag.sh')], env), state: async () => JSON.parse(await fs.readFile(statePath, 'utf8')) };
}
const options = { skip: process.platform !== 'linux' };
test('manual publish creates one tag and release with exact assets and commit-range notes', options, async t => {
  const f = await fixture(t); const result = f.publish(); assert.equal(result.status, 0, result.stderr);
  const state = await f.state(); assert.equal(state.tag, f.sha); assert.equal(state.release.draft, false); assert.equal(state.release.assets.length, 3);
  assert.match(state.notes, /new feature/); assert.doesNotMatch(state.notes, /previous feature/);
  assert.notEqual(f.publish().status, 0); assert.equal((await f.state()).release.draft, false);
});
test('manual publish refuses an already existing tag even when no release exists', options, async t => {
  const f = await fixture(t, { tag: 'source' }); assert.notEqual(f.publish().status, 0);
  const state = await f.state(); assert.equal(state.tag, f.sha); assert.equal(state.release, null);
});
test('tampered local artifact prevents any remote mutation', options, async t => {
  const f = await fixture(t); await fs.appendFile(path.join(f.cwd, 'release-assets/ForgeAI.exe'), 'changed');
  assert.notEqual(f.publish().status, 0); assert.deepEqual((await f.state()).calls, []);
});
for (const failure of ['upload', 'size', 'digest', 'missing-digest', 'not-uploaded']) {
  test(`${failure} failure removes own draft and manual tag`, options, async t => {
    const f = await fixture(t, { failure }); assert.notEqual(f.publish().status, 0);
    const state = await f.state(); assert.equal(state.tag, null); assert.equal(state.release, null);
  });
}
test('a moved tag cannot be published or removed by rollback', options, async t => {
  const f = await fixture(t, { failure: 'moved' }); assert.notEqual(f.publish().status, 0); assert.notEqual(f.rollback().status, 0);
  const state = await f.state(); assert.equal(state.tag, 'f'.repeat(40)); assert.equal(state.release, null);
});
test('tag-triggered failed upload can be rolled back, successful release is retained', options, async t => {
  const failed = await fixture(t, { tag: 'source', failure: 'upload' }); assert.notEqual(failed.publish('push').status, 0);
  assert.equal((await failed.state()).tag, failed.sha); assert.equal(failed.rollback().status, 0); assert.equal((await failed.state()).tag, null);
  const successful = await fixture(t, { tag: 'source' }); assert.equal(successful.publish('push').status, 0); assert.equal(successful.rollback().status, 0);
  assert.equal((await successful.state()).tag, successful.sha); assert.equal((await successful.state()).release.draft, false);
});

for (const variant of ['missing', 'duplicate', 'external', 'extra-file', 'symlink', 'hidden', 'empty']) {
  test(`invalid release manifest or asset (${variant}) fails before any remote mutation`, options, async t => {
    const f = await fixture(t);
    const assets = path.join(f.cwd, 'release-assets');
    const manifest = path.join(assets, 'SHA256SUMS.txt');
    const lines = (await fs.readFile(manifest, 'utf8')).trimEnd().split('\n');
    if (variant === 'missing') await fs.writeFile(manifest, lines[0] + '\n');
    if (variant === 'duplicate') await fs.appendFile(manifest, lines[0] + '\n');
    if (variant === 'external') await fs.appendFile(manifest, `${'0'.repeat(64)}  ../outside.exe\n`);
    if (variant === 'extra-file') await fs.writeFile(path.join(assets, 'extra.msi'), 'not in manifest');
    if (variant === 'symlink') { await fs.unlink(path.join(assets, 'ForgeAI.exe')); await fs.symlink('ForgeAI-debug.apk', path.join(assets, 'ForgeAI.exe')); }
    if (variant === 'hidden') await fs.writeFile(path.join(assets, '.extra'), 'unexpected');
    if (variant === 'empty') await fs.writeFile(path.join(assets, 'ForgeAI.exe'), '');
    assert.notEqual(f.publish().status, 0);
    assert.deepEqual((await f.state()).calls, []);
  });
}

// The publication script is a second independent gate even if a workflow job is misconfigured.
test('verify-only mode cannot create a tag or draft release', options, async t => {
  const f = await fixture(t);
  assert.notEqual(f.publish('workflow_dispatch', 'true').status, 0);
  const state = await f.state();
  assert.deepEqual(state.calls, []);
  assert.equal(state.tag, null);
  assert.equal(state.release, null);
});
