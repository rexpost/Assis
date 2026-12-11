import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { appendAuditEvent, verifyAuditLog, createPermissionState, evaluatePermission } from '../../packages/permissions/src/index.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'forge-audit-integrity-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return path.join(root, 'audit.jsonl');
}

test('dangerous operations require exact review even with an allow rule and auto-all', () => {
  const request = { tool: 'run_command', risk: 'dangerous', commandHash: 'approved' };
  const rule = { workspaceId: 'w', scope: 'command', value: 'approved', effect: 'allow' };
  for (const mode of ['ask', 'auto-edit', 'auto-all']) {
    const state = createPermissionState({ workspaceId: 'w', mode, autoAllOptIn: mode === 'auto-all', rules: [rule] });
    assert.equal(evaluatePermission(state, request).decision, 'confirm');
    assert.equal(evaluatePermission(state, { ...request, risk: 'unknown' }).decision, 'deny');
    assert.equal(evaluatePermission(state, { risk: 'read' }).decision, 'deny');
  }
  const plan = createPermissionState({ workspaceId: 'w', mode: 'plan', rules: [rule] });
  assert.equal(evaluatePermission(plan, request).decision, 'deny');
  const deny = createPermissionState({ workspaceId: 'w', rules: [rule, { ...rule, effect: 'deny' }] });
  assert.equal(evaluatePermission(deny, request).decision, 'deny');
});

test('invalid modes and unacknowledged auto-all states fail closed', () => {
  const state = createPermissionState({ workspaceId: 'w' });
  const request = { tool: 'read_file', risk: 'read' };
  assert.equal(evaluatePermission({ ...state, mode: 'invalid' }, request).decision, 'deny');
  assert.equal(evaluatePermission({ ...state, mode: 'auto-all' }, request).decision, 'deny');
  assert.equal(evaluatePermission(null, request).decision, 'deny');
  assert.equal(evaluatePermission({ ...state, rules: [null] }, request).decision, 'deny');
  assert.equal(evaluatePermission({ ...state, workspaceId: '' }, request).decision, 'deny');
  assert.equal(evaluatePermission(state, null).decision, 'deny');
});

test('parallel appenders share one verified chain, with JSON-normalized values', async t => {
  const log = await fixture(t);
  const hashes = await Promise.all(Array.from({ length: 32 }, (_, id) => appendAuditEvent(log, {
    tool: 'read_file', id, missing: undefined, list: [undefined, NaN], token: 'private-test-value',
  })));
  assert.equal(new Set(hashes).size, 32);
  const verified = await verifyAuditLog(log);
  assert.equal(verified.valid, true);
  assert.equal(verified.entries, 32);
  const raw = await fs.readFile(log, 'utf8');
  assert.equal(raw.includes('private-test-value'), false);
  const entries = raw.trimEnd().split('\n').map(line => JSON.parse(line));
  assert.equal(new Set(entries.map(entry => entry.event.id)).size, 32);
  assert.deepEqual(entries[0].event.list, [null, null]);
  assert.equal(Object.hasOwn(entries[0].event, 'missing'), false);
  assert.equal(verified.lastHash, entries.at(-1).hash);
  await assert.rejects(fs.stat(`${log}.lock`), { code: 'ENOENT' });
});

test('existing writer lock fails closed without deleting the other lock', async t => {
  const log = await fixture(t);
  await fs.writeFile(`${log}.lock`, 'other-writer', { flag: 'wx' });
  await assert.rejects(appendAuditEvent(log, { tool: 'read_file' }), { code: 'AUDIT_BUSY' });
  assert.equal(await fs.readFile(`${log}.lock`, 'utf8'), 'other-writer');
  await assert.rejects(fs.stat(log), { code: 'ENOENT' });
  await fs.unlink(`${log}.lock`);
  await appendAuditEvent(log, { tool: 'read_file' });
  assert.equal((await verifyAuditLog(log)).entries, 1);
});

test('tampered history prevents any extension even when the last record is intact', async t => {
  const log = await fixture(t);
  await appendAuditEvent(log, { tool: 'first' });
  await appendAuditEvent(log, { tool: 'second' });
  const damaged = (await fs.readFile(log, 'utf8')).replace('"first"', '"forged"');
  await fs.writeFile(log, damaged);
  assert.equal((await verifyAuditLog(log)).reason, 'hash-mismatch');
  await assert.rejects(appendAuditEvent(log, { tool: 'third' }), { code: 'AUDIT_INVALID_CHAIN' });
  assert.equal(await fs.readFile(log, 'utf8'), damaged);
  await assert.rejects(fs.stat(`${log}.lock`), { code: 'ENOENT' });
});

test('torn records, invalid JSON shapes and extra fields are never silently repaired', async t => {
  const log = await fixture(t);
  await appendAuditEvent(log, { tool: 'first' });
  const raw = await fs.readFile(log, 'utf8');
  for (const damaged of [raw.trimEnd(), 'null\n', '[]\n', '{}\n', `${raw}\n`, JSON.stringify({ ...JSON.parse(raw), extra: 1 }) + '\n']) {
    await fs.writeFile(log, damaged);
    assert.equal((await verifyAuditLog(log)).valid, false);
    await assert.rejects(appendAuditEvent(log, { tool: 'second' }), { code: 'AUDIT_INVALID_CHAIN' });
    assert.equal(await fs.readFile(log, 'utf8'), damaged);
  }
});

test('invalid UTF-8, oversized files and oversized records fail without an append', async t => {
  const log = await fixture(t);
  await fs.writeFile(log, Buffer.from([255, 10]));
  assert.equal((await verifyAuditLog(log)).reason, 'AUDIT_INVALID_UTF8');
  await assert.rejects(appendAuditEvent(log, { tool: 'first' }), { code: 'AUDIT_INVALID_UTF8' });
  await fs.truncate(log, 4 * 1024 * 1024 + 1);
  assert.equal((await verifyAuditLog(log)).reason, 'AUDIT_SIZE_LIMIT');
  await assert.rejects(appendAuditEvent(log, { tool: 'first' }), { code: 'AUDIT_SIZE_LIMIT' });
  await fs.truncate(log, 0);
  await assert.rejects(appendAuditEvent(log, { tool: 'first', data: Array(12).fill('a'.repeat(8192)) }), { code: 'AUDIT_SIZE_LIMIT' });
  assert.equal((await fs.stat(log)).size, 0);
  await appendAuditEvent(log, { tool: 'first' });
  assert.equal((await verifyAuditLog(log)).valid, true);
});

test('audit destinations reject links and non-regular files', async t => {
  const log = await fixture(t);
  const original = `${log}.original`;
  await fs.writeFile(original, 'untouched');
  try { await fs.symlink(original, log, 'file'); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip('symbolic links unavailable'); throw error; }
  assert.equal((await verifyAuditLog(log)).reason, 'AUDIT_UNSAFE_FILE');
  await assert.rejects(appendAuditEvent(log, { tool: 'first' }), { code: 'AUDIT_UNSAFE_FILE' });
  await fs.unlink(log);
  await fs.link(original, log);
  assert.equal((await verifyAuditLog(log)).reason, 'AUDIT_UNSAFE_FILE');
  await assert.rejects(appendAuditEvent(log, { tool: 'first' }), { code: 'AUDIT_UNSAFE_FILE' });
  await fs.unlink(log);
  await fs.mkdir(log);
  await assert.rejects(appendAuditEvent(log, { tool: 'first' }), { code: 'AUDIT_UNSAFE_FILE' });
  assert.equal(await fs.readFile(original, 'utf8'), 'untouched');
});
