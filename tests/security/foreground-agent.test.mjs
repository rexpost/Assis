import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseForegroundAction, runForegroundAgent } from '../../packages/permissions/src/foreground-agent.mjs';
const signal = () => new AbortController().signal;
test('foreground proposals are exact, scoped and reject invalid paths, arbitrary commands and oversized writes', () => {
  for (const value of [{tool:'delete',path:'../private'}, {tool:'create',path:'C:/a',text:''}, {tool:'read',path:'/etc/passwd'}, {tool:'move',source:'x',destination:'x'}, {tool:'list',path:'.',approved:true}, {tool:'shell',command:'rm'}, {tool:'create',path:'x',text:'a'.repeat(8193)}, {tool:'dial',number:'*123#'}]) assert.throws(() => parseForegroundAction(JSON.stringify(value)));
  assert.deepEqual(parseForegroundAction('{"tool":"create","path":"src/main.py","text":"print(1)"}'), {tool:'create',path:'src/main.py',text:'print(1)'});
});
test('foreground loop confirms each step and never retries a failed or repeated mutation', async () => {
  let count = 0; const response = '{"tool":"mkdir","path":"src"}';
  const result = await runForegroundAgent({prompt:'create',request:async()=>response,approve:async()=>true,execute:async()=>{count++;return {local:'created',model:'ok'};},signal:signal()});
  assert.equal(result.reason,'repeated'); assert.equal(count,1);
  const failed = await runForegroundAgent({prompt:'create',request:async()=>response,approve:async()=>true,execute:async()=>{throw Error('uncertain');},signal:signal()});
  assert.equal(failed.reason,'failed');
});
test('denied/cancelled foreground requests never reach native execution', async () => {
  const controller = new AbortController(); let count=0;
  const opts={prompt:'call',request:async()=>'{"tool":"call","query":"Ali"}',execute:async()=>{count++;return {local:'',model:''};},signal:controller.signal};
  assert.equal((await runForegroundAgent({...opts,approve:async()=>false})).reason,'denied');
  await assert.rejects(runForegroundAgent({...opts,approve:async()=>{controller.abort();return true;}})); assert.equal(count,0);
});
test('terminal local contact result never returns to model; multiple file operations can complete', async () => {
  let calls=0;
  const result=await runForegroundAgent({prompt:'call',request:async()=>{calls++;return '{"tool":"call","query":"Ali"}';},approve:async()=>true,execute:async()=>({local:'private',model:'',terminal:true}),signal:signal()});
  assert.equal(calls,1); assert.deepEqual(result.results,['private']);
  const actions=['{"tool":"mkdir","path":"src"}','{"tool":"create","path":"src/app.py","text":"print(1)"}','{"final":"finished"}'];
  assert.equal((await runForegroundAgent({prompt:'project',request:async()=>actions.shift(),approve:async()=>true,execute:async()=>({local:'ok',model:'ok'}),signal:signal()})).results.length,2);
});

test('foreground step budget stops new proposals and rejects invalid limits', async () => {
  let requests = 0;
  const approved = [], executed = [];
  const opts = {
    prompt: 'create folders', signal: signal(), maxSteps: 2,
    request: async () => JSON.stringify({ tool: 'mkdir', path: `folder-${++requests}` }),
    approve: async action => { approved.push(action.path); return true; },
    execute: async action => { executed.push(action.path); return { local: 'created', model: 'ok' }; },
  };
  const result = await runForegroundAgent(opts);
  assert.equal(result.reason, 'limit');
  assert.equal(requests, 2);
  assert.deepEqual(approved, ['folder-1', 'folder-2']);
  assert.deepEqual(executed, approved);
  await assert.rejects(runForegroundAgent({ ...opts, maxSteps: 61 }));
  assert.equal(requests, 2);
});

test('contact update/delete, app launch and file search use strict schemas', () => {
  const ok = [
    '{"tool":"update_contact","query":"Ali","name":"Ali R","number":"+989121234567"}',
    '{"tool":"delete_contact","query":"Ali"}', '{"tool":"open_app","query":"Camera"}', '{"tool":"find_files","query":".pdf"}',
  ];
  for (const raw of ok) assert.equal(parseForegroundAction(raw).tool, JSON.parse(raw).tool);
  for (const raw of [
    '{"tool":"update_contact","query":"Ali","name":"Ali"}', '{"tool":"update_contact","query":"Ali","name":"A","number":"12"}',
    '{"tool":"delete_contact","query":"Ali","extra":1}', '{"tool":"open_app","query":""}', '{"tool":"open_app","query":"a\u0000b"}',
    '{"tool":"find_files"}', '{"tool":"open_app","package":"com.x.y"}',
  ]) assert.throws(() => parseForegroundAction(raw), /AGENT_INVALID_RESPONSE/);
});
test('destructive contact action is never executed without approval', async () => {
  let executed = 0;
  const result = await runForegroundAgent({ prompt: 'delete Ali', signal: signal(), request: async () => '{"tool":"delete_contact","query":"Ali"}', approve: async () => false, execute: async () => { executed++; return { local: '', model: '' }; } });
  assert.equal(result.reason, 'denied'); assert.equal(executed, 0);
});

test('workspace, GitHub and delegate proposals use strict schemas', () => {
  const ok = [
    {tool:'ws_write',path:'src/a.py',text:'x'.repeat(20000)}, {tool:'ws_list',path:'.'}, {tool:'ws_move',source:'a',destination:'b/c'},
    {tool:'gh_list',repo:'o/r'}, {tool:'gh_read',repo:'o/r',path:'a.md',ref:'dev'}, {tool:'gh_pull',repo:'o/r',path:'src'},
    {tool:'gh_commit',repo:'o/r',branch:'feat/x',message:'m',paths:['a.py']}, {tool:'gh_commit',repo:'o/r',branch:'x',message:'m',delete:['old.py']},
    {tool:'gh_pr',repo:'o/r',head:'feat/x',title:'t'}, {tool:'delegate',model:'fast',task:'do it'},
  ];
  for (const value of ok) assert.equal(parseForegroundAction(JSON.stringify(value)).tool, value.tool);
  for (const value of [
    {tool:'ws_write',path:'../a',text:'x'}, {tool:'gh_list',repo:'o/r/x'}, {tool:'gh_list',repo:'o/r',url:'x'}, {tool:'gh_commit',repo:'o/r',branch:'../x',message:'m',paths:['a']},
    {tool:'gh_commit',repo:'o/r',branch:'x',message:'m'}, {tool:'gh_pr',repo:'o/r',head:'x'}, {tool:'delegate',model:'f',task:' '}, {tool:'ws_move',source:'a',destination:'a'},
  ]) assert.throws(() => parseForegroundAction(JSON.stringify(value)), /AGENT_INVALID_RESPONSE/);
});
