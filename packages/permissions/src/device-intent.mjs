// Model output is a proposal, never a native command or a permission grant.
export const DEVICE_INTENT_SYSTEM = 'You are ForgeAI. Interpret the user task as exactly one JSON object. Available proposals: {"tool":"search_contacts","query":"name"}, {"tool":"find_and_dial","query":"name"}, {"tool":"dial","number":"+123456789"}, or {"final":"explanation"}. Use find_and_dial only if the user requests opening the dialer for a named contact. No automatic call, contact disclosure, permission change, file access or other device action is available. The host will show each exact operation for human approval. Do not claim that any action was executed.';
const invalid = () => { throw new Error('DEVICE_INTENT_INVALID'); };
const safeText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
export function parseDeviceIntent(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > 4096) return invalid();
  let value;
  try { value = JSON.parse(text); } catch { return invalid(); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const exact = (...names) => Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
  if (exact('final') && typeof value.final === 'string' && value.final.trim() && value.final.length <= 2048) return { final: value.final };
  if (exact('tool', 'query') && ['search_contacts', 'find_and_dial'].includes(value.tool) && safeText(value.query, 100)) return { tool: value.tool, query: value.query.trim() };
  if (exact('tool', 'number') && value.tool === 'dial' && typeof value.number === 'string' && /^[+0-9 ()-]{1,64}$/.test(value.number)) {
    const number = value.number.replace(/[ ()-]/g, '');
    if (/^\+?[0-9]{3,20}$/.test(number)) return { tool: 'dial', number };
  }
  return invalid();
}
