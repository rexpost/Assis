import { secretErrorKey } from '@forge-ai/storage';
import { secretStore } from '../../services';
import { isSensitiveMemory } from './memoryPolicy';
export { isSensitiveMemory, relevantMemoryContext } from './memoryPolicy';

export interface MemoryEntry {
  id: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'forge-ai.memory.encrypted.v1';
const KEY_REF = 'forge-ai:memory-encryption-key';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

export function memorySecureStorageAvailable() {
  return secretStore.protection === 'native' && Boolean(globalThis.crypto?.subtle);
}

async function getEncryptionKey(createIfMissing = true) {
  if (!memorySecureStorageAvailable()) throw new Error('memorySecureStorageUnavailable');
  let raw = await secretStore.get(KEY_REF);
  if (!raw && !createIfMissing) throw new Error('secretKeyInvalidated');
  if (!raw) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    raw = toBase64(bytes);
    await secretStore.set(KEY_REF, raw);
  }
  return crypto.subtle.importKey('raw', fromBase64(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function enableMemoryStorage() {
  await getEncryptionKey(localStorage.getItem(STORAGE_KEY) === null);
}

export async function loadMemoryEntries(): Promise<MemoryEntry[]> {
  if (!memorySecureStorageAvailable()) return [];
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const encrypted = JSON.parse(raw) as { iv?: string; data?: string };
    if (!encrypted.iv || !encrypted.data) throw new Error('invalidMemory');
    const key = await getEncryptionKey(false);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(encrypted.iv) }, key, fromBase64(encrypted.data));
    const entries = JSON.parse(decoder.decode(plain)) as MemoryEntry[];
    if (!Array.isArray(entries)) throw new Error('invalidMemory');
    return entries.filter(item => item && typeof item.id === 'string' && typeof item.content === 'string' && !isSensitiveMemory(item.content)).slice(0, 100);
  } catch (error) { throw new Error(secretErrorKey(error, 'memoryReadFailed')); }
}

export async function saveMemoryEntries(entries: MemoryEntry[]) {
  if (!memorySecureStorageAvailable()) throw new Error('memorySecureStorageUnavailable');
  if (entries.length > 100 || entries.some(item => isSensitiveMemory(item.content))) throw new Error('memorySensitiveBlocked');
  const key = await getEncryptionKey(localStorage.getItem(STORAGE_KEY) === null);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(entries)));
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ iv: toBase64(iv), data: toBase64(new Uint8Array(ciphertext)) }));
}

export async function forgetAllMemory() {
  if (secretStore.persistent) await secretStore.delete(KEY_REF);
  localStorage.removeItem(STORAGE_KEY);
}

