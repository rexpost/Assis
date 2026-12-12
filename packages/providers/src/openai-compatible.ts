import { ProviderError, type ChatDelta, type ChatRequest, type ModelInfo, type ProviderKind } from '@forge-ai/core';
import type { ProviderAdapter } from './provider';
import { normalizeModelMetadata } from './modelMetadata';
import { lastUserIndex, openAIMessageContent } from './attachmentWire';
import { providerFetch, assertOk, endpoint, mapFetchError, readSse, requestHeaders, timeoutSignal } from './http';

export class OpenAICompatibleProvider implements ProviderAdapter {
  readonly kind: ProviderKind = 'openai-compatible';

  async *streamChat(request: ChatRequest): AsyncGenerator<ChatDelta> {
    const timed = timeoutSignal(request.signal, request.profile.timeoutMs);
    try {
      const last = lastUserIndex(request.messages);
      const messages = request.messages.map((message, index) => index === last && request.attachments?.length ? { ...message, content: openAIMessageContent(message.content, request.attachments) } : message);
      const response = await providerFetch(endpoint(request.profile.baseUrl, '/chat/completions'), {
        method: 'POST', headers: requestHeaders(request.profile, request.apiKey),
        ...(request.rejectRedirects ? { redirect: 'error' as const } : {}),
        body: JSON.stringify({
          model: request.profile.model,
          // Stable prefix first; per-turn context sits just before the newest message so history stays cacheable.
          messages: [
            ...(request.systemPrompt ? [{ role: 'system', content: request.systemPrompt }] : []),
            ...(request.systemSuffix ? [...messages.slice(0, -1), { role: 'system', content: request.systemSuffix }, ...messages.slice(-1)] : messages),
          ],
          stream: true,
          stream_options: { include_usage: true },
          temperature: request.profile.temperature,
          max_tokens: request.profile.maxTokens,
          ...(request.profile.reasoningEffort ? { reasoning_effort: request.profile.reasoningEffort } : {}),
        }),
        signal: timed.signal,
      });
      await assertOk(response);
      for await (const data of readSse(response)) {
        if (data === '[DONE]') break;
        let chunk: Record<string, unknown>;
        try { chunk = JSON.parse(data) as Record<string, unknown>; }
        catch { continue; }
        const choices = chunk.choices as Array<{ delta?: { content?: string | Array<{ text?: string }> } }> | undefined;
        const content = choices?.[0]?.delta?.content;
        if (typeof content === 'string' && content) yield { type: 'text', text: content };
        else if (Array.isArray(content)) {
          const text = content.map((part) => part.text ?? '').join('');
          if (text) yield { type: 'text', text };
        }
        const usage = chunk.usage as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | undefined;
        if (usage) yield { type: 'usage', usage: {
          inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens, totalTokens: usage.total_tokens, cacheReadTokens: usage.prompt_tokens_details?.cached_tokens,
          cost: typeof (usage as { cost?: unknown }).cost === 'number' ? (usage as { cost: number }).cost : undefined,
          currency: typeof (usage as { currency?: unknown }).currency === 'string' ? (usage as { currency: string }).currency : undefined,
        } };
      }
      yield { type: 'done' };
    } catch (error) {
      mapFetchError(error, timed.signal);
    } finally { timed.dispose(); }
  }

  async listModels(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const timed = timeoutSignal(signal, profile.timeoutMs);
    try {
      const response = await providerFetch(endpoint(profile.baseUrl, '/models'), {
        headers: requestHeaders(profile, apiKey), signal: timed.signal,
      });
      await assertOk(response);
      const data = await response.json() as { data?: unknown[] };
      if (!Array.isArray(data.data)) throw new ProviderError('malformed_response', 'Model list response is not an array');
      return data.data.map(model => normalizeModelMetadata(model, 'openai-compatible')).filter((model): model is ModelInfo => Boolean(model));
    } catch (error) { mapFetchError(error, timed.signal); }
    finally { timed.dispose(); }
  }

  async testConnection(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(profile, apiKey, signal);
  }
}

export class OllamaProvider extends OpenAICompatibleProvider {
  readonly kind: ProviderKind = 'ollama';

  async testConnection(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<void> {
    try { await this.listModels(profile, apiKey, signal); }
    catch (error) {
      if (error instanceof ProviderError && error.status === 404) {
        throw new ProviderError('invalid_request', 'Ollama OpenAI-compatible endpoint was not found. Use a base URL ending in /v1.');
      }
      throw error;
    }
  }
}
