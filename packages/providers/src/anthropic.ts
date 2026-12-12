import { ProviderError, type ChatDelta, type ChatRequest, type ModelInfo } from '@forge-ai/core';
import type { ProviderAdapter } from './provider';
import { normalizeModelMetadata } from './modelMetadata';
import { lastUserIndex, anthropicMessageContent } from './attachmentWire';
import { providerFetch, assertOk, mapFetchError, readSse, timeoutSignal } from './http';

export class AnthropicProvider implements ProviderAdapter {
  readonly kind = 'anthropic' as const;

  async *streamChat(request: ChatRequest): AsyncGenerator<ChatDelta> {
    const timed = timeoutSignal(request.signal, request.profile.timeoutMs);
    try {
      const headers = new Headers({
        'content-type': 'application/json',
        'anthropic-version': '2023-06-01',
      });
      if (request.apiKey) headers.set('x-api-key', request.apiKey);
      for (const [key, value] of Object.entries(request.profile.customHeaders)) {
        if (key.trim() && !/(authorization|api[-_]?key|token|secret|password)/i.test(key)) headers.set(key, value);
      }
      const last = lastUserIndex(request.messages);
      const messages = request.messages.map((message, index) => index === last && request.attachments?.length ? { ...message, content: anthropicMessageContent(message.content, request.attachments) } : message).filter(message => message.role !== 'system')
        // Cache the history up to the newest message; per-turn context goes after the breakpoint.
        .map((message, index, all) => {
          if (index !== all.length - 1) return message;
          const raw: unknown = message.content;
          const blocks = (Array.isArray(raw) ? raw : [{ type: 'text', text: raw }]) as Record<string, unknown>[];
          const cached = blocks.map((block, at) => at === blocks.length - 1 ? { ...block, cache_control: { type: 'ephemeral' } } : block);
          return { ...message, content: request.systemSuffix ? [...cached, { type: 'text', text: request.systemSuffix }] : cached };
        });
      const response = await providerFetch(`${request.profile.baseUrl.replace(/\/+$/, '')}/v1/messages`, {
        method: 'POST', headers,
        ...(request.rejectRedirects ? { redirect: 'error' as const } : {}),
        body: JSON.stringify({
          model: request.profile.model,
          max_tokens: request.profile.maxTokens,
          temperature: request.profile.temperature,
          system: request.systemPrompt ? [{ type: 'text', text: request.systemPrompt, cache_control: { type: 'ephemeral' } }] : undefined,
          messages,
          stream: true,
        }),
        signal: timed.signal,
      });
      await assertOk(response);
      for await (const data of readSse(response)) {
        if (data === '[DONE]') break;
        let event: { type?: string; delta?: { type?: string; text?: string }; message?: { usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }; usage?: { output_tokens?: number } };
        try { event = JSON.parse(data) as typeof event; } catch { continue; }
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
          yield { type: 'text', text: event.delta.text };
        }
        if (event.type === 'message_start' && event.message?.usage) {
          yield { type: 'usage', usage: { inputTokens: event.message.usage.input_tokens, cacheReadTokens: event.message.usage.cache_read_input_tokens, cacheCreationTokens: event.message.usage.cache_creation_input_tokens } };
        }
        if (event.type === 'message_delta' && event.usage) {
          yield { type: 'usage', usage: { outputTokens: event.usage.output_tokens } };
        }
      }
      yield { type: 'done' };
    } catch (error) { mapFetchError(error, timed.signal); }
    finally { timed.dispose(); }
  }

  async listModels(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const timed = timeoutSignal(signal, profile.timeoutMs);
    try {
      const headers = new Headers({ 'anthropic-version': '2023-06-01' });
      if (apiKey) headers.set('x-api-key', apiKey);
      for (const [key, value] of Object.entries(profile.customHeaders)) {
        if (key.trim() && !/(authorization|api[-_]?key|token|secret|password)/i.test(key)) headers.set(key, value);
      }
      const response = await providerFetch(`${profile.baseUrl.replace(/\/+$/, '')}/v1/models`, { headers, signal: timed.signal });
      await assertOk(response);
      const data = await response.json() as { data?: unknown[] };
      if (!Array.isArray(data.data)) throw new ProviderError('malformed_response', 'Model list response is not an array');
      return data.data.map(model => normalizeModelMetadata(model, 'anthropic')).filter((model): model is ModelInfo => Boolean(model));
    } catch (error) { mapFetchError(error, timed.signal); }
    finally { timed.dispose(); }
  }

  async testConnection(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(profile, apiKey, signal);
  }
}
