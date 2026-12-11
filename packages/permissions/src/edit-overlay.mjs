// A private, bounded snapshot overlay. The original workspace is never written.
// Compare-and-swap is exact over the exclusively owned in-memory copy, not a
// claim of atomic CAS on a filesystem that external programs can edit.
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const MAX_FILES = 16;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_FILE = 256 * 1024;
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = code => { throw new Error(code); };
function name(value) {
  if (typeof value !== 'string' || value.length > 1024 || value.includes('\\') || value.includes(':') || value.includes('\0')) fail('INVALID_PATH');
  const parts = value.split('/');
  if (parts.length > 32 || parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || Buffer.byteLength(part) > 255)) fail('INVALID_PATH');
  return value;
}
function validText(value, max = MAX_FILE) {
  if (typeof value !== 'string' || !Number.isSafeInteger(max) || max < 1 || max > MAX_FILE || Buffer.byteLength(value) > max || value.includes('\0') || !value.isWellFormed()) fail('FILE_LIMIT');
  return value;
}
export function createEditOverlay(source) {
  const files = new Map();
  let queue = Promise.resolve();
  let closed = false;
  const serial = task => {
    const result = queue.then(() => { if (closed) fail('WORKSPACE_CLOSED'); return task(); });
    queue = result.catch(() => {});
    return result;
  };
  const budget = (path, original, current) => {
    let total = Buffer.byteLength(original) + Buffer.byteLength(current);
    for (const [other, value] of files) if (other !== path) total += Buffer.byteLength(value.original) + Buffer.byteLength(value.current);
    if (total > MAX_BYTES || (!files.has(path) && files.size >= MAX_FILES)) fail('OVERLAY_LIMIT');
  };
  const snapshot = async path => {
    const existing = files.get(path);
    if (existing) return existing;
    const original = validText(await source.read(path, MAX_FILE));
    budget(path, original, original);
    const item = { original, current: original };
    files.set(path, item);
    return item;
  };
  const read = (path, max = MAX_FILE) => serial(async () => validText((await snapshot(name(path))).current, max));
  const readVersioned = async (path, max, known) => {
    const text = await read(path, max);
    const version = digest(text);
    return version === known ? { version, unchanged: true } : { text, version };
  };
  const list = (path, max) => serial(() => source.list(path, max));
  const compareAndSwap = (path, expected, next) => serial(async () => {
    const safePath = name(path);
    const item = await snapshot(safePath);
    if (digest(item.current) !== expected) return false;
    validText(next);
    budget(safePath, item.original, next);
    item.current = next;
    return true;
  });
  const changed = () => [...files].filter(([, value]) => value.original !== value.current);
  const changes = () => serial(() => changed().map(([path, value]) => ({ path, beforeHash: digest(value.original), afterHash: digest(value.current), bytes: Buffer.byteLength(value.current) })));
  // Export only changed files, in a new private directory with no existing
  // destinations. Never overwrite the original tree or an existing export.
  const exportCopy = (parent, expected) => serial(async () => {
    const entries = changed();
    if (!entries.length) return null;
    const manifest = entries.map(([path, value]) => ({ path, beforeHash: digest(value.original), afterHash: digest(value.current), bytes: Buffer.byteLength(value.current) }));
    if (JSON.stringify(manifest) !== JSON.stringify(expected)) fail('STALE_REVIEW');
    // Abort a stale export rather than suggesting an old snapshot matches the
    // source. This is a preflight only: manual application must recheck hashes.
    for (const [path, value] of entries) {
      const current = validText(await source.read(path, MAX_FILE));
      if (digest(current) !== digest(value.original)) fail('STALE_CONTENT');
    }
    const directory = await mkdtemp(join(parent, '.forgeai-edits-'));
    try {
      for (const [path, value] of entries) {
        const destination = join(directory, name(path));
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await writeFile(destination, value.current, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      }
      return directory;
    } catch (error) { await rm(directory, { recursive: true, force: true }); throw error; }
  });
  const close = () => serial(() => { closed = true; files.clear(); });
  return Object.freeze({ adapter: Object.freeze({ read, readVersioned, list, compareAndSwap }), trusted: Object.freeze({ changes, exportCopy, close }) });
}
