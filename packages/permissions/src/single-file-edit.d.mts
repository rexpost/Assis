import type { CopyEditAction, EditAuditEvent, ReadAgentRequest } from './read-agent-protocol.mjs';
import type { TextHunk } from './text-edits.mjs';
export const EDIT_COPY_LIMIT: number;
export interface CopyPreview { path: string; beforeHash: string; afterHash: string; text: string; bytes: number }
export interface CopyEditSession { answer: string; preview: () => CopyPreview | null; canUndo: () => boolean; undo: () => Promise<CopyPreview | null> }
export function runSingleFileEditAgent(options: {
  token: string; path: string; prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  approve: (action: CopyEditAction) => Promise<boolean>;
  reviewHunk: (hunk: TextHunk & { path: string }) => Promise<boolean>;
  load: (path: string) => Promise<{ text: string; hash: string }>;
  audit: (event: EditAuditEvent) => Promise<unknown>;
  signal?: AbortSignal;
}): Promise<CopyEditSession>;
