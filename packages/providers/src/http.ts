import { ProviderError, type ChatRequest, type ProviderProfile, type ProviderErrorCode } from '@forge-ai/core';

export function endpoint(baseUrl: string, path: string, versionPrefix = '/v1'): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (base.endsWith('/v1') && normalizedPath.startsWith('/v1/')) {
    return `${base}${normalizedPath.slice(3)}`;
  }
  if (versionPrefix && !base.endsWith(versionPrefix) && normalizedPath.startsWith('/')) {
    return `${base}${versionPrefix}${normalizedPath}`;
  }
  return `${base}${normalizedPath}`;
}

/**
 * Use Tauri's Rust-backed HTTP client in native builds so provider requests are
 * not blocked by WebView CORS. Browser preview keeps the standard fetch API.
 */
export async function providerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  const isAndroid =
    typeof navigator !== 'undefined' &&
    /android/i.test(navigator.userAgent);

  if (isTauri && !isAndroid) {
    const { fetch: nativeFetch } = await import('@tauri-apps/plugin-http');
    return nativeFetch(input, init);
  }
  return globalThis.fetch(input, init);
}

/** Return a short diagnostic without exposing bearer tokens or API credentials. */
export function safeProviderErrorDetail(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  return raw
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:sk|pk)-[A-Za-z0-9_-]{12,}\b/gi, '[redacted]')
    .replace(/([?&](?:api[_-]?key|apikey|token|access_token)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/((?:api[_-]?key|authorization|token|password|secret)\s*[:=]\s*)["']?[^"'\s,;]+/gi, '$1[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function timeoutSignal(parent: AbortSignal | undefined, timeoutMs: number): {
  signal: AbortSignal;
  dispose: () => void;
} {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parent?.reason);
  if (parent?.aborted) abortFromParent();
  else parent?.addEventListener('abort', abortFromParent, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), timeoutMs);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', abortFromParent);
    },
  };
}

export function classifyHttpError(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limit';
  if (status === 400 || status === 404 || status === 422) return 'invalid_request';
  return 'http_error';
}

export async function assertOk(response: Response): Promise<void> {
  if (response.ok) return;
  let detail = '';
  try {
    const body = await response.json() as { error?: { message?: string } | string; message?: string };
    const providerError = body.error;
    detail = typeof providerError === 'string' ? providerError : providerError && typeof providerError === 'object' ? providerError.message ?? body.message ?? '' : body.message ?? '';
  } catch {
    detail = response.statusText;
  }
  throw new ProviderError(classifyHttpError(response.status), detail || `HTTP ${response.status}`, response.status);
}

export function requestHeaders(profile: ProviderProfile, apiKey?: string): Headers {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (apiKey) headers.set('authorization', `Bearer ${apiKey}`);
  for (const [key, value] of Object.entries(profile.customHeaders)) {
    if (key.trim() && !/(authorization|api[-_]?key|token|secret|password)/i.test(key)) headers.set(key, value);
  }
  return headers;
}

export async function* readSse(response: Response): AsyncGenerator<string> {
  if (!response.body) throw new ProviderError('malformed_response', 'Streaming response has no body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary: RegExpExecArray | null;
      while ((boundary = /\r?\n\r?\n/.exec(buffer)) !== null) {
        const block = buffer.slice(0, boundary.index).replace(/\r/g, '');
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const data = block.split('\n').filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart()).join('\n');
        if (data) yield data;
      }
      if (done) break;
    }
    const finalData = buffer.split('\n').filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart()).join('\n');
    if (finalData) yield finalData;
  } finally {
    reader.releaseLock();
  }
}

export function mapFetchError(error: unknown, signal: AbortSignal): never {
  if (error instanceof ProviderError) throw error;
  if (signal.aborted) {
    const timedOut = signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError';
    throw new ProviderError(timedOut ? 'timeout' : 'network', timedOut ? 'Request timed out' : 'Request cancelled');
  }
  throw new ProviderError('network', error instanceof Error ? error.message : 'Network request failed');
}

export function makePayload(request: ChatRequest) {
  const messages = request.systemPrompt
    ? [{ role: 'system' as const, content: request.systemPrompt }, ...request.messages]
    : request.messages;
  return {
    model: request.profile.model,
    messages,
    stream: true,
    temperature: request.profile.temperature,
    max_tokens: request.profile.maxTokens,
    ...(request.profile.reasoningEffort ? { reasoning_effort: request.profile.reasoningEffort } : {}),
  };
}
