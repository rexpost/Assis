import { invoke } from '@tauri-apps/api/core';
import { createSecretStore } from '@forge-ai/storage';
import { capabilities } from './capabilities';

export interface NativeConfig {
  provider?: string;
  baseUrl?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  customHeaders: Record<string, string>;
  apiKeyAvailable: boolean;
}

export async function loadNativeConfig(): Promise<NativeConfig | null> {
  if (!capabilities.supportsNativeSecretStorage || capabilities.isAndroid) return null;
  try { return await invoke<NativeConfig | null>('load_env_config'); }
  catch { return null; }
}

export const secretStore = createSecretStore(capabilities.supportsNativeSecretStorage ? {
  invoke: <T,>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args),
  android: capabilities.isAndroid,
} : undefined);

export const androidSecretAuthentication = {
  supported: capabilities.isAndroid && capabilities.isTauri,
  get: () => invoke<boolean>('secret_auth_status'),
  set: (enabled: boolean) => invoke<void>('set_secret_auth', { enabled }),
};
