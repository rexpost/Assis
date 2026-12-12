import type { ChatMessage, PermissionMode, ProviderProfile, RunMode, TokenUsage } from './types';

export interface Session {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned: boolean;
  mode: RunMode;
  permissionMode: PermissionMode;
  profileId: string;
  modelOverride?: string;
  /** Compact, generated context for messages older than the active sliding window. */
  summary?: string;
  summaryMessageCount?: number;
  summaryUsage?: TokenUsage;
  messages: ChatMessage[];
  /** Undefined means the general (non-project) space. */
  projectId?: string;
}

export function createSession(profile: ProviderProfile, mode: RunMode = 'chat-only'): Session {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: 'New chat',
    createdAt: now,
    updatedAt: now,
    pinned: false,
    mode,
    permissionMode: 'ask',
    profileId: profile.id,
    messages: [],
  };
}

export function titleFromFirstMessage(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (!normalized) return 'New chat';
  return normalized.length > 48 ? `${normalized.slice(0, 45).trimEnd()}…` : normalized;
}
