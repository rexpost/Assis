import { describe, expect, it } from 'vitest';
import { createProfile } from '@forge-ai/config';
import { createSecretStore, migrateLegacySettings, parseSettings, parseSettingsSnapshot, secretErrorKey, type AppSettings } from '@forge-ai/storage';
import { exportSettings, importSettings } from '../../apps/desktop/src/features/settings/settingsBackup';

const settings = (): AppSettings => {
  const profile = { ...createProfile('openai'), id: 'p', secretRef: 'provider:p' };
  return { profiles: [profile], activeProfileId: 'p', language: 'en', theme: 'dark', usePersianDigits: false, replyInUiLanguage: true };
};
describe('C0 storage', () => {
  it('routes native operations without a plaintext fallback, preserving alias isolation', async () => {
    const values = new Map<string, string>();
    const store = createSecretStore({ android: true, async invoke<T>(command: string, args?: Record<string, unknown>) {
      const key = String(args?.key); let result: unknown;
      if (command === 'set_secret') values.set(key, String(args?.value));
      else if (command === 'get_secret') result = values.get(key) ?? null;
      else if (command === 'has_secret') result = values.has(key);
      else if (command === 'delete_secret') values.delete(key);
      else throw new Error('unexpected command');
      return result as T;
    } });
    await store.set('provider:a', 'test-value');
    expect(await store.has('provider:a')).toBe(true);
    expect(await store.get('provider:b')).toBeNull();
    expect(await store.get('provider:a')).toBe('test-value');
    await store.delete('provider:a');
    expect(await store.has('provider:a')).toBe(false);
    expect(secretErrorKey('Plugin returned: secretKeyInvalidated', 'network')).toBe('secretKeyInvalidated');
  });
  it('migrates v1 settings and rejects malformed or unsupported snapshots', () => {
    const value = settings();
    const raw = JSON.stringify({ ...value, profiles: [{ ...value.profiles[0], apiKey: 'legacy-plaintext', customHeaders: { Authorization: 'legacy-token' } }] });
    const migrated = parseSettings(raw, value);
    expect(JSON.stringify(migrated)).not.toContain('legacy-');
    expect(migrated.profiles[0]?.secretRef).toBe('provider:p');
    expect(parseSettingsSnapshot({ version: 1, json: raw }, value)).toEqual(migrated);
    expect(() => parseSettingsSnapshot({ version: 2, json: raw }, value)).toThrow();
    expect(() => parseSettings('{}', value)).toThrow();
  });
  it('migrates a known plaintext API key into its own alias', async () => {
    const value = settings(); const values = new Map<string, string>();
    const store = createSecretStore({ async invoke<T>(command: string, args?: Record<string, unknown>) {
      const key = String(args?.key);
      if (command === 'set_secret') { values.set(key, String(args?.value)); return undefined as T; }
      return (values.get(key) ?? null) as T;
    } });
    const raw = JSON.stringify({ ...value, profiles: [{ ...value.profiles[0], apiKey: 'old-key' }] });
    const next = await migrateLegacySettings(raw, value, store);
    expect(await store.get('provider:p')).toBe('old-key');
    expect(JSON.stringify(next)).not.toContain('old-key');
  });
  it('exports no secret reference or custom header and imports under fresh IDs', () => {
    const value = settings(); value.profiles[0]!.customHeaders = { 'X-Private': 'test-token' };
    const raw = exportSettings(value);
    expect(raw).not.toContain('test-token'); expect(raw).not.toContain('provider:p');
    const imported = importSettings(raw, value);
    expect(imported.profiles).toHaveLength(2);
    expect(imported.profiles[1]?.id).not.toBe('p'); expect(imported.profiles[1]?.secretRef).toBeUndefined();
    expect(imported.profiles[0]?.secretRef).toBe('provider:p');
  });
});
