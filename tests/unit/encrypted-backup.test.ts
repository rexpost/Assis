import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup, EncryptedBackupError } from '../../apps/desktop/src/features/settings/encryptedBackup';

const PASS = 'correct horse battery';
// Low iteration count keeps the test fast; the production default is much higher.
const FAST = 100_000;

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
  await expect(promise).rejects.toBeInstanceOf(EncryptedBackupError);
}

describe('encrypted settings backup', () => {
  it('round-trips plaintext with the correct passphrase', async () => {
    const text = JSON.stringify({ version: 1, profiles: [{ name: 'x' }] });
    const file = await encryptBackup(text, PASS, FAST);
    expect(file).not.toContain('profiles');
    expect(await decryptBackup(file, PASS)).toBe(text);
  });

  it('stores KDF parameters in the file and uses fresh salt and IV each time', async () => {
    const a = JSON.parse(await encryptBackup('{}', PASS, FAST));
    const b = JSON.parse(await encryptBackup('{}', PASS, FAST));
    expect(a.kdf.iterations).toBe(FAST);
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
  });

  it('rejects a wrong passphrase', async () => {
    const file = await encryptBackup('{}', PASS, FAST);
    await expectCode(decryptBackup(file, 'wrong passphrase!!'), 'wrongPassphrase');
  });

  it('rejects a short passphrase before encrypting', async () => {
    await expectCode(encryptBackup('{}', 'short', FAST), 'passphraseTooShort');
  });

  it('detects tampering with KDF parameters bound as associated data', async () => {
    const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
    file.kdf.iterations = FAST + 1;
    await expectCode(decryptBackup(JSON.stringify(file), PASS), 'wrongPassphrase');
  });

  it('detects ciphertext tampering', async () => {
    const file = JSON.parse(await encryptBackup('{"a":1}', PASS, FAST));
    const bytes = atob(file.data).split('').map(c => c.charCodeAt(0));
    bytes[0] = (bytes[0]! ^ 1) & 0xff;
    file.data = btoa(String.fromCharCode(...bytes));
    await expectCode(decryptBackup(JSON.stringify(file), PASS), 'wrongPassphrase');
  });

  it('rejects malformed, unknown-format and unsupported-version files', async () => {
    await expectCode(decryptBackup('not json', PASS), 'invalidBackup');
    await expectCode(decryptBackup('{"format":"other"}', PASS), 'invalidBackup');
    const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
    await expectCode(decryptBackup(JSON.stringify({ ...file, version: 2 }), PASS), 'unsupportedBackup');
  });

  it('rejects iteration counts outside the allowed range', async () => {
    const file = JSON.parse(await encryptBackup('{}', PASS, FAST));
    await expectCode(decryptBackup(JSON.stringify({ ...file, kdf: { ...file.kdf, iterations: 10 } }), PASS), 'unsupportedBackup');
  });
});
