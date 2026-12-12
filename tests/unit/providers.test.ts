import { afterEach, describe, expect, it, vi } from 'vitest';
import { endpoint, getProvider, readSse, safeProviderErrorDetail } from '@forge-ai/providers';
import type { ChatDelta, ProviderProfile } from '@forge-ai/core';

afterEach(() => vi.unstubAllGlobals());

const profile: ProviderProfile = {
  id: 'test', name: 'Test', kind: 'openai-compatible', baseUrl: 'https://api.example.test/v1', model: 'test-model',
  customHeaders: {}, temperature: 0.2, maxTokens: 512, timeoutMs: 5000,
};

function sseResponse(events: string[]) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      for (const event of events) controller.enqueue(encoder.encode(event));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

describe('provider HTTP helpers', () => {
  it('does not duplicate the v1 prefix', () => {
    expect(endpoint('https://api.example.test/v1', '/chat/completions')).toBe('https://api.example.test/v1/chat/completions');
  });

  it('adds v1 when a compatible base URL omits it', () => {
    expect(endpoint('https://api.example.test', '/models')).toBe('https://api.example.test/v1/models');
  });

  it('reads SSE data frames with LF and CRLF line endings', async () => {
    const values: string[] = [];
    for await (const value of readSse(sseResponse(['data: first\n\n', 'data: second\r\n\r\n']))) values.push(value);
    expect(values).toEqual(['first', 'second']);
  });
});

describe('provider error diagnostics', () => {
  it('redacts credentials before exposing a network diagnostic', () => {
    const detail = safeProviderErrorDetail(new Error('Request failed?api_key=super-secret Bearer token-secret'));
    expect(detail).not.toContain('super-secret');
    expect(detail).not.toContain('token-secret');
    expect(detail).toContain('[redacted]');
  });
});

describe('OpenAI-compatible provider', () => {
  it('streams text and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: ', world' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6, prompt_tokens_details: { cached_tokens: 3 } } })}\n\n`,
      'data: [DONE]\n\n',
    ]));
    vi.stubGlobal('fetch', fetchMock);
    const provider = getProvider('openai-compatible');
    const chunks: ChatDelta[] = [];
    for await (const chunk of provider.streamChat({ profile, messages: [{ role: 'user', content: 'Hi' }] })) chunks.push(chunk);
    expect(chunks.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text).join('')).toBe('Hello, world');
    expect(chunks.find((chunk) => chunk.type === 'usage')?.usage?.totalTokens).toBe(6);
    expect(chunks.find((chunk) => chunk.type === 'usage')?.usage?.cacheReadTokens).toBe(3);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('keeps a stable cached system prefix ahead of dynamic context', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse(['data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);
    for await (const _chunk of getProvider('openai-compatible').streamChat({ profile, messages: [{ role: 'user', content: 'Hi' }], systemPrompt: 'Stable system prefix', systemSuffix: 'Dynamic summary' })) { void _chunk; }
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.messages).toEqual([{ role: 'system', content: 'Stable system prefix' }, { role: 'system', content: 'Dynamic summary' }, { role: 'user', content: 'Hi' }]);
  });

  it('maps HTTP 401 responses to an authentication error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })));
    const provider = getProvider('openai-compatible');
    await expect(async () => {
      for await (const chunk of provider.streamChat({ profile, apiKey: 'bad', messages: [] })) { void chunk; }
    }).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
  });
});

describe('Anthropic Messages provider', () => {
  it('normalizes message deltas and token usage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([
      `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 7, cache_read_input_tokens: 5, cache_creation_input_tokens: 2 } } })}\n\n`,
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Anthropic' } })}\n\n`,
      `data: ${JSON.stringify({ type: 'message_delta', usage: { output_tokens: 3 } })}\n\n`,
    ])));
    const provider = getProvider('anthropic');
    const chunks: ChatDelta[] = [];
    const fetchMock = vi.mocked(fetch);
    for await (const chunk of provider.streamChat({
      profile: { ...profile, kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-test' },
      apiKey: 'test-key', messages: [{ role: 'user', content: 'Hi' }], systemPrompt: 'Stable system prefix', systemSuffix: 'Dynamic summary',
    })) chunks.push(chunk);
    expect(chunks.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text).join('')).toBe('Anthropic');
    expect(chunks.some((chunk) => chunk.type === 'usage' && chunk.usage?.inputTokens === 7)).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'usage' && chunk.usage?.cacheReadTokens === 5 && chunk.usage.cacheCreationTokens === 2)).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'usage' && chunk.usage?.outputTokens === 3)).toBe(true);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.system).toEqual([{ type: 'text', text: 'Stable system prefix', cache_control: { type: 'ephemeral' } }]);
    expect(body.messages.at(-1).content).toEqual([{ type: 'text', text: 'Hi', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'Dynamic summary' }]);
  });
});

describe('Gemini provider', () => {
  it('normalizes candidate text and usage metadata', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini reply' }] } }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 4, totalTokenCount: 13, cachedContentTokenCount: 6 } })}\n\n`,
    ])));
    const provider = getProvider('gemini');
    const chunks: ChatDelta[] = [];
    for await (const chunk of provider.streamChat({
      profile: { ...profile, kind: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-test' },
      apiKey: 'test-key', messages: [{ role: 'user', content: 'Hi' }],
    })) chunks.push(chunk);
    expect(chunks.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text).join('')).toBe('Gemini reply');
    expect(chunks.find((chunk) => chunk.type === 'usage')?.usage?.totalTokens).toBe(13);
    expect(chunks.find((chunk) => chunk.type === 'usage')?.usage?.cacheReadTokens).toBe(6);
  });
});

describe('Ollama provider', () => {
  it('uses the OpenAI-compatible streaming contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Local model' } }] })}\n\n`,
      'data: [DONE]\n\n',
    ])));
    const provider = getProvider('ollama');
    const chunks: ChatDelta[] = [];
    for await (const chunk of provider.streamChat({
      profile: { ...profile, kind: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen-test' },
      messages: [{ role: 'user', content: 'Hi' }],
    })) chunks.push(chunk);
    expect(chunks.filter((chunk) => chunk.type === 'text').map((chunk) => chunk.text).join('')).toBe('Local model');
  });
});

describe('approved workspace transport', () => {
  it.each(['openai-compatible', 'anthropic', 'gemini', 'ollama'] as const)('rejects redirects for %s workspace requests', async kind => {
    const fetchMock = vi.fn().mockResolvedValue(sseResponse(['data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);
    for await (const chunk of getProvider(kind).streamChat({ profile: { ...profile, kind }, messages: [{ role: 'user', content: 'approved data' }], rejectRedirects: true })) { void chunk; }
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
  });
});
