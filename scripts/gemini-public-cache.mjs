import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { terminalSafe } from '../packages/permissions/src/read-agent-protocol.mjs';
import { validatePublicReference, withPublicGeminiCache } from '../packages/providers/src/gemini-public-cache.mjs';

const codes = ['en', 'fa', 'ar', 'tr', 'ru', 'zh-CN', 'es', 'fr', 'de', 'hi', 'ur', 'pt-BR'];
const hint = (process.env.LC_ALL ?? process.env.LC_MESSAGES ?? process.env.LANG ?? 'en').split('.')[0].replaceAll('_', '-').toLowerCase();
const locale = codes.find(code => code.toLowerCase() === hint) ?? codes.find(code => code.toLowerCase().split('-')[0] === hint.split('-')[0]) ?? 'en';
const load = code => readFile(new URL(`../packages/i18n/locales/${code}/translation.json`, import.meta.url), 'utf8').then(JSON.parse);
const labels = await load(locale).catch(() => load('en'));
const t = key => labels[key] ?? labels.geminiCacheFailed;
const abort = new AbortController();
const [file, ...extra] = process.argv.slice(2);
const apiKey = process.env.APP_API_KEY;
const model = process.env.APP_MODEL;
async function readReference(path) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 128 * 1024) throw new Error('geminiCacheReferenceInvalid');
    const buffer = Buffer.alloc(128 * 1024 + 1);
    let used = 0;
    while (used < buffer.length) {
      const { bytesRead } = await handle.read(buffer, used, buffer.length - used, used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    const after = await handle.stat();
    if (used > 128 * 1024 || stat.size !== used || after.size !== used || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs) throw new Error('geminiCacheReferenceInvalid');
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used));
  } finally { await handle.close(); }
}
if (!file || extra.length || !process.stdin.isTTY || !process.stderr.isTTY || !apiKey || !model) {
  process.stderr.write(`${t('geminiCacheUsage')}\n`);
  process.exitCode = 2;
} else {
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  const stop = () => abort.abort();
  process.on('SIGINT', stop);
  rl.on('SIGINT', stop);
  rl.on('close', stop);
  try {
    const path = resolve(file);
    const reference = await readReference(path);
    validatePublicReference(reference, apiKey);
    process.stderr.write(`${t('geminiCacheWarning')}\n${terminalSafe(path)}\n${terminalSafe(model)}\nSHA-256: ${createHash('sha256').update(reference).digest('hex')}\n`);
    const confirmedPublic = (await rl.question(`${t('geminiCacheConfirm')} `, { signal: abort.signal })).trim() === 'PUBLIC';
    if (!confirmedPublic) throw new Error('geminiCacheNotConfirmed');
    await withPublicGeminiCache({ reference, model, apiKey, confirmedPublic, signal: abort.signal, onCleanupFailure: () => { process.stderr.write(`${t('geminiCacheCleanupFailed')}\n`); process.exitCode = 1; } }, async ask => {
      for (let count = 0; count < 20; count++) {
        const question = await rl.question(`${t('geminiCacheQuestion')} `, { signal: abort.signal });
        if (!question.trim()) break;
        const result = await ask(question);
        process.stdout.write(`${terminalSafe(result.text, true)}\n`);
        if (result.cachedTokens !== null) process.stderr.write(`${t('geminiCacheTokens')}: ${result.cachedTokens}\n`);
      }
    });
  } catch (error) {
    const known = ['geminiCacheReferenceInvalid', 'geminiCacheSecret', 'geminiCacheNotConfirmed', 'geminiCacheConfiguration', 'geminiCacheSessionLimit', 'geminiCacheQuestionInvalid'];
    const key = abort.signal.aborted ? 'geminiCacheCancelled' : known.includes(error?.message) ? error.message : 'geminiCacheFailed';
    process.stderr.write(`${t(key)}\n`);
    process.exitCode = 1;
  } finally { process.off('SIGINT', stop); rl.close(); }
}
