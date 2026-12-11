import { invoke } from '@tauri-apps/api/core';
import { capabilities } from '../../capabilities';

export type FolderState = { name: string | null; token: string | null; location?: string };
export type SafEntry = { name: string; folder: boolean };
export type SafListing = { items: SafEntry[]; truncated: boolean };
export type SafMatch = { line: number; text: string };
export type CopyDestination = { ticket: string; name: string; location: string; hash: string; original?: boolean };
export type RecoverySnapshot = { available: false } | { available: true; text: string; hash: string; currentHash: string | null };
export type SafReadResult = { hash: string; start: number; totalLines: number; unchanged: boolean; lines?: string[] };
import type { EditAuditEvent } from '../../../../../packages/permissions/src/read-agent-protocol.mjs';
const supported = capabilities.isAndroid && capabilities.isTauri;
const desktopSupported = capabilities.isTauri && capabilities.platform === 'windows';
const desktopActions = new Set(['choose', 'clear', 'editSnapshot', 'chooseCopyDestination', 'commitCopy', 'cancelCopy', 'recoverySnapshot', 'discardRecovery', 'agentAudit']);
function call<T>(action: 'choose' | 'status' | 'clear' | 'list' | 'read' | 'search' | 'agentAudit' | 'clearCache' | 'editSnapshot' | 'chooseCopyDestination' | 'commitCopy' | 'cancelCopy' | 'recoverySnapshot' | 'discardRecovery', payload: Record<string, unknown> = {}) {
  if (desktopSupported && desktopActions.has(action)) return invoke<T>('desktop_workspace', { action, payload });
  if (!supported) return Promise.reject(new Error('safUnavailable'));
  return invoke<T>('workspace_read_only', { action, payload });
}
// Model replies never call IPC directly; only trusted UI and the approval loop use this bridge.
export const safWorkspace = {
  supported,
  desktopSupported,
  status: () => call<FolderState>('status'),
  choose: () => call<FolderState>('choose'),
  clear: () => call<Record<string, never>>('clear'),
  clearCache: () => call<Record<string, never>>('clearCache'),
  list: (rootToken: string, path: string, max = 200) => call<SafListing>('list', { rootToken, path, max }),
  read: (rootToken: string, path: string, start: number, count: number, knownHash?: string) => call<SafReadResult>('read', { rootToken, path, start, count, ...(knownHash ? { knownHash } : {}) }),
  search: (rootToken: string, path: string, needle: string, max = 100) => call<{ matches: SafMatch[] }>('search', { rootToken, path, needle, max }),
  editSnapshot: (rootToken: string, path: string) => call<{ text: string; hash: string }>('editSnapshot', { rootToken, path }),
  chooseCopyDestination: (rootToken: string, path: string, beforeHash: string, afterHash: string, text: string, overwriteOriginal = false) => call<CopyDestination>('chooseCopyDestination', { rootToken, path, beforeHash, afterHash, text, overwriteOriginal }),
  recoverySnapshot: (rootToken: string, path: string) => call<RecoverySnapshot>('recoverySnapshot', { rootToken, path }),
  discardRecovery: (rootToken: string, path: string, beforeHash: string) => call<Record<string, never>>('discardRecovery', { rootToken, path, beforeHash }),
  commitCopy: (ticket: string) => call<{ name: string; hash: string; original?: boolean }>('commitCopy', { ticket }),
  cancelCopy: () => call<Record<string, never>>('cancelCopy'),
  audit: (event: EditAuditEvent) => call<Record<string, never>>('agentAudit', { ...event }),
};
const errorKeys = ['safPermissionLost', 'safDirectoryLimit', 'safFileLimit', 'safCancelled', 'safCopyChanged', 'safCopyDestination', 'safRecoveryPending', 'safRecoveryFailed'] as const;
export function safErrorKey(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return errorKeys.find(key => message.includes(key)) ?? 'safUnavailable';
}

// Untrusted text is rendered literally, with invisible bidi/control characters
// shown as escapes so a filename or line cannot disguise surrounding controls.
export function safDisplay(value: string) {
  return Array.from(value, char => {
    const code = char.codePointAt(0)!;
    if ((code < 32 && code !== 9) || (code >= 127 && code <= 159) || code === 0x061c || code === 0x200e || code === 0x200f || (code >= 0x2028 && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) {
      return `\\u${code.toString(16).padStart(4, '0')}`;
    }
    return char;
  }).join('');
}
