// Portable one-file private editor. Source I/O and export are trusted host actions.
import { createPermissionState, evaluatePermission } from './decision.mjs';
import { checkedEditText, planTextEdits, applyTextHunks, textRange } from './text-edits.mjs';
import { boundedText, utf8Length } from './bounded-text.mjs';
import { runEditAgent } from './read-agent-protocol.mjs';
export const EDIT_COPY_LIMIT = 32768;
const fail = code => { throw new Error(code); };
async function digest(text) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function runSingleFileEditAgent({ token, path, prompt, request, approve, reviewHunk, load, audit, signal }) {
  if (typeof path !== 'string' || !path || utf8Length(path) > 1024 || path.includes('\\') || path.includes(':') || path.includes('\0') || path.split('/').some(part => !part || part === '.' || part === '..')) fail('INVALID_PATH');
  const policy = createPermissionState({ workspaceId: token, mode: 'ask' });
  const check = (tool, risk) => {
    signal?.throwIfAborted();
    if (evaluatePermission(policy, { tool, risk }).decision === 'deny') fail('AGENT_ACTION_DENIED');
  };
  let original = null, current = null, sourceHash = null, currentHash = null;
  const checkpoints = [];
  let pending = null, sequence = 0;
  const ensure = async () => {
    if (original !== null) return;
    const result = await load(path);
    signal?.throwIfAborted();
    const text = checkedEditText(result.text, EDIT_COPY_LIMIT);
    const hash = await digest(text);
    if (result.hash !== hash) fail('INVALID_VERSION');
    original = current = text; sourceHash = currentHash = hash;
  };
  const parts = path.split('/');
  const directoryIndex = dir => {
    const index = dir === '.' ? 0 : dir.split('/').length;
    if (index >= parts.length || (index !== 0 && dir !== parts.slice(0, index).join('/'))) fail('AGENT_ACTION_DENIED');
    return index;
  };
  const validateAction = action => {
    if (action.tool === 'list_directory') directoryIndex(action.path);
    else if (action.path !== path) fail('AGENT_ACTION_DENIED');
  };
  const tools = {
    read: async (_path, range) => {
      check('read_file', 'read'); await ensure();
      if (range.knownHash === currentHash) return { hash: currentHash, unchanged: true };
      const result = textRange(current, range.start, range.count);
      // Leave space for JSON escaping and metadata in the model's response budget.
      const text = boundedText(result.text, 4096);
      return { ...result, text, hash: currentHash, truncated: text !== result.text, unchanged: false };
    },
    list: async dir => {
      check('list_directory', 'read');
      const index = directoryIndex(dir);
      return { entries: [{ name: parts[index], kind: index === parts.length - 1 ? 'file' : 'directory' }], truncated: true };
    },
    search: async (_path, query, max) => {
      check('search_file', 'read'); await ensure();
      const matches = [];
      let truncated = false, size = 0;
      for (const [index, line] of current.split('\n').entries()) {
        if (!line.includes(query)) continue;
        const match = { line: index + 1, text: boundedText(line, 512) };
        const bytes = utf8Length(JSON.stringify(match)) + 1;
        if (matches.length >= Math.min(max, 100) || size + bytes > 8192) { truncated = true; break; }
        matches.push(match); size += bytes;
      }
      return { matches, truncated };
    },
    stage: async (_path, edits, expectedHash) => {
      check('edit_file', 'write');
      // Do not load private file contents on the strength of an edit proposal alone.
      if (original === null || expectedHash !== currentHash || pending) fail('STALE_CONTENT');
      const hunks = planTextEdits(current, edits, EDIT_COPY_LIMIT);
      pending = { id: `edit-${++sequence}`, path, hash: currentHash, hunks };
      return structuredClone(pending);
    },
  };
  const answer = await runEditAgent({ prompt, request, approve, tools, audit, signal, validateAction }, async plan => {
    if (!pending || pending.id !== plan.id || pending.hash !== currentHash) fail('STALE_REVIEW');
    const staged = pending; pending = null;
    const approvedHunks = [];
    for (const hunk of staged.hunks) {
      signal?.throwIfAborted();
      const detail = { path, ...structuredClone(hunk) };
      const allowed = await reviewHunk(structuredClone(detail)) === true;
      signal?.throwIfAborted();
      await audit({ tool: 'stage_edit', status: allowed ? 'hunk_approved' : 'hunk_denied', actionHash: await digest(JSON.stringify(detail)) });
      if (allowed) approvedHunks.push(hunk.id);
    }
    signal?.throwIfAborted();
    if (!approvedHunks.length) return { approved: false };
    const after = applyTextHunks(current, staged.hunks, approvedHunks, EDIT_COPY_LIMIT);
    const afterHash = await digest(after);
    signal?.throwIfAborted();
    if (after !== current) checkpoints.push({ before: current, beforeHash: currentHash, afterHash });
    current = after; currentHash = afterHash;
    return { approved: true, checkpoint: staged.id, approvedHunks };
  });
  signal?.throwIfAborted();
  // Only trusted UI receives these closures. No tools can undo or export.
  const preview = () => original === null || original === current ? null : { path, beforeHash: sourceHash, afterHash: currentHash, text: current, bytes: utf8Length(current) };
  let undoRunning = false;
  return Object.freeze({ answer, preview, canUndo: () => checkpoints.length > 0, undo: async () => {
    if (undoRunning) fail('STALE_CONTENT');
    const last = checkpoints.at(-1);
    if (!last || last.afterHash !== currentHash) fail('STALE_CONTENT');
    undoRunning = true;
    try {
      await audit({ tool: 'undo', status: 'approved' });
      checkpoints.pop(); current = last.before; currentHash = last.beforeHash;
      await audit({ tool: 'undo', status: 'completed' });
      return preview();
    } finally { undoRunning = false; }
  } });
}
