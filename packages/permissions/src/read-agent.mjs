// A deliberately read-only, foreground agent. Tool requests are data until the
// trusted host confirms their exact arguments. No write/command surface exists.
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendAuditEvent, createPermissionState } from './index.mjs';
import { createAgentSession } from './agent-session.mjs';
import { openReadOnlyWorkspace } from './read-only-workspace.mjs';
import { runReadAgent } from './read-agent-protocol.mjs';
export { parseReadAgentResponse, runReadAgent, terminalSafe } from './read-agent-protocol.mjs';

export async function runLocalReadAgent({ root, prompt, request, confirmWorkspace, approve, auditReady, signal }) {
  signal?.throwIfAborted();
  const workspace = await openReadOnlyWorkspace(root);
  try {
    // A fresh private directory avoids cross-process log writers and prevents
    // tool output from choosing the audit destination. Do not log file contents.
    const directory = await mkdtemp(join(homedir(), '.forgeai-audit-'));
    const logPath = join(directory, 'audit.jsonl');
    const workspaceId = randomUUID();
    const audit = event => appendAuditEvent(logPath, { ...event, workspaceId });
    await audit({ tool: 'workspace', status: 'requested' });
    auditReady(logPath);
    let permitted;
    try { permitted = await confirmWorkspace(workspace.rootDisplay); signal?.throwIfAborted(); }
    catch (error) { await audit({ tool: 'workspace', status: 'approval_cancelled' }); throw error; }
    if (permitted !== true) { await audit({ tool: 'workspace', status: 'denied' }); throw new Error('AGENT_ACTION_DENIED'); }
    await audit({ tool: 'workspace', status: 'opened' });
    const session = createAgentSession({ adapter: workspace, policy: createPermissionState({ workspaceId, mode: 'plan' }), audit });
    try { return await runReadAgent({ prompt, request, approve: action => approve(action, session.trustedReview.clearCache), tools: session.tools, audit, signal }); }
    finally { await session.trustedReview.clearCache(); await audit({ tool: 'workspace', status: 'closed' }); }
  } finally { await workspace.close(); }
}
