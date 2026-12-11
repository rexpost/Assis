import type { ReadAction, ReadAgentRequest } from './read-agent.mjs';
import type { DiagnosticId } from './diagnostic-spec.mjs';
import type { SandboxCommandAction } from './sandbox-command.mjs';
export type EditAction = SandboxCommandAction | { tool: 'run_command'; diagnostic: DiagnosticId } | ReadAction | { tool: 'stage_edit'; path: string; expectedHash: string; edits: { start: number; end: number; text: string }[] };
export interface EditHunk { path: string; id: number; start: number; end: number; before: string; after: string }
export interface EditCheckpoint { id: string; path: string }
export interface EditExport { path: string; beforeHash: string; afterHash: string; bytes: number }
export function runLocalEditAgent(options: {
  root: string;
  prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  confirmWorkspace: (actualRoot: string) => Promise<boolean>;
  approve: (action: EditAction, clearCache: () => Promise<void>) => Promise<boolean>;
  reviewHunk: (hunk: EditHunk) => Promise<boolean>;
  reviewUndo: (checkpoint: EditCheckpoint) => Promise<boolean>;
  confirmExport: (changes: EditExport[]) => Promise<boolean>;
  auditReady: (logPath: string) => void;
  signal?: AbortSignal;
  diagnostics?: boolean;
  sandbox?: boolean;
}): Promise<{ answer: string; exported: string | null }>;
