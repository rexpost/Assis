import { describe, expect, it } from 'vitest';
import { normalizeModelMetadata } from '@forge-ai/providers';
import { MODEL_TTL_MS, ModelCache } from '../../apps/desktop/src/features/models/modelCache';
import type { ProviderProfile } from '@forge-ai/core';
const profile: ProviderProfile = { id: 'one', name: 'Test', kind: 'openai-compatible', baseUrl: 'https://example.test/v1', model: 'm', customHeaders: {}, temperature: 0, maxTokens: 32, timeoutMs: 1000 };
describe('model catalog', () => {
  it('only uses explicit capability metadata', () => {
    expect(normalizeModelMetadata({ id: 'm', context_length: 4096, architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools'] }, 'openai-compatible')).toMatchObject({ contextLength: 4096, supportsVision: true, supportsTools: true });
    expect(normalizeModelMetadata({ id: 'vision-in-name' }, 'openai-compatible')?.supportsVision).toBeUndefined();
    expect(normalizeModelMetadata({ name: 'models/embedding', supportedGenerationMethods: ['embedContent'] }, 'gemini')).toBeUndefined();
  });
  it('isolates cache entries and expires or invalidates changed profiles', () => {
    let now = 0;
    const cache = new ModelCache(() => now);
    cache.set(profile, [{ id: 'm', name: 'Model' }]);
    expect(cache.get(profile)).toHaveLength(1);
    expect(cache.get({ ...profile, id: 'another' })).toBeUndefined();
    expect(cache.get({ ...profile, baseUrl: 'https://other.test/v1' })).toBeUndefined();
    cache.set(profile, [{ id: 'm', name: 'Model' }]); now = MODEL_TTL_MS;
    expect(cache.get(profile)).toBeUndefined();
  });
});
