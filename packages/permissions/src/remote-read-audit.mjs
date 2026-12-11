// Wire metadata only. Client reports are not proof of host authorization.
const auditTools = new Set(['agent', 'read_file', 'list_directory', 'search_file']);
const auditStatuses = new Set(['invalid_or_failed_response', 'step_limit', 'repeated', 'requested', 'approval_cancelled', 'denied', 'approved', 'failed', 'completed']);
export function validClientAudit(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = Object.keys(value);
  if (!fields.every(key => ['tool', 'status', 'actionHash'].includes(key)) || !auditTools.has(value.tool) || !auditStatuses.has(value.status)) return false;
  return value.tool === 'agent' ? fields.length === 2 : fields.length === 3 && typeof value.actionHash === 'string' && /^[a-f0-9]{64}$/.test(value.actionHash);
}
