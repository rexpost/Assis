import { parseReadAgentResponse, runReadAgent } from './read-agent-protocol.mjs';
import { createPermissionState, evaluatePermission } from './decision.mjs';
import { validClientAudit } from './remote-read-audit.mjs';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const maxBytes = 65536;
const fail = () => { throw new Error('REMOTE_REQUEST_FAILED'); };
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function parseRemoteInvitation(value) {
  if (typeof value !== 'string' || value.length > 256 || value !== value.trim()) return fail();
  const url = new URL(value);
  const match = /^#forgeai=([A-Za-z0-9_-]{43})$/.exec(url.hash);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || !match || url.origin.length > 180) return fail();
  // Require the canonical form emitted by the server: no alternate slash,
  // encoded hostname, whitespace, or visually misleading URL spelling.
  if (value !== `${url.origin}/#forgeai=${match[1]}`) return fail();
  return Object.freeze({ origin: url.origin, invite: match[1] });
}

async function jsonResponse(response) {
  if (!response.ok || response.redirected || !response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) return fail();
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

// No storage, credential forwarding, URL navigation, or automatic retries.
// Transport may be injected by tests; production uses the standard WebView fetch.
export function createRemoteReadClient({ fetcher = globalThis.fetch.bind(globalThis), clock = Date.now } = {}) {
  let session = null;
  let generation = 0;
  let active = null;
  const clear = () => { generation++; session = null; active?.abort(); };
  const status = () => {
    if (!session || clock() >= session.expires) return null;
    return { origin: session.origin, expires: session.expires, generation };
  };
  const send = async (origin, path, body, token, signal) => {
    if (active) return fail();
    signal?.throwIfAborted();
    const controller = new AbortController(); active = controller;
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 55_000);
    try {
      const response = await fetcher(`${origin}${path}`, {
        method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body), signal: controller.signal,
      });
      if (response.status === 401 && token) clear();
      if (response.url !== `${origin}${path}`) return fail();
      const result = await jsonResponse(response);
      controller.signal.throwIfAborted();
      return result;
    } catch { return fail(); }
    finally { controller.abort(); clearTimeout(timer); signal?.removeEventListener('abort', cancel); if (active === controller) active = null; }
  };
  const checkedSession = () => {
    if (!status()) { clear(); return fail(); }
    return session;
  };
  return Object.freeze({
    status, clear,
    async pair(value, signal) {
      if (session || active) return fail();
      const { origin, invite } = parseRemoteInvitation(value);
      const epoch = generation;
      const result = await send(origin, '/v1/pair', { invite }, null, signal);
      if (epoch !== generation || !exact(result, ['token', 'expires']) || typeof result.token !== 'string' || !tokenPattern.test(result.token) || !Number.isSafeInteger(result.expires) || result.expires <= clock() || result.expires > clock() + 900_000) return fail();
      session = { origin, token: result.token, expires: result.expires };
      return status();
    },
    async verify(signal) {
      const current = checkedSession();
      const result = await send(current.origin, '/v1/status', {}, current.token, signal);
      if (current !== session || !status() || !exact(result, ['connected']) || result.connected !== true) return fail();
      return status();
    },
    async read(action, signal) {
      const current = checkedSession();
      const parsed = parseReadAgentResponse(JSON.stringify(action));
      if ('final' in parsed) return fail();
      const result = await send(current.origin, '/v1/tool', parsed, current.token, signal);
      if (current !== session || !status() || !exact(result, ['result'])) return fail();
      return result.result;
    },
    async audit(event, signal) {
      if (!validClientAudit(event)) return fail();
      const current = checkedSession();
      const result = await send(current.origin, '/v1/audit', event, current.token, signal);
      if (current !== session || !status() || !exact(result, ['recorded']) || result.recorded !== true) return fail();
    },
    async disconnect(signal) {
      const current = checkedSession();
      if (active) return fail();
      try {
        const result = await send(current.origin, '/v1/disconnect', {}, current.token, signal);
        if (!exact(result, ['connected']) || result.connected !== false) return fail();
      } finally { clear(); }
    },
  });
}


// Read-only model integration uses the same approval protocol as local SAF.
// Host review remains mandatory and no other endpoints are exposed to the model.
export function runRemoteReadAgent({ client, prompt, request, approve, audit, signal }) {
  const initial = client.status();
  if (!initial) return fail();
  const policy = createPermissionState({ workspaceId: initial.origin, mode: 'plan' });
  const send = action => {
    signal?.throwIfAborted();
    const current = client.status();
    if (!current || current.origin !== initial.origin || current.expires !== initial.expires || current.generation !== initial.generation || evaluatePermission(policy, { tool: action.tool, risk: 'read' }).decision !== 'allow') return fail();
    return client.read(action, signal);
  };
  return runReadAgent({ prompt, request, approve, audit, signal,
    tools: {
      read: (path, args) => send({ tool: 'read_file', path, ...args }),
      list: (path, max) => send({ tool: 'list_directory', path, max }),
      search: (path, query, max) => send({ tool: 'search_file', path, query, max }),
    },
  });
}

// Manual browser actions use the same explicit review and metadata audit as
// agent requests. The host still independently approves and audits execution.
export async function reviewRemoteRead({ client, action, approve, signal }) {
  const parsed = parseReadAgentResponse(JSON.stringify(action));
  if ('final' in parsed) return fail();
  const initial = client.status();
  if (!initial || evaluatePermission(createPermissionState({ workspaceId: initial.origin, mode: 'plan' }), { tool: parsed.tool, risk: 'read' }).decision !== 'allow') return fail();
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parsed))));
  const actionHash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const checkSession = () => {
    signal?.throwIfAborted();
    const current = client.status();
    if (!current || current.origin !== initial.origin || current.expires !== initial.expires || current.generation !== initial.generation) return fail();
  };
  const event = async status => {
    checkSession();
    await client.audit({ tool: parsed.tool, status, actionHash }, signal);
    checkSession();
  };
  await event('requested');
  let approved;
  try { approved = await approve(structuredClone(parsed)); }
  catch (error) { await event('approval_cancelled'); throw error; }
  if (approved !== true) { await event('denied'); return { approved: false }; }
  await event('approved');
  let result;
  try { result = await client.read(parsed, signal); }
  catch (error) { await event('failed'); throw error; }
  await event('completed');
  return { approved: true, result };
}
