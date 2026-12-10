import { z } from 'zod';
import type { ProviderKind, ProviderProfile } from '@forge-ai/core';

export const providerProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  kind: z.enum(['openai-compatible', 'anthropic', 'gemini', 'ollama']),
  baseUrl: z.string().trim().url(),
  model: z.string().trim().min(1).max(512),
  secretRef: z.string().optional(),
  customHeaders: z.record(z.string(), z.string()).default({}),
  temperature: z.number().min(0).max(2).default(0.7),
  maxTokens: z.number().int().min(1).max(200000).default(4096),
  reasoningEffort: z.enum(['low', 'medium', 'high']).optional(),
  timeoutMs: z.number().int().min(1000).max(600000).default(120000),
});

export interface ProviderPreset {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  requiresApiKey: boolean;
}

export const providerPresets: ProviderPreset[] = [
  { id: 'openai', name: 'OpenAI', kind: 'openai-compatible', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', requiresApiKey: true },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini', requiresApiKey: true },
  { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-3-7-sonnet-latest', requiresApiKey: true },
  { id: 'gemini', name: 'Google Gemini', kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.0-flash', requiresApiKey: true },
  { id: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5-coder:7b', requiresApiKey: false },
  { id: 'custom', name: 'Custom', kind: 'openai-compatible', baseUrl: 'https://api.example.com/v1', model: 'your-model', requiresApiKey: true },
];

export function createProfile(presetId: string): ProviderProfile {
  const preset = providerPresets.find((item) => item.id === presetId) ?? providerPresets[5]!;
  return {
    id: crypto.randomUUID(),
    name: preset.name,
    kind: preset.kind,
    baseUrl: preset.baseUrl,
    model: preset.model,
    secretRef: undefined,
    customHeaders: {},
    temperature: 0.7,
    maxTokens: 4096,
    reasoningEffort: undefined,
    timeoutMs: 120000,
  };
}

export function loadEnvironmentConfig(env: Record<string, string | undefined>) {
  return {
    apiKey: env.APP_API_KEY,
    baseUrl: env.APP_BASE_URL,
    model: env.APP_MODEL,
    provider: env.APP_PROVIDER,
  };
}

export function validateProfile(profile: ProviderProfile): ProviderProfile {
  const parsed = providerProfileSchema.parse(profile);
  const url = new URL(parsed.baseUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('INVALID_URL');
  const sensitiveHeader = Object.keys(parsed.customHeaders).some((key) => /(authorization|api[-_]?key|token|secret|password|cookie)/i.test(key));
  if (sensitiveHeader) throw new Error('SENSITIVE_HEADER');
  try { new Headers(parsed.customHeaders); } catch { throw new Error('INVALID_HEADERS'); }
  return parsed;
}
