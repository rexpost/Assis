export type ForegroundAction =
  | { tool: 'list' | 'read' | 'mkdir' | 'delete'; path: string }
  | { tool: 'create' | 'edit'; path: string; text: string }
  | { tool: 'copy' | 'move'; source: string; destination: string }
  | { tool: 'contacts' | 'call' | 'delete_contact' | 'open_app' | 'find_files'; query: string }
  | { tool: 'update_contact'; query: string; name: string; number: string }
  | { tool: 'dial'; number: string }
  | { tool: 'add_contact'; name: string; number: string }
  | { tool: 'end_call' };
export type ForegroundResult = { local: string; model: string; terminal?: boolean };
export const FOREGROUND_AGENT_SYSTEM: string;
export function parseForegroundAction(raw: string): ForegroundAction | { final: string };
export function runForegroundAgent(options: {
  prompt: string; request: (messages: { role: 'user' | 'assistant'; content: string }[]) => Promise<string>;
  execute: (action: ForegroundAction) => Promise<ForegroundResult>; approve: (action: ForegroundAction) => Promise<boolean>;
  signal: AbortSignal; maxSteps?: number; onResult?: (local: string) => void;
}): Promise<{ final?: string; results: string[]; reason: 'complete' | 'repeated' | 'denied' | 'failed' | 'limit' }>;
