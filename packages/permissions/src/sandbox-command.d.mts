export type SandboxCommandAction = { tool: 'run_command'; argv: string[]; files: { path: string; hash: string }[] };
export function parseSandboxCommand(value: unknown): SandboxCommandAction;
export function sandboxCommandText(argv: string[]): string;
export function sandboxReview(action: SandboxCommandAction): SandboxCommandAction & { risk: 'dangerous'; cwd: '/workspace'; network: false; workspaceWritable: false; timeoutMs: number; scratchBytes: number; systemPrograms: string };
