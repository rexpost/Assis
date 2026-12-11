// Interactive foreground TLS read server. No secret is accepted as an argument.
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { startRemoteReadServer } from '../packages/permissions/src/remote-read-server.mjs';
import { terminalSafe } from '../packages/permissions/src/read-agent-protocol.mjs';

const hint = (process.env.LC_ALL ?? process.env.LC_MESSAGES ?? process.env.LANG ?? 'en').split('.')[0].replaceAll('_', '-').toLowerCase();
const locales = ['en', 'fa', 'ar', 'tr', 'ru', 'zh-CN', 'es', 'fr', 'de', 'hi', 'ur', 'pt-BR'];
const language = locales.find(code => code.toLowerCase() === hint) ?? locales.find(code => code.toLowerCase().split('-')[0] === hint.split('-')[0]) ?? 'en';
const load = async code => JSON.parse(await readFile(new URL(`../packages/i18n/locales/${code}/translation.json`, import.meta.url), 'utf8'));
const dictionary = await load(language).catch(() => load('en'));
const t = key => dictionary[key] ?? key;
const [root, publicOrigin, certPath, keyPath, bindHost = '127.0.0.1', portText] = process.argv.slice(2);
if (process.platform !== 'linux' || !process.stdin.isTTY || !process.stderr.isTTY || !root || !publicOrigin || !certPath || !keyPath || process.argv.length > 8) {
  console.error(t('remoteServerUsage'));
  process.exitCode = 2;
} else {
  const abort = new AbortController();
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  const stop = () => abort.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  rl.on('SIGINT', stop);
  rl.on('close', stop);
  let remote;
  const review = async (label, action) => {
    console.error(`${t(label)}\n${terminalSafe(JSON.stringify(action, null, 2), true)}`);
    try { return (await rl.question(`${t('cliWorkspaceConfirm')} `, { signal: abort.signal })).trim().toLowerCase() === 'y'; }
    catch { return false; }
  };
  try {
    const port = Number(portText ?? (new URL(publicOrigin).port || 443));
    const tls = { cert: await readFile(certPath), key: await readFile(keyPath) };
    remote = await startRemoteReadServer({ root, tls, publicOrigin, bindHost, port, signal: abort.signal,
      confirmWorkspace: action => review('remoteServerRoot', action),
      approvePair: action => review('remoteServerPair', action),
      approveAction: action => review('remoteServerAction', action),
      auditReady: path => console.error(`${t('cliWorkspaceAudit')} ${terminalSafe(path)}`),
    });
    console.error(`${t('remoteServerInvite')}\n${remote.invitation}\n${t('remoteServerStop')}`);
    if (process.env.FORGEAI_PAIR_QR === '1') {
      // Optional, operator-installed encoder. Never install software or pass the
      // invitation in argv; use stdin, no shell, and a bounded execution time.
      const qr = spawnSync('qrencode', ['-t', 'UTF8', '-o', '-'], { input: remote.invitation, encoding: 'utf8', timeout: 3000, maxBuffer: 16384, shell: false });
      if (qr.status === 0 && qr.stdout) console.error(qr.stdout);
      else console.error(t('remoteServerQrUnavailable'));
    }
    if (!abort.signal.aborted) await new Promise(resolve => abort.signal.addEventListener('abort', resolve, { once: true }));
  } catch {
    if (!abort.signal.aborted) { console.error(t('remoteServerFailed')); process.exitCode = 1; }
  } finally {
    stop();
    try { await remote?.close(); } finally { rl.close(); process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
  }
}
