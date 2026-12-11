import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup } from '../../apps/desktop/src/features/settings/encryptedBackup.ts';
import { detectLanguage, languageDirection, isSupportedLanguage, SUPPORTED_LANGUAGES } from '../../packages/core/src/languages.ts';
test('isolated WebCrypto encrypted backup rejects wrong passwords and malformed parameters', async () => {
  const pass = 'test-passphrase-long';
  const content = '{"keys":["test-only-credential"]}';
  const encrypted = await encryptBackup(content, pass, 100000);
  assert.ok(!encrypted.includes('test-only-credential'));
  assert.equal(await decryptBackup(encrypted, pass), content);
  await assert.rejects(decryptBackup(encrypted, 'wrong-passphrase'), { code: 'wrongPassphrase' });
  await assert.rejects(encryptBackup(content, pass, 2), { code: 'unsupportedBackup' });
});
test('language detection preserves regional codes and enables all RTL locales', () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 12);
  for (const code of ['fa', 'ar', 'ur']) assert.equal(languageDirection(code), 'rtl');
  assert.equal(detectLanguage('pt-PT'), 'pt-BR');
  assert.equal(detectLanguage('zh-cn'), 'zh-CN');
  assert.equal(detectLanguage('xx'), 'en');
  assert.equal(isSupportedLanguage('__proto__'), false);
});
