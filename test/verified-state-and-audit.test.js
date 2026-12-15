const test = require('node:test');
const assert = require('node:assert/strict');
const {mkdtempSync} = require('node:fs');
const path = require('node:path');
const {tmpdir} = require('node:os');
delete process.env.DATABASE_URL;
process.env.DB_PATH = path.join(mkdtempSync(path.join(tmpdir(),'delta-api-')), 'schedule.json');
const {app, store} = require('../server');

test('incremental reads are opt-in; admin audit is read-only and fails closed without Feishu', async t => {
  await store.init();
  const server = app.listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const api = 'http://127.0.0.1:' + server.address().port + '/api/';
  const get = async route => (await fetch(api+route)).json();
  const original = await get('state');
  const current = original._revision;
  const step = (id, before, after) => store.applyPatch({
    mutationId:id, historyEntries:[], changes:[{path:['externalPeople'],
      before:{exists:true,value:before},after:{exists:true,value:after}}]
  });
  const list = [{name:'离线验收',id:'only-this-test'}];
  await step('test-delta-create',original.externalPeople,list);
  await step('test-delta-create',original.externalPeople,list);
  await step('test-delta-revert',list,original.externalPeople);
  const recent = await get('state?since='+current);
  assert.equal(recent.delta.length,2);
  assert.equal(recent._revision,current+2);
  assert.equal(recent.schedules,undefined);
  assert.equal(recent.delta[0].before,undefined);
  assert.deepEqual(recent.delta[0].after.value,list);
  assert.deepEqual((await get('state?since='+(current-1))).schedules,original.schedules);
  const before = await get('state');
  const query = (actor, month='2026-12') => fetch(api+'admin/performance-audit',{
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({actor,month}),
  });
  assert.equal((await query(null)).status,403);
  assert.equal((await query(await store.identify('普通验收'))).status,403);
  const admin = await store.identify('张雅镜');
  assert.equal((await query(admin,'2026-13')).status,400);
  assert.equal((await query(admin)).status,503);
  assert.deepEqual(await get('state'),before);
});
