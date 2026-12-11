import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { diagnosticSpec } from './diagnostic-spec.mjs';
import { boundedText } from './bounded-text.mjs';

// Only the fixed, system-installed diagnostic binaries may run. This is not a
// sandbox for arbitrary commands, project code, package scripts or interpreters.
// The OS installation and its administrator are part of the trust boundary.
export async function runDiagnostic(id, signal) {
  if (process.platform !== 'linux') throw new Error('PLATFORM_UNSUPPORTED');
  const spec = diagnosticSpec(id);
  signal?.throwIfAborted();
  const actual = await realpath(spec.executable);
  if (dirname(actual) !== '/usr/bin') throw new Error('UNTRUSTED_EXECUTABLE');
  for (const name of [actual, dirname(actual), '/usr', '/']) {
    const info = await stat(name);
    if (info.uid !== 0 || (info.mode & 0o022) !== 0 || (name === actual ? !info.isFile() : !info.isDirectory())) throw new Error('UNTRUSTED_EXECUTABLE');
  }
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(actual, spec.args, {
      cwd: spec.cwd, shell: false, windowsHide: true,
      env: { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', HOME: '/nonexistent' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = [];
    let size = 0;
    let failure;
    const stop = reason => {
      failure ??= reason;
      child.kill('SIGKILL');
    };
    const cancel = () => stop('AGENT_CANCELLED');
    const timer = setTimeout(() => stop('COMMAND_TIMEOUT'), spec.timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const capture = chunk => {
      if (failure) return;
      size += chunk.length;
      if (size > 65536) { output = []; stop('COMMAND_OUTPUT_LIMIT'); return; }
      output.push(chunk);
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    child.once('error', () => { failure ??= 'COMMAND_START_FAILED'; });
    child.once('close', (code, termSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (failure || termSignal || code === null) { reject(new Error(failure ?? 'COMMAND_FAILED')); return; }
      resolve({ exitCode: code, output: boundedText(Buffer.concat(output).toString('utf8'), 4096) });
    });
  });
}
