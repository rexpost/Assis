import { invoke } from '@tauri-apps/api/core';
import { createSecretStore } from '@forge-ai/storage';

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
}

const isTauri = typeof window !== 'undefined' && Boolean((window as TauriWindow).__TAURI_INTERNALS__);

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
  if (!isTauri) return null;
  try { return await invoke<NativeConfig | null>('load_env_config'); }
  catch { return null; }
}

export const secretStore = createSecretStore(isTauri ? {
  invoke: <T,>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args),
} : undefined);
