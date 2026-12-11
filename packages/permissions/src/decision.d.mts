export type PermissionMode = 'plan' | 'ask' | 'auto-edit' | 'auto-all';
export interface PermissionRule { workspaceId: string; scope: 'tool' | 'command'; value: string; effect: 'allow' | 'deny' }
export interface PermissionState { workspaceId: string; mode: PermissionMode; autoAllOptIn: boolean; rules: PermissionRule[] }
export interface PermissionRequest { tool: string; risk: 'read' | 'write' | 'dangerous' | 'command'; commandHash?: string }
export class SecurityError extends Error { readonly code: string; constructor(code: string, message: string) }
export const PERMISSION_MODES: readonly PermissionMode[];
export function createPermissionState(options: { workspaceId: string; mode?: PermissionMode; autoAllOptIn?: boolean; rules?: PermissionRule[] }): PermissionState;
export function transitionPermissionMode(state: PermissionState, nextMode: PermissionMode, options?: { explicitAutoAllOptIn?: boolean }): PermissionState;
export function evaluatePermission(state: PermissionState, request: PermissionRequest): { decision: 'allow' | 'deny' | 'confirm'; reason: string };
