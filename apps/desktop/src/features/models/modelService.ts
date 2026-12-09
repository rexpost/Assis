import { getProvider } from '@forge-ai/providers';
import { ProviderError, type ProviderProfile } from '@forge-ai/core';
import { secretStore } from '../../services';
import { modelCache } from './modelCache';

export async function fetchSavedModels(profile: ProviderProfile, refresh: boolean, signal?: AbortSignal) {
  if (!refresh) {
    const cached = modelCache.get(profile);
    if (cached) return cached;
  }
  const key = await secretStore.get(profile.secretRef ?? `provider:${profile.id}`) ?? undefined;
  const url = new URL(profile.baseUrl);
  if (key && url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new ProviderError('invalid_request', 'insecure endpoint');
  const items = await getProvider(profile.kind).listModels(profile, key, signal);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return modelCache.set(profile, items);
}
