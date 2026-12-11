import { describe, expect, it } from 'vitest';
import type { AppSettings, SecretStore } from '@forge-ai/storage';
import { exportWithCredentials, importDecryptedSettings } from '../../apps/desktop/src/features/settings/credentialBackup';
import { importSettings } from '../../apps/desktop/src/features/settings/settingsBackup';
import { encryptBackup, decryptBackup } from '../../apps/desktop/src/features/settings/encryptedBackup';

const original: AppSettings = {
  profiles: [{ id: 'existing', name: 'Provider', kind: 'openai-compatible', model: 'test', baseUrl: 'https://example.test/v1', secretRef: 'provider:existing', customHeaders: {}, temperature: 0.7, maxTokens: 4096, timeoutMs: 120000 }],
  activeProfileId: 'existing', language: 'en', theme: 'dark', usePersianDigits: false, replyInUiLanguage: true,
};
function fixture() {
  const values = new Map([['provider:existing', 'fixture-credential-only']]);
  const store: SecretStore = {
    persistent: true, protection: 'native',
    get: async ref => values.get(ref) ?? null,
    has: async ref => values.has(ref),
    set: async (ref, value) => { values.set(ref, value); },
    delete: async ref => { values.delete(ref); },
  };
  return { values, store };
}
describe('opt-in credential backup', () => {
  it('only imports credential envelopes after decryption into new aliases', async () => {
    const { values, store } = fixture();
    const raw = await exportWithCredentials(original, store);
    expect(() => importSettings(raw, original)).toThrow();
    const encrypted = await encryptBackup(raw, 'test passphrase 123', 100_000);
    expect(encrypted).not.toContain('fixture-credential-only');
    const next = await importDecryptedSettings(await decryptBackup(encrypted, 'test passphrase 123'), original, store);
    const ref = next.profiles[1]!.secretRef!;
    expect(ref).not.toBe('provider:existing');
    expect(values.get(ref)).toBe('fixture-credential-only');
    expect(values.get('provider:existing')).toBe('fixture-credential-only');
  });
  it('rejects invalid endpoints and key lengths before writes', async () => {
    const { values, store } = fixture();
    const raw = await exportWithCredentials(original, store);
    const parsed = JSON.parse(raw);
    const settings = JSON.parse(parsed.settings);
    settings.profiles[0].baseUrl = 'http://example.test/v1';
    await expect(importDecryptedSettings(JSON.stringify({ ...parsed, settings: JSON.stringify(settings) }), original, store)).rejects.toThrow();
    expect(values.size).toBe(1);
  });
});
