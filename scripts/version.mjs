// Root package.json is the source of truth. Tauri derives Android versionName
// and versionCode from the synchronized app config (major*1e6+minor*1e3+patch).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const read = file => fs.readFile(path.join(root, file), 'utf8');
const load = async file => JSON.parse(await read(file));
const write = (file, value) => fs.writeFile(path.join(root, file), value);
const writeJson = (file, value) => write(file, JSON.stringify(value, null, 2) + '\n');
export function versionCode(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw new Error('Use a stable MAJOR.MINOR.PATCH version');
  const [major, minor, patch] = version.split('.').map(Number);
  const code = major * 1_000_000 + minor * 1_000 + patch;
  if (!Number.isSafeInteger(code) || minor > 255 || patch > 999 || major > 255 || code < 1 || code > 2_100_000_000) throw new Error('Version exceeds Android/MSI version bounds');
  return code;
}
const runGit = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const files = ['package.json', 'apps/desktop/package.json', 'apps/desktop/src-tauri/tauri.conf.json'];
const cargoManifest = 'apps/desktop/src-tauri/Cargo.toml';
const cargoLock = 'apps/desktop/src-tauri/Cargo.lock';
const npmLock = 'package-lock.json';
const cargoVersionPattern = /^(\[package\]\r?\nname = "forge-ai"\r?\nversion = ")([^"]+)(")/m;
const cargoLockPattern = /^(\[\[package\]\]\r?\nname = "forge-ai"\r?\nversion = ")([^"]+)(")/m;
async function snapshot() {
  const objects = await Promise.all(files.map(load));
  const lock = await load(npmLock);
  const manifest = await read(cargoManifest);
  const cargo = await read(cargoLock);
  if (!cargoVersionPattern.test(manifest) || !cargoLockPattern.test(cargo) || !lock.packages?.[''] || !lock.packages?.['apps/desktop']) throw new Error('Unexpected lockfile or manifest structure');
  return { objects, lock, manifest, cargo };
}
async function check(expected) {
  const { objects, lock, manifest, cargo } = await snapshot();
  const version = objects[0].version;
  const code = versionCode(version);
  if (expected !== undefined && expected !== version) throw new Error('Requested version does not match package.json');
  const all = [...objects.map(object => object.version), lock.version, lock.packages[''].version, lock.packages['apps/desktop'].version, manifest.match(cargoVersionPattern)[2], cargo.match(cargoLockPattern)[2]];
  if (all.some(value => value !== version)) throw new Error('Version mismatch across package manifests and lockfiles');
  if (objects[2].bundle?.android?.versionCode !== undefined && objects[2].bundle.android.versionCode !== code) throw new Error('Android versionCode mismatch');
  return { version, code };
}
async function bump(next) {
  const before = await check();
  const code = versionCode(next);
  if (code <= before.code) throw new Error('Version must increase');
  const { objects, lock, manifest, cargo } = await snapshot();
  for (const object of objects) object.version = next;
  // Use the documented Tauri-derived code; if an explicit override exists sync it too.
  if (objects[2].bundle?.android?.versionCode !== undefined) objects[2].bundle.android.versionCode = code;
  lock.version = next; lock.packages[''].version = next; lock.packages['apps/desktop'].version = next;
  await Promise.all([...files.map((file, index) => writeJson(file, objects[index])), writeJson(npmLock, lock),
    write(cargoManifest, manifest.replace(cargoVersionPattern, (_match, prefix, _old, suffix) => `${prefix}${next}${suffix}`)),
    write(cargoLock, cargo.replace(cargoLockPattern, (_match, prefix, _old, suffix) => `${prefix}${next}${suffix}`))]);
  await check(next);
  console.log(`Version ${next}; Android versionCode ${code}`);
}
async function main() {
  const [action, value] = process.argv.slice(2);
  if (action === 'bump') { await bump(value); return; }
  if (action === 'check') { const result = await check(value); console.log(JSON.stringify(result)); return; }
  if (action === 'release') {
    const result = await check(value);
    const tag = `v${result.version}`;
    const tags = runGit(['tag', '--list', 'v*']).split('\n').filter(Boolean).filter(item => item !== tag);
    const stable = tags.flatMap(item => { try { return [{ tag: item, code: versionCode(item.slice(1)) }]; } catch { return []; } }).sort((a, b) => b.code - a.code);
    if (stable.some(item => item.code >= result.code)) throw new Error('Release versionCode must exceed every existing stable version tag');
    const previous = stable[0]?.tag ?? '';
    if (previous) runGit(['merge-base', '--is-ancestor', `${previous}^{commit}`, 'HEAD']);
    if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `version=${result.version}\ntag=${tag}\ncode=${result.code}\nprevious=${previous}\n`);
    console.log(JSON.stringify({ ...result, tag, previous })); return;
  }
  throw new Error('Usage: node scripts/version.mjs check [version] | bump VERSION | release VERSION');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
