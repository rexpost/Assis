import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const localeRoot = new URL('../packages/i18n/locales/', import.meta.url);
const dirs = await readdir(localeRoot, { withFileTypes: true });
const locales = dirs.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
if (!locales.includes('en') || !locales.includes('fa')) {
  console.error('The en and fa locale files are required.');
  process.exit(1);
}
const load = async (locale) => JSON.parse(await readFile(new URL(`${locale}/translation.json`, localeRoot), 'utf8'));
const english = await load('en');
const flatten = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => {
  const path = prefix ? `${prefix}.${key}` : key;
  return child && typeof child === 'object' && !Array.isArray(child) ? flatten(child, path) : [path];
});
const expected = new Set(flatten(english));
let failed = false;
for (const locale of locales) {
  const data = await load(locale);
  const actual = new Set(flatten(data));
  const missing = [...expected].filter((key) => !actual.has(key));
  const extra = [...actual].filter((key) => !expected.has(key));
  if (missing.length || extra.length) {
    failed = true;
    console.error(`${locale}: ${missing.length} missing, ${extra.length} extra`);
    if (missing.length) console.error(`  Missing: ${missing.join(', ')}`);
    if (extra.length) console.error(`  Extra: ${extra.join(', ')}`);
  } else console.log(`${locale}: ${actual.size} keys OK`);
}
if (failed) process.exit(1);
