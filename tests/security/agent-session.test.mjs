import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAgentSession } from '../../packages/permissions/src/agent-session.mjs';
import { createPermissionState } from '../../packages/permissions/src/index.mjs';
function fixture(mode = 'ask') {
  let text = 'abc DEF ghi';
  const events = [];
  const session = createAgentSession({
    policy: createPermissionState({ workspaceId: 'fixture', mode }),
    audit: async event => { events.push(event); },
    adapter: { read: async () => text, compareAndSwap: async (_path, hash, next) => {
      if (createHash('sha256').update(text).digest('hex') !== hash) return false;
      text = next; return true;
    } },
  });
  return { ...session, events, get: () => text, change: value => { text = value; } };
}
test('only approved hunks apply; explicit undo is compare-and-swap', async () => {
  const f = fixture();
  const plan = await f.tools.stage('a.txt', [{ start: 0, end: 3, text: '123' }, { start: 8, end: 11, text: '789' }], createHash('sha256').update(f.get()).digest('hex'));
  assert.equal(f.get(), 'abc DEF ghi');
  assert.equal(await f.trustedReview.review(plan.id, [1]), plan.id);
  assert.equal(f.get(), 'abc DEF 789');
  await f.trustedReview.undo(plan.id);
  assert.equal(f.get(), 'abc DEF ghi');
  await assert.rejects(f.trustedReview.review(plan.id, [0]), /STALE_REVIEW/);
  assert.ok(f.events.some(e => e.status === 'completed'));
});
test('reject stale edits and traversal, deny writes in plan mode', async () => {
  const f = fixture();
  const plan = await f.tools.stage('a.txt', [{ start: 0, end: 3, text: '123' }], createHash('sha256').update(f.get()).digest('hex'));
  f.change('external');
  await assert.rejects(f.trustedReview.review(plan.id, [0]), /STALE_CONTENT/);
  assert.equal(f.get(), 'external');
  await assert.rejects(f.tools.read('../secret'), /INVALID_PATH/);
  await assert.rejects(fixture('plan').tools.stage('a.txt', [{ start: 0, end: 0, text: 'x' }]), /DENIED/);
});
test('tool surface never grants itself approval or execution', async () => {
  const f = fixture();
  assert.equal(f.tools.review, undefined);
  assert.throws(() => f.trustedReview.commandReview('rm -rf /'), /DENIED/);
  assert.equal(f.trustedReview.commandReview('git status').executable, false);
});

test('versioned file and directory caches revalidate, invalidate and clear', async () => {
  let text = 'first';
  let entries = [{ name: 'a.txt', kind: 'file' }];
  const versions = [], listVersions = [];
  const hash = data => createHash('sha256').update(data).digest('hex');
  const session = createAgentSession({
    policy: createPermissionState({ workspaceId: 'cache', mode: 'ask' }),
    audit: async () => {},
    adapter: {
      read: async () => text,
      readVersioned: async (_path, _max, known) => {
        versions.push(known);
        const version = hash(text);
        return known === version ? { version, unchanged: true } : { version, text };
      },
      list: async () => ({ entries, truncated: false }),
      listVersioned: async (_path, _max, known) => {
        listVersions.push(known);
        const result = { entries, truncated: false };
        const version = hash(JSON.stringify(result));
        return known === version ? { version, unchanged: true } : { version, result };
      },
      compareAndSwap: async (_path, version, next) => {
        if (hash(text) !== version) return false;
        text = next;
        return true;
      },
    },
  });
  assert.equal((await session.tools.read('a.txt')).text, 'first');
  assert.equal((await session.tools.read('a.txt')).text, 'first');
  assert.deepEqual(versions, [undefined, hash('first')]);
  text = 'changed';
  assert.equal((await session.tools.read('a.txt')).text, 'changed');
  assert.deepEqual((await session.tools.list('.')).entries, entries);
  assert.deepEqual((await session.tools.list('.')).entries, entries);
  assert.equal(typeof listVersions[1], 'string');
  entries = [{ name: 'b.txt', kind: 'file' }];
  assert.deepEqual((await session.tools.list('.')).entries, entries);
  const plan = await session.tools.stage('a.txt', [{ start: 0, end: 7, text: 'edited' }], hash('changed'));
  await session.trustedReview.review(plan.id, [0]);
  assert.equal((await session.tools.read('a.txt')).text, 'edited');
  assert.equal(versions.at(-1), undefined);
  await session.tools.list('.');
  assert.equal(listVersions.at(-1), undefined);
  await session.trustedReview.clearCache();
  await session.tools.read('a.txt');
  assert.equal(versions.at(-1), undefined);
  assert.equal(session.tools.clearCache, undefined);
});
test('unverified unchanged marker cannot invent cached file data', async () => {
  const session = createAgentSession({
    policy: createPermissionState({ workspaceId: 'cache', mode: 'plan' }), audit: async () => {},
    adapter: { readVersioned: async () => ({ version: 'a'.repeat(64), unchanged: true }) },
  });
  await assert.rejects(session.tools.read('a.txt'), /INVALID_UNCHANGED/);
});

test('stage requires the exact current content hash before presenting a review', async () => {
  const f = fixture();
  await assert.rejects(f.tools.stage('a.txt', [{ start: 0, end: 3, text: '123' }], '0'.repeat(64)), /STALE_CONTENT/);
  assert.equal(f.get(), 'abc DEF ghi');
  assert.equal(f.events.some(event => event.status === 'staged'), false);
});
