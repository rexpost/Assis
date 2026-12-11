import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runSingleFileEditAgent } from '../../packages/permissions/src/single-file-edit.mjs';
import { planTextEdits, applyTextHunks, textRange } from '../../packages/permissions/src/text-edits.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');
const path = 'src/a.txt';
const text = 'abc DEF ghi\r\n🌍';
const read = { tool: 'read_file', path, start: 1, count: 100 };
const edit = { tool: 'stage_edit', path, expectedHash: hash(text), edits: [{ start: 0, end: 3, text: '123' }, { start: 8, end: 11, text: '789' }] };
function fixture(actions, overrides = {}) {
  let loads = 0;
  const events = [], reviewed = [];
  const options = {
    token: 'root', path, prompt: 'Edit', request: async () => JSON.stringify(actions.shift()),
    approve: async () => true, reviewHunk: async hunk => { reviewed.push(hunk); return hunk.id === 1; },
    load: async () => { loads++; return { text, hash: hash(text) }; },
    audit: async event => { events.push(event); }, ...overrides,
  };
  return { run: () => runSingleFileEditAgent(options), events, reviewed, loads: () => loads };
}
test('portable private editor reviews individual hunks, exports versioned data and supports undo', async () => {
  const f = fixture([read, edit, { final: 'ready' }]);
  const session = await f.run();
  assert.equal(f.loads(), 1);
  assert.equal(f.reviewed.length, 2);
  assert.equal(session.preview().text, 'abc DEF 789\r\n🌍');
  assert.equal(session.preview().beforeHash, hash(text));
  assert.equal(session.preview().afterHash, hash(session.preview().text));
  assert.equal(session.canUndo(), true);
  assert.equal(await session.undo(), null);
  assert.equal(session.canUndo(), false);
  assert.ok(f.events.some(event => event.tool === 'undo' && event.status === 'completed'));
  assert.deepEqual(f.events.filter(event => event.status.startsWith('hunk_')).map(event => event.status), ['hunk_denied', 'hunk_approved']);
  assert.ok(f.events.filter(event => event.status.startsWith('hunk_')).every(event => /^[a-f0-9]{64}$/.test(event.actionHash)));
  assert.doesNotMatch(JSON.stringify(f.events), /abc DEF|789/);
});
test('no edit without read, no stale hash, no other file or denied operation', async () => {
  for (const actions of [[edit], [read, { ...edit, expectedHash: '0'.repeat(64) }], [{ ...read, path: 'src/secret' }], [{ ...read, path: '../secret' }]]) {
    const f = fixture(actions);
    await assert.rejects(f.run());
    assert.equal(f.reviewed.length, 0);
  }
  const denied = fixture([read], { approve: async () => false });
  await assert.rejects(denied.run(), /AGENT_ACTION_DENIED/);
  assert.equal(denied.loads(), 0);
  const declined = fixture([read, edit], { reviewHunk: async () => false });
  await assert.rejects(declined.run(), /AGENT_ACTION_DENIED/);
});
test('strict UTF-16 boundaries and offsets preserve CRLF, emoji and exact selection', () => {
  const source = 'A🌍\r\nB';
  assert.throws(() => planTextEdits(source, [{ start: 2, end: 3, text: 'X' }]), /INVALID_EDIT/);
  assert.throws(() => planTextEdits(source, [{ start: 1, end: 3, text: '\ud800' }]), /INVALID_TEXT/);
  assert.throws(() => planTextEdits(source, [{ start: 1, end: 3, text: '\0' }]), /FILE_LIMIT/);
  assert.equal(applyTextHunks(source, planTextEdits(source, [{ start: 1, end: 3, text: 'X' }]), [0]), 'AX\r\nB');
  assert.deepEqual(textRange(source, 2, 1), { start: 2, totalLines: 2, startOffset: 5, endOffset: 6, text: 'B' });
});
test('snapshot hash and cancellation are verified before any hunk review', async () => {
  await assert.rejects(fixture([read], { load: async () => ({ text, hash: '0'.repeat(64) }) }).run(), /INVALID_VERSION/);
  const abort = new AbortController();
  const f = fixture([read, edit], { signal: abort.signal, reviewHunk: async () => { abort.abort(); return true; } });
  await assert.rejects(f.run());
  assert.ok(!f.events.some(event => event.tool === 'stage_edit' && event.status === 'completed'));
});

test('edit requires a complete observed range and allows a reread after a mutation', async () => {
  const outside = { ...edit, edits: [{ start: text.length - 2, end: text.length, text: 'X' }] };
  const f = fixture([{ ...read, count: 1 }, outside]);
  await assert.rejects(f.run(), /STALE_CONTENT/);
  assert.equal(f.reviewed.length, 0);
  const after = 'abc DEF 789\r\n🌍';
  const second = { ...edit, expectedHash: hash(after), edits: [{ start: 0, end: 3, text: 'X' }] };
  const g = fixture([read, edit, read, second, { final: 'ready' }], { reviewHunk: async hunk => hunk.after === '789' || hunk.after === 'X' });
  const session = await g.run();
  assert.equal(session.preview().text, 'X DEF 789\r\n🌍');
  assert.equal((await session.undo()).text, after);
  assert.equal(await session.undo(), null);
});

test('truncated read cannot authorize a stage even with a matching full-file hash', async () => {
  const long = 'a'.repeat(5000);
  const f = fixture([read, { ...edit, expectedHash: hash(long), edits: [{ start: 0, end: 1, text: 'X' }] }], { load: async () => ({ text: long, hash: hash(long) }) });
  await assert.rejects(f.run(), /STALE_CONTENT/);
  assert.equal(f.reviewed.length, 0);
});
