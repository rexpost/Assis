// Rootless Bubblewrap only. Never fall back to a host process if isolation is
// unavailable. The system installation, kernel and host administrator are trusted.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, realpath, stat, readlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { boundedText } from './bounded-text.mjs';
import { parseSandboxCommand } from './sandbox-command.mjs';
import { checkedEditText } from './text-edits.mjs';
const fail = code => { throw new Error(code); };
const digest = value => createHash('sha256').update(value).digest('hex');
const baseEnv = Object.freeze({ PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: '/nonexistent' });
const BWRAP = '/usr/bin/bwrap';
const PRLIMIT = '/usr/bin/prlimit';
const MAX_FILE = 262144;
async function trustedProgram(path, allowSystemLinks = false) {
  const actual = await realpath(path);
  const allowed = allowSystemLinks ? ['/usr/bin/', '/usr/lib/', '/usr/lib64/', '/usr/share/'] : ['/usr/bin/'];
  if (!allowed.some(prefix => actual.startsWith(prefix))) fail('SANDBOX_UNAVAILABLE');
  for (let item = actual; ; item = dirname(item)) {
    const info = await stat(item);
    if (info.uid !== 0 || (info.mode & 0o022) !== 0 || (item === actual ? !info.isFile() || (info.mode & 0o6000) !== 0 : !info.isDirectory())) fail('SANDBOX_UNAVAILABLE');
    if (item === '/') break;
  }
  return actual;
}
async function requireSandboxPrograms() {
  if (process.platform !== 'linux' || typeof process.getuid !== 'function' || process.getuid() === 0) fail('SANDBOX_UNAVAILABLE');
  try { await trustedProgram(BWRAP); await trustedProgram(PRLIMIT); }
  catch { fail('SANDBOX_UNAVAILABLE'); }
}
// No host home, project root, /etc, /run, /sys, sockets, or local installation
// prefix is mounted. These system directories are root-administered dependencies.
export function sandboxArguments(snapshot, executable, args) {
  return [
    '--as=2147483648', '--cpu=12', '--fsize=8388608', '--nofile=128', '--nproc=128', '--core=0', '--', BWRAP,
    '--unshare-user', '--disable-userns', '--unshare-pid', '--unshare-net', '--unshare-ipc', '--unshare-uts',
    '--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--clearenv',
    '--ro-bind', '/usr/bin', '/usr/bin', '--ro-bind', '/usr/lib', '/usr/lib', '--ro-bind', '/usr/share', '/usr/share',
    '--ro-bind-try', '/usr/lib64', '/usr/lib64', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--proc', '/proc', '--remount-ro', '/proc', '--dev', '/dev', '--remount-ro', '/dev',
    '--size', '16777216', '--tmpfs', '/tmp', '--dir', '/tmp/home',
    '--ro-bind', snapshot, '/workspace', '--chdir', '/workspace', '--remount-ro', '/',
    '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/tmp/home', '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'LC_ALL', 'C.UTF-8', '--setenv', 'PYTHONDONTWRITEBYTECODE', '1',
    '--', executable, ...args,
  ];
}
export async function createSandboxSnapshot(action, read) {
  const command = parseSandboxCommand(action);
  const root = await mkdtemp(join(tmpdir(), 'forgeai-sandbox-'));
  try {
    // Never use an existing source directory as a mount. Only reviewed, bounded
    // bytes are copied, and an external modification cannot substitute new bytes.
    for (const file of command.files) {
      const text = checkedEditText(await read(file.path, MAX_FILE), MAX_FILE);
      if (digest(text) !== file.hash) fail('STALE_CONTENT');
      const destination = join(root, file.path);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, text, { flag: 'wx', mode: 0o600, encoding: 'utf8' });
    }
    return root;
  } catch (error) { await rm(root, { recursive: true, force: true }); throw error; }
}
function spawnBounded(snapshot, executable, args, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(PRLIMIT, sandboxArguments(snapshot, executable, args), { cwd: '/', shell: false, env: baseEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = [], size = 0, failure;
    const stop = reason => { failure ??= reason; child.kill('SIGKILL'); };
    const cancel = () => stop('AGENT_CANCELLED');
    const timer = setTimeout(() => stop('COMMAND_TIMEOUT'), 15000);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const capture = chunk => {
      if (failure) return;
      size += chunk.length;
      if (size > 65536) { output = []; stop('COMMAND_OUTPUT_LIMIT'); return; }
      output.push(chunk);
    };
    child.stdout.on('data', capture); child.stderr.on('data', capture);
    child.once('error', () => { failure ??= 'COMMAND_START_FAILED'; });
    child.once('close', (code, termSignal) => {
      clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      if (failure || termSignal || code === null) { reject(new Error(failure ?? 'COMMAND_FAILED')); return; }
      // A nonzero exit includes sandbox setup failures; it is not evidence that
      // the requested program ran. Output from either boundary is untrusted.
      resolve({ exitCode: code, output: boundedText(Buffer.concat(output).toString('utf8'), 4096) });
    });
  });
}

// Fail closed even when a bwrap executable exists but namespaces are disabled
// or its setup does not match the expected boundary. The fixed, trusted probe
// uses no project or model data; it must succeed before any requested command.
export async function assertSandboxAvailable(signal) {
  signal?.throwIfAborted();
  await requireSandboxPrograms();
  let snapshot;
  try {
    const python = await trustedProgram('/usr/bin/python3', true);
    const namespaces = ['user', 'pid', 'net', 'mnt', 'ipc', 'uts'];
    const hostIds = await Promise.all(namespaces.map(name => readlink(`/proc/self/ns/${name}`)));
    snapshot = await mkdtemp(join(tmpdir(), 'forgeai-sandbox-probe-'));
    await writeFile(join(snapshot, 'probe.txt'), 'forgeai-probe', { flag: 'wx', mode: 0o600 });
    const code = [
      'import os, pathlib',
      `assert all(os.readlink("/proc/self/ns/"+name) != host for name,host in zip(${JSON.stringify(namespaces)},${JSON.stringify(hostIds)}))`,
      'status=dict(line.split(":",1) for line in pathlib.Path("/proc/self/status").read_text().splitlines() if ":" in line)',
      'assert int(status["CapEff"].strip(),16)==0',
      'assert status["NoNewPrivs"].strip()=="1"',
      'assert os.environ.get("HOME")=="/tmp/home" and "APP_API_KEY" not in os.environ',
      'assert not any(os.path.exists(p) for p in ("/home","/etc/passwd","/run","/sys","/usr/local"))',
      'assert pathlib.Path("probe.txt").read_text()=="forgeai-probe"',
      'def readonly(path):', '  try:', '    pathlib.Path(path).write_text("no")', '  except OSError:', '    return', '  raise AssertionError("writable boundary")',
      'readonly("probe.txt")', 'readonly("/new-file")',
      'pathlib.Path("/tmp/probe").write_text("scratch")', 'print("forgeai-sandbox-ok")',
    ].join('\n');
    const result = await spawnBounded(snapshot, python, ['-I', '-S', '-c', code], signal);
    if (result.exitCode !== 0 || result.output.trim() !== 'forgeai-sandbox-ok') fail('SANDBOX_UNAVAILABLE');
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && error.message === 'AGENT_CANCELLED') throw error;
    fail('SANDBOX_UNAVAILABLE');
  } finally { if (snapshot) await rm(snapshot, { recursive: true, force: true }); }
}

export async function runSandboxCommand(action, read, signal) {
  const command = parseSandboxCommand(action);
  signal?.throwIfAborted();
  await assertSandboxAvailable(signal);
  let executable;
  try { executable = await trustedProgram(`/usr/bin/${command.argv[0]}`, true); }
  catch { fail('SANDBOX_UNAVAILABLE'); }
  signal?.throwIfAborted();
  const snapshot = await createSandboxSnapshot(command, async (...args) => { signal?.throwIfAborted(); return read(...args); });
  try { return await spawnBounded(snapshot, executable, command.argv.slice(1), signal); }
  finally { await rm(snapshot, { recursive: true, force: true }); }
}
