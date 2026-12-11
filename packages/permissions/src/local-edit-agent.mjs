import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendAuditEvent, createPermissionState } from './index.mjs';
import { openReadOnlyWorkspace } from './read-only-workspace.mjs';
import { createAgentSession } from './agent-session.mjs';
import { createEditOverlay } from './edit-overlay.mjs';
import { runDiagnosticAgent, runEditAgent, runSandboxAgent } from './read-agent-protocol.mjs';
import { runDiagnostic } from './diagnostic-runner.mjs';
import { diagnosticSpec } from './diagnostic-spec.mjs';
import { assertSandboxAvailable, runSandboxCommand } from './sandbox-runner.mjs';
import { sandboxCommandText } from './sandbox-command.mjs';

/** All approvals and final export are trusted host callbacks, not model tools. */
export async function runLocalEditAgent({ root, prompt, request, confirmWorkspace, approve, reviewHunk, reviewUndo, confirmExport, auditReady, signal, diagnostics = false, sandbox = false }) {
  signal?.throwIfAborted();
  if (diagnostics && sandbox) throw new Error('AGENT_TOOL_UNAVAILABLE');
  if (sandbox) await assertSandboxAvailable(signal);
  const source = await openReadOnlyWorkspace(root);
  const overlay = createEditOverlay(source);
  try {
    const directory = await mkdtemp(join(homedir(), '.forgeai-audit-'));
    const logPath = join(directory, 'audit.jsonl');
    const workspaceId = randomUUID();
    const audit = event => appendAuditEvent(logPath, { ...event, workspaceId });
    auditReady(logPath);
    await audit({ tool: 'workspace', status: 'requested' });
    const approved = await confirmWorkspace(source.rootDisplay);
    signal?.throwIfAborted();
    if (approved !== true) { await audit({ tool: 'workspace', status: 'denied' }); throw new Error('AGENT_ACTION_DENIED'); }
    await audit({ tool: 'workspace', status: 'opened' });
    const session = createAgentSession({ adapter: overlay.adapter, policy: createPermissionState({ workspaceId, mode: 'ask' }), audit });
    const checkpoints = [];
    const options = { prompt, request, approve: action => approve(action, session.trustedReview.clearCache), tools: session.tools, audit, signal };
    try {
      const review = async plan => {
        const approvedHunks = [];
        for (const hunk of plan.hunks) {
          signal?.throwIfAborted();
          const allowed = await reviewHunk({ path: plan.path, ...hunk }) === true;
          signal?.throwIfAborted();
          await audit({ tool: 'edit_file', status: allowed ? 'hunk_approved' : 'hunk_denied', id: plan.id, hunk: hunk.id });
          if (allowed) approvedHunks.push(hunk.id);
        }
        signal?.throwIfAborted();
        const checkpoint = await session.trustedReview.review(plan.id, approvedHunks);
        if (checkpoint === null) return { approved: false };
        checkpoints.push({ id: checkpoint, path: plan.path });
        return { approved: true, checkpoint, approvedHunks };
      };
      const answer = sandbox === true
        ? await runSandboxAgent(options, review, async action => {
          session.trustedReview.commandReview(sandboxCommandText(action.argv));
          return runSandboxCommand(action, overlay.adapter.read, signal);
        })
        : diagnostics === true
        ? await runDiagnosticAgent(options, review, async id => {
          const spec = diagnosticSpec(id);
          // Existing permission engine and command inspection still apply. The
          // protocol has already obtained explicit approval for this exact ID.
          session.trustedReview.commandReview([spec.executable, ...spec.args].join(' '));
          return runDiagnostic(id, signal);
        })
        : await runEditAgent(options, review);
      // Undo in reverse order to prevent stale same-file checkpoints. The user
      // can decline an undo; an older incompatible checkpoint then fails closed.
      for (const checkpoint of [...checkpoints].reverse()) {
        signal?.throwIfAborted();
        if (await reviewUndo(structuredClone(checkpoint)) === true) {
          signal?.throwIfAborted();
          try { await session.trustedReview.undo(checkpoint.id); }
          catch (error) { await audit({ tool: 'undo', status: 'failed', id: checkpoint.id }); throw error; }
        }
      }
      const changes = await overlay.trusted.changes();
      let exported = null;
      if (changes.length) {
        await audit({ tool: 'export_copy', status: 'requested' });
        signal?.throwIfAborted();
        if (await confirmExport(structuredClone(changes)) === true) {
          signal?.throwIfAborted();
          await audit({ tool: 'export_copy', status: 'approved' });
          signal?.throwIfAborted();
          exported = await overlay.trusted.exportCopy(homedir(), changes);
          await audit({ tool: 'export_copy', status: 'completed' });
        } else await audit({ tool: 'export_copy', status: 'denied' });
      }
      return { answer, exported };
    } finally { await session.trustedReview.clearCache(); await audit({ tool: 'workspace', status: 'closed' }); }
  } finally { try { await overlay.trusted.close(); } finally { await source.close(); } }
}
