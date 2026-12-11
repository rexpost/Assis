// Trusted host-side coordinator. Not a filesystem adapter. An adapter must enforce
// containment at point of use and implement atomic compare-and-swap before wiring this
// to the UI or model. The model receives only the read and stage surfaces.
import { createHash, randomUUID } from 'node:crypto';
import { evaluatePermission, inspectCommand, commandFingerprint } from './index.mjs';
import { checkedEditText, planTextEdits, applyTextHunks } from './text-edits.mjs';
import { rangedRead, boundedSearch, boundedList, ToolCache } from './tool-output.mjs';

const MAX_FILE = 256 * 1024;
const MAX_PENDING = 16;
const MAX_HUNKS = 64;
const digest = text => createHash('sha256').update(text).digest('hex');
function fail(code) { throw new Error(code); }
function checkedText(value) {
  return checkedEditText(value, MAX_FILE);
}
function pathText(value) {
  if (typeof value !== 'string' || !value || value.length > 1024 || value.includes('\\') || value.includes(':') || value.includes('\0') || value.split('/').some(part => !part || part === '.' || part === '..')) fail('INVALID_PATH');
  return value;
}

export function createAgentSession({ adapter, policy, audit }) {
  // Copy the policy; tool data cannot mutate permission state.
  const state = structuredClone(policy);
  const pending = new Map();
  const checkpoints = new Map();
  const fileCache = new ToolCache();
  const listCache = new ToolCache(256 * 1024, 32);
  const versions = new Map();
  const remember = (key, version) => {
    versions.delete(key); versions.set(key, version);
    while (versions.size > 96) versions.delete(versions.keys().next().value);
  };
  const clearCache = () => { fileCache.clear(); listCache.clear(); versions.clear(); };
  const getVersion = (key, cache) => {
    const version = versions.get(key);
    return cache.get(key, version) === undefined ? undefined : version;
  };
  const verifiedVersion = version => {
    if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version)) fail('INVALID_VERSION');
    return version;
  };
  const readCached = async name => {
    if (!adapter.readVersioned) return checkedText(await adapter.read(name, MAX_FILE));
    const key = `file:${name}`;
    const known = getVersion(key, fileCache);
    const result = await adapter.readVersioned(name, MAX_FILE, known);
    const version = verifiedVersion(result.version);
    if (result.unchanged === true) {
      const text = fileCache.get(key, version);
      if (known !== version || text === undefined) fail('INVALID_UNCHANGED');
      remember(key, version);
      return text;
    }
    const text = checkedText(result.text);
    if (digest(text) !== version) fail('INVALID_VERSION');
    fileCache.set(key, version, text); remember(key, version);
    return text;
  };
  let queue = Promise.resolve();
  const serialized = fn => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };
  const check = (tool, risk, extra = {}) => {
    const result = evaluatePermission(state, { tool, risk, ...extra });
    if (result.decision === 'deny') fail('DENIED');
    return result;
  };
  const event = (tool, status, id) => audit({ tool, status, ...(id === undefined ? {} : { id }), workspaceId: state.workspaceId });
  const read = (path, range) => serialized(async () => {
    check('read_file', 'read');
    const name = pathText(path);
    await event('read_file', 'requested');
    const text = await readCached(name);
    await event('read_file', 'completed');
    return rangedRead(text, range);
  });
  const search = (path, query, max) => serialized(async () => {
    check('search_file', 'read');
    const name = pathText(path);
    await event('search_file', 'requested');
    const result = boundedSearch(await readCached(name), query, max);
    await event('search_file', 'completed');
    return result;
  });
  const list = (path = '.', max = 100) => serialized(async () => {
    check('list_directory', 'read');
    const name = path === '.' ? '.' : pathText(path);
    if (!Number.isSafeInteger(max) || max < 1 || max > 500) fail('INVALID_LIMIT');
    if (!adapter.list) fail('TOOL_UNAVAILABLE');
    await event('list_directory', 'requested');
    let result;
    if (adapter.listVersioned) {
      const key = `list:${name}:${max}`;
      const known = getVersion(key, listCache);
      const versioned = await adapter.listVersioned(name, max, known);
      const version = verifiedVersion(versioned.version);
      if (versioned.unchanged === true) {
        const cached = listCache.get(key, version);
        if (known !== version || cached === undefined) fail('INVALID_UNCHANGED');
        result = JSON.parse(cached);
      } else {
        if (digest(JSON.stringify(versioned.result)) !== version) fail('INVALID_VERSION');
        result = boundedList(versioned.result, max);
        listCache.set(key, version, JSON.stringify(result));
      }
      remember(key, version);
    } else result = boundedList(await adapter.list(name, max), max);
    await event('list_directory', 'completed');
    return result;
  });
  const stage = (path, edits, expectedHash) => serialized(async () => {
    check('edit_file', 'write');
    if (typeof adapter.compareAndSwap !== 'function') fail('TOOL_UNAVAILABLE');
    for (const [id, plan] of pending) if (plan.expires < Date.now()) pending.delete(id);
    if (pending.size >= MAX_PENDING || !Array.isArray(edits) || !edits.length || edits.length > MAX_HUNKS) fail('PENDING_LIMIT');
    const name = pathText(path);
    const before = checkedText(await adapter.read(name, MAX_FILE));
    if (expectedHash !== digest(before)) fail('STALE_CONTENT');
    const hunks = planTextEdits(before, edits, MAX_FILE);
    const id = randomUUID();
    await event('edit_file', 'staged', id);
    pending.set(id, { name, before, hunks, expires: Date.now() + 5 * 60_000 });
    return structuredClone({ id, path: name, hash: digest(before), hunks });
  });
  const review = (id, approvedHunks) => serialized(async () => {
    const plan = pending.get(id);
    pending.delete(id); // single-use even on refusal or stale data
    if (!plan || plan.expires < Date.now()) fail('STALE_REVIEW');
    check('edit_file', 'write');
    if (!Array.isArray(approvedHunks) || new Set(approvedHunks).size !== approvedHunks.length || approvedHunks.some(index => !Number.isInteger(index) || index < 0 || index >= plan.hunks.length)) fail('INVALID_REVIEW');
    if (!approvedHunks.length) { await event('edit_file', 'denied', id); return null; }
    if (checkpoints.size >= MAX_PENDING) fail('CHECKPOINT_LIMIT');
    const after = applyTextHunks(plan.before, plan.hunks, approvedHunks, MAX_FILE);
    await event('edit_file', 'approved', id);
    // CAS must compare and write atomically inside the trusted adapter, never as
    // separate stat/read/write operations. False means no file was changed.
    if (!await adapter.compareAndSwap(plan.name, digest(plan.before), after)) { await event('edit_file', 'stale', id); fail('STALE_CONTENT'); }
    clearCache();
    checkpoints.set(id, { name: plan.name, before: plan.before, afterHash: digest(after) });
    await event('edit_file', 'completed', id);
    return id;
  });
  const undo = id => serialized(async () => {
    check('edit_file', 'write');
    const checkpoint = checkpoints.get(id);
    if (!checkpoint) fail('NO_CHECKPOINT');
    await event('undo', 'approved', id);
    if (!await adapter.compareAndSwap(checkpoint.name, checkpoint.afterHash, checkpoint.before)) fail('STALE_CONTENT');
    clearCache();
    checkpoints.delete(id);
    await event('undo', 'completed', id);
  });
  const commandReview = command => {
    if (typeof command !== 'string' || command.length > 4096) fail('INVALID_COMMAND');
    const scanned = inspectCommand(command);
    if (scanned.decision === 'block') fail('DENIED');
    check('run_command', 'dangerous', { commandHash: commandFingerprint(command) });
    // No executor is exposed until an isolated native command adapter exists.
    return { command, requiresApproval: true, executable: false };
  };
  return Object.freeze({ tools: Object.freeze({ read, search, list, stage }), trustedReview: Object.freeze({ review, undo, commandReview, clearCache: () => serialized(async () => { clearCache(); await event('clear_cache', 'completed'); }) }) });
}
