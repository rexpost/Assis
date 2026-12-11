import { readdir, readFile } from 'node:fs/promises';

const localeRoot = new URL('../packages/i18n/locales/', import.meta.url);
const dirs = await readdir(localeRoot, { withFileTypes: true });
const locales = dirs.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const required = ['en', 'fa', 'ar', 'tr', 'ru', 'zh-CN', 'es', 'fr', 'de', 'hi', 'ur', 'pt-BR'];
if (required.some(locale => !locales.includes(locale)) || locales.some(locale => !required.includes(locale))) {
  console.error('Exactly the 12 supported locale directories are required.');
  process.exit(1);
}
const load = async (locale) => JSON.parse(await readFile(new URL(`${locale}/translation.json`, localeRoot), 'utf8'));
const flatten = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => {
  const path = prefix ? `${prefix}.${key}` : key;
  return child && typeof child === 'object' && !Array.isArray(child) ? flatten(child, path) : [[path, child]];
});
const english = new Map(flatten(await load('en')));
const expected = new Set(english.keys());
const placeholders = value => Array.from(value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g), match => match[1]).sort();
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
let failed = false;
for (const locale of locales) {
  const data = new Map(flatten(await load(locale)));
  const actual = new Set(data.keys());
  const missing = [...expected].filter(key => !actual.has(key));
  const extra = [...actual].filter(key => !expected.has(key));
  const invalid = [...expected].filter(key => {
    const source = english.get(key);
    const target = data.get(key);
    return typeof source !== 'string' || typeof target !== 'string' || !target.trim() || !same(placeholders(source), placeholders(target));
  });
  const pluralBases = [...expected].filter(key => key.endsWith('_one') && expected.has(`${key.slice(0, -4)}_other`)).map(key => key.slice(0, -4));
  const pluralCategories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  const missingPlurals = pluralBases.flatMap(base => pluralCategories.filter(category => !actual.has(`${base}_${category}`)).map(category => `${base}_${category}`));
  if (missing.length || extra.length || invalid.length || missingPlurals.length) {
    failed = true;
    console.error(`${locale}: ${missing.length} missing, ${extra.length} extra, ${invalid.length} invalid strings, ${missingPlurals.length} missing plurals`);
    if (missing.length) console.error(`  Missing: ${missing.join(', ')}`);
    if (extra.length) console.error(`  Extra: ${extra.join(', ')}`);
    if (invalid.length) console.error(`  Invalid: ${invalid.join(', ')}`);
    if (missingPlurals.length) console.error(`  Missing plurals: ${missingPlurals.join(', ')}`);
  } else console.log(`${locale}: ${actual.size} keys, placeholders and plural forms OK`);
  if (locale === 'en' || locale === 'fa') continue;
  const review = JSON.parse(await readFile(new URL(`${locale}/review.json`, localeRoot), 'utf8'));
  const unchanged = [...expected].filter(key => data.get(key) === english.get(key)).sort();
  if (typeof review.status !== 'string' || !review.status.includes('human review required') ||
      !Array.isArray(review.englishFallbackKeys) || review.englishFallbackKeys.length !== 0 ||
      !Array.isArray(review.intentionallySharedKeys) || !same([...review.intentionallySharedKeys].sort(), unchanged)) {
    console.error(`${locale}: unexpected English fallback or invalid human-review metadata`); failed = true;
  } else console.log(`${locale}: HUMAN REVIEW REQUIRED — 0 English fallback keys; ${unchanged.length} intentionally shared names/terms`);
}
if (failed) process.exit(1);
