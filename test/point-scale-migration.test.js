'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {migratePointScale} = require('../lib/point-scale-migration');
const {upgradePointScale} = require('../lib/point-scale-upgrade');
const domain = require('../public/js/schedule-domain');
const rules = require('../public/js/score-rules');
const {reconcileCatalog} = require('../lib/video-catalog');

function order(id, type, date, items) {
  return {kind:'structured-v1', schemaVersion:2, orderId:id, taskType:type, startDate:date, endDate:date,
    createdAt:'2026-12-07T06:02:00Z', updatedAt:'2026-12-10T14:57:00Z', projectName:'制作',
    items:items.map((item,index) => ({id:id+'-'+index, productionType:type, ...item}))};
}

function fixture(...entries) {
  const state = {schedules:{}, videoCatalog:{}, internalPeople:[{id:'p',name:'老师'}], _revision:27,
    history:[{before:entries[0]}], compensations:{c:{points:3, reviewedPoints:0}}};
  for (const entry of entries) {
    const groups = state.schedules[domain.weekFor(entry.startDate)] ||= {};
    const cells = groups.team ||= {};
    (cells['p_'+entry.startDate] ||= []).push(entry);
    for (const item of entry.items) {
      if (!item.videoId) continue;
      state.videoCatalog[item.videoId] ||= {id:item.videoId, name:item.videoName,
        projectName:entry.projectName, metadataRevision:2, metadataEdit:{before:{score:3}}};
    }
  }
  state.videoCatalog = reconcileCatalog(state.videoCatalog, state);
  return state;
}

function migrationDb(data, failMarker=false) {
  const calls=[];
  let marker, staged;
  return {calls, connect:async()=>({
    release(){calls.push('release');},
    async query(sql, params){
      calls.push(sql);
      if(sql.startsWith('SELECT revision FROM'))return {rows:[{revision:27}]};
      if(sql.includes('FROM app_point_migrations'))return {rows:marker?[marker]:[]};
      if(sql.startsWith('SELECT data'))return {rows:[{data}]};
      if(sql.startsWith('UPDATE app_state')){
        assert.equal(params[1],27);
        staged=JSON.parse(params[0]);
        return {rows:[{revision:28}]};
      }
      if(sql.startsWith('INSERT INTO app_point_migrations')){
        if(failMarker)throw Error('marker failed');
        marker={revision:params[1],summary:JSON.parse(params[2])};
      }
      if(sql==='COMMIT'&&staged)Object.assign(data,staged);
      if(sql==='ROLLBACK')staged=undefined;
    }
  })};
}

test('database conversion locks latest state, never reimports the preview and skips completed migrations',async()=>{
  const data=fixture(order('live','剪辑','2026-12-14',[{ruleId:'rule-6',grade:'C',score:6}]));
  const db=migrationDb(data);
  const first=await upgradePointScale(db);
  assert.equal(first.revision,28);
  assert.equal(first.summary.edit,1);
  assert.match(db.calls[1],/FOR UPDATE/);
  assert.equal(data.schedules['2026-12-14'].team['p_2026-12-14'][0].items[0].score,10);
  assert.equal(data.history[0].before.items[0].score,6);
  assert.deepEqual(await upgradePointScale(db),first);
  assert.equal(db.calls.filter(q=>q.startsWith('SELECT data')).length,1);
  assert.equal(db.calls.filter(q=>q.startsWith('UPDATE')).length,1);
});

test('unrecognized SKU or missing checkpoint aborts the whole database conversion',async()=>{
  for(const ruleId of ['unknown','rule-6']){
    const data=fixture(order('live','剪辑','2026-12-14',[{ruleId,grade:'C',score:6}]));
    const original=structuredClone(data), db=migrationDb(data,true);
    await assert.rejects(upgradePointScale(db),ruleId==='unknown'?/invalid items/:/marker failed/);
    assert.deepEqual(data,original);
    assert.deepEqual(db.calls.slice(-2),['ROLLBACK','release']);
  }
});

test('rollout cutoff considers schedule start, preserves legacy cells and reprices same-cell orders exactly once',()=>{
  const sku = {ruleId:'rule-6',productType:'剪辑',grade:'C',score:6};
  const earlier = order('old','剪辑','2026-12-13',[{...sku,videoId:'old',videoName:'旧片'}]);
  earlier.endDate = '2026-12-14';
  const first = order('first','剪辑','2026-12-14',[{...sku,videoId:'a',videoName:'开场'}]);
  const second = order('second','剪辑','2026-12-14',[{...sku,videoId:'b',videoName:'结尾'}]);
  second.endDate = '2026-12-16';
  const later = order('later','拍摄','2027-01-04',[{ruleId:'rule-25', grade:'B', score:9, shootingQuantity:7}]);
  const legacy = {...first,orderId:'legacy',schemaVersion:1};
  const original = fixture(earlier, first, second, later, legacy);
  original.schedules['2026-12-14'].team['p_2026-12-14'].push({note:'自由文字'});
  const snapshot = structuredClone(original);
  const {state, changed, summary, issues} = migratePointScale(original);
  assert.deepEqual(original,snapshot);
  assert.equal(changed,true);
  assert.deepEqual(issues,[]);
  assert.equal(summary.changedOrders,3);
  assert.equal(summary.catalog,2);
  const tasks = domain.tasks(state);
  for (const [id,score] of Object.entries({old:6,first:10,second:10,later:15,legacy:6})) {
    assert.equal(tasks.get(id).entry.items[0].score,score);
  }
  assert.equal(state.schedules['2026-12-07'],original.schedules['2026-12-07']);
  assert.equal(state.schedules['2026-12-14'].team['p_2026-12-14'].at(-1).note,'自由文字');
  assert.equal(state._revision,27);
  assert.deepEqual(state.history,snapshot.history);
  assert.deepEqual(state.compensations,snapshot.compensations);
  assert.deepEqual(tasks.get('second').entry,{...second,items:[{...second.items[0],score:10}]});
  const replay = migratePointScale(state);
  assert.equal(replay.changed,false);
  assert.equal(replay.state,state);
  assert.equal(replay.summary.changedOrders,0);
  assert.equal(migratePointScale(original,'2027-01-04').summary.changedOrders,1);
});

test('legacy D and E resolve by SKU, preserving metadata and keeping revision references in sync',()=>{
  const retired = rules.filter(r=>r.retired);
  const items = retired.map(r=>({productType:r.productType,ruleId:r.id,grade:r.grade,score:r.score,
    videoId:'video-'+r.id,videoName:'剪辑'+r.id}));
  const edit = order('e','剪辑','2026-12-14',items);
  const revision = order('r','修改','2026-12-15',[{...items[0],grade:'',expectedHours:2,score:0}]);
  const before = fixture(revision,edit);
  const {state,summary,issues} = migratePointScale(before);
  assert.deepEqual(issues,[]);
  assert.equal(summary.retired,retired.length);
  const tasks = domain.tasks(state);
  for (const [i,item] of tasks.get('e').entry.items.entries()) {
    const current = rules.find(r=>r.id===retired[i].id+'-v2');
    assert.equal(item.ruleId,current.id);
    assert.equal(item.grade,current.grade);
    assert.equal(item.score,retired[i].score===3 ? 5 : 2.5);
    assert.deepEqual(state.videoCatalog[item.videoId],{...before.videoCatalog[item.videoId],
      ruleId:current.id,initialGrade:current.grade,initialPoints:current.score});
  }
  const updated = tasks.get('r').entry.items[0];
  assert.equal(updated.ruleId,items[0].ruleId+'-v2');
  assert.equal(updated.score,4);
  assert.deepEqual(state.videoCatalog,reconcileCatalog(state.videoCatalog,state));
  domain.validateTransition(state,state,{videos:state.videoCatalog,rules});
  assert.equal(migratePointScale(state).changed,false);
});

test('current grade D reprices to 7.5, shooting is per batch, revision is per hour, manual zeros survive',()=>{
  const original = fixture(
    order('d','剪辑','2026-12-28',[
      {ruleId:'rule-28',grade:'D',score:4.5,videoId:'v',videoName:'AI'},
      {ruleId:'rule-5',grade:'D',score:0,manualScore:true,videoId:'m',videoName:'人工'}]),
    order('h','拍摄','2026-12-29',[{ruleId:'rule-24',grade:'C',score:6,shootingQuantity:10}]),
    order('r','修改','2026-12-29',[
      {score:0,expectedHours:.5},{score:0,expectedHours:1.1},{score:0,expectedHours:2,reviewedPoints:0},
      {score:3,manualScore:true,expectedHours:4}]));
  const {state,summary,issues} = migratePointScale(original);
  assert.deepEqual(issues,[]);
  const tasks = domain.tasks(state);
  assert.deepEqual(tasks.get('d').entry.items.map(i=>i.score),[7.5,0]);
  assert.equal(state.videoCatalog.m.initialPoints,0);
  assert.equal(state.videoCatalog.m.ruleId,'rule-5');
  assert.equal(tasks.get('h').entry.items[0].score,10);
  assert.deepEqual(tasks.get('r').entry.items.map(i=>i.score),[1,2.2,0,3]);
  assert.equal(summary.manual,3);
});

test('unknown rules, missing revision hours and conflicting catalog owners are not guessed',()=>{
  const original = fixture(
    order('a','剪辑','2026-12-14',[{ruleId:'rule-x',score:3},{ruleId:'rule-6',score:6,videoId:'v'}]),
    order('b','修改','2026-12-15',[{score:0}]));
  original.videoCatalog.v.initialOrderId='someone-else';
  const result=migratePointScale(original);
  assert.equal(result.issues.length,3);
  assert.equal(result.changed,false);
  assert.equal(result.state,original);
  assert.throws(()=>migratePointScale(original,''),/无效/);
});
