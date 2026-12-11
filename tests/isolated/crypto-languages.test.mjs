import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup, EncryptedBackupError } from '../../apps/desktop/src/features/settings/encryptedBackup.ts';
import { detectLanguage, languageDirection, isSupportedLanguage, SUPPORTED_LANGUAGES } from '../../packages/core/src/languages.ts';

// One dependency-free suite owns all encrypted backup assertions. This replaces
// both the previous isolated smoke case and the duplicate Vitest suite.
const PASS = 'correct horse battery';
const FAST = 100_000;
async function expectCode(promise, code) {
  await assert.rejects(promise, error => error instanceof EncryptedBackupError && error.code === code);
}
test('encrypted backup round-trips with no plaintext in the envelope', async () => {
  const text = JSON.stringify({ version: 1, profiles: [{ name: 'x' }], keys: ['test-only-credential'] });
  const file = await encryptBackup(text, PASS, FAST);
  assert.ok(!file.includes('profiles'));
  assert.ok(!file.includes('test-only-credential'));
  assert.equal(await decryptBackup(file, PASS), text);
});
test('encrypted backup stores KDF parameters and fresh salt and IV', async () => {
  const a = JSON.parse(await encryptBackup('{}', PASS, FAST));
  const b = JSON.parse(await encryptBackup('{}', PASS, FAST));
  assert.equal(a.kdf.iterations, FAST);
  assert.notEqual(a.kdf.salt, b.kdf.salt);
  assert.notEqual(a.cipher.iv, b.cipher.iv);
});
test('encrypted backup rejects a wrong passphrase', async () => {
  const file = await encryptBackup('{}', PASS, FAST);
  await expectCode(decryptBackup(file, 'wrong passphrase!!'), 'wrongPassphrase');
});
test('encrypted backup rejects a short passphrase before encrypting', async () => {
  await expectCode(encryptBackup('{}', 'short', FAST), 'passphraseTooShort');
});
test('encrypted backup detects KDF parameter tampering', async () => {
  const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
  file.kdf.iterations = FAST + 1;
  await expectCode(decryptBackup(JSON.stringify(file), PASS), 'wrongPassphrase');
});
test('encrypted backup detects ciphertext tampering', async () => {
  const file = JSON.parse(await encryptBackup('{"a":1}', PASS, FAST));
  const bytes = atob(file.data).split('').map(c => c.charCodeAt(0));
  bytes[0] = (bytes[0] ^ 1) & 0xff;
  file.data = btoa(String.fromCharCode(...bytes));
  await expectCode(decryptBackup(JSON.stringify(file), PASS), 'wrongPassphrase');
});
test('encrypted backup rejects malformed, unknown-format and unsupported-version files', async () => {
  await expectCode(decryptBackup('not json', PASS), 'invalidBackup');
  await expectCode(decryptBackup('{"format":"other"}', PASS), 'invalidBackup');
  const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
  await expectCode(decryptBackup(JSON.stringify({ ...file, version: 2 }), PASS), 'unsupportedBackup');
});
test('encrypted backup rejects unsafe iteration counts before encryption and decryption', async () => {
  await expectCode(encryptBackup('{}', PASS, 2), 'unsupportedBackup');
  const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
  await expectCode(decryptBackup(JSON.stringify({ ...file, kdf: { ...file.kdf, iterations: 10 } }), PASS), 'unsupportedBackup');
});

test('language detection preserves regional codes and enables all RTL locales', () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 12);
  for (const code of ['fa', 'ar', 'ur']) assert.equal(languageDirection(code), 'rtl');
  assert.equal(detectLanguage('pt-PT'), 'pt-BR');
  assert.equal(detectLanguage('zh-cn'), 'zh-CN');
  assert.equal(detectLanguage('xx'), 'en');
  assert.equal(isSupportedLanguage('__proto__'), false);
});
