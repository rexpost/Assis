import type { AppSettings, SecretStore } from '@forge-ai/storage';
import { exportSettings, importSettings } from './settingsBackup';

// Only call these helpers within the encrypted backup flow. Keys are indexed by
// profile order, never by an imported secret reference or an existing local ID.
export async function exportWithCredentials(settings: AppSettings, secrets: SecretStore): Promise<string> {
  const keys: (string | null)[] = [];
  for (const profile of settings.profiles) {
    const value = profile.secretRef ? await secrets.get(profile.secretRef) : null;
    if (profile.secretRef && value === null) throw new Error('secretKeyInvalidated');
    keys.push(value);
  }
  return JSON.stringify({ credentialBackup: 1, settings: exportSettings(settings), keys });
}

export async function importDecryptedSettings(raw: string, current: AppSettings, secrets: SecretStore): Promise<AppSettings> {
  const envelope = JSON.parse(raw) as { credentialBackup?: unknown; settings?: unknown; keys?: unknown };
  if (envelope.credentialBackup === undefined) return importSettings(raw, current);
  if (envelope.credentialBackup !== 1 || typeof envelope.settings !== 'string' || !Array.isArray(envelope.keys)) throw new Error('invalidSettings');
  const next = importSettings(envelope.settings, current);
  const added = next.profiles.slice(current.profiles.length);
  if (envelope.keys.length !== added.length || envelope.keys.some(key => key !== null && (typeof key !== 'string' || !key || key.length > 65536))) throw new Error('invalidSettings');
  // Validate all destinations before writing any credential.
  for (const [index, profile] of added.entries()) {
    if (envelope.keys[index] === null) continue;
    const url = new URL(profile.baseUrl);
    if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('invalidSettings');
  }
  const written: string[] = [];
  try {
    for (const [index, profile] of added.entries()) {
      const key: unknown = envelope.keys[index];
      if (typeof key !== 'string') continue;
      const ref = `provider:${profile.id}`;
      if (await secrets.has(ref)) throw new Error('invalidSettings');
      written.push(ref);
      await secrets.set(ref, key);
      profile.secretRef = ref;
    }
    return next;
  } catch (error) {
    await Promise.allSettled(written.map(ref => secrets.delete(ref)));
    throw error;
  }
}
