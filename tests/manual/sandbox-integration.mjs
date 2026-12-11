// Run explicitly as a normal Linux user with distro-provided non-setuid bwrap.
// This is an actual isolation acceptance test, not a mock or a skipped CI suite.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSandboxAvailable, runSandboxCommand } from '../../packages/permissions/src/sandbox-runner.mjs';
await assertSandboxAvailable();
const host = await mkdtemp(join(tmpdir(), 'forgeai-sandbox-check-'));
const server = createServer(socket => socket.destroy());
const secretKey = 'FORGEAI_SANDBOX_TEST_SECRET';
const oldValue = process.env[secretKey];
process.env[secretKey] = 'not-a-real-secret';
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  const secretPath = join(host, 'outside.txt');
  await writeFile(secretPath, 'outside-only');
  const source = [
    'import os, socket, pathlib',
    'assert not os.path.exists("/home")',
    'assert not os.path.exists("/etc/passwd")',
    `assert ${JSON.stringify(secretKey)} not in os.environ`,
    `assert not os.path.exists(${JSON.stringify(secretPath)})`,
    'assert pathlib.Path("data.txt").read_text() == "approved-only"',
    'try:', '  pathlib.Path("data.txt").write_text("bad")', 'except OSError:', '  pass', 'else:', '  raise AssertionError("workspace writable")',
    'try:', '  pathlib.Path("/new-file").write_text("bad")', 'except OSError:', '  pass', 'else:', '  raise AssertionError("root writable")',
    'pathlib.Path("/tmp/ok").write_text("scratch")',
    'try:', `  with socket.create_connection(("127.0.0.1", ${port}), timeout=1):`, '    raise AssertionError("host network reachable")', 'except OSError:', '  pass',
    'print("isolation-ok")',
  ].join('\n');
  const files = new Map([['test.py', source], ['data.txt', 'approved-only']]);
  for (const [name, content] of files) await writeFile(join(host, name), content);
  const manifest = [...files].map(([path, value]) => ({ path, hash: createHash('sha256').update(value).digest('hex') }));
  const read = path => readFile(join(host, path), 'utf8');
  const result = await runSandboxCommand({ tool: 'run_command', argv: ['python3', 'test.py'], files: manifest }, read);
  assert.equal(result.exitCode, 0, result.output);
  assert.match(result.output, /isolation-ok/);
  assert.equal(await read('data.txt'), 'approved-only');
  const abort = new AbortController();
  const running = runSandboxCommand({ tool: 'run_command', argv: ['python3', '-c', 'import time; time.sleep(60)'], files: manifest }, read, abort.signal);
  const timer = setTimeout(() => abort.abort(), 500);
  try { await assert.rejects(running, /AGENT_CANCELLED|abort/i); } finally { clearTimeout(timer); }
  console.log('Actual rootless sandbox acceptance passed.');
} finally {
  if (oldValue === undefined) delete process.env[secretKey]; else process.env[secretKey] = oldValue;
  if (server.listening) await new Promise(resolve => server.close(resolve));
  await rm(host, { recursive: true, force: true });
}
