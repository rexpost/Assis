// Passphrase-encrypted settings container. Uses WebCrypto only (PBKDF2-SHA-256 + AES-256-GCM).
// KDF parameters and the header are stored in the file and bound as AES-GCM additional data,
// so tampering with the iteration count or format fields makes decryption fail.

export const ENCRYPTED_BACKUP_FORMAT = 'forgeai-encrypted-settings';
export const ENCRYPTED_BACKUP_VERSION = 1;
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const MIN_PASSPHRASE_LENGTH = 12;
const MAX_FILE_CHARS = 2 * 1024 * 1024;

export type EncryptedBackupErrorCode = 'passphraseTooShort' | 'wrongPassphrase' | 'invalidBackup' | 'unsupportedBackup';

export class EncryptedBackupError extends Error {
  readonly code: EncryptedBackupErrorCode;
  constructor(code: EncryptedBackupErrorCode) {
    super(code);
    this.name = 'EncryptedBackupError';
    this.code = code;
  }
}

interface EncryptedBackupFile {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: typeof ENCRYPTED_BACKUP_VERSION;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

// Canonical header serialization: fixed key order, independent of how the file was formatted.
function headerAad(iterations: number, saltB64: string, ivB64: string): Uint8Array {
  const canonical = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: saltB64 },
    cipher: { name: 'AES-GCM', iv: ivB64 },
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackup(plaintext: string, passphrase: string, iterations = DEFAULT_PBKDF2_ITERATIONS): Promise<string> {
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) throw new EncryptedBackupError('unsupportedBackup');
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) throw new EncryptedBackupError('passphraseTooShort');
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const saltB64 = toBase64(salt);
  const ivB64 = toBase64(iv);
  const key = await deriveKey(passphrase, salt, iterations);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: headerAad(iterations, saltB64, ivB64) as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  const file: EncryptedBackupFile = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: saltB64 },
    cipher: { name: 'AES-GCM', iv: ivB64 },
    data: toBase64(new Uint8Array(cipherBuffer)),
  };
  const output = JSON.stringify(file, null, 2);
  if (output.length > MAX_FILE_CHARS) throw new EncryptedBackupError('invalidBackup');
  return output;
}


function parseHeader(raw: string): EncryptedBackupFile {
  if (raw.length > MAX_FILE_CHARS) throw new EncryptedBackupError('invalidBackup');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new EncryptedBackupError('invalidBackup');
  }
  if (!data || typeof data !== 'object') throw new EncryptedBackupError('invalidBackup');
  const file = data as Partial<EncryptedBackupFile>;
  if (file.format !== ENCRYPTED_BACKUP_FORMAT) throw new EncryptedBackupError('invalidBackup');
  if (file.version !== ENCRYPTED_BACKUP_VERSION) throw new EncryptedBackupError('unsupportedBackup');
  const kdf = file.kdf;
  const cipher = file.cipher;
  if (!kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || typeof kdf.salt !== 'string') throw new EncryptedBackupError('unsupportedBackup');
  if (!cipher || cipher.name !== 'AES-GCM' || typeof cipher.iv !== 'string' || typeof file.data !== 'string') throw new EncryptedBackupError('invalidBackup');
  if (!Number.isInteger(kdf.iterations) || kdf.iterations < MIN_ITERATIONS || kdf.iterations > MAX_ITERATIONS) throw new EncryptedBackupError('unsupportedBackup');
  return file as EncryptedBackupFile;
}

export async function decryptBackup(raw: string, passphrase: string): Promise<string> {
  const file = parseHeader(raw);
  let salt: Uint8Array;
  let iv: Uint8Array;
  let cipherBytes: Uint8Array;
  try {
    salt = fromBase64(file.kdf.salt);
    iv = fromBase64(file.cipher.iv);
    cipherBytes = fromBase64(file.data);
  } catch {
    throw new EncryptedBackupError('invalidBackup');
  }
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES) throw new EncryptedBackupError('invalidBackup');
  const key = await deriveKey(passphrase, salt, file.kdf.iterations);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: headerAad(file.kdf.iterations, file.kdf.salt, file.cipher.iv) as BufferSource },
      key,
      cipherBytes as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    // Wrong passphrase and tampered ciphertext are indistinguishable by design.
    throw new EncryptedBackupError('wrongPassphrase');
  }
}

