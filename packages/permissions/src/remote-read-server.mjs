// A foreground, single-client, TLS-only read capability. No command, write,
// agent permission change or credential storage is exposed by this server.
import { createServer } from 'node:https';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendAuditEvent, createPermissionState } from './index.mjs';
import { createAgentSession } from './agent-session.mjs';
import { openReadOnlyWorkspace } from './read-only-workspace.mjs';
import { parseReadAgentResponse } from './read-agent-protocol.mjs';
import { validClientAudit } from './remote-read-audit.mjs';

const MAX_BODY = 8192;
const CLIENT_AUDIT_LIMIT = 256;
const routes = new Set(['/v1/pair', '/v1/status', '/v1/tool', '/v1/disconnect', '/v1/audit']);
const MAX_RESULT = 65536;
const INVITE_TTL = 120_000;
const SESSION_TTL = 900_000;
const ORIGINS = new Set(['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost']);
const token = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest();
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const matches = (stored, value) => typeof value === 'string' && tokenPattern.test(value) && timingSafeEqual(stored, hash(value));
const failure = code => { throw new Error(code); };

export function createRemoteGrants(clock = Date.now) {
  const invite = token();
  const invitation = { hash: hash(invite), expires: clock() + INVITE_TTL };
  let consumed = false;
  let revoked = false;
  let session = null;
  return Object.freeze({
    invite, inviteExpires: invitation.expires,
    consumeInvite(value) {
      if (revoked || consumed || clock() >= invitation.expires || !matches(invitation.hash, value)) return false;
      consumed = true;
      return true;
    },
    issueSession() {
      if (revoked || !consumed || session || clock() >= invitation.expires) return failure('PAIR_EXPIRED');
      const value = token();
      session = { hash: hash(value), expires: clock() + SESSION_TTL, remaining: 32 };
      return { token: value, expires: session.expires };
    },
    valid(value) { return session !== null && clock() < session.expires && matches(session.hash, value); },
    use(value) {
      if (!session || clock() >= session.expires || !matches(session.hash, value) || session.remaining <= 0) return false;
      session.remaining--;
      return true;
    },
    revoke() { if (session) { session.hash.fill(0); session.expires = 0; session.remaining = 0; } consumed = true; revoked = true; },
  });
}

function exactObject(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
async function body(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') failure('INVALID_BODY');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) failure('BODY_LIMIT');
    chunks.push(chunk);
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { return failure('INVALID_BODY'); }
}
function bearer(req) {
  const value = req.headers.authorization;
  if (typeof value !== 'string' || !value.startsWith('Bearer ')) return '';
  return value.slice(7);
}
function origin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.origin.length > 180) failure('INVALID_ORIGIN');
  return url.origin;
}
function send(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > MAX_RESULT) { res.writeHead(500); res.end('{"error":"RESULT_LIMIT"}'); return; }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  res.end(text);
}

export async function startRemoteReadServer({ root, tls, publicOrigin, bindHost = '127.0.0.1', port, confirmWorkspace, approvePair, approveAction, auditReady, signal }) {
  signal?.throwIfAborted();
  const publicUrl = origin(publicOrigin);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) failure('INVALID_PORT');
  const workspace = await openReadOnlyWorkspace(root);
  let server;
  let session;
  let grants;
  let closed = false;
  let closeTask;
  const sockets = new Set();
  let activeRequests = 0;
  let reviewBusy = false;
  let clientAuditCount = 0;
  let audit;
  const close = () => {
    if (closeTask) return closeTask;
    closed = true;
    grants?.revoke();
    signal?.removeEventListener('abort', onAbort);
    closeTask = (async () => {
      if (server) {
        for (const socket of sockets) socket.destroy();
        if (server.listening) await new Promise(resolve => server.close(resolve));
      }
      try { await session?.trustedReview.clearCache(); if (audit) await audit({ tool: 'remote_workspace', status: 'closed' }); }
      finally { await workspace.close(); }
    })();
    return closeTask;
  };
  const onAbort = () => { void close().catch(() => {}); };
  try {
    const directory = await mkdtemp(join(homedir(), '.forgeai-audit-'));
    const logPath = join(directory, 'audit.jsonl');
    const workspaceId = randomUUID();
    // Node's append helper is sequential only; serialize the whole audit chain.
    let auditQueue = Promise.resolve();
    audit = event => {
      const result = auditQueue.then(() => appendAuditEvent(logPath, { ...event, workspaceId }));
      auditQueue = result.catch(() => {});
      return result;
    };
    auditReady(logPath);
    await audit({ tool: 'remote_workspace', status: 'requested' });
    const accepted = await confirmWorkspace({ root: workspace.rootDisplay, origin: publicUrl, bindHost, port });
    signal?.throwIfAborted();
    if (accepted !== true) { await audit({ tool: 'remote_workspace', status: 'denied' }); failure('AGENT_ACTION_DENIED'); }
    grants = createRemoteGrants();
    session = createAgentSession({ adapter: workspace, policy: createPermissionState({ workspaceId, mode: 'plan' }), audit });
    await audit({ tool: 'remote_workspace', status: 'opened' });
    async function route(req, res) {
      if (closed) return send(res, 503, { error: 'CLOSED' });
      const requestOrigin = req.headers.origin;
      if (requestOrigin !== undefined && !ORIGINS.has(requestOrigin)) return send(res, 403, { error: 'ORIGIN_DENIED' });
      if (requestOrigin) {
        res.setHeader('access-control-allow-origin', requestOrigin);
        res.setHeader('vary', 'Origin');
      }
      if (req.method === 'OPTIONS' && requestOrigin && routes.has(req.url)) {
        res.writeHead(204, { 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', 'cache-control': 'no-store' }); res.end(); return;
      }
      if (req.method !== 'POST' || !routes.has(req.url)) return send(res, 404, { error: 'NOT_FOUND' });
      if (activeRequests >= 4) return send(res, 429, { error: 'BUSY' });
      activeRequests++;
      const active = () => !closed && !res.destroyed && !res.writableEnded && !req.aborted && !signal?.aborted;
      let auditedRequest = false;
      try {
        if (req.url === '/v1/pair') {
          const value = await body(req);
          if (!active()) return;
          if (!exactObject(value, ['invite']) || reviewBusy || !grants.consumeInvite(value.invite)) return send(res, 401, { error: 'PAIR_DENIED' });
          reviewBusy = true;
          auditedRequest = true;
          try {
            await audit({ tool: 'remote_pair', status: 'requested' });
            if (!active() || await approvePair({ address: req.socket.remoteAddress ?? '' }) !== true || !active()) {
              await audit({ tool: 'remote_pair', status: 'denied' }); return send(res, 403, { error: 'PAIR_DENIED' });
            }
            await audit({ tool: 'remote_pair', status: 'approved' });
            if (!active()) return;
            const issued = grants.issueSession();
            send(res, 200, issued);
          } finally { reviewBusy = false; }
          return;
        }
        const credential = bearer(req);
        if (!grants.valid(credential)) return send(res, 401, { error: 'SESSION_INVALID' });
        if (req.url === '/v1/tool') {
          if (!grants.use(credential)) return send(res, 403, { error: 'TOOL_DENIED' });
          auditedRequest = true;
        }
        const value = await body(req);
        if (!active() || !grants.valid(credential)) return send(res, 401, { error: 'SESSION_INVALID' });
        if (req.url === '/v1/status' || req.url === '/v1/disconnect') {
          if (!exactObject(value, [])) return send(res, 400, { error: 'INVALID_BODY' });
          if (req.url === '/v1/disconnect') {
            grants.revoke();
            await audit({ tool: 'remote_pair', status: 'revoked' });
            await session.trustedReview.clearCache();
          }
          return send(res, 200, { connected: req.url === '/v1/status' });
        }
        if (req.url === '/v1/audit') {
          if (!validClientAudit(value)) return send(res, 400, { error: 'INVALID_BODY' });
          if (clientAuditCount >= CLIENT_AUDIT_LIMIT) return send(res, 429, { error: 'AUDIT_LIMIT' });
          clientAuditCount++;
          // Client assertions are never treated as host authorization or evidence of execution.
          await audit({ tool: value.tool, status: `client_${value.status}`, ...(value.actionHash ? { actionHash: value.actionHash } : {}) });
          if (!active() || !grants.valid(credential)) return send(res, 401, { error: 'SESSION_INVALID' });
          return send(res, 200, { recorded: true });
        }
        if (reviewBusy) return send(res, 409, { error: 'BUSY' });
        const action = parseReadAgentResponse(JSON.stringify(value));
        if ('final' in action) return send(res, 403, { error: 'TOOL_DENIED' });
        reviewBusy = true;
        const event = status => audit({ tool: action.tool, status, actionHash: hash(JSON.stringify(action)).toString('hex') });
        try {
          await event('remote_requested');
          if (!active() || !grants.valid(credential) || await approveAction(structuredClone(action)) !== true || !active() || !grants.valid(credential)) {
            await event('remote_denied'); return send(res, 403, { error: 'TOOL_DENIED' });
          }
          await event('remote_approved');
          if (!active() || !grants.valid(credential)) return send(res, 403, { error: 'TOOL_DENIED' });
          let result;
          switch (action.tool) {
            case 'read_file': result = await session.tools.read(action.path, { start: action.start, count: action.count, knownHash: action.knownHash }); break;
            case 'list_directory': result = await session.tools.list(action.path, action.max); break;
            case 'search_file': result = await session.tools.search(action.path, action.query, action.max); break;
            default: return send(res, 403, { error: 'TOOL_DENIED' });
          }
          await event('remote_completed');
          if (!active() || !grants.valid(credential)) return send(res, 403, { error: 'TOOL_DENIED' });
          send(res, 200, { result });
        } finally { reviewBusy = false; }
      } catch {
        // Never return exceptions that may contain local paths or credential data.
        try { if (auditedRequest) await audit({ tool: 'remote_request', status: 'failed' }); } catch { /* Fail closed. */ }
        send(res, 400, { error: 'REQUEST_FAILED' });
      } finally { activeRequests--; }
    }
    server = createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2', requestTimeout: 20_000, headersTimeout: 10_000, keepAliveTimeout: 5_000, maxHeaderSize: 8192 }, (req, res) => { void route(req, res); });
    server.maxConnections = 12;
    server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.setTimeout(60_000, () => socket.destroy()); });
    server.on('error', () => { if (server.listening) void close().catch(() => {}); });
    signal?.addEventListener('abort', onAbort, { once: true });
    signal?.throwIfAborted();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, bindHost, () => {
        server.removeListener('error', reject);
        if (closed) { server.close(() => reject(new Error('CLOSED'))); return; }
        resolve();
      });
    });
    signal?.throwIfAborted();
    const address = server.address();
    if (!address || typeof address === 'string') failure('INVALID_BIND');
    return Object.freeze({ port: address.port, invitation: `${publicUrl}/#forgeai=${grants.invite}`, inviteExpires: grants.inviteExpires, close });
  } catch (error) { await close(); throw error; }
}
