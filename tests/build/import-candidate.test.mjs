import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const sourceScript = fileURLToPath(new URL('../../scripts/import-candidate.sh', import.meta.url));
const options = { skip: process.platform !== 'linux' };
async function fixture(t, mismatch = false) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-import-'));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const target = path.join(folder, 'target');
  const candidate = path.join(folder, 'candidate');
  const remote = path.join(folder, 'origin.git');
  await fs.mkdir(target); await fs.mkdir(candidate);
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  for (const [repo, branch] of [[target, 'main'], [candidate, 'final-candidate']]) {
    git(repo, 'init', '-q', '-b', branch);
    git(repo, 'config', 'user.name', 'Import fixture');
    git(repo, 'config', 'user.email', 'fixture@example.invalid');
    await fs.writeFile(path.join(repo, 'README.md'), mismatch && repo === candidate ? 'different\n' : 'shared base\n');
    git(repo, 'add', '.'); git(repo, 'commit', '-qm', branch + ' root');
  }
  const original = git(target, 'rev-parse', 'HEAD');
  const snapshot = git(candidate, 'rev-parse', 'HEAD');
  git(folder, 'clone', '-q', '--bare', target, remote);
  git(target, 'remote', 'add', 'origin', remote);
  const script = (await fs.readFile(sourceScript, 'utf8'))
    .replace(/^original=[a-f0-9]+$/m, 'original=' + original)
    .replace(/^snapshot=[a-f0-9]+$/m, 'snapshot=' + snapshot)
    .replace('https://github.com/rexpost/Assis|', remote + '|');
  const scripts = path.join(candidate, 'scripts');
  await fs.mkdir(scripts);
  const entry = path.join(scripts, 'import-candidate.sh');
  await fs.writeFile(entry, script, { mode: 0o755 });
  git(candidate, 'add', '.'); git(candidate, 'commit', '-qm', 'candidate import script');
  await fs.writeFile(path.join(candidate, 'feature.txt'), 'new feature\n');
  git(candidate, 'add', '.'); git(candidate, 'commit', '-qm', 'new feature');
  const run = (...args) => spawnSync('bash', [entry, target, ...args], { cwd: candidate, encoding: 'utf8' });
  return { target, candidate, remote, git, original, run };
}

test('candidate import preserves original ancestry, tree and commit count with non-force push', options, async t => {
  const f = await fixture(t);
  const result = f.run('--push');
  assert.equal(result.status, 0, result.stderr);
  const head = f.git(f.target, 'rev-parse', 'HEAD');
  assert.equal(f.git(f.target, 'rev-parse', 'HEAD^{tree}'), f.git(f.candidate, 'rev-parse', 'HEAD^{tree}'));
  assert.equal(f.git(f.target, 'rev-list', '--count', f.original + '..HEAD'), '2');
  assert.equal(f.git(f.target, 'merge-base', f.original, head), f.original);
  assert.equal(f.git(f.remote, 'rev-parse', 'refs/heads/main'), head);
  assert.equal(f.git(f.target, 'branch', '--show-current'), 'main');
  assert.equal(f.git(f.target, 'status', '--porcelain'), '');
});
test('candidate import refuses a changed base tree without changing main', options, async t => {
  const f = await fixture(t, true);
  const result = f.run('--push');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Source snapshot does not match/);
  assert.equal(f.git(f.remote, 'rev-parse', 'refs/heads/main'), f.original);
  assert.equal(f.git(f.target, 'rev-parse', 'HEAD'), f.original);
});
test('candidate import refuses a main that has moved', options, async t => {
  const f = await fixture(t);
  f.git(f.target, 'commit', '--allow-empty', '-qm', 'main moved');
  f.git(f.target, 'push', 'origin', 'main');
  const head = f.git(f.target, 'rev-parse', 'HEAD');
  const result = f.run('--push');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Main has changed/);
  assert.equal(f.git(f.remote, 'rev-parse', 'refs/heads/main'), head);
  assert.equal(f.git(f.target, 'rev-parse', 'HEAD'), head);
});
