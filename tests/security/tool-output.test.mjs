import test from 'node:test';
import assert from 'node:assert/strict';
import { rangedRead, boundedSearch, boundedText, ToolCache } from '../../packages/permissions/src/tool-output.mjs';
test('range and unchanged marker avoid repeat output', () => {
  const text = 'a\nb\nc';
  const r = rangedRead(text, { start: 2, count: 1 });
  assert.equal(r.text, 'b');
  assert.deepEqual(rangedRead(text, { knownHash: r.hash }), { hash: r.hash, unchanged: true });
  assert.throws(() => rangedRead(text, { count: 1001 }), /INVALID_RANGE/);
});
test('bounded search and truncation explicitly report omitted output', () => {
  assert.equal(boundedSearch('a\na\na', 'a', 2).truncated, true);
  assert.equal(boundedSearch('a\na', 'a', 2).truncated, false);
  const s = boundedText('H'.repeat(1000) + 'T'.repeat(1000), 128);
  assert.ok(s.length <= 128); assert.match(s, /omitted/); assert.ok(s.startsWith('H') && s.endsWith('T'));
});
test('LRU invalidates changed versions and enforces byte/entry limits', () => {
  const c = new ToolCache(4, 2);
  c.set('a', '1', 'aa'); c.set('b', '1', 'bb'); c.get('a', '1'); c.set('c', '1', 'cc');
  assert.equal(c.get('b', '1'), undefined); assert.equal(c.get('a', '2'), undefined);
  c.set('big', '1', '12345'); assert.equal(c.get('big', '1'), undefined);
  c.clear(); assert.equal(c.get('c', '1'), undefined);
});

test('UTF-8 truncation respects byte caps and preserves code points', () => {
  const input = 'سلام🌍中文'.repeat(500);
  for (const limit of [128, 256, 1024, 32768]) {
    const output = boundedText(input, limit);
    assert.ok(Buffer.byteLength(output) <= limit);
    assert.equal(Buffer.from(output).toString('utf8'), output);
  }
  const search = boundedSearch(('\\"'.repeat(600) + '\n').repeat(100), '"', 500);
  assert.ok(Buffer.byteLength(JSON.stringify(search)) <= 32832);
  assert.equal(search.truncated, true);
});
