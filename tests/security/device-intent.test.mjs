import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceIntent } from '../../packages/permissions/src/device-intent.mjs';

test('device assistant allows only typed, bounded local contact search and dialer proposals', () => {
  assert.deepEqual(parseDeviceIntent('{"tool":"find_and_dial","query":" علی "}'), { tool: 'find_and_dial', query: 'علی' });
  assert.deepEqual(parseDeviceIntent('{"tool":"search_contacts","query":"Jane"}'), { tool: 'search_contacts', query: 'Jane' });
  assert.deepEqual(parseDeviceIntent('{"tool":"dial","number":"+49 123456"}'), { tool: 'dial', number: '+49123456' });
  assert.deepEqual(parseDeviceIntent('{"final":"No action proposed."}'), { final: 'No action proposed.' });
});
test('device assistant rejects privilege changes, direct calls, injections and excess fields', () => {
  for (const input of [{tool:'direct_call', number:'1234567'}, {tool:'setEnabled',enabled:true}, {tool:'search_contacts',query:'Jane',always:true}, {tool:'search_contacts',query:'\u202eJane'}, {tool:'search_contacts',query:' '.repeat(101)}, {tool:'dial',number:'*123#'}, {tool:'dial',number:'123;456'}, {tool:'dial',number:'1'.repeat(21)}, {tool:'dial',number:'12'}, {tool:'dial',number:'1+234'}, {final:'ok',tool:'dial'}, null, [], {tool:'search_contacts',query:'x'.repeat(101)}]) {
    assert.throws(() => parseDeviceIntent(JSON.stringify(input)), /DEVICE_INTENT_INVALID/);
  }
  for (const text of ['{}','x'.repeat(4097)]) assert.throws(() => parseDeviceIntent(text), /DEVICE_INTENT_INVALID/);
});
