import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePublicReference, withPublicGeminiCache } from '../../packages/providers/src/gemini-public-cache.mjs';

const reference = 'Public documentation example. '.repeat(100);
const apiKey = 'test-credential-not-in-reference';
const model = 'gemini-2.5-flash';
const resource = 'cachedContents/test-id';
const json = (body, status = 200) => Response.json(body, { status });
const created = () => ({ name: resource, model: `models/${model}`, expireTime: new Date(Date.now() + 600_000).toISOString() });
const answer = () => ({ candidates: [{ content: { parts: [{ text: 'private reasoning', thought: true }, { text: 'public answer' }] } }], usageMetadata: { cachedContentTokenCount: 1234 } });
function fixture(handler) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    assert.equal(new URL(url).origin, 'https://generativelanguage.googleapis.com');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers['x-goog-api-key'], apiKey);
    assert(!url.includes(apiKey));
    assert(!init.body?.includes(apiKey));
    return handler?.(url, init, calls.length) ?? (init.method === 'DELETE' ? new Response(null, { status: 204 }) : json(url.endsWith('/cachedContents') ? created() : answer()));
  };
  return { calls, options: { reference, apiKey, model, confirmedPublic: true, fetcher } };
}

test('creates only reviewed reference, reuses resource without system override, deletes on exit', async () => {
  const { calls, options } = fixture();
  let staleAsk;
  await withPublicGeminiCache(options, async ask => {
    staleAsk = ask;
    assert.deepEqual(await ask('first question'), { text: 'public answer', cachedTokens: 1234 });
    await ask('second question');
  });
  assert.deepEqual(calls.map(call => call.method), ['POST', 'POST', 'POST', 'DELETE']);
  assert.equal(calls[0].body.ttl, '600s');
  assert.equal(calls[0].body.contents[0].parts[0].text, reference);
  assert(calls[0].body.systemInstruction);
  for (const [index, question] of ['first question', 'second question'].entries()) {
    const body = calls[index + 1].body;
    assert.equal(body.cachedContent, resource);
    assert(!('systemInstruction' in body));
    assert.equal(body.contents[0].parts[0].text, question);
    assert(!JSON.stringify(body).includes(reference));
  }
  assert(calls[3].url.endsWith(resource));
  await assert.rejects(staleAsk('late'), /geminiCacheSessionLimit/);
});

test('never sends when unapproved, unsupported, oversized, or credential-like', async () => {
  const { calls, options } = fixture();
  for (const patch of [{ confirmedPublic: false }, { model: 'gemini-4-neon' }, { model: '../../other' }, { reference: 'x'.repeat(131073) }, { reference: reference + apiKey }, { reference: reference + 'password=secretvalue123' }]) {
    await assert.rejects(withPublicGeminiCache({ ...options, ...patch }, async () => {}), /geminiCache/);
  }
  assert.equal(calls.length, 0);
  assert.throws(() => validatePublicReference(reference + '-----BEGIN PRIVATE KEY-----', apiKey), /geminiCacheSecret/);
});

test('unsupported service response is not retried or silently downgraded', async () => {
  const { calls, options } = fixture(() => json({ error: { message: 'unsupported' } }, 400));
  await assert.rejects(withPublicGeminiCache(options, async () => assert.fail('unexpected callback')), /geminiCacheFailed/);
  assert.equal(calls.length, 1);
});

test('malformed creation is not followed; valid resource is cleaned up', async () => {
  const { calls, options } = fixture((url, init) => init.method === 'POST' && url.endsWith('/cachedContents') ? json({ ...created(), model: 'models/different' }) : undefined);
  await assert.rejects(withPublicGeminiCache(options, async () => assert.fail('unexpected callback')), /geminiCacheFailed/);
  assert.deepEqual(calls.map(call => call.method), ['POST', 'DELETE']);
  const invalid = fixture(() => json({ ...created(), name: 'cachedContents/../../models' }));
  await assert.rejects(withPublicGeminiCache(invalid.options, async () => assert.fail('unexpected callback')), /geminiCacheFailed/);
  assert.equal(invalid.calls.length, 1);
});

test('aborted user session still deletes with independent signal', async () => {
  const controller = new AbortController();
  const { calls, options } = fixture((url, init) => {
    if (init.method === 'DELETE') assert.equal(init.signal.aborted, false);
    return undefined;
  });
  await assert.rejects(withPublicGeminiCache({ ...options, signal: controller.signal }, async ask => {
    controller.abort();
    await ask('never sent');
  }));
  assert.deepEqual(calls.map(call => call.method), ['POST', 'DELETE']);
});

test('bounds questions and reports failed cleanup without another request', async () => {
  let failed = false;
  const { calls, options } = fixture((url, init) => init.method === 'DELETE' ? json({}, 503) : undefined);
  await withPublicGeminiCache({ ...options, onCleanupFailure: () => { failed = true; } }, async ask => {
    await assert.rejects(ask('x'.repeat(8193)), /geminiCacheQuestionInvalid/);
    await assert.rejects(ask(apiKey), /geminiCacheSecret/);
    for (let index = 0; index < 20; index++) await ask(`question ${index}`);
    await assert.rejects(ask('one too many'), /geminiCacheSessionLimit/);
  });
  assert.equal(calls.length, 22);
  assert.equal(failed, true);
});

test('response cap stops oversize payload and attempts cleanup', async () => {
  const { calls, options } = fixture((url, init) => init.method === 'POST' && url.includes(':generateContent') ? json({ huge: 'x'.repeat(1048577) }) : undefined);
  await assert.rejects(withPublicGeminiCache(options, ask => ask('test')), /geminiCacheFailed/);
  assert.deepEqual(calls.map(call => call.method), ['POST', 'POST', 'DELETE']);
});
