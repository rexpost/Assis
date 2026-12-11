import test from 'node:test';
import assert from 'node:assert/strict';
import { runVoiceSession, HANDS_FREE_ROUNDS, VOICE_ROUND_MS } from '../../apps/desktop/src/features/device/voiceSession.ts';

const session = (overrides = {}) => {
  const texts = [];
  let calls = 0;
  let time = 0;
  const options = { handsFree: true, active: () => true, now: () => time,
    capture: async () => ({ text: `phrase ${++calls}` }), accept: text => texts.push(text), ...overrides };
  return { options, texts, calls: () => calls, advance: value => { time += value; } };
};
test('one explicit grant allows at most three serial captures; single mode allows one', async () => {
  const multi = session();
  await runVoiceSession(multi.options);
  assert.equal(multi.calls(), HANDS_FREE_ROUNDS);
  assert.deepEqual(multi.texts, ['phrase 1', 'phrase 2', 'phrase 3']);
  const single = session({ handsFree: false });
  await runVoiceSession(single.options);
  assert.equal(single.calls(), 1);
});
test('a cancelled capture never inserts stale text or restarts', async () => {
  let active = true;
  let complete;
  const fixture = session({ active: () => active, capture: () => new Promise(resolve => { complete = resolve; }) });
  const result = runVoiceSession(fixture.options);
  active = false;
  complete({ text: 'stale' });
  await result;
  assert.deepEqual(fixture.texts, []);
  const stopped = session({ active: () => false });
  await runVoiceSession(stopped.options);
  assert.equal(stopped.calls(), 0);
});
test('stop after a successful phrase preserves only accepted text and prevents next capture', async () => {
  let active = true;
  const fixture = session({ active: () => active });
  fixture.options.accept = text => { fixture.texts.push(text); active = false; };
  await runVoiceSession(fixture.options);
  assert.equal(fixture.calls(), 1);
  assert.deepEqual(fixture.texts, ['phrase 1']);
});
test('a failure never retries; invalid or overlong native results are rejected', async () => {
  for (const text of ['', ' ', 'x'.repeat(1201), 42]) {
    let calls = 0;
    const fixture = session({ capture: async () => { calls++; return { text }; } });
    await assert.rejects(runVoiceSession(fixture.options), /voiceUnavailable/);
    assert.equal(calls, 1);
    assert.deepEqual(fixture.texts, []);
  }
  let calls = 0;
  const fixture = session({ capture: async () => { calls++; throw new Error('voicePermissionDenied'); } });
  await assert.rejects(runVoiceSession(fixture.options), /voicePermissionDenied/);
  assert.equal(calls, 1);
});
test('do not start a later capture without sufficient remaining time; discard expired results', async () => {
  const fixture = session();
  const capture = fixture.options.capture;
  fixture.options.capture = async () => { fixture.advance(VOICE_ROUND_MS + 1); return capture(); };
  await runVoiceSession(fixture.options);
  assert.equal(fixture.calls(), 2);
  assert.deepEqual(fixture.texts, ['phrase 1', 'phrase 2']);
  const expired = session();
  const original = expired.options.capture;
  expired.options.capture = async () => { expired.advance(HANDS_FREE_ROUNDS * VOICE_ROUND_MS + 1); return original(); };
  await runVoiceSession(expired.options);
  assert.deepEqual(expired.texts, []);
  assert.equal(expired.calls(), 1);
});
