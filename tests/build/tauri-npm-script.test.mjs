import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);

test('desktop workspace exposes Tauri CLI through npm tauri script', async () => {
  const pkg = JSON.parse(
    await fs.readFile(
      path.join(root, 'apps/desktop/package.json'),
      'utf8'
    )
  );

  assert.equal(pkg.scripts.tauri, 'tauri');
  assert.ok(pkg.devDependencies['@tauri-apps/cli']);
});
