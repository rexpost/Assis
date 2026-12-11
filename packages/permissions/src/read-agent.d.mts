export type ReadAction =
  | { tool: 'read_file'; path: string; start: number; count: number; knownHash?: string }
  | { tool: 'list_directory'; path: string; max: number }
  | { tool: 'search_file'; path: string; query: string; max: number };
export interface ReadAgentRequest {
  systemPrompt: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  signal?: AbortSignal;
}
export function terminalSafe(text: string, multiline?: boolean): string;
export function runLocalReadAgent(options: {
  root: string;
  prompt: string;
  request: (request: ReadAgentRequest) => Promise<string>;
  confirmWorkspace: (actualRoot: string) => Promise<boolean>;
  approve: (action: ReadAction, clearCache: () => Promise<void>) => Promise<boolean>;
  auditReady: (logPath: string) => void;
  signal?: AbortSignal;
}): Promise<string>;
