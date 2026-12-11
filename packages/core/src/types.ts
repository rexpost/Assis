export type ProviderKind = 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama';
export type RunMode = 'chat-only' | 'local' | 'remote';
export type PermissionMode = 'plan' | 'ask' | 'auto-edit' | 'auto-all';
export type MessageRole = 'system' | 'user' | 'assistant';

export interface ProviderProfile {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  model: string;
  secretRef?: string;
  customHeaders: Record<string, string>;
  temperature: number;
  maxTokens: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  timeoutMs: number;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cost?: number;
  currency?: string;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
}

export interface AttachmentRef {
  id: string;
  name: string;
  kind: 'text' | 'image';
  mime: string;
  bytes: number;
  estimatedTokens?: number;
  truncated?: boolean;
}

/** Ephemeral request data, never persisted inside messages. */
export type AttachmentInput =
  | { kind: 'text'; name: string; text: string; truncated?: boolean }
  | { kind: 'image'; name: string; mime: 'image/jpeg'; base64: string };

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: number;
  usage?: TokenUsage;
  status?: 'streaming' | 'complete' | 'error';
  errorCode?: ProviderErrorCode;
  errorMessage?: string;
  attachments?: AttachmentRef[];
}

export interface ChatRequest {
  profile: ProviderProfile;
  apiKey?: string;
  messages: Pick<ChatMessage, 'role' | 'content'>[];
  attachments?: AttachmentInput[];
  signal?: AbortSignal;
  /** Keep approved workspace data on the selected provider origin. */
  rejectRedirects?: boolean;
  systemPrompt?: string;
  /** Stable prefix kept byte-identical across turns for provider prefix caching. */
  systemSuffix?: string;
}

export interface ChatDelta {
  type: 'text' | 'usage' | 'done';
  text?: string;
  usage?: TokenUsage;
}

export type ProviderErrorCode =
  | 'network'
  | 'timeout'
  | 'unauthorized'
  | 'rate_limit'
  | 'invalid_request'
  | 'http_error'
  | 'malformed_response'
  | 'unsupported'
  | 'vision_unsupported'
  | 'attachment_unavailable'
  | 'secretKeyInvalidated'
  | 'secretAuthenticationFailed'
  | 'secretStorageUnavailable';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly status?: number;

  constructor(code: ProviderErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
  }
}

export interface ModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  supportsVision?: boolean;
  supportsTools?: boolean;
}
