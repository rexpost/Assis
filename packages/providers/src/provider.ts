import type { ChatDelta, ChatRequest, ModelInfo, ProviderKind } from '@forge-ai/core';

export interface ProviderAdapter {
  readonly kind: ProviderKind;
  streamChat(request: ChatRequest): AsyncGenerator<ChatDelta>;
  listModels(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<ModelInfo[]>;
  testConnection(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<void>;
}
