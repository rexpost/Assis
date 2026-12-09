import { describe, expect, it } from 'vitest';
import { createProfile, loadEnvironmentConfig, validateProfile } from '@forge-ai/config';
import { createSecretStore } from '@forge-ai/storage';

describe('provider configuration', () => {
  it('creates valid provider profiles from presets', () => {
    const profile = createProfile('ollama');
    expect(profile.kind).toBe('ollama');
    expect(validateProfile(profile).baseUrl).toContain('localhost');
  });

  it('rejects invalid provider URLs', () => {
    const profile = { ...createProfile('openai'), baseUrl: 'not-a-url' };
    expect(() => validateProfile(profile)).toThrow();
  });

  it('loads environment overrides without mutating input', () => {
    const env = { APP_API_KEY: 'secret', APP_BASE_URL: 'https://local.test/v1', APP_MODEL: 'm', APP_PROVIDER: 'ollama' };
    expect(loadEnvironmentConfig(env)).toEqual({ apiKey: 'secret', baseUrl: 'https://local.test/v1', model: 'm', provider: 'ollama' });
    expect(env.APP_API_KEY).toBe('secret');
  });
});

describe('secret store', () => {
  it('keeps browser-preview secrets in volatile memory and supports deletion', async () => {
    const store = createSecretStore();
    expect(store.persistent).toBe(false);
    await store.set('provider:test', 'not-for-local-storage');
    expect(await store.get('provider:test')).toBe('not-for-local-storage');
    await store.delete('provider:test');
    expect(await store.get('provider:test')).toBeNull();
  });
});

describe('stage A profile validation', () => {
  it('rejects non-HTTP, embedded credentials and authentication headers', () => {
    const base = createProfile('custom');
    for (const baseUrl of ['file:///tmp/test', 'https://name:secret@example.test/v1', 'https://example.test/v1?api_key=secret']) {
      expect(() => validateProfile({ ...base, baseUrl })).toThrow();
    }
    expect(() => validateProfile({ ...base, customHeaders: { Authorization: 'test' } })).toThrow('SENSITIVE_HEADER');
    expect(() => validateProfile({ ...base, customHeaders: { 'bad header': 'test' } })).toThrow('INVALID_HEADERS');
  });
});
