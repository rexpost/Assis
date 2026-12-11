import { createHash } from 'node:crypto';
import { textRange } from './text-edits.mjs';
import { boundedText } from './bounded-text.mjs';
export { boundedText } from './bounded-text.mjs';
const hashText = text => createHash('sha256').update(text).digest('hex');

// Limits are enforced on the response as well as requested of the trusted adapter.
export function rangedRead(text, { start = 1, count = 200, knownHash } = {}) {
  if (!Number.isSafeInteger(start) || start < 1 || !Number.isSafeInteger(count) || count < 1 || count > 1000) throw new Error('INVALID_RANGE');
  const hash = hashText(text);
  if (knownHash === hash) return { hash, unchanged: true };
  const range = textRange(text, start, count);
  return { hash, unchanged: false, ...range, text: boundedText(range.text, 32768), truncated: Buffer.byteLength(range.text) > 32768 };
}
export function boundedSearch(text, query, max = 100) {
  if (typeof query !== 'string' || !query || query.length > 512 || !Number.isSafeInteger(max) || max < 1 || max > 500) throw new Error('INVALID_QUERY');
  const matches = [];
  let truncated = false;
  let total = 0;
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.includes(query)) continue;
    const preview = boundedText(line, 1024);
    // Include generous per-entry overhead for line numbers and JSON framing.
    const size = Buffer.byteLength(JSON.stringify({ line: index + 1, text: preview })) + 1;
    if (matches.length === max || total + size > 32768) { truncated = true; break; }
    total += size;
    matches.push({ line: index + 1, text: preview });
  }
  return { matches, truncated };
}
// Memory-only, bounded LRU. A caller must use an adapter-verified version/hash;
// do not cache by pathname alone, since an external editor can change a file.
export class ToolCache {
  #items = new Map();
  #bytes = 0;
  constructor(maxBytes = 1024 * 1024, maxEntries = 64) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || !Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new Error('INVALID_LIMIT');
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
  }
  get(key, version) {
    const item = this.#items.get(key);
    if (!item || item.version !== version) { this.invalidate(key); return undefined; }
    this.#items.delete(key); this.#items.set(key, item);
    return item.text;
  }
  set(key, version, text) {
    this.invalidate(key);
    const bytes = Buffer.byteLength(text);
    if (bytes > this.maxBytes) return;
    this.#items.set(key, { version, text, bytes }); this.#bytes += bytes;
    while (this.#bytes > this.maxBytes || this.#items.size > this.maxEntries) this.invalidate(this.#items.keys().next().value);
  }
  invalidate(key) {
    const item = this.#items.get(key);
    if (item) { this.#bytes -= item.bytes; this.#items.delete(key); }
  }
  clear() { this.#items.clear(); this.#bytes = 0; }
}

// Adapter lists may be larger than model response budgets. Validate shape and
// enforce the serialized UTF-8 limit without truncating names into invalid paths.
export function boundedList(result, max = 100) {
  if (!Number.isSafeInteger(max) || max < 1 || max > 500) throw new Error('INVALID_LIMIT');
  if (!result || !Array.isArray(result.entries) || result.entries.length > 500 || typeof result.truncated !== 'boolean') throw new Error('INVALID_LIST');
  const entries = [];
  let truncated = result.truncated;
  let total = 0;
  for (const entry of result.entries) {
    if (!entry || typeof entry.name !== 'string' || !entry.name || Buffer.byteLength(entry.name) > 1024 || entry.name.includes('/') || entry.name.includes('\\') || entry.name.includes('\0') || entry.name.includes(':') || entry.name === '.' || entry.name === '..' || !['file', 'directory'].includes(entry.kind)) throw new Error('INVALID_LIST_ENTRY');
    const clean = { name: entry.name, kind: entry.kind };
    const size = Buffer.byteLength(JSON.stringify(clean)) + 1;
    if (entries.length >= max || total + size > 32768) { truncated = true; break; }
    total += size;
    entries.push(clean);
  }
  return { entries, truncated };
}
