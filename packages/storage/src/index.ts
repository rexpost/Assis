import { isSupportedLanguage, type ProviderProfile, type SupportedLanguage } from '@forge-ai/core';

const SETTINGS_KEY = 'forge-ai.settings.v1';
const SESSIONS_KEY = 'forge-ai.sessions.v1';

export interface ConversationSettings {
  summaryEnabled: boolean;
  summaryProfileId?: string;
  summaryModel?: string;
  windowMessages: number;
  maxSummaryTokens: number;
  sessionTokenBudget?: number;
  sessionCostBudget?: number;
  warningPercent: number;
  hardStop: boolean;
}

export const DEFAULT_CONVERSATION_SETTINGS: ConversationSettings = {
  summaryEnabled: false,
  windowMessages: 40,
  maxSummaryTokens: 256,
  warningPercent: 80,
  hardStop: false,
};

export interface AppSettings {
  profiles: ProviderProfile[];
  activeProfileId: string;
  defaultProfileId?: string;
  modelPreferences?: Record<string, { favorites: string[]; recents: string[] }>;
  conversation?: ConversationSettings;
  memoryEnabled?: boolean;
  language: SupportedLanguage;
  theme: 'system' | 'light' | 'dark';
  usePersianDigits: boolean;
  replyInUiLanguage: boolean;
}

import type { SecretStore } from './secretStore';
export { createSecretStore, secretErrorKey, type SecretStore } from './secretStore';

// v1 JSON is retained as a fast startup mirror and migration source. The IDB
// envelope is versioned independently so a future migration can be explicit.
export function parseSettings(raw: string, fallback: AppSettings): AppSettings {
  const parsed = JSON.parse(raw) as Partial<AppSettings>;
  if (!parsed || !Array.isArray(parsed.profiles) || !parsed.profiles.length ||
      !parsed.profiles.every(p => p && typeof p.id === 'string' && typeof p.name === 'string' &&
        typeof p.model === 'string' && typeof p.baseUrl === 'string' &&
        ['openai-compatible', 'anthropic', 'gemini', 'ollama'].includes(p.kind)) ||
      !isSupportedLanguage(parsed.language) || !['system', 'light', 'dark'].includes(parsed.theme ?? '')) throw new Error('invalidSettings');
  // Allowlist profile properties; never copy unknown legacy credential fields.
  const profiles = parsed.profiles.map(p => ({
    id: p.id, name: p.name, kind: p.kind, baseUrl: p.baseUrl, model: p.model,
    secretRef: typeof p.secretRef === 'string' ? p.secretRef : undefined,
    customHeaders: Object.fromEntries(Object.entries(p.customHeaders ?? {}).filter(([key, value]) => typeof value === 'string' && !/(authorization|api[-_]?key|token|secret|password|cookie)/i.test(key))),
    temperature: p.temperature, maxTokens: p.maxTokens, timeoutMs: p.timeoutMs, reasoningEffort: p.reasoningEffort,
  }));
  const activeProfileId = profiles.some(p => p.id === parsed.activeProfileId) ? parsed.activeProfileId! : profiles[0]!.id;
  return { profiles, activeProfileId, defaultProfileId: parsed.defaultProfileId,
    modelPreferences: parsed.modelPreferences, memoryEnabled: parsed.memoryEnabled === true,
    language: parsed.language ?? fallback.language, theme: parsed.theme ?? fallback.theme,
    usePersianDigits: parsed.usePersianDigits === true, replyInUiLanguage: parsed.replyInUiLanguage !== false,
    conversation: { ...DEFAULT_CONVERSATION_SETTINGS, ...parsed.conversation },
  };
}
/** Migrate a legacy API-key field only to its own profile, never to another endpoint.
 * Retain the original source until every native write has succeeded. */
export async function migrateLegacySettings(raw: string, fallback: AppSettings, secrets: SecretStore): Promise<AppSettings> {
  const result = parseSettings(raw, fallback);
  if (new Set(result.profiles.map(p => p.id)).size !== result.profiles.length) throw new Error('invalidSettings');
  const source = JSON.parse(raw) as { profiles: Array<ProviderProfile & { apiKey?: unknown }> };
  for (const profile of source.profiles) {
    if (typeof profile.apiKey !== 'string' || !profile.apiKey.trim()) continue;
    const next = result.profiles.find(p => p.id === profile.id)!;
    const endpoint = new URL(next.baseUrl);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) throw new Error('invalidSettings');
    const ref = `provider:${next.id}`;
    // Never replace a newer credential from a partially completed migration.
    if (!await secrets.has(ref)) await secrets.set(ref, profile.apiKey);
    next.secretRef = ref;
  }
  return result;
}
let settingsDb: IDBDatabase | undefined;
let migrationBlocked = false;
let reportDegraded: (() => void) | undefined;
let writes = Promise.resolve();
function openSettingsDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('forge-ai-settings', 1);
    let expired = false;
    const timeout = setTimeout(() => { expired = true; reject(new Error('settingsTimeout')); }, 2000);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onsuccess = () => { clearTimeout(timeout); if (expired) request.result.close(); else resolve(request.result); };
    request.onerror = () => { clearTimeout(timeout); reject(request.error); };
    request.onblocked = () => { clearTimeout(timeout); expired = true; reject(new Error('settingsBlocked')); };
  });
}
function snapshot(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = db.transaction('snapshots').objectStore('snapshots').get(key);
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
export function parseSettingsSnapshot(value: unknown, fallback: AppSettings): AppSettings {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 || !('json' in value) || typeof value.json !== 'string') throw new Error('invalidSettings');
  return parseSettings(value.json, fallback);
}
async function writeSnapshot(db: IDBDatabase, raw: string) {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite');
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
    const store = tx.objectStore('snapshots'); const request = store.get('current');
    request.onsuccess = () => {
      if (request.result) {
        try { parseSettingsSnapshot(request.result, JSON.parse(raw) as AppSettings); store.put(request.result, 'previous'); } catch { /* Keep last valid backup. */ }
      }
      store.put({ version: 1, json: raw }, 'current');
    };
  });
}
export function loadSettings(fallback: AppSettings): AppSettings {
  try { const raw = localStorage.getItem(SETTINGS_KEY); return raw ? parseSettings(raw, fallback) : fallback; }
  catch { return fallback; }
}
export async function initializeSettingsPersistence(fallback: AppSettings, degraded: () => void, secrets: SecretStore): Promise<AppSettings> {
  reportDegraded = degraded;
  let settings = fallback;
  let validLocal = false;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      settings = parseSettings(raw, fallback); validLocal = true;
      try { settings = await migrateLegacySettings(raw, fallback, secrets); }
      catch { // Never overwrite the legacy source on migration failure.
        migrationBlocked = true; degraded(); throw new Error('legacyMigrationFailed');
      }
    }
  } catch (error) {
    degraded();
    if (error instanceof Error && error.message === 'legacyMigrationFailed') return settings;
  }
  try {
    settingsDb = await openSettingsDatabase();
    settingsDb.onversionchange = () => { settingsDb?.close(); settingsDb = undefined; degraded(); };
    if (!validLocal) {
      for (const key of ['current', 'previous']) {
        const value = await snapshot(settingsDb, key);
        if (value === undefined) continue;
        try { settings = parseSettingsSnapshot(value, fallback); break; } catch { degraded(); }
      }
    }
    const raw = JSON.stringify(settings);
    await writeSnapshot(settingsDb, raw);
    localStorage.setItem(SETTINGS_KEY, raw);
  } catch { degraded(); }
  return settings;
}
export function saveSettings(settings: AppSettings): void {
  if (migrationBlocked) { reportDegraded?.(); throw new Error('secretStorageUnavailable'); }
  const raw = JSON.stringify(settings);
  try { localStorage.setItem(SETTINGS_KEY, raw); } catch { reportDegraded?.(); }
  if (settingsDb) {
    const db = settingsDb;
    writes = writes.then(() => writeSnapshot(db, raw)).catch(() => { reportDegraded?.(); });
  }
}
export function flushSettingsPersistence(): Promise<void> { return writes; }

export function loadSessions<T>(): T[] {
  try { return JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]') as T[]; }
  catch { return []; }
}

export function saveSessions<T>(sessions: T[]): void {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
}
