import type { Session } from '@forge-ai/core';
import { loadSessions, saveSessions } from '@forge-ai/storage';

const LEGACY_KEY = 'forge-ai.sessions.v1';
let db: IDBDatabase | undefined;
let latest: Session[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let pending = new Map<string, Session | null>();
let inFlight = false;
let degraded = false;
let invalidLegacy = false;
let onDegraded: (() => void) | undefined;

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('forge-ai-sessions', 2);
    let expired = false;
    const timeout = setTimeout(() => { expired = true; reject(new Error('IDB timeout')); }, 2000);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('sessions')) request.result.createObjectStore('sessions', { keyPath: 'id' });
      if (!request.result.objectStoreNames.contains('lastGood')) request.result.createObjectStore('lastGood', { keyPath: 'id' });
    };
    request.onerror = () => { clearTimeout(timeout); reject(request.error); };
    request.onblocked = () => { clearTimeout(timeout); expired = true; reject(new Error('IDB blocked')); };
    request.onsuccess = () => {
      clearTimeout(timeout);
      if (expired) request.result.close();
      else resolve(request.result);
    };
  });
}
function readAll(database: IDBDatabase, store = 'sessions'): Promise<Session[]> {
  return new Promise((resolve, reject) => {
    const request = database.transaction(store, 'readonly').objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as Session[]);
    request.onerror = () => reject(request.error);
  });
}
function markDegraded() {
  degraded = true;
  db?.close();
  db = undefined;
  onDegraded?.();
}
/** LocalStorage is the legacy migration source and a debounced fallback only.
 * Keep it until the replacement transaction has actually committed. */
export async function initializeSessionPersistence(notify: () => void): Promise<Session[]> {
  onDegraded = notify;
  const legacy = loadSessions<Session>();
  latest = legacy;
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw !== null) {
      const value: unknown = JSON.parse(raw);
      if (!Array.isArray(value) || !value.every(item => item && typeof item.id === 'string' && Array.isArray(item.messages) && typeof item.updatedAt === 'number')) invalidLegacy = true;
    }
  } catch { invalidLegacy = true; }
  if (invalidLegacy) { latest = []; onDegraded?.(); }
  try {
    db = await openDatabase();
    db.onversionchange = () => { markDegraded(); persistFallback(); };
    if (!invalidLegacy && localStorage.getItem(LEGACY_KEY) !== null) {
      const tx = db.transaction(['sessions', 'lastGood'], 'readwrite');
      const done = transactionDone(tx);
      const store = tx.objectStore('sessions');
      for (const session of legacy) { store.put(session); tx.objectStore('lastGood').put(session); }
      await done;
      localStorage.removeItem(LEGACY_KEY);
    }
    const valid = (item: Session) => item && typeof item.id === 'string' && Array.isArray(item.messages) && typeof item.updatedAt === 'number';
    const current = await readAll(db);
    const backup = await readAll(db, 'lastGood');
    const recovered = new Map(backup.filter(valid).map(item => [item.id, item]));
    for (const item of current) { if (valid(item)) recovered.set(item.id, item); else onDegraded?.(); }
    latest = [...recovered.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  } catch { markDegraded(); }
  return latest;
}
function persistFallback() {
  if (invalidLegacy) { onDegraded?.(); return; }
  try { saveSessions(latest); } catch { onDegraded?.(); }
}
export function queueSessionPersistence(next: Session[], previous: Session[]) {
  latest = next;
  const old = new Map(previous.map(session => [session.id, session]));
  for (const session of next) {
    if (old.get(session.id) !== session) pending.set(session.id, session);
    old.delete(session.id);
  }
  for (const id of old.keys()) pending.set(id, null);
  if (timer !== undefined) clearTimeout(timer);
  timer = setTimeout(() => { void flushSessionPersistence(); }, 50);
}
export async function flushSessionPersistence() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  if (inFlight) return;
  if (degraded || !db) { persistFallback(); pending.clear(); return; }
  if (!pending.size) return;
  inFlight = true;
  const batch = pending;
  pending = new Map();
  try {
    const tx = db.transaction(['sessions', 'lastGood'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('sessions');
    const backup = tx.objectStore('lastGood');
    for (const [id, value] of batch) { if (value) { store.put(value); backup.put(value); } else { store.delete(id); backup.delete(id); } }
    await done;
  } catch { markDegraded(); persistFallback(); }
  finally {
    inFlight = false;
    if (pending.size) void flushSessionPersistence();
  }
}
