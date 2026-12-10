import type { ModelInfo, ProviderProfile } from '@forge-ai/core';

export const MODEL_TTL_MS = 5 * 60 * 1000;
const signature = (profile: ProviderProfile) => JSON.stringify([profile.kind, profile.baseUrl, profile.customHeaders, profile.secretRef]);
export class ModelCache {
  private entries = new Map<string, { signature: string; expires: number; models: ModelInfo[] }>();
  constructor(private now: () => number = Date.now) {}
  get(profile: ProviderProfile): ModelInfo[] | undefined {
    const entry = this.entries.get(profile.id);
    if (!entry || entry.expires <= this.now() || entry.signature !== signature(profile)) { this.entries.delete(profile.id); return undefined; }
    this.entries.delete(profile.id); this.entries.set(profile.id, entry);
    return entry.models;
  }
  set(profile: ProviderProfile, models: ModelInfo[]) {
    const unique = [...new Map(models.slice(0, 10000).map(model => [model.id, model])).values()].slice(0, 2000);
    this.entries.delete(profile.id);
    this.entries.set(profile.id, { signature: signature(profile), expires: this.now() + MODEL_TTL_MS, models: unique });
    while (this.entries.size > 12) { const key = this.entries.keys().next().value; if (key !== undefined) this.entries.delete(key); }
    return unique;
  }
  invalidate(id: string) { this.entries.delete(id); }
  clear() { this.entries.clear(); }
}
export const modelCache = new ModelCache();
