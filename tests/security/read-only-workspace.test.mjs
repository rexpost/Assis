import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openReadOnlyWorkspace } from '../../packages/permissions/src/read-only-workspace.mjs';

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'forge-readonly-'));
  const root = join(base, 'root');
  await mkdir(root);
  await mkdir(join(root, 'sub'));
  await writeFile(join(root, 'sub', 'a.txt'), 'سلام\nworld');
  await writeFile(join(base, 'secret.txt'), 'outside');
  await symlink(join(base, 'secret.txt'), join(root, 'escape'));
  await symlink(base, join(root, 'outside'));
  const workspace = await openReadOnlyWorkspace(root);
  t.after(async () => { await workspace.close(); await rm(base, { recursive: true, force: true }); });
  return { base, root, workspace };
}
const linux = { skip: process.platform !== 'linux' };
test('descriptor-rooted read and bounded directory listing', linux, async t => {
  const { workspace } = await fixture(t);
  assert.equal(await workspace.read('sub/a.txt'), 'سلام\nworld');
  assert.deepEqual(await workspace.list('.'), { entries: [{ name: 'sub', kind: 'directory' }], truncated: false });
  assert.equal(workspace.write, undefined);
  assert.equal(workspace.compareAndSwap, undefined);
  await assert.rejects(workspace.read('sub/a.txt', 2), /FILE_LIMIT/);
  await assert.rejects(workspace.read('sub'), /NOT_REGULAR_FILE/);
});
test('traversal, absolute paths and symlink components are rejected', linux, async t => {
  const { workspace } = await fixture(t);
  for (const path of ['../secret.txt', '/etc/passwd', 'sub/../escape', 'C:/Windows', 'sub\\a.txt', 'escape', 'outside/secret.txt']) {
    await assert.rejects(workspace.read(path));
  }
  await assert.rejects(workspace.list('outside'));
});
test('root rename and replacement do not redirect the capability', linux, async t => {
  const { base, root, workspace } = await fixture(t);
  await rename(root, join(base, 'original'));
  await mkdir(root);
  await symlink(base, join(root, 'sub'));
  assert.equal(await workspace.read('sub/a.txt'), 'سلام\nworld');
  await workspace.close();
  await assert.rejects(workspace.read('sub/a.txt'), /WORKSPACE_CLOSED/);
});
test('binary, changed versions and directory caps', linux, async t => {
  const { root, workspace } = await fixture(t);
  const first = await workspace.readVersioned('sub/a.txt');
  await writeFile(join(root, 'sub', 'a.txt'), 'new');
  const second = await workspace.readVersioned('sub/a.txt');
  assert.notEqual(first.version, second.version);
  await writeFile(join(root, 'sub', 'bad'), Buffer.from([255, 0]));
  await assert.rejects(workspace.read('sub/bad'), /NOT_TEXT/);
  assert.equal((await workspace.list('sub', 1)).truncated, true);
});
