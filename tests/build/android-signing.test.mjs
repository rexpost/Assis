import test from 'node:test';
import assert from 'node:assert/strict';
import { signingEnabled, javaPropertyValue } from '../../scripts/android-signing.mjs';

const complete = { ANDROID_KEYSTORE_BASE64: 'fixture', ANDROID_KEYSTORE_PASSWORD: 'fixture', ANDROID_KEY_ALIAS: 'fixture', ANDROID_KEY_PASSWORD: 'fixture' };
test('only completely absent signing secrets permit a debug build', () => {
  assert.equal(signingEnabled({}), false);
  assert.equal(signingEnabled(complete), true);
  for (const name of Object.keys(complete)) {
    assert.throws(() => signingEnabled({ ...complete, [name]: '' }), error => error.message.includes(name) && !error.message.includes('fixture'));
    assert.throws(() => signingEnabled({ [name]: 'fixture' }), /Incomplete Android signing configuration/);
  }
});
test('Java properties values preserve spaces, non-ASCII, supplementary characters and line delimiters', () => {
  assert.equal(javaPropertyValue(' leading\tnewline\r\n\\:=#!é🔐'), String.raw`\u0020leading\u0009newline\u000d\u000a\\\:\=\#\!\u00e9\ud83d\udd10`);
  assert.equal(javaPropertyValue('fixture'), 'fixture');
});
