// Portable, strictly bounded command vocabulary. A model never supplies shell
// syntax to the host, a mount, host cwd, environment, executable path or limit.
import { utf8Length } from './bounded-text.mjs';
const programs = new Set(['python3', 'node', 'nodejs', 'npm', 'git', 'bash', 'sh', 'make', 'gcc', 'g++', 'clang', 'clang++', 'java', 'javac', 'cargo', 'rustc', 'go', 'grep', 'rg', 'cat', 'ls', 'wc', 'head', 'tail', 'sort', 'diff', 'sed', 'awk', 'find', 'cut', 'tr', 'file', 'jq', 'printf']);
const fail = () => { throw new Error('AGENT_INVALID_RESPONSE'); };
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
function validText(value) {
  if (typeof value !== 'string' || utf8Length(value) > 2048) return false;
  return Array.from(value).every(point => {
    const code = point.codePointAt(0);
    return code >= 32 && !(code >= 127 && code <= 159) && !(code >= 0xd800 && code <= 0xdfff) && code !== 0x061c && code !== 0x200e && code !== 0x200f && !(code >= 0x2028 && code <= 0x202e) && !(code >= 0x2066 && code <= 0x2069);
  });
}
function validPath(value) {
  return validText(value) && value.length > 0 && utf8Length(value) <= 1024 && !value.includes('\\') && !value.includes(':') && value.split('/').length <= 32 && value.split('/').every(part => part && part !== '.' && part !== '..' && !/[. ]$/.test(part) && utf8Length(part) <= 255);
}
export function parseSandboxCommand(value) {
  if (!exact(value, ['tool', 'argv', 'files']) || value.tool !== 'run_command' || !Array.isArray(value.argv) || value.argv.length < 1 || value.argv.length > 16 || !programs.has(value.argv[0]) || !Array.from(value.argv).every(validText) || value.argv.some(arg => arg.length === 0) || utf8Length(JSON.stringify(value.argv)) > 4096 || !Array.isArray(value.files) || value.files.length < 1 || value.files.length > 8) fail();
  const paths = new Set();
  const files = Array.from(value.files, file => {
    if (!exact(file, ['path', 'hash']) || !validPath(file.path) || typeof file.hash !== 'string' || !/^[a-f0-9]{64}$/.test(file.hash) || paths.has(file.path)) fail();
    paths.add(file.path);
    return { path: file.path, hash: file.hash };
  });
  return { tool: 'run_command', argv: [...value.argv], files };
}
// Feed the existing command scanner a reversible shell-quoted representation.
// This text is NEVER executed by a shell; only argv is passed to the sandbox.
export function sandboxCommandText(argv) {
  return argv.map(arg => `'${arg.replaceAll("'", "'\\''")}'`).join(' ');
}
export function sandboxReview(action) {
  const command = parseSandboxCommand(action);
  return { ...command, risk: 'dangerous', cwd: '/workspace', network: false, workspaceWritable: false, timeoutMs: 15000, scratchBytes: 16777216, systemPrograms: '/usr/bin' };
}
