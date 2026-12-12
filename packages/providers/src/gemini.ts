import { ProviderError, type ChatDelta, type ChatRequest, type ModelInfo } from '@forge-ai/core';
import type { ProviderAdapter } from './provider';
import { normalizeModelMetadata } from './modelMetadata';
import { lastUserIndex, geminiMessageParts } from './attachmentWire';
import { providerFetch, assertOk, mapFetchError, readSse, timeoutSignal } from './http';

export class GeminiProvider implements ProviderAdapter {
  readonly kind = 'gemini' as const;

  async *streamChat(request: ChatRequest): AsyncGenerator<ChatDelta> {
    const timed = timeoutSignal(request.signal, request.profile.timeoutMs);
    try {
      const base = request.profile.baseUrl.replace(/\/+$/, '');
      const url = `${base}/v1beta/models/${encodeURIComponent(request.profile.model)}:streamGenerateContent?alt=sse`;
      const headers = new Headers({ 'content-type': 'application/json' });
      if (request.apiKey) headers.set('x-goog-api-key', request.apiKey);
      for (const [key, value] of Object.entries(request.profile.customHeaders)) {
        if (key.trim() && !/(authorization|api[-_]?key|token|secret|password)/i.test(key)) headers.set(key, value);
      }
      const last = lastUserIndex(request.messages);
      const contents = request.messages.map((message, index) => ({ role: message.role, parts: geminiMessageParts(message.content, index === last ? request.attachments : undefined) })).filter(message => message.role !== 'system').map(message => ({ ...message, role: message.role === 'assistant' ? 'model' : 'user' }));
      const system = request.systemPrompt ?? request.messages.find((message) => message.role === 'system')?.content;
      const tail = contents.at(-1);
      if (request.systemSuffix && tail) tail.parts = [...tail.parts, { text: request.systemSuffix }];
      const response = await providerFetch(url, {
        method: 'POST', headers,
        ...(request.rejectRedirects ? { redirect: 'error' as const } : {}),
        body: JSON.stringify({
          contents,
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          generationConfig: { temperature: request.profile.temperature, maxOutputTokens: request.profile.maxTokens },
        }),
        signal: timed.signal,
      });
      await assertOk(response);
      for await (const data of readSse(response)) {
        let chunk: { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number; cachedContentTokenCount?: number } };
        try { chunk = JSON.parse(data) as typeof chunk; } catch { continue; }
        const text = chunk.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('');
        if (text) yield { type: 'text', text };
        if (chunk.usageMetadata) yield { type: 'usage', usage: {
          inputTokens: chunk.usageMetadata.promptTokenCount,
          outputTokens: chunk.usageMetadata.candidatesTokenCount,
          totalTokens: chunk.usageMetadata.totalTokenCount,
          cacheReadTokens: chunk.usageMetadata.cachedContentTokenCount,
        } };
      }
      yield { type: 'done' };
    } catch (error) { mapFetchError(error, timed.signal); }
    finally { timed.dispose(); }
  }

  async listModels(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<ModelInfo[]> {
    const timed = timeoutSignal(signal, profile.timeoutMs);
    try {
      const url = `${profile.baseUrl.replace(/\/+$/, '')}/v1beta/models`;
      const headers = new Headers();
      if (apiKey) headers.set('x-goog-api-key', apiKey);
      for (const [key, value] of Object.entries(profile.customHeaders)) {
        if (key.trim() && !/(authorization|api[-_]?key|token|secret|password)/i.test(key)) headers.set(key, value);
      }
      const response = await providerFetch(url, { headers, signal: timed.signal });
      await assertOk(response);
      const data = await response.json() as { models?: unknown[] };
      if (!Array.isArray(data.models)) throw new ProviderError('malformed_response', 'Model list response is not an array');
      return data.models.map(model => normalizeModelMetadata(model, 'gemini')).filter((model): model is ModelInfo => Boolean(model));
    } catch (error) { mapFetchError(error, timed.signal); }
    finally { timed.dispose(); }
  }

  async testConnection(profile: ChatRequest['profile'], apiKey?: string, signal?: AbortSignal): Promise<void> {
    await this.listModels(profile, apiKey, signal);
  }
}
