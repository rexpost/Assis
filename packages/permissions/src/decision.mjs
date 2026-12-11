// Platform-neutral permission decisions; native adapters still enforce containment.
export const PERMISSION_MODES = Object.freeze(['plan', 'ask', 'auto-edit', 'auto-all']);

export class SecurityError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'SecurityError';
    this.code = code;
  }
}

export function createPermissionState({ workspaceId, mode = 'ask', autoAllOptIn = false, rules = [] }) {
  if (!PERMISSION_MODES.includes(mode)) throw new SecurityError('INVALID_MODE', `Unknown permission mode: ${mode}`);
  if (mode === 'auto-all' && autoAllOptIn !== true) throw new SecurityError('AUTO_ALL_OPT_IN_REQUIRED', 'Auto-all requires a separate explicit opt-in.');
  if (typeof workspaceId !== 'string' || !workspaceId.trim()) throw new SecurityError('WORKSPACE_REQUIRED', 'A workspace identity is required.');
  return { workspaceId, mode, autoAllOptIn, rules: [...rules] };
}

export function transitionPermissionMode(state, nextMode, { explicitAutoAllOptIn = false } = {}) {
  if (!PERMISSION_MODES.includes(nextMode)) throw new SecurityError('INVALID_MODE', `Unknown permission mode: ${nextMode}`);
  if (nextMode === 'auto-all' && explicitAutoAllOptIn !== true) {
    throw new SecurityError('AUTO_ALL_OPT_IN_REQUIRED', 'Auto-all requires a separate explicit opt-in and warning acknowledgement.');
  }
  return { ...state, mode: nextMode, autoAllOptIn: nextMode === 'auto-all' };
}

function matchingRule(state, request) {
  return state.rules.find((rule) => {
    if (rule.workspaceId !== state.workspaceId) return false;
    if (rule.effect !== 'allow' && rule.effect !== 'deny') return false;
    if (rule.scope === 'tool') return rule.value === request.tool;
    if (rule.scope === 'command') return request.commandHash && rule.value === request.commandHash;
    return false;
  });
}

/** Read-only tools are allowed in every mode; deny rules always override mode grants. */
export function evaluatePermission(state, request) {
  // Unknown runtime values must not inherit automatic grants from a valid mode.
  if (!state || typeof state.workspaceId !== 'string' || !state.workspaceId.trim() ||
      !PERMISSION_MODES.includes(state.mode) || !Array.isArray(state.rules) ||
      state.rules.some(rule => !rule || typeof rule.workspaceId !== 'string' ||
        !['tool', 'command'].includes(rule.scope) || !['allow', 'deny'].includes(rule.effect) ||
        typeof rule.value !== 'string' || !rule.value.trim()) ||
      (state.mode === 'auto-all' && state.autoAllOptIn !== true) ||
      !request || typeof request.tool !== 'string' || !request.tool.trim() ||
      !['read', 'write', 'command', 'dangerous'].includes(request.risk)) {
    return { decision: 'deny', reason: 'invalid-permission-request' };
  }
  const readOnly = request.risk === 'read';
  const deny = state.rules.find((rule) => rule.workspaceId === state.workspaceId &&
    rule.effect === 'deny' && ((rule.scope === 'tool' && rule.value === request.tool) ||
      (rule.scope === 'command' && request.commandHash && rule.value === request.commandHash)));
  if (deny) return { decision: 'deny', reason: 'workspace-deny-rule' };
  if (readOnly) return { decision: 'allow', reason: 'read-only' };
  if (state.mode === 'plan') return { decision: 'deny', reason: 'plan-is-read-only' };

  // Dangerous operations require fresh review even with an existing allow rule.
  if (request.risk === 'dangerous') return { decision: 'confirm', reason: 'dangerous-operation' };
  const rule = matchingRule(state, request);
  if (rule?.effect === 'allow') return { decision: 'allow', reason: 'workspace-allow-rule' };
  if (state.mode === 'auto-all' && state.autoAllOptIn) return { decision: 'allow', reason: 'auto-all-opt-in' };
  if (state.mode === 'auto-edit' && request.risk === 'write') return { decision: 'allow', reason: 'auto-edit' };
  return { decision: 'confirm', reason: 'user-approval-required' };
}

