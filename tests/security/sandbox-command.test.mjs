import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, rm, stat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectCommand } from '../../packages/permissions/src/index.mjs';
import { parseSandboxCommand, sandboxCommandText, sandboxReview } from '../../packages/permissions/src/sandbox-command.mjs';
import { createSandboxSnapshot, sandboxArguments, assertSandboxAvailable, runSandboxCommand } from '../../packages/permissions/src/sandbox-runner.mjs';
import { runReadAgent, runEditAgent, runDiagnosticAgent, runSandboxAgent } from '../../packages/permissions/src/read-agent-protocol.mjs';
import { rangedRead } from '../../packages/permissions/src/tool-output.mjs';
const text = 'print(42)\n';
const hash = createHash('sha256').update(text).digest('hex');
const action = { tool: 'run_command', argv: ['python3', 'src/test.py'], files: [{ path: 'src/test.py', hash }] };
const read = { tool: 'read_file', path: 'src/test.py', start: 1, count: 10 };
const invalid = value => assert.throws(() => parseSandboxCommand(value), /AGENT_INVALID_RESPONSE/);
test('sandbox command has exact schema, bounded arguments and reviewed distinct relative file versions', () => {
  assert.deepEqual(parseSandboxCommand(action), action);
  for (const value of [
    { ...action, argv: ['/bin/sh'] }, { ...action, argv: ['sudo', 'python3'] }, { ...action, argv: ['python3', 'x'.repeat(2049)] },
    { ...action, argv: ['python3', String.fromCharCode(10)] }, { ...action, argv: ['python3', '\u202eabc'] },
    { ...action, argv: ['python3', '\ud800'] }, { ...action, argv: ['python3', ...Array(16).fill('a')] },
    { ...action, files: [] }, { ...action, files: [...action.files, ...action.files] }, { ...action, files: [{ path: '../x', hash }] },
    { ...action, files: [{ path: '/x', hash }] }, { ...action, files: [{ path: 'C:/x', hash }] }, { ...action, files: [{ path: 'x', hash: 'bogus' }] },
    { ...action, cwd: '/home' }, { ...action, env: { TOKEN: 'x' } }, { ...action, mount: '/' }, { ...action, diagnostic: 'architecture' },
  ]) invalid(value);
  const detail = sandboxReview(action);
  assert.equal(detail.network, false); assert.equal(detail.workspaceWritable, false); assert.equal(detail.risk, 'dangerous');
  assert.equal(detail.cwd, '/workspace'); assert.equal(detail.timeoutMs, 15000);
  const argv = ['python3', '-c', 'print("a\'b; $HOME")'];
  assert.deepEqual(inspectCommand(sandboxCommandText(argv)).segments, [argv]);
});
test('sandbox invocation pins isolation, readonly mounts, environment and limits; no shell interpolation', () => {
  const args = sandboxArguments('/private/snapshot', '/usr/bin/python3.13', ['-c', 'print("$HOME")']);
  assert.deepEqual(args.slice(-4), ['--', '/usr/bin/python3.13', '-c', 'print("$HOME")']);
  for (const option of ['--unshare-user', '--disable-userns', '--unshare-pid', '--unshare-net', '--unshare-ipc', '--unshare-uts', '--die-with-parent', '--new-session', '--clearenv', '--cap-drop', '--remount-ro', '--cpu=12', '--nproc=128', '--core=0']) assert.ok(args.includes(option), option);
  const mounts = args.flatMap((arg, index) => arg === '--ro-bind' || arg === '--ro-bind-try' ? [[args[index + 1], args[index + 2]]] : []);
  assert.deepEqual(mounts, [['/usr/bin', '/usr/bin'], ['/usr/lib', '/usr/lib'], ['/usr/share', '/usr/share'], ['/usr/lib64', '/usr/lib64'], ['/private/snapshot', '/workspace']]);
  assert.equal(args.includes('--bind'), false); assert.equal(args.includes('--share-net'), false); assert.equal(args.includes('--not-a-security-boundary'), false);
});
test('snapshot copies only exact approved bytes, permissions private, stale hash fails before a command', async t => {
  const snapshot = await createSandboxSnapshot(action, async (path, max) => { assert.equal(path, 'src/test.py'); assert.equal(max, 262144); return text; });
  t.after(() => rm(snapshot, { recursive: true, force: true }));
  assert.deepEqual(await readdir(snapshot), ['src']);
  assert.equal(await readFile(join(snapshot, 'src/test.py'), 'utf8'), text);
  if (process.platform !== 'win32') {
    assert.equal((await stat(snapshot)).mode & 0o777, 0o700);
    assert.equal((await stat(join(snapshot, 'src/test.py'))).mode & 0o777, 0o600);
  }
  await assert.rejects(createSandboxSnapshot(action, async () => 'changed'), /STALE_CONTENT/);
  const conflicting = { ...action, files: [{ path: 'src', hash }, ...action.files] };
  await assert.rejects(createSandboxSnapshot(conflicting, async () => text));
});
function fixture(replies, allowed = true) {
  const events = [], approvals = [], executions = [], reads = [];
  const options = { prompt: 'Test source', request: async () => JSON.stringify(replies.shift()), approve: async item => { approvals.push(item); return item.tool !== 'run_command' || allowed; }, tools: { read: async (path, range) => { reads.push(path); return rangedRead(text, range); } }, audit: async event => { events.push(event); } };
  return { options, events, approvals, executions, reads, run: () => runSandboxAgent(options, async () => { throw Error('unexpected edit'); }, async item => { executions.push(item); return { exitCode: 0, output: '42' }; }) };
}
test('sandbox opt-in protocol requires observed file versions and a separate exact approval', async () => {
  const f = fixture([read, action, { final: 'Done' }]);
  assert.equal(await f.run(), 'Done');
  assert.deepEqual(f.executions, [action]);
  assert.deepEqual(f.approvals[1], action);
  assert.deepEqual(f.events.filter(item => item.tool === 'run_command').map(item => item.status), ['requested', 'approved', 'completed']);
  assert.doesNotMatch(JSON.stringify(f.events), /test.py|python3/);
  for (const bad of [[action], [read, { ...action, files: [{ path: read.path, hash: '0'.repeat(64) }] }]]) {
    const g = fixture(bad); await assert.rejects(g.run(), /STALE_CONTENT/); assert.equal(g.executions.length, 0);
  }
  const denied = fixture([read, action], false); await assert.rejects(denied.run(), /AGENT_ACTION_DENIED/); assert.equal(denied.executions.length, 0);
});
test('ordinary read/edit/diagnostic modes cannot invoke sandbox commands', async () => {
  for (const run of [options => runReadAgent(options), options => runEditAgent(options, async () => ({})), options => runDiagnosticAgent(options, async () => ({}), async () => ({}))]) {
    const f = fixture([action]); await assert.rejects(run(f.options)); assert.equal(f.approvals.length, 0);
  }
});
test('missing or disallowed isolation never invokes a reader or falls back to a host process', async () => {
  let available = true;
  try { await assertSandboxAvailable(); } catch { available = false; }
  // Normal CI tests the fail-closed platform branch without requiring privilege
  // changes. The separate explicit integration script tests actual namespaces.
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runSandboxCommand(action, async () => { throw Error('unexpected read'); }, controller.signal), { name: 'AbortError' });
  if (!available) await assert.rejects(runSandboxCommand(action, async () => { throw Error('unexpected read'); }), /SANDBOX_UNAVAILABLE/);
});
