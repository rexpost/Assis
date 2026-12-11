import type { ReadAction, ReadAgentRequest } from './read-agent.mjs';
import type { SandboxCommandAction } from './sandbox-command.mjs';
import type { DiagnosticId } from './diagnostic-spec.mjs';
export type { ReadAction, ReadAgentRequest } from './read-agent.mjs';
export interface ReadAuditEvent { tool: 'agent' | ReadAction['tool']; status: 'invalid_or_failed_response' | 'step_limit' | 'repeated' | 'requested' | 'approval_cancelled' | 'denied' | 'approved' | 'failed' | 'completed'; actionHash?: string }
export function parseReadAgentResponse(text: string): ReadAction | { final: string };
export function terminalSafe(text: string, multiline?: boolean): string;
export function runReadAgent(options: {
  prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  approve: (action: ReadAction) => Promise<boolean>;
  tools: {
    read: (path: string, options: { start: number; count: number; knownHash?: string }) => Promise<unknown>;
    list: (path: string, max: number) => Promise<unknown>;
    search: (path: string, query: string, max: number) => Promise<unknown>;
  };
  audit: (event: ReadAuditEvent) => Promise<unknown>;
  signal?: AbortSignal;
  validateAction?: (action: ReadAction) => void;
}): Promise<string>;
export type StageEditAction = { tool: 'stage_edit'; path: string; expectedHash: string; edits: { start: number; end: number; text: string }[] };
export type CopyEditAction = ReadAction | StageEditAction;
export type EditAuditEvent = Omit<ReadAuditEvent, 'tool' | 'status'> & { tool: ReadAuditEvent['tool'] | 'stage_edit' | 'undo'; status: ReadAuditEvent['status'] | 'hunk_approved' | 'hunk_denied' };
export interface EditAgentOptions {
  prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  approve: (action: CopyEditAction) => Promise<boolean>;
  tools: {
    read: (path: string, options: { start: number; count: number; knownHash?: string }) => Promise<unknown>;
    list: (path: string, max: number) => Promise<unknown>;
    search: (path: string, query: string, max: number) => Promise<unknown>;
    stage: (path: string, edits: StageEditAction['edits'], expectedHash: string) => Promise<{ id: string; path: string; hash: string; hunks: import('./text-edits.mjs').TextHunk[] }>;
  };
  audit: (event: EditAuditEvent) => Promise<unknown>;
  signal?: AbortSignal;
  validateAction?: (action: CopyEditAction) => void;
}
export type EditReview = (plan: { id: string; path: string; hash: string; hunks: import('./text-edits.mjs').TextHunk[] }) => Promise<{ approved: boolean; checkpoint?: string; approvedHunks?: number[] }>;
export function runEditAgent(options: EditAgentOptions, review: EditReview): Promise<string>;
type CommandAuditEvent = Omit<EditAuditEvent, 'tool'> & { tool: EditAuditEvent['tool'] | 'run_command' };
type CommandAgentOptions<Action> = Omit<EditAgentOptions, 'approve' | 'validateAction' | 'audit'> & {
  approve: (action: CopyEditAction | Action) => Promise<boolean>;
  validateAction?: (action: CopyEditAction | Action) => void;
  audit: (event: CommandAuditEvent) => Promise<unknown>;
};
export function runSandboxAgent(options: CommandAgentOptions<SandboxCommandAction>, review: EditReview, execute: (action: SandboxCommandAction) => Promise<unknown>): Promise<string>;
export function runDiagnosticAgent(options: CommandAgentOptions<{ tool: 'run_command'; diagnostic: DiagnosticId }>, review: EditReview, execute: (id: DiagnosticId) => Promise<unknown>): Promise<string>;
export function parseEditAgentResponse(text: string): CopyEditAction | { final: string };
