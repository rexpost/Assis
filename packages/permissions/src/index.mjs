import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const PERMISSION_MODES = Object.freeze(['plan', 'ask', 'auto-edit', 'auto-all']);
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const SECRET_KEY = /(api.?key|token|secret|password|authorization|cookie|credential)/i;
const SECRET_VALUE = /\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*|((?:sk|rk|pk)-[A-Za-z0-9_-]{12,})/gi;

export class SecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SecurityError';
    this.code = code;
  }
}

function inside(root, target, caseInsensitive = process.platform === 'win32') {
  const a = caseInsensitive ? root.toLowerCase() : root;
  const b = caseInsensitive ? target.toLowerCase() : target;
  const rel = path.relative(a, b);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

function validatePathText(input) {
  if (typeof input !== 'string' || input.length === 0) throw new SecurityError('INVALID_PATH', 'A non-empty path is required.');
  if (input.includes('\0')) throw new SecurityError('INVALID_PATH', 'NUL bytes are not allowed in paths.');
  if (/^(\\\\|\/\/|\\\\\?\\|\\\\\.\\)/.test(input)) throw new SecurityError('UNC_PATH', 'UNC and device paths are not allowed.');
  if (/^[a-zA-Z]:/.test(input) && !/^[a-zA-Z]:[\\/]/.test(input)) throw new SecurityError('DRIVE_RELATIVE_PATH', 'Drive-relative paths are not allowed.');
  if (/^[a-zA-Z]:[\\/]/.test(input) && process.platform !== 'win32') {
    throw new SecurityError('FOREIGN_ABSOLUTE_PATH', 'Windows absolute paths are not accepted on this platform.');
  }
  const isWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(input);
  const normalizedSeparators = input.replaceAll('\\', '/');
  const segments = normalizedSeparators.split('/');
  for (const [index, segment] of segments.entries()) {
    if (!segment || segment === '.') continue;
    // The colon in a Windows drive root (for example, C:/) is not an NTFS
    // alternate data stream. Colons in every other component remain blocked.
    if (isWindowsAbsolute && index === 0 && /^[a-zA-Z]:$/.test(segment)) continue;
    if (segment === '..') throw new SecurityError('PATH_TRAVERSAL', 'Parent traversal is not allowed.');
    if (segment.includes(':')) throw new SecurityError('ALTERNATE_DATA_STREAM', 'Alternate data stream syntax is not allowed.');
    if (/[. ]$/.test(segment)) throw new SecurityError('AMBIGUOUS_PATH', 'Path components ending in dots or spaces are not allowed.');
    if (WINDOWS_RESERVED.test(segment)) throw new SecurityError('WINDOWS_RESERVED_NAME', `Reserved Windows path component: ${segment}`);
  }
}

async function caseResolve(parent, name, enabled) {
  if (!enabled) return path.join(parent, name);
  let entries;
  try { entries = await fs.readdir(parent); }
  catch (error) {
    if (error?.code === 'ENOENT') return path.join(parent, name);
    throw error;
  }
  const matches = entries.filter((entry) => entry.toLocaleLowerCase('en-US') === name.toLocaleLowerCase('en-US'));
  if (matches.length > 1) throw new SecurityError('CASE_COLLISION', `Ambiguous case-insensitive path component: ${name}`);
  if (matches.length === 1) return path.join(parent, matches[0]);
  return path.join(parent, name);
}

/**
 * Resolve a workspace-relative path and check every existing component after symlink resolution.
 * This is a policy-layer check, not a race-free OS capability: native adapters must still use
 * directory handles/openat-style APIs and re-check at the point of use.
 */
export async function resolveWorkspacePath(workspaceRoot, requestedPath, options = {}) {
  validatePathText(requestedPath);
  const caseInsensitive = options.caseInsensitive ?? (process.platform === 'win32' || process.platform === 'darwin');
  const root = await fs.realpath(workspaceRoot);
  const rootStat = await fs.stat(root);
  if (!rootStat.isDirectory()) throw new SecurityError('INVALID_ROOT', 'Workspace root must be a directory.');

  const isPlatformAbsolute = path.isAbsolute(requestedPath);
  const isWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(requestedPath);
  if (isWindowsAbsolute && process.platform !== 'win32') {
    throw new SecurityError('FOREIGN_ABSOLUTE_PATH', 'Windows absolute paths are not accepted on this platform.');
  }
  let lexical;
  if (isPlatformAbsolute) {
    lexical = path.resolve(requestedPath);
    if (!inside(root, lexical, caseInsensitive)) throw new SecurityError('OUTSIDE_WORKSPACE', 'Absolute path is outside the workspace.');
  } else {
    lexical = path.resolve(root, requestedPath);
    if (!inside(root, lexical, caseInsensitive)) throw new SecurityError('OUTSIDE_WORKSPACE', 'Path is outside the workspace.');
  }

  const relative = path.relative(root, lexical);
  const parts = relative ? relative.split(path.sep) : [];
  let current = root;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    current = await caseResolve(current, part, caseInsensitive);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) {
        current = await fs.realpath(current);
        if (!inside(root, current, caseInsensitive)) {
          throw new SecurityError('SYMLINK_ESCAPE', 'A symlink or junction resolves outside the workspace.');
        }
      } else {
        current = await fs.realpath(current);
        if (!inside(root, current, caseInsensitive)) throw new SecurityError('OUTSIDE_WORKSPACE', 'Resolved path is outside the workspace.');
      }
    } catch (error) {
      if (error instanceof SecurityError) throw error;
      if (error?.code === 'ENOENT') {
        // Remaining components do not exist yet. They were already validated lexically.
        const remaining = parts.slice(index + 1);
        current = path.resolve(current, ...remaining);
        if (!inside(root, current, caseInsensitive)) throw new SecurityError('OUTSIDE_WORKSPACE', 'Target is outside the workspace.');
        break;
      }
      throw error;
    }
  }
  if (!inside(root, current, caseInsensitive)) throw new SecurityError('OUTSIDE_WORKSPACE', 'Resolved path is outside the workspace.');
  if (options.mustExist) {
    try { await fs.access(current); }
    catch { throw new SecurityError('NOT_FOUND', 'Requested workspace path does not exist.'); }
  }
  return current;
}

export function createPermissionState({ workspaceId, mode = 'ask', autoAllOptIn = false, rules = [] }) {
  if (!PERMISSION_MODES.includes(mode)) throw new SecurityError('INVALID_MODE', `Unknown permission mode: ${mode}`);
  if (mode === 'auto-all' && autoAllOptIn !== true) throw new SecurityError('AUTO_ALL_OPT_IN_REQUIRED', 'Auto-all requires a separate explicit opt-in.');
  if (typeof workspaceId !== 'string' || !workspaceId.trim()) throw new SecurityError('WORKSPACE_REQUIRED', 'A workspace identity is required.');
  return { workspaceId, mode, autoAllOptIn, rules: [...rules] };
}

export function transitionPermissionMode(state, nextMode, { explicitAutoAllOptIn = false } = {}) {
  if (!PERMISSION_MODES.includes(nextMode)) throw new SecurityError('INVALID_MODE', `Unknown permission mode: ${nextMode}`);
  if (nextMode === 'auto-all' && explicitAutoAllOptIn !== true) {
    throw new SecurityError('AUTO_ALL_OPT_IN_REQUIRED', 'Auto-all requires a separate explicit opt-in and warning acknowledgement.');
  }
  return { ...state, mode: nextMode, autoAllOptIn: nextMode === 'auto-all' };
}

function matchingRule(state, request) {
  return state.rules.find((rule) => {
    if (rule.workspaceId !== state.workspaceId) return false;
    if (rule.effect !== 'allow' && rule.effect !== 'deny') return false;
    if (rule.scope === 'tool') return rule.value === request.tool;
    if (rule.scope === 'command') return request.commandHash && rule.value === request.commandHash;
    return false;
  });
}

/** Read-only tools are allowed in every mode; deny rules always override mode grants. */
export function evaluatePermission(state, request) {
  const readOnly = request.risk === 'read';
  const deny = state.rules.find((rule) => rule.workspaceId === state.workspaceId &&
    rule.effect === 'deny' && ((rule.scope === 'tool' && rule.value === request.tool) ||
      (rule.scope === 'command' && request.commandHash && rule.value === request.commandHash)));
  if (deny) return { decision: 'deny', reason: 'workspace-deny-rule' };
  if (readOnly) return { decision: 'allow', reason: 'read-only' };
  if (state.mode === 'plan') return { decision: 'deny', reason: 'plan-is-read-only' };

  const rule = matchingRule(state, request);
  if (rule?.effect === 'allow') return { decision: 'allow', reason: 'workspace-allow-rule' };
  if (request.risk === 'dangerous') return { decision: 'confirm', reason: 'dangerous-operation' };
  if (state.mode === 'auto-all' && state.autoAllOptIn) return { decision: 'allow', reason: 'auto-all-opt-in' };
  if (state.mode === 'auto-edit' && request.risk === 'write') return { decision: 'allow', reason: 'auto-edit' };
  return { decision: 'confirm', reason: 'user-approval-required' };
}

export function commandFingerprint(command) {
  return createHash('sha256').update(String(command).trim().replace(/\s+/g, ' ')).digest('hex');
}

function tokenizeCommand(segment) {
  const tokens = [];
  let token = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < segment.length; i += 1) {
    const char = segment[i];
    if (escaped) { token += char; escaped = false; continue; }
    if (char === '\\' && quote !== "'") { escaped = true; continue; }
    if (quote) {
      if (char === quote) quote = null;
      else token += char;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; continue; }
    if (/\s/.test(char)) {
      if (token) { tokens.push(token); token = ''; }
      continue;
    }
    if (char === '>' || char === '<') throw new SecurityError('SHELL_REDIRECTION_UNSUPPORTED', 'Shell redirection is not supported by the safe command parser.');
    token += char;
  }
  if (escaped || quote) throw new SecurityError('SHELL_SYNTAX_UNSUPPORTED', 'Unclosed quote or escape in command.');
  if (token) tokens.push(token);
  return tokens;
}

/** Conservative shell scanner: split top-level command chains and reject shell expansion/subshells. */
export function parseCommandChain(command) {
  if (typeof command !== 'string' || !command.trim()) throw new SecurityError('EMPTY_COMMAND', 'Command must not be empty.');
  if (command.length > 16_384) throw new SecurityError('COMMAND_TOO_LONG', 'Command exceeds the parser limit.');
  const segments = [];
  let current = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    const next = command[i + 1];
    if (escaped) { current += char; escaped = false; continue; }
    if (char === '\\' && quote !== "'") { current += char; escaped = true; continue; }
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; current += char; continue; }
    if (char === '`' || (char === '$' && next === '(') || ((char === '<' || char === '>') && next === '(')) {
      throw new SecurityError('SHELL_EXPANSION_UNSUPPORTED', 'Command substitution and process substitution are not supported.');
    }
    if (char === '(' || char === ')') throw new SecurityError('SUBSHELL_UNSUPPORTED', 'Subshell syntax is not supported by the safe command parser.');
    if (char === ';' || char === '|' || char === '&' || char === '\n') {
      if (current.trim()) segments.push(tokenizeCommand(current.trim()));
      current = '';
      if ((char === '&' || char === '|') && next === char) i += 1;
      continue;
    }
    current += char;
  }
  if (quote || escaped) throw new SecurityError('SHELL_SYNTAX_UNSUPPORTED', 'Unclosed quote or escape in command.');
  if (current.trim()) segments.push(tokenizeCommand(current.trim()));
  if (!segments.length || segments.some((tokens) => !tokens.length)) throw new SecurityError('SHELL_SYNTAX_UNSUPPORTED', 'Empty command segment is not allowed.');
  return segments;
}

function isFlag(tokens, shortFlags, longFlags = []) {
  const args = tokens.slice(1);
  return args.some((arg) => longFlags.includes(arg) || (arg.startsWith('-') && !arg.startsWith('--') &&
    [...arg.slice(1)].some((flag) => shortFlags.includes(flag))));
}

export function inspectCommand(command) {
  let segments;
  try { segments = parseCommandChain(command); }
  catch (error) {
    return { decision: 'block', reason: error.code ?? 'unparseable-command', detail: error.message, segments: [] };
  }
  const executables = segments.map((tokens) => path.posix.basename(tokens[0]).toLowerCase());
  const reasons = [];
  const block = (reason) => reasons.push({ decision: 'block', reason });
  const confirm = (reason) => reasons.push({ decision: 'confirm', reason });

  for (let i = 0; i < segments.length; i += 1) {
    const tokens = segments[i];
    const exe = executables[i];
    if (['mkfs', 'fdisk', 'sfdisk', 'parted', 'diskpart', 'dd', 'reg', 'regedit', 'bcdedit', 'format', 'shred'].includes(exe) ||
        /^mkfs\./.test(exe)) block(`blocked-executable:${exe}`);
    if (['sudo', 'su', 'doas', 'runas', 'pkexec'].includes(exe)) confirm(`privilege-escalation:${exe}`);
    if (exe === 'rm' && isFlag(tokens, ['r', 'f'], ['--recursive', '--force'])) block('recursive-force-delete');
    if (exe === 'git' && tokens[1]?.toLowerCase() === 'push' && (tokens.includes('--force') || tokens.includes('-f') || tokens.includes('--force-with-lease'))) {
      confirm('git-force-push');
    }
    if (exe === 'git' && tokens[1]?.toLowerCase() === 'clean' && isFlag(tokens, ['f', 'd', 'x'], ['--force', '--dirs'])) {
      confirm('git-clean');
    }
    if (['chmod', 'chown'].includes(exe) && isFlag(tokens, ['r'], ['--recursive'])) confirm(`recursive-permission-change:${exe}`);
    if (exe === 'find' && tokens.includes('-delete')) confirm('find-delete');
    if (exe === 'curl' || exe === 'wget') {
      const next = executables[i + 1];
      if (next && ['sh', 'bash', 'zsh', 'dash', 'fish', 'python', 'python3', 'perl'].includes(next)) {
        block('remote-content-piped-to-interpreter');
      }
    }
  }
  if (reasons.some((item) => item.decision === 'block')) return { decision: 'block', reasons, segments };
  if (reasons.length) return { decision: 'confirm', reasons, segments };
  return { decision: 'allow', reasons: [], segments };
}

function redactString(value) {
  return value.replace(SECRET_VALUE, (_match, bearer) => bearer ? `${bearer}[REDACTED]` : '[REDACTED]');
}

export function redactAuditValue(value, key = '') {
  if (SECRET_KEY.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactString(value).slice(0, 8_192);
  if (Array.isArray(value)) return value.map((item) => redactAuditValue(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([childKey, child]) => [childKey, redactAuditValue(child, childKey)]));
  }
  return value;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function appendAuditEvent(logPath, event) {
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  let previousHash = 'GENESIS';
  try {
    const content = await fs.readFile(logPath, 'utf8');
    const lines = content.trim().split('\n').filter(Boolean);
    if (lines.length) previousHash = JSON.parse(lines.at(-1)).hash;
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const safeEvent = redactAuditValue({ ...event, timestamp: event.timestamp ?? new Date().toISOString() });
  const payload = { previousHash, event: safeEvent };
  const hash = createHash('sha256').update(stableJson(payload)).digest('hex');
  const record = JSON.stringify({ ...payload, hash }) + '\n';
  const handle = await fs.open(logPath, 'a', 0o600);
  try { await handle.write(record); await handle.sync(); }
  finally { await handle.close(); }
  return hash;
}

export async function verifyAuditLog(logPath) {
  let content;
  try { content = await fs.readFile(logPath, 'utf8'); }
  catch (error) {
    if (error?.code === 'ENOENT') return { valid: true, entries: 0, lastHash: 'GENESIS' };
    throw error;
  }
  let previousHash = 'GENESIS';
  let entries = 0;
  for (const line of content.split('\n').filter(Boolean)) {
    let record;
    try { record = JSON.parse(line); } catch { return { valid: false, entries, reason: 'invalid-json' }; }
    if (record.previousHash !== previousHash) return { valid: false, entries, reason: 'broken-chain' };
    const expected = createHash('sha256').update(stableJson({ previousHash, event: record.event })).digest('hex');
    if (record.hash !== expected) return { valid: false, entries, reason: 'hash-mismatch' };
    previousHash = record.hash;
    entries += 1;
  }
  return { valid: true, entries, lastHash: previousHash };
}
