import type { ReadAction, ReadAgentRequest, ReadAuditEvent } from './read-agent-protocol.mjs';
export interface RemoteStatus { origin: string; expires: number; generation: number }
export function parseRemoteInvitation(value: string): Readonly<{ origin: string; invite: string }>;
export function createRemoteReadClient(options?: { fetcher?: typeof fetch; clock?: () => number }): Readonly<{
  status(): RemoteStatus | null;
  clear(): void;
  pair(value: string, signal?: AbortSignal): Promise<RemoteStatus | null>;
  verify(signal?: AbortSignal): Promise<RemoteStatus | null>;
  read(action: ReadAction, signal?: AbortSignal): Promise<unknown>;
  audit(event: ReadAuditEvent, signal?: AbortSignal): Promise<void>;
  disconnect(signal?: AbortSignal): Promise<void>;
}>;
export function runRemoteReadAgent(options: {
  client: ReturnType<typeof createRemoteReadClient>;
  prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  approve: (action: ReadAction) => Promise<boolean>;
  audit: (event: ReadAuditEvent) => Promise<unknown>;
  signal?: AbortSignal;
}): Promise<string>;
export function reviewRemoteRead(options: {
  client: ReturnType<typeof createRemoteReadClient>;
  action: ReadAction;
  approve: (action: ReadAction) => Promise<boolean>;
  signal?: AbortSignal;
}): Promise<{ approved: false } | { approved: true; result: unknown }>;
