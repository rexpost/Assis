// Retry only likely transient dependency/network failures, not ordinary compiler failures.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('Usage: node scripts/retry-download.mjs command [arguments]');
const transient = /(?:HTTP(?: error| status| response)?[^\n]{0,24}\b429\b|\b429 Too Many Requests\b|\b(?:EAI_AGAIN|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENETUNREACH)\b|Could not (?:GET|HEAD)[^\n]*|Could not (?:download|transfer) (?:artifact|resource)|failed to download|Connection reset|Read timed out|Temporary failure in name resolution|\b503 Service Unavailable\b)/i;
for (let attempt = 1; attempt <= 4; attempt++) {
  let output = '';
  const code = await new Promise(resolve => {
    // Inputs are fixed repository workflow commands, not user or model data.
    const child = spawn(command, args, { stdio: ['inherit', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    const capture = (chunk, stream) => { stream.write(chunk); output = (output + chunk.toString()).slice(-65536); };
    child.stdout.on('data', chunk => capture(chunk, process.stdout));
    child.stderr.on('data', chunk => capture(chunk, process.stderr));
    child.on('error', error => { console.error(error.message); resolve(1); });
    child.on('close', status => resolve(status ?? 1));
  });
  if (code === 0) break;
  if (attempt === 4 || !transient.test(output)) { process.exitCode = code; break; }
  const delay = 15 * 2 ** (attempt - 1);
  console.error(`Transient download error; retrying in ${delay}s (attempt ${attempt + 1}/4).`);
  await sleep(delay * 1000);
}
