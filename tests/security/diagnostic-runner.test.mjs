import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagnosticSpec } from '../../packages/permissions/src/diagnostic-spec.mjs';
import { runDiagnostic } from '../../packages/permissions/src/diagnostic-runner.mjs';
import { parseReadAgentResponse, parseEditAgentResponse, runDiagnosticAgent } from '../../packages/permissions/src/read-agent-protocol.mjs';
import { runLocalEditAgent } from '../../packages/permissions/src/local-edit-agent.mjs';
import { verifyAuditLog } from '../../packages/permissions/src/index.mjs';
const command = JSON.stringify({ tool: 'run_command', diagnostic: 'architecture' });
const linux = process.platform === 'linux';
test('fixed diagnostics cannot take arbitrary executable, arguments, or paths', async () => {
  const spec = diagnosticSpec('python_version');
  assert.deepEqual(spec.args, ['-I', '-S', '--version']);
  spec.args.push('-c');
  assert.deepEqual(diagnosticSpec('python_version').args, ['-I', '-S', '--version']);
  for (const id of ['__proto__', 'constructor', 'sh', '/usr/bin/git', '', null]) assert.throws(() => diagnosticSpec(id));
  assert.throws(() => parseReadAgentResponse(command), /AGENT_TOOL_UNAVAILABLE/);
  assert.throws(() => parseEditAgentResponse(command), /AGENT_TOOL_UNAVAILABLE/);
  await assert.rejects(runDiagnosticAgent({ prompt: 'Check', request: async () => JSON.stringify({ tool: 'run_command', diagnostic: 'architecture', args: ['--help'] }), audit: async () => {}, approve: async () => { throw Error('must not approve'); }, tools: {} }, async () => {}, async () => { throw Error('must not execute'); }), /AGENT_INVALID_RESPONSE/);
});
test('real subprocess diagnostics are bounded and cancellation is honored', { skip: !linux }, async () => {
  const result = await runDiagnostic('architecture');
  assert.equal(result.exitCode, 0);
  assert.match(result.output, /^[a-zA-Z0-9_]+\n?$/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(runDiagnostic('architecture', controller.signal), { name: 'AbortError' });
});
test('diagnostic opt-in, exact approval, and durable audit integrate into the actual local agent', { skip: !linux }, async t => {
  const base = await mkdtemp(join(tmpdir(), 'forge-diagnostics-'));
  const previous = process.env.HOME;
  process.env.HOME = base;
  t.after(async () => { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await rm(base, { recursive: true, force: true }); });
  const root = join(base, 'repo'); await mkdir(root);
  let logPath, requests, approvals;
  const run = (diagnostics, allow) => {
    requests = 0; approvals = 0;
    return runLocalEditAgent({ root, diagnostics, prompt: 'Identify architecture', confirmWorkspace: async () => true,
      auditReady: path => { logPath = path; }, approve: async action => { approvals++; assert.deepEqual(action, JSON.parse(command)); return allow; },
      reviewHunk: async () => false, reviewUndo: async () => false, confirmExport: async () => false,
      request: async req => { if (++requests === 1) return command; assert.match(req.messages.at(-1).content, /UNTRUSTED TOOL RESULT/); assert.match(req.messages.at(-1).content, /"exitCode":0/); return '{"final":"Checked"}'; },
    });
  };
  await assert.rejects(run(false, true), /AGENT_TOOL_UNAVAILABLE/); assert.equal(approvals, 0);
  await assert.rejects(run(true, false), /AGENT_ACTION_DENIED/); assert.equal(requests, 1);
  assert.equal((await run(true, true)).answer, 'Checked'); assert.equal(approvals, 1);
  assert.equal((await verifyAuditLog(logPath)).valid, true);
  const events = (await readFile(logPath, 'utf8')).trim().split('\n').map(line => JSON.parse(line).event).filter(event => event.tool === 'run_command');
  assert.deepEqual(events.map(event => event.status), ['requested', 'approved', 'completed']);
  assert.ok(events.every(event => !Object.hasOwn(event, 'output')));
});
