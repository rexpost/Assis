import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const secretNames = ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];

/** Never silently downgrade a partially configured release key to a debug APK. */
export function signingEnabled(env) {
  const missing = secretNames.filter(name => !env[name]);
  if (missing.length === secretNames.length) return false;
  if (missing.length) throw new Error(`Incomplete Android signing configuration; missing: ${missing.join(', ')}`);
  return true;
}

/** Properties.load(InputStream) expects Latin-1; emit lossless ASCII escapes for UTF-16 code units. */
export function javaPropertyValue(value) {
  let encoded = '';
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    const char = value[index];
    if (unit <= 0x20 || unit >= 0x7f) encoded += `\\u${unit.toString(16).padStart(4, '0')}`;
    else if ('\\:=#!'.includes(char)) encoded += `\\${char}`;
    else encoded += char;
  }
  return encoded;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const enabled = signingEnabled(process.env);
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is required');
  await appendFile(process.env.GITHUB_OUTPUT, `enabled=${enabled}\n`);
}
