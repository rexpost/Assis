export type ForegroundAction =
  | { tool: 'list' | 'read' | 'mkdir' | 'delete'; path: string }
  | { tool: 'create' | 'edit'; path: string; text: string }
  | { tool: 'copy' | 'move'; source: string; destination: string }
  | { tool: 'contacts' | 'call' | 'delete_contact' | 'open_app' | 'find_files'; query: string }
  | { tool: 'update_contact'; query: string; name: string; number: string }
  | { tool: 'dial' | 'call'; number: string }
  | { tool: 'sms'; query: string; text: string }
  | { tool: 'sms'; number: string; text: string }
  | { tool: 'add_contact'; name: string; number: string }
  | { tool: 'end_call' }
  | { tool: 'ws_list' | 'ws_read' | 'ws_delete'; path: string }
  | { tool: 'ws_write'; path: string; text: string }
  | { tool: 'ws_move' | 'ws_import' | 'ws_export'; source: string; destination: string }
  | { tool: 'gh_list' | 'gh_pull'; repo: string; path?: string; ref?: string }
  | { tool: 'gh_read'; repo: string; path: string; ref?: string }
  | { tool: 'gh_commit'; repo: string; branch: string; message: string; paths?: string[]; delete?: string[] }
  | { tool: 'gh_pr'; repo: string; head: string; title: string; base?: string; body?: string }
  | { tool: 'make_video'; name: string; spec: Record<string, unknown> }
  | { tool: 'delegate'; model: string; task: string };
export type ForegroundResult = { local: string; model: string; terminal?: boolean };
export const FOREGROUND_AGENT_SYSTEM: string;
export function parseForegroundAction(raw: string): ForegroundAction | { final: string };
export function runForegroundAgent(options: {
  prompt: string; request: (messages: { role: 'user' | 'assistant'; content: string }[]) => Promise<string>;
  execute: (action: ForegroundAction) => Promise<ForegroundResult>; approve: (action: ForegroundAction) => Promise<boolean>;
  signal: AbortSignal; maxSteps?: number; history?: { role: 'user' | 'assistant'; content: string }[]; onResult?: (local: string) => void;
}): Promise<{ final?: string; results: string[]; reason: 'complete' | 'repeated' | 'denied' | 'failed' | 'limit' }>;
