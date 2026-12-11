import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:https';
import { createRemoteGrants, startRemoteReadServer } from '../../packages/permissions/src/remote-read-server.mjs';
import { verifyAuditLog } from '../../packages/permissions/src/index.mjs';

test('remote grants are single-use, time-bounded and irrevocably revocable', () => {
  let now = 100;
  const grants = createRemoteGrants(() => now);
  assert.equal(grants.consumeInvite('not-a-token'), false);
  assert.throws(() => grants.issueSession(), /PAIR_EXPIRED/);
  assert.equal(grants.consumeInvite(grants.invite), true);
  assert.equal(grants.consumeInvite(grants.invite), false);
  const session = grants.issueSession();
  assert.throws(() => grants.issueSession(), /PAIR_EXPIRED/);
  for (let i = 0; i < 32; i++) assert.equal(grants.use(session.token), true);
  assert.equal(grants.use(session.token), false);
  now = session.expires;
  assert.equal(grants.valid(session.token), false);
  const revoked = createRemoteGrants(() => now);
  revoked.revoke();
  assert.equal(revoked.consumeInvite(revoked.invite), false);
  assert.throws(() => revoked.issueSession(), /PAIR_EXPIRED/);
  const expired = createRemoteGrants(() => now);
  now = expired.inviteExpires;
  assert.equal(expired.consumeInvite(expired.invite), false);
});

test('TLS remote read server: pair once, review exact reads, deny traversal and writes, revoke, audit', { skip: process.platform !== 'linux' }, async t => {
  const base = await mkdtemp(join(tmpdir(), 'forge-remote-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'workspace');
  await mkdir(root);
  await writeFile(join(root, 'a.txt'), 'private fixture\nsecond line');
  const keyFile = join(base, 'key.pem');
  const certFile = join(base, 'cert.pem');
  const generated = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { stdio: 'ignore' });
  assert.equal(generated.status, 0);
  const tls = { key: await readFile(keyFile), cert: await readFile(certFile) };
  const reviews = [];
  let auditPath;
  let pairs = 0;
  let allow = false;
  const remote = await startRemoteReadServer({ root, tls, publicOrigin: 'https://localhost', port: 0,
    confirmWorkspace: async action => action.root === root,
    approvePair: async () => { pairs++; return true; },
    approveAction: async action => { reviews.push(action); return allow; },
    auditReady: path => { auditPath = path; },
  });
  t.after(async () => { await remote.close(); await rm(dirname(auditPath), { recursive: true, force: true }); });
  const invite = new URLSearchParams(new URL(remote.invitation).hash.slice(1)).get('forgeai');
  const call = (path, body, token, origin) => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: remote.port, path, method: 'POST', ca: tls.cert, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}) } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(text), headers: res.headers }); } catch (error) { reject(error); } });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('timeout')));
    req.end(JSON.stringify(body));
  });
  const action = { tool: 'read_file', path: 'a.txt', start: 2, count: 1 };
  assert.equal((await call('/v1/tool', action)).status, 401);
  assert.equal((await call('/v1/pair', { invite }, null, 'https://evil.example')).status, 403);
  const pair = await call('/v1/pair', { invite }, null, 'http://tauri.localhost');
  assert.equal(pair.status, 200);
  assert.equal(pair.headers['access-control-allow-origin'], 'http://tauri.localhost');
  const token = pair.body.token;
  assert.equal((await call('/v1/pair', { invite })).status, 401);
  assert.equal(pairs, 1);
  assert.equal((await call('/v1/tool', { tool: 'stage_edit', path: 'a.txt', edits: [] }, token)).status, 400);
  assert.equal((await call('/v1/tool', { ...action, path: '../key.pem' }, token)).status, 400);
  assert.equal(reviews.length, 0);
  const auditEvent = { tool: 'read_file', status: 'denied', actionHash: 'a'.repeat(64) };
  assert.equal((await call('/v1/audit', auditEvent)).status, 401);
  for (const invalid of [{ ...auditEvent, path: 'a.txt' }, { ...auditEvent, status: 'remote_approved' }, { ...auditEvent, actionHash: 'wrong' }, { tool: 'run_command', status: 'approved', actionHash: auditEvent.actionHash }, { tool: 'read_file', status: 'approved' }]) {
    assert.equal((await call('/v1/audit', invalid, token)).status, 400);
  }
  assert.deepEqual((await call('/v1/audit', auditEvent, token)).body, { recorded: true });
  assert.equal(reviews.length, 0);
  assert.equal((await call('/v1/tool', action, token)).status, 403);
  allow = true;
  const read = await call('/v1/tool', action, token);
  assert.equal(read.status, 200);
  assert.equal(read.body.result.text, 'second line');
  assert.deepEqual(reviews, [action, action]);
  assert.equal((await call('/v1/disconnect', {}, token)).status, 200);
  assert.equal((await call('/v1/status', {}, token)).status, 401);
  assert.equal((await call('/v1/audit', auditEvent, token)).status, 401);
  await remote.close();
  assert.equal((await verifyAuditLog(auditPath)).valid, true);
  const audit = await readFile(auditPath, 'utf8');
  assert.ok(audit.includes('client_denied'));
  for (const secret of [invite, token, 'private fixture', 'second line']) assert.equal(audit.includes(secret), false);
});


test('remote client and host interoperate over certificate-verified HTTPS', { skip: process.platform !== 'linux', timeout: 15000 }, async t => {
  const base = await mkdtemp(join(tmpdir(), 'forge-remote-client-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'workspace');
  await mkdir(root);
  await writeFile(join(root, 'a.txt'), 'fixture first\nfixture second');
  const keyFile = join(base, 'key.pem');
  const certFile = join(base, 'cert.pem');
  assert.equal(spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' }).status, 0);
  let auditPath;
  const actions = [];
  const remote = await startRemoteReadServer({ root, tls: { key: await readFile(keyFile), cert: await readFile(certFile) }, publicOrigin: 'https://127.0.0.1', port: 0,
    confirmWorkspace: async action => action.root === root, approvePair: async () => true,
    approveAction: async action => { actions.push(action); return true; }, auditReady: path => { auditPath = path; },
  });
  t.after(async () => { await remote.close(); await rm(dirname(auditPath), { recursive: true, force: true }); });
  const invitation = remote.invitation.replace('https://127.0.0.1/', `https://127.0.0.1:${remote.port}/`);
  // NODE_EXTRA_CA_CERTS is read at process start. Trust only the fixture CA,
  // not a certificate-verification bypass. Invitation passes over stdin.
  const code = `
    import assert from 'node:assert/strict';
    import { createRemoteReadClient } from './packages/permissions/src/remote-read-client.mjs';
    let input = ''; for await (const chunk of process.stdin) input += chunk;
    const client = createRemoteReadClient();
    await client.pair(input); await client.verify();
    await client.audit({tool: 'read_file', status: 'requested', actionHash: 'a'.repeat(64)});
    const result = await client.read({ tool: 'read_file', path: 'a.txt', start: 2, count: 1 });
    assert.equal(result.text, 'fixture second');
    await client.disconnect(); assert.equal(client.status(), null);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: new URL('../../', import.meta.url), env: { ...process.env, NODE_EXTRA_CA_CERTS: certFile, NODE_TLS_REJECT_UNAUTHORIZED: '1' }, stdio: ['pipe', 'ignore', 'pipe'] });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const errors = [];
  child.stderr.on('data', chunk => errors.push(chunk.toString()));
  child.stdin.end(invitation);
  const status = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
  assert.equal(status, 0, errors.join(''));
  assert.deepEqual(actions, [{ tool: 'read_file', path: 'a.txt', start: 2, count: 1 }]);
  await remote.close();
  assert.equal((await verifyAuditLog(auditPath)).valid, true);
});
