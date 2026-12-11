import { createPermissionState, evaluatePermission } from '../../../../../packages/permissions/src/decision.mjs';
import { runReadAgent, type ReadAction, type ReadAgentRequest } from '../../../../../packages/permissions/src/read-agent-protocol.mjs';
import { safWorkspace } from './safWorkspace';

// Model requests remain strictly data. The shared policy runs in Plan mode,
// the host must approve each individual transfer, and SAF validates again.
export function validateSafAction(action: ReadAction) {
  const path = action.path;
  if (new TextEncoder().encode(path).byteLength > 1024 || path.split('/').length > 16) throw new Error('AGENT_INVALID_RESPONSE');
  if (action.tool === 'read_file' && (action.start > 262144 || action.count > 200)) throw new Error('AGENT_INVALID_RESPONSE');
  if (action.tool === 'list_directory' && action.max > 200) throw new Error('AGENT_INVALID_RESPONSE');
  if (action.tool === 'search_file' && (action.query.length > 256 || action.max > 100)) throw new Error('AGENT_INVALID_RESPONSE');
}
export function runSafAgent(options: {
  token: string;
  prompt: string;
  signal: AbortSignal;
  request: (request: ReadAgentRequest) => Promise<string>;
  approve: (action: ReadAction) => Promise<boolean>;
}) {
  const { token, prompt, request, approve, signal } = options;
  const policy = createPermissionState({ workspaceId: token, mode: 'plan' });
  const check = (tool: ReadAction['tool']) => {
    signal.throwIfAborted();
    if (evaluatePermission(policy, { tool, risk: 'read' }).decision !== 'allow') throw new Error('AGENT_ACTION_DENIED');
  };
  return runReadAgent({
    prompt, request, approve, signal, validateAction: validateSafAction,
    audit: safWorkspace.audit,
    tools: {
      read: (path, args) => { check('read_file'); return safWorkspace.read(token, path, args.start, args.count, args.knownHash); },
      list: async (path, max) => {
        check('list_directory');
        const result = await safWorkspace.list(token, path, max);
        return { entries: result.items.map(item => ({ name: item.name, kind: item.folder ? 'directory' : 'file' })), truncated: result.truncated };
      },
      search: (path, query, max) => { check('search_file'); return safWorkspace.search(token, path, query, max); },
    },
  });
}
