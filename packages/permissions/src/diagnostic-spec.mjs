// Shared fixed command vocabulary. Model data selects an identifier only, never
// an executable, an argument, a working directory, or an environment variable.
const commands = Object.freeze({
  git_version: Object.freeze(['/usr/bin/git', '--version']),
  python_version: Object.freeze(['/usr/bin/python3', '-I', '-S', '--version']),
  architecture: Object.freeze(['/usr/bin/uname', '-m']),
});
export function diagnosticSpec(id) {
  if (typeof id !== 'string' || !Object.hasOwn(commands, id)) throw new Error('AGENT_TOOL_UNAVAILABLE');
  const [executable, ...args] = commands[id];
  return { executable, args, cwd: '/', risk: 'dangerous', timeoutMs: 5000 };
}
