import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createEditOverlay } from '../../packages/permissions/src/edit-overlay.mjs';
import { runLocalEditAgent } from '../../packages/permissions/src/local-edit-agent.mjs';
import { parseEditAgentResponse, parseReadAgentResponse } from '../../packages/permissions/src/read-agent-protocol.mjs';
import { verifyAuditLog } from '../../packages/permissions/src/index.mjs';
const digest = value => createHash('sha256').update(value).digest('hex');
const action = JSON.stringify({ tool: 'stage_edit', path: 'a.txt', expectedHash: digest('abc DEF ghi'), edits: [{ start: 0, end: 3, text: '123' }, { start: 8, end: 11, text: '789' }] });
test('edit parser remains isolated from read-only entry point', () => {
  assert.equal(parseEditAgentResponse(action).edits.length, 2);
  assert.throws(() => parseReadAgentResponse(action), /AGENT_TOOL_UNAVAILABLE/);
  for (const bad of [
    { tool: 'stage_edit', path: 'a.txt', edits: [{ start: 0, end: 1, text: 'x' }] },
    { tool: 'stage_edit', path: '../a.txt', expectedHash: digest('x'), edits: [{ start: 0, end: 1, text: 'x' }] },
    { tool: 'stage_edit', path: 'a', expectedHash: digest('x'), edits: [{ start: 2, end: 3, text: 'a' }, { start: 1, end: 2, text: 'b' }] },
    { tool: 'stage_edit', path: 'a', expectedHash: digest('x'), edits: [{ start: 0, end: 1, text: 'x', always: true }] },
    { tool: 'run_command', command: 'pwd' },
    { tool: 'export_copy', path: '/tmp' },
  ]) assert.throws(() => parseEditAgentResponse(JSON.stringify(bad)));
});
test('overlay CAS, invalid unicode, path checks, export review, original unchanged', async t => {
  const base = await mkdtemp(join(tmpdir(), 'forge-overlay-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  let original = 'old';
  const { adapter, trusted } = createEditOverlay({ read: async () => original, list: async () => ({ entries: [], truncated: false }) });
  assert.equal(await adapter.read('nested/a'), 'old');
  original = 'external'; // Overlay is a private snapshot, not an unsafe CAS over source.
  assert.equal(await adapter.compareAndSwap('nested/a', digest('external'), 'new'), false);
  await assert.rejects(adapter.compareAndSwap('nested/a', digest('old'), '\ud800'), /FILE_LIMIT/);
  assert.equal(await adapter.compareAndSwap('nested/a', digest('old'), 'new'), true);
  await assert.rejects(adapter.read('../x'), /INVALID_PATH/);
  const manifest = await trusted.changes();
  assert.equal(manifest.length, 1);
  await assert.rejects(trusted.exportCopy(base, []), /STALE_REVIEW/);
  await assert.rejects(trusted.exportCopy(base, manifest), /STALE_CONTENT/);
  original = 'old';
  const directory = await trusted.exportCopy(base, manifest);
  assert.equal(await readFile(join(directory, 'nested/a'), 'utf8'), 'new');
  assert.equal(original, 'old');
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  assert.equal((await stat(join(directory, 'nested/a'))).mode & 0o777, 0o600);
  await trusted.close();
  await assert.rejects(adapter.read('nested/a'), /WORKSPACE_CLOSED/);
});
test('real private edit session reviews hunks, exports only changed files and supports undo', { skip: process.platform !== 'linux' }, async t => {
  const base = await mkdtemp(join(tmpdir(), 'forge-edit-agent-'));
  const previous = process.env.HOME;
  process.env.HOME = base;
  t.after(async () => { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await rm(base, { recursive: true, force: true }); });
  const root = join(base, 'repo');
  await mkdir(root);
  await writeFile(join(root, 'a.txt'), 'abc DEF ghi');
  await writeFile(join(root, 'b.txt'), 'unchanged');
  let logPath, requests, hunkReviews, exports;
  const run = async options => {
    requests = 0; hunkReviews = []; exports = 0;
    return runLocalEditAgent({
      root, prompt: 'Edit copy', confirmWorkspace: async value => value === root,
      auditReady: path => { logPath = path; }, approve: async value => value.path === 'a.txt',
      reviewHunk: async hunk => { hunkReviews.push(hunk); return hunk.id === 1; },
      reviewUndo: async () => false, confirmExport: async value => { exports++; return value[0].path === 'a.txt'; },
      request: async req => { if (++requests === 1) return JSON.stringify({ tool: 'read_file', path: 'a.txt' }); if (requests === 2) { assert.match(req.messages.at(-1).content, /abc DEF ghi/); return action; } assert.match(req.messages.at(-1).content, /approvedHunks/); assert.doesNotMatch(req.messages.at(-1).content, /abc DEF/); return '{"final":"Edited copy"}'; },
      ...options,
    });
  };
  const output = await run();
  assert.equal(output.answer, 'Edited copy');
  assert.equal(hunkReviews.length, 2);
  assert.equal(exports, 1);
  assert.equal(await readFile(join(output.exported, 'a.txt'), 'utf8'), 'abc DEF 789');
  await assert.rejects(stat(join(output.exported, 'b.txt')), { code: 'ENOENT' });
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'abc DEF ghi');
  assert.equal((await verifyAuditLog(logPath)).valid, true);
  assert.doesNotMatch(await readFile(logPath, 'utf8'), /abc DEF/);
  assert.equal((await run({ reviewUndo: async () => true })).exported, null);
  assert.equal(exports, 0);
  assert.equal((await run({ confirmExport: async () => false })).exported, null);
  await assert.rejects(run({ approve: async () => false }), /AGENT_ACTION_DENIED/);
  assert.equal(hunkReviews.length, 0);
  await assert.rejects(run({ reviewHunk: async () => false }), /AGENT_ACTION_DENIED/);
  assert.equal(exports, 0);
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'abc DEF ghi');
});
