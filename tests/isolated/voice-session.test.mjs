import test from 'node:test';
import assert from 'node:assert/strict';
import { runVoiceSession, runVoiceConversation, speechParts, HANDS_FREE_ROUNDS, VOICE_ROUND_MS, VOICE_CHAT_TURNS, MAX_SPOKEN_CHARS, MAX_SPOKEN_PARTS } from '../../apps/desktop/src/features/device/voiceSession.ts';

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

const conversation = (overrides = {}) => {
  const log = [];
  let heard = 0;
  const options = { active: () => true, capture: async () => ({ text: `question ${++heard}` }),
    submit: async text => { log.push(`send:${text}`); return `answer to ${text}`; }, speak: async text => { log.push(`say:${text}`); },
    onPhase: phase => log.push(phase), ...overrides };
  return { options, log };
};
test('a voice conversation alternates listen, send and speak for a bounded number of turns', async () => {
  const fixture = conversation({ turns: 2 });
  await runVoiceConversation(fixture.options);
  assert.deepEqual(fixture.log, ['listening', 'thinking', 'send:question 1', 'speaking', 'say:answer to question 1',
    'listening', 'thinking', 'send:question 2', 'speaking', 'say:answer to question 2']);
  const capped = conversation({ turns: 1000 });
  let sent = 0;
  capped.options.submit = async () => { sent++; return 'ok'; };
  await runVoiceConversation(capped.options);
  assert.equal(sent, VOICE_CHAT_TURNS);
});
test('a voice conversation stops on a failed reply, a cancel, or an invalid transcript and never retries', async () => {
  const failed = conversation({ submit: async () => null });
  await runVoiceConversation(failed.options);
  assert.deepEqual(failed.log, ['listening', 'thinking']);
  let active = true;
  const cancelled = conversation({ active: () => active, submit: async () => { active = false; return 'late reply'; } });
  await runVoiceConversation(cancelled.options);
  assert.ok(!cancelled.log.some(entry => entry.startsWith('say:')));
  for (const text of ['', '  ', 'x'.repeat(MAX_SPOKEN_CHARS + 1), 42]) {
    let sent = 0;
    const invalid = conversation({ capture: async () => ({ text }), submit: async () => { sent++; return 'no'; } });
    await assert.rejects(runVoiceConversation(invalid.options), /voiceUnavailable/);
    assert.equal(sent, 0);
  }
  let captures = 0;
  const denied = conversation({ capture: async () => { captures++; throw new Error('voicePermissionDenied'); } });
  await assert.rejects(runVoiceConversation(denied.options), /voicePermissionDenied/);
  assert.equal(captures, 1);
});
test('replies are read as plain bounded chunks without code, markup or control characters', () => {
  assert.deepEqual(speechParts('## Title\n**Bold** and `code` and [a link](https://x.test).'), ['Title\nBold and code and a link.']);
  assert.deepEqual(speechParts('Before\n```js\nsecret()\n```\nAfter'), ['Before\n \nAfter']);
  assert.deepEqual(speechParts('```only code```'), []);
  assert.deepEqual(speechParts('a\u0000b\u001bc'), ['a b c']);
  const long = Array.from({ length: 400 }, (_, index) => `Sentence number ${index}.`).join(' ');
  const parts = speechParts(long);
  assert.ok(parts.length > 1 && parts.length <= MAX_SPOKEN_PARTS);
  for (const part of parts) assert.ok(part.length > 0 && part.length <= MAX_SPOKEN_CHARS);
  assert.ok(speechParts('x'.repeat(MAX_SPOKEN_CHARS * 20)).length <= MAX_SPOKEN_PARTS);
});
