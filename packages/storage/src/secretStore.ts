export interface SecretStore {
  get(ref: string): Promise<string | null>;
  set(ref: string, value: string): Promise<void>;
  delete(ref: string): Promise<void>;
  has(ref: string): Promise<boolean>;
  readonly persistent: boolean;
  readonly protection: 'native' | 'browser' | 'unavailable';
}

type NativeAdapter = { android?: boolean; invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> };
type Encrypted = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
const DB = 'forge-ai-secret-preview';
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('secrets');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('secretStorageUnavailable'));
    request.onblocked = () => reject(new Error('secretStorageUnavailable'));
  });
}
function read<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction('secrets').objectStore('secrets').get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(new Error('secretStorageUnavailable'));
  });
}
function write(db: IDBDatabase, key: string, value?: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('secrets', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(new Error('secretStorageUnavailable'));
    if (value === undefined) tx.objectStore('secrets').delete(key);
    else tx.objectStore('secrets').put(value, key);
  });
}
// add(), rather than put(), prevents two tabs from replacing each other's encryption key.
async function encryptionKey(db: IDBDatabase, create: boolean): Promise<CryptoKey> {
  const existing = await read<CryptoKey>(db, 'master');
  if (existing) return existing;
  if (!create) throw new Error('secretKeyInvalidated');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('secrets', 'readwrite');
      tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
      tx.objectStore('secrets').add(key, 'master');
    });
    return key;
  } catch {
    const winner = await read<CryptoKey>(db, 'master');
    if (winner) return winner;
    throw new Error('secretStorageUnavailable');
  }
}
export function secretErrorKey(error: unknown, fallback: string): string {
  const code = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return ['secretKeyInvalidated', 'secretAuthenticationFailed', 'secretStorageUnavailable', 'secretLockRequiresEmptyStore'].find(key => code.includes(key)) ?? fallback;
}
export function createSecretStore(adapter?: NativeAdapter): SecretStore {
  if (adapter) return {
    persistent: true, protection: 'native',
    get: ref => adapter.invoke<string | null>('get_secret', { key: ref }),
    set: (ref, value) => adapter.invoke<void>('set_secret', { key: ref, value }),
    delete: ref => adapter.invoke<void>('delete_secret', { key: ref }),
    has: async ref => adapter.android ? adapter.invoke<boolean>('has_secret', { key: ref }) : (await adapter.invoke<string | null>('get_secret', { key: ref })) !== null,
  };
  const available = typeof indexedDB !== 'undefined' && Boolean(globalThis.crypto?.subtle);
  async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
    if (!available) throw new Error('secretStorageUnavailable');
    const db = await openDatabase();
    try { return await fn(db); } finally { db.close(); }
  }
  const record = (ref: string) => `secret:${ref}`;
  const aad = (ref: string) => new TextEncoder().encode(ref);
  return {
    persistent: available, protection: available ? 'browser' : 'unavailable',
    get: ref => withDb(async db => {
      const value = await read<Encrypted>(db, record(ref));
      if (!value) return null;
      try {
        const key = await encryptionKey(db, false);
        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: value.iv, additionalData: aad(ref) }, key, value.data));
      } catch { throw new Error('secretKeyInvalidated'); }
    }),
    set: (ref, value) => withDb(async db => {
      const key = await encryptionKey(db, true);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(ref) }, key, new TextEncoder().encode(value));
      await write(db, record(ref), { iv, data });
    }),
    delete: ref => withDb(db => write(db, record(ref))),
    has: ref => withDb(async db => Boolean(await read<Encrypted>(db, record(ref)))),
  };
}
