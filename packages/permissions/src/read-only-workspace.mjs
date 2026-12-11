// Linux-only read capability. Every descendant is opened relative to an already
// opened directory descriptor, never by concatenating an untrusted absolute path.
// This is not a write/execute adapter; unsupported platforms fail closed.
import { constants } from 'node:fs';
import { open, opendir, readlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const MAX_FILE = 256 * 1024;
const MAX_ENTRIES = 500;
const NO_FOLLOW = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const DIR = NO_FOLLOW | constants.O_DIRECTORY;
// Linux UAPI O_PATH (not exposed by Node's fs.constants). It pins an inode
// without opening a device, pipe or other potentially active object.
const PATH_ONLY = 0x200000 | constants.O_NOFOLLOW;
const hash = data => createHash('sha256').update(data).digest('hex');
const descriptor = handle => `/proc/self/fd/${handle.fd}`;
const fail = code => { throw new Error(code); };
function parts(path, rootAllowed = false) {
  if (rootAllowed && path === '.') return [];
  if (typeof path !== 'string' || path.length > 1024 || !path || path.includes('\\') || path.includes(':') || path.includes('\0')) fail('INVALID_PATH');
  const segments = path.split('/');
  if (segments.length > 32 || segments.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || Buffer.byteLength(part) > 255)) fail('INVALID_PATH');
  return segments;
}
function limit(value, max) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) fail('INVALID_LIMIT');
  return value;
}

// The root must originate from a trusted host/user picker, never from model data.
// Opened directory descriptors define the capability even if their names change.
export async function openReadOnlyWorkspace(rootPath) {
  if (process.platform !== 'linux') fail('PLATFORM_UNSUPPORTED');
  const root = await open(rootPath, DIR);
  let rootDisplay;
  try { rootDisplay = await readlink(descriptor(root)); }
  catch (error) { await root.close(); throw error; }
  let closed = false;
  let queue = Promise.resolve();
  const serial = fn => {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  };
  async function withHandle(path, directory, fn) {
    if (closed) fail('WORKSPACE_CLOSED');
    const names = parts(path, directory);
    const handles = [];
    try {
      let current = root;
      for (let i = 0; i < names.length; i++) {
        current = await open(`${descriptor(current)}/${names[i]}`, i < names.length - 1 || directory ? DIR : PATH_ONLY);
        handles.push(current);
      }
      return await fn(current);
    } finally {
      for (const handle of handles.reverse()) await handle.close();
    }
  }
  const read = (path, maxBytes = MAX_FILE) => serial(() => withHandle(path, false, async file => {
    const cap = limit(maxBytes, MAX_FILE);
    const pinned = await file.stat();
    if (!pinned.isFile()) fail('NOT_REGULAR_FILE');
    // Reopen the already pinned regular inode, not the original pathname.
    const reader = await open(descriptor(file), constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const stat = await reader.stat();
      if (!stat.isFile() || stat.dev !== pinned.dev || stat.ino !== pinned.ino) fail('FILE_CHANGED');
      if (stat.size > cap) fail('FILE_LIMIT');
      // Bound the bytes actually read, even if a concurrent process grows the file.
      const buffer = Buffer.alloc(cap + 1);
      let used = 0;
      while (used < buffer.length) {
        const { bytesRead } = await reader.read(buffer, used, buffer.length - used, used);
        if (!bytesRead) break;
        used += bytesRead;
      }
      if (used > cap) fail('FILE_LIMIT');
      const after = await reader.stat();
      if (stat.size !== after.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs || after.size !== used) fail('FILE_CHANGED');
      const bytes = buffer.subarray(0, used);
      if (bytes.includes(0)) fail('NOT_TEXT');
      try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
      catch { return fail('NOT_TEXT'); }
    } finally { await reader.close(); }
  }));
  const list = (path = '.', maxEntries = 100) => serial(() => withHandle(path, true, async directory => {
    const cap = limit(maxEntries, MAX_ENTRIES);
    const entries = [];
    let truncated = false;
    const dir = await opendir(descriptor(directory));
    let scanned = 0;
    for await (const entry of dir) {
      if (++scanned > MAX_ENTRIES || entries.length >= cap) { truncated = true; break; }
      // Do not follow symlinks, expose special files or return unaddressable paths.
      if (!entry.isDirectory() && !entry.isFile()) continue;
      try { parts(entry.name); } catch { continue; }
      entries.push({ name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file' });
    }
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    return { entries, truncated };
  }));
  const close = () => serial(async () => { if (!closed) { closed = true; await root.close(); } });
  // Version is a content hash, not an unsafe pathname/mtime guess.
  const readVersioned = async (path, maxBytes, knownVersion) => {
    const text = await read(path, maxBytes);
    const version = hash(text);
    return version === knownVersion ? { version, unchanged: true } : { text, version };
  };
  const listVersioned = async (path, maxEntries, knownVersion) => {
    const result = await list(path, maxEntries);
    const version = hash(JSON.stringify(result));
    return version === knownVersion ? { version, unchanged: true } : { result, version };
  };
  return Object.freeze({ rootDisplay, read, readVersioned, list, listVersioned, close });
}
