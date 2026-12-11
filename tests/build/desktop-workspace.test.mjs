import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Windows native editor exposes only selected-file actions and no general shell or filesystem plugin', async () => {
  const source = await readFile(new URL('../../apps/desktop/src-tauri/src/desktop_workspace.rs', import.meta.url), 'utf8');
  const bridge = await readFile(new URL('../../apps/desktop/src-tauri/src/lib.rs', import.meta.url), 'utf8');
  const manifest = await readFile(new URL('../../apps/desktop/src-tauri/capabilities/default.json', import.meta.url), 'utf8');
  assert.match(source, /GetOpenFileNameW\(&mut info\)/);
  assert.match(source, /share_mode\(0\).custom_flags\(NO_REPARSE\).open\(&path\)/);
  assert.match(source, /info.links != 1/);
  assert.match(source, /state.plan.take\(\)/);
  assert.match(source, /keep_checkpoint\(&dir, item, &current\)/);
  assert.match(source, /write_text\(&mut item.file, &plan.text\)/);
  assert.match(bridge, /desktop_workspace::desktop_workspace/);
  assert.doesNotMatch(manifest, /"(?:fs|shell):/);
});
