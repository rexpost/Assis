import type { ProviderKind } from '@forge-ai/core';
import type { ProviderAdapter } from './provider';
import { OpenAICompatibleProvider, OllamaProvider } from './openai-compatible';
import { AnthropicProvider } from './anthropic';
import { GeminiProvider } from './gemini';

const adapters: Record<ProviderKind, ProviderAdapter> = {
  'openai-compatible': new OpenAICompatibleProvider(),
  anthropic: new AnthropicProvider(),
  gemini: new GeminiProvider(),
  ollama: new OllamaProvider(),
};

export function getProvider(kind: ProviderKind): ProviderAdapter {
  return adapters[kind];
}

export * from './provider';
