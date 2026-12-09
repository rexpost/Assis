import type { AttachmentInput, AttachmentRef } from '@forge-ai/core';

export type PreparedAttachment = { ref: AttachmentRef; text?: string; image?: Blob };
const STORE_LIMIT = 64 * 1024 * 1024;
let opening: Promise<IDBDatabase> | undefined;
function open() {
  if (!opening) opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('forge-ai-attachments', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('records', { keyPath: 'ref.id' }); request.result.createObjectStore('meta'); };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('attachmentStorageError'));
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); opening = undefined; }; resolve(db); };
  }).catch(error => { opening = undefined; throw error; });
  return opening;
}
function done(tx: IDBTransaction) { return new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('attachmentStorageError')); }); }
function get<T>(request: IDBRequest<T>) { return new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
export async function storeAttachments(records: PreparedAttachment[]): Promise<AttachmentRef[]> {
  if (!records.length) return [];
  const db = await open(); const tx = db.transaction(['records', 'meta'], 'readwrite');
  const result = done(tx); const store = tx.objectStore('records'); const meta = tx.objectStore('meta');
  try {
    const total = Number(await get(meta.get('bytes')) ?? 0);
    const next = total + records.reduce((sum, record) => sum + record.ref.bytes, 0);
    if (next > STORE_LIMIT) { tx.abort(); await result.catch(() => undefined); throw new Error('attachmentStorageLimit'); }
    for (const record of records) store.add(record);
    meta.put(next, 'bytes');
    await result;
    return records.map(record => record.ref);
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await result.catch(() => undefined); throw error; }
}
export async function deleteAttachmentRecords(refs: AttachmentRef[]) {
  if (!refs.length) return;
  const db = await open(); const tx = db.transaction(['records', 'meta'], 'readwrite');
  const result = done(tx); const store = tx.objectStore('records'); const meta = tx.objectStore('meta');
  try {
    let bytes = Number(await get(meta.get('bytes')) ?? 0);
    for (const ref of refs) {
      const record = await get<PreparedAttachment | undefined>(store.get(ref.id));
      if (record) { bytes -= record.ref.bytes; store.delete(ref.id); }
    }
    meta.put(Math.max(0, bytes), 'bytes'); await result;
  } catch (error) { try { tx.abort(); } catch { /* already closed */ } await result.catch(() => undefined); throw error; }
}
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return btoa(binary);
}
export async function loadAttachmentInputs(refs: AttachmentRef[]): Promise<AttachmentInput[]> {
  if (!refs.length) return [];
  const db = await open();
  const records = await Promise.all(refs.map(ref => get<PreparedAttachment | undefined>(db.transaction('records', 'readonly').objectStore('records').get(ref.id))));
  return Promise.all(records.map(async record => {
    if (!record) throw new Error('attachmentUnavailable');
    if (record.ref.kind === 'image' && record.image?.type === 'image/jpeg') return { kind: 'image' as const, name: record.ref.name, mime: 'image/jpeg' as const, base64: await toBase64(record.image) };
    if (record.ref.kind === 'text' && typeof record.text === 'string') return { kind: 'text' as const, name: record.ref.name, text: record.text, truncated: record.ref.truncated };
    throw new Error('attachmentUnavailable');
  }));
}
