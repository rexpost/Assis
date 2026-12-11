export type DiagnosticId = 'git_version' | 'python_version' | 'architecture';
export function diagnosticSpec(id: DiagnosticId): { executable: string; args: string[]; cwd: '/'; risk: 'dangerous'; timeoutMs: number };
