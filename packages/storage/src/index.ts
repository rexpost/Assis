import type { ProviderProfile } from '@forge-ai/core';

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
  language: 'en' | 'fa';
  theme: 'system' | 'light' | 'dark';
  usePersianDigits: boolean;
  replyInUiLanguage: boolean;
}

export interface SecretStore {
  get(ref: string): Promise<string | null>;
  set(ref: string, value: string): Promise<void>;
  delete(ref: string): Promise<void>;
  readonly persistent: boolean;
}

export function createSecretStore(adapter?: {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
}): SecretStore {
  const volatile = new Map<string, string>();
  if (adapter) {
    return {
      persistent: true,
      get: (ref) => adapter.invoke<string | null>('get_secret', { key: ref }),
      set: (ref, value) => adapter.invoke<void>('set_secret', { key: ref, value }),
      delete: (ref) => adapter.invoke<void>('delete_secret', { key: ref }),
    };
  }
  return {
    persistent: false,
    async get(ref) { return volatile.get(ref) ?? null; },
    async set(ref, value) { volatile.set(ref, value); },
    async delete(ref) { volatile.delete(ref); },
  };
}

export function loadSettings(fallback: AppSettings): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return { ...fallback, ...parsed, profiles: parsed.profiles ?? fallback.profiles, conversation: { ...DEFAULT_CONVERSATION_SETTINGS, ...parsed.conversation } };
  } catch { return fallback; }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadSessions<T>(): T[] {
  try { return JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '[]') as T[]; }
  catch { return []; }
}

export function saveSessions<T>(sessions: T[]): void {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
}
