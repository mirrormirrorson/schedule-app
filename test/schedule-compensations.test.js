'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Domain = require('../public/js/schedule-domain');
const Score = require('../public/js/schedule-points');
const Compensation = require('../lib/schedule-compensations');

// No live store, login or directory warm-up, even on a configured developer machine.
Object.assign(process.env, {
  DATABASE_URL:'', DB_PATH:path.join(__dirname, 'not-a-live-store', 'db.json'),
  DINGTALK_CLIENT_ID:'', DINGTALK_CLIENT_SECRET:'', DINGTALK_LOGIN_REQUIRED:'false',
  DINGTALK_NOTIFY_ENABLED:'false', DINGTALK_GROUP_NOTIFY_ENABLED:'false',
  SCHEDULE_V2_START_DATE:'', POINT_SCALE_START:'', LOCAL_LAUNCH_PREVIEW:'false',
});
const mon = '2026-12-28', tue = '2026-12-29', wed = '2026-12-30', thu = '2026-12-31';
const when = new Date(mon + 'T09:00:00+08:00');
const minute = 60000;
const actor = {id:'user', name:'操作人'};

function fixture({person = 'a', start = mon, end = start, ...extra} = {}) {
  const row = {
    kind:'structured-v1', schemaVersion:2, orderId:'order', createdAt:'2026-12-25T00:00:00Z',
    projectId:'project', projectName:'测试', taskType:'修改', startDate:start, endDate:end,
    items:[{id:'item', videoName:'日报', productionType:'修改', expectedHours:5}], ...extra,
  };
  return {
    internalPeople:[{id:'a',name:'甲'},{id:'b',name:'乙'}],
    schedules:{[Domain.weekFor(start)]:{g:{[person + '_' + start]:[row]}}},
  };
}

function changes(from, to) {
  return [{path:['schedules'],before:{exists:true,value:from.schedules},after:{exists:true,value:to.schedules}}];
}

function history(opId, via = '拖动', originalOpId) {
  return [{id:opId, user:actor.name,actorId:actor.id,ts:new Date().toISOString(),opId,
    orderIds:['order'],detail:{via,originalOpId}}];
}

// Retain every server-owned field between saves, just as a newly loaded client
// only changes the schedules root. Advance a simulated clock, not timers.
function sequence(initial = fixture()) {
  let state = initial;
  const journal = [];
  return {
    get current() { return state; },
    journal,
    active() { return Object.values(state.compensations || {}); },
    save(minutes, target, via = '拖动', originalOpId) {
      const now = new Date(when.getTime() + minutes * minute);
      const after = structuredClone(state);
      after.schedules = target ? fixture(target).schedules : {};
      const mutationId = 'op-' + (journal.length + 1);
      const historyEntries = history(mutationId, via, originalOpId);
      historyEntries[0].ts = now.toISOString();
      Compensation.reconcile(state, after, {
        applied:[{path:['schedules']}], historyEntries, history:journal, now, actor, mutationId,
      });
      journal.push(...historyEntries);
      state = after;
      return mutationId;
    },
  };
}

test('分数：修改按小时、不按旧分，拍摄不乘条数，日分之和精确等于总分', () => {
  assert.equal(Score.itemPoints({productionType:'修改',score:30,expectedHours:2}), 4);
  assert.equal(Score.itemPoints({productionType:'修改',expectedHours:0.5}), 1);
  assert.equal(Score.itemPoints({productionType:'拍摄',score:15,shootingQuantity:12}), 15);
  const entry = Domain.tasks(fixture({end:wed})).get('order').entry;
  assert.deepEqual([mon,tue,wed].map(day => Score.dailyPoints(entry,day)), [3.33,3.34,3.33]);
  assert.equal(Score.dailyPoints(entry,'2026-12-31'), 0);
});

test('北京时间：未到周免补，提前下的单在周一零点就开始补；59、60、61 分钟边界', () => {
  const previousSunday = new Date('2026-12-27T23:50:00+08:00');
  const prior = fixture({createdAt:previousSunday.toISOString()});
  assert.equal(Score.preview(prior,{},previousSunday)[0].eligible, false);
  assert.equal(Score.preview(prior,{},new Date('2026-12-28T00:00:00+08:00'))[0].points, 7);
  const added = fixture({createdAt:when.toISOString()});
  assert.deepEqual([59,60,61].map(n => Score.preview(added,{},when.getTime()+n*minute)[0].points), [0,0,7]);
  assert.deepEqual(Score.preview({},added,when), []);
  assert.deepEqual(Score.preview(fixture({schemaVersion:1}),{},when), []);
  assert.deepEqual(Score.preview(fixture({external:true}),{},when), []);
});

test('跨天只释放差集，跨人按整单补；新增天数、原位文字更正不补，跨周仅算已进入的周', () => {
  const old = fixture({end:tue});
  const [shift] = Score.preview(old,fixture({start:tue,end:wed}),when);
  assert.deepEqual(shift.dates, [mon]);
  assert.equal(shift.releasePoints, 5);
  assert.equal(shift.points, 3);
  const [transfer] = Score.preview(old,fixture({person:'b',end:tue}),when);
  assert.equal(transfer.personId,'a');
  assert.equal(transfer.points, 7);
  assert.equal(Score.preview(old,fixture({end:wed}),when).length, 0);
  assert.equal(Score.preview(old,fixture({end:tue,projectName:'更正'}),when).length, 0);
  const [spanning] = Score.preview(fixture({start:'2027-01-03',end:'2027-01-04'}),{},when);
  assert.equal(spanning.points, 3);
  assert.equal(spanning.releasePoints,10);
  assert.equal(spanning.eligiblePoints,5);
});

test('多明细一次取整，取消部分明细只赔释放的份额，不封顶', () => {
  const items = ['A','B'].map(id => ({id,videoName:id,productionType:'剪辑',score:5}));
  const both = fixture({taskType:'剪辑',items});
  assert.equal(Score.preview(both,{},when)[0].points,7);
  const [one] = Score.preview(both,fixture({taskType:'剪辑',items:[items[0]]}),when);
  assert.equal(one.points,3);
  assert.deepEqual(one.removedItemIds,['B']);
  assert.deepEqual(one.videoNames,['B']);
  assert.equal(Score.preview(fixture({items:[{id:'a',score:30}]}),{},when)[0].points,20);
});

test('启用周之前沿用旧规则；跨界按实际释放的新版天数计算', () => {
  process.env.POINT_SCALE_START = mon;
  try {
    assert.equal(Score.applies('2026-12-27'),false);
    assert.equal(Score.applies(mon),true);
    assert.deepEqual(Score.preview(fixture({start:'2026-12-27'}),{},when),[]);
    const [one] = Score.preview(fixture({start:'2026-12-27',end:mon}),{},when);
    assert.deepEqual(one.dates,[mon]);
    assert.equal(one.points,3);
  } finally { process.env.POINT_SCALE_START = ''; }
});

test('首次保存时间使用服务端时钟，移动和改名不重置；迅速移回不留补偿', () => {
  const applied = [{path:['schedules']}];
  const order = fixture();
  Compensation.reconcile({},order,{applied,now:when});
  assert.equal(order.orderFirstSavedAt.order, when.toISOString());
  assert.ok(applied.some(p => p.path.join('.') === 'orderFirstSavedAt.order'));
  const edit = {...order,...fixture({projectName:'改名'})};
  Compensation.reconcile(order,edit,{applied,now:new Date(when.getTime()+55*minute)});
  assert.equal(edit.orderFirstSavedAt.order,when.toISOString());
  const move = {...edit,...fixture({start:tue})};
  const clock = new Date(when.getTime()+61*minute);
  Compensation.reconcile(edit,move,{applied,now:clock,historyEntries:history('move')});
  assert.equal(move.orderFirstSavedAt.order,when.toISOString());
  assert.equal(Object.values(move.compensations)[0].points,7);
  const back = structuredClone({...move,...fixture()});
  Compensation.reconcile(move,back,{applied,now:clock,historyEntries:history('back')});
  assert.deepEqual(Object.values(back.compensations || {}),[]);
});

test('10 分单快速连续拖动：只补原位，返回归零，再次释放同一位置不累计', () => {
  const run = sequence();
  run.save(0,{start:tue});
  const first = run.active()[0];
  assert.equal(first.points,7);
  run.save(5,{start:wed});
  run.save(10,{start:thu});
  assert.deepEqual(run.active().map(r=>[r.personId,r.date,r.points]),[['a',mon,7]]);
  run.save(15,{start:mon});
  assert.deepEqual(run.active(),[]);
  run.save(16,{start:tue});
  assert.deepEqual(run.active().map(r=>[r.personId,r.date,r.points]),[['a',mon,7]]);
  run.save(17,{start:mon});
  assert.deepEqual(run.active(),[]);
  assert.deepEqual(run.journal.map(row=>row.opId),['op-1','op-2','op-3','op-4','op-5','op-6']);
  assert.equal(run.journal[0].releases[0].points,7);
});

test('新位置独立计时：60 分钟整免补，61 分钟产生新的有效单，改名不延长窗口', () => {
  for (const n of [59,60,61]) {
    const run = sequence();
    run.save(0,{start:tue});
    run.save(55,{start:tue,projectName:'更正'},'修改');
    run.save(n,{start:wed,projectName:'更正'});
    assert.deepEqual(run.active().map(r=>[r.date,r.points]).sort(),n<=60?[[mon,7]]:[[mon,7],[tue,7]]);
    assert.ok(run.active().every(r=>!r.reviewRequired));
  }
});

test('每次新落点重新计时，快速撤单也不补刚移入的位置', () => {
  const run = sequence();
  run.save(0,{start:tue});
  run.save(50,{start:wed});
  run.save(100,null,'删除');
  assert.deepEqual(run.active().map(r=>[r.date,r.points]),[[mon,7]]);
  assert.equal(Domain.tasks(run.current).size,0);
});

test('移回原位时撤回原位补偿，但确实占用超过一小时的新位置仍应补偿', () => {
  const run = sequence();
  run.save(0,{start:tue});
  run.save(61,{start:mon});
  assert.deepEqual(run.active().map(r=>[r.personId,r.date,r.points]),[['a',tue,7]]);
});

test('同一天跨老师转交：按老师区分，移回只撤该老师原位置的补偿', () => {
  const run = sequence();
  run.save(0,{person:'b'});
  run.save(61,{person:'b',start:tue});
  assert.deepEqual(run.active().map(r=>[r.personId,r.date,r.points]).sort(),[['a',mon,7],['b',mon,7]]);
  run.save(62,{person:'a'});
  assert.deepEqual(run.active().map(r=>[r.personId,r.date,r.points]),[['b',mon,7]]);
});

test('同一批次、同人同日两张独立单分别补偿，移回其中一张只撤自己的补偿', () => {
  function pair(firstDate, secondDate) {
    const state = fixture({start:firstDate});
    const group = state.schedules[Domain.weekFor(mon)].g;
    const second = fixture({orderId:'order-2', start:secondDate,
      items:[{id:'item-2', videoName:'周报', productionType:'修改', expectedHours:5}]});
    (group['a_' + secondDate] ||= []).push(Domain.tasks(second).get('order-2').entry);
    return state;
  }
  const before = pair(mon,mon), after = pair(tue,tue);
  const rows = history('batch');
  rows[0].orderIds.push('order-2');
  Compensation.reconcile(before,after,{applied:changes(before,after), historyEntries:rows, now:when, actor});
  assert.deepEqual(Object.values(after.compensations).map(r=>[r.orderId,r.date,r.points]).sort(),
    [['order',mon,7],['order-2',mon,7]]);
  const back = {...structuredClone(after),...pair(mon,tue)};
  Compensation.reconcile(after,back,{applied:changes(after,back),historyEntries:history('return'),history:rows,
    now:new Date(when.getTime()+minute),actor});
  assert.deepEqual(Object.values(back.compensations).map(r=>[r.orderId,r.date,r.points]),[['order-2',mon,7]]);
});

test('快速平移跨天单按原占用合并取整，日期重叠和回补时按实际释放量重算', () => {
  const run = sequence(fixture({end:tue}));
  run.save(0,{start:tue,end:wed});
  assert.deepEqual(run.active().map(r=>[r.dates,r.points]),[[[mon],3]]);
  run.save(15,{start:wed,end:thu});
  assert.deepEqual(run.active().map(r=>[r.dates,r.points]),[[[mon,tue],7]]);
  run.save(16,{start:tue,end:wed});
  assert.deepEqual(run.active().map(r=>[r.dates,r.points]),[[[mon],3]]);
  run.save(17,{end:tue});
  assert.deepEqual(run.active(),[]);
});

test('撤销移回、重做移回：恢复和再次撤回原补偿，不能多记新位置', () => {
  const run = sequence();
  run.save(0,{start:tue});
  const home = run.save(10,{start:mon});
  assert.deepEqual(run.active(),[]);
  run.save(12,{start:tue},'撤销',home);
  assert.deepEqual(run.active().map(r=>[r.date,r.points]),[[mon,7]]);
  run.save(13,{start:mon},'重做',home);
  assert.deepEqual(run.active(),[]);
});

test('原位已补，第二个位置也补：回到首次位置只撤第一张，再撤销恢复两地', () => {
  const run = sequence();
  run.save(0,{start:tue});
  run.save(61,{start:wed});
  const home = run.save(62,{start:mon});
  assert.deepEqual(run.active().map(r=>[r.date,r.points]),[[tue,7]]);
  assert.equal(run.journal.at(-1).releases[0].withdrawals[0].points,7);
  run.save(63,{start:wed},'撤销',home);
  assert.deepEqual(run.active().map(r=>[r.date,r.points]).sort(),[[mon,7],[tue,7]]);
  run.save(64,{start:mon},'重做',home);
  assert.deepEqual(run.active().map(r=>[r.date,r.points]),[[tue,7]]);
});

test('来回移动 100 次：每次落位后同一老师同一天只保留一份补偿，当前位置不留补偿', () => {
  const run = sequence();
  for (let i=0; i<100; i++) {
    const start = [tue,wed,mon][i%3];
    run.save(i/4,{start});
    assert.deepEqual(run.active().map(r=>[r.date,r.points]),start===mon?[]:[[mon,7]]);
    assert.ok(!run.active().some(r=>r.dates.includes(start)));
  }
  assert.equal(run.journal.length,100);
});

test('本地保存、重试、增量、记录保护、撤销及重做：原单和补偿一起变更', async () => {
  const {FileStore} = require('../server');
  const start = Domain.weekFor(Domain.shanghaiToday());
  const old = fixture({start,createdAt:'2025-01-01T00:00:00Z'});
  const next = fixture({start,person:'b',createdAt:'2025-01-01T00:00:00Z'});
  const store = new FileStore(old);
  store.persist = async () => {};
  const patch = {mutationId:'move', historyEntries:history('move'), changes:changes(old,next), actor};
  const result = await store.applyPatch(patch);
  assert.equal(result.conflicts.length,0);
  assert.equal((await store.applyPatch(patch)).duplicate,true);
  const receipt = Object.values(result.state.compensations)[0];
  assert.equal(receipt.points,7);
  assert.equal(receipt.personId,'a');
  assert.equal(receipt.actor,'操作人');
  assert.equal(store.history[0].releases[0].items[0].score,10);
  assert.equal(store.history[0].releases[0].videoNames[0],'日报');
  const delta = store.deltas.since(1,await store.getMeta()).delta;
  assert.ok(delta.some(p=>p.path[0]==='compensations' && p.path[1]===receipt.id && p.after.exists));
  assert.equal((await store.removeHistory(['move'],actor)).length,0);
  const undo = await store.applyPatch({mutationId:'undo',historyEntries:history('undo','撤销','move'),changes:changes(next,old),actor});
  assert.deepEqual(undo.state.compensations,{});
  assert.equal(store.history.at(-1).releases[0].reversed,true);
  const removed = store.deltas.since(2,await store.getMeta()).delta
    .find(p=>p.path[0]==='compensations' && p.path[1]===receipt.id);
  assert.deepEqual(removed.after,{exists:false});
  const redo = await store.applyPatch({mutationId:'redo',historyEntries:history('redo','重做','move'),changes:changes(old,next),actor});
  assert.equal(Object.keys(redo.state.compensations).length,1);
  const undoAgain = await store.applyPatch({mutationId:'again',historyEntries:history('again','撤销','move'),changes:changes(next,old),actor});
  assert.deepEqual(undoAgain.state.compensations,{});
});

test('冲突不落补偿，禁止客户端修改只读根；旧式整表保存不能越过审核', async () => {
  const {FileStore, normalizeChanges} = require('../server');
  const start = Domain.weekFor(Domain.shanghaiToday());
  const old = fixture({start});
  const store = new FileStore(old);
  store.persist = async () => {};
  const conflict = await store.applyPatch({mutationId:'conflict',changes:changes(fixture({person:'b',start}),{schedules:{}})});
  assert.equal(conflict.conflicts.length,1);
  assert.equal(conflict.state.compensations,undefined);
  for (const key of Compensation.protectedRoots) {
    assert.throws(() => normalizeChanges([{path:[key],before:{exists:false},after:{exists:true,value:{}}}]), /not editable/);
  }
  assert.ok(Compensation.protectedRoots.has('orderPlacement'));
  const result = await store.replaceState({...old,compensations:{spoof:{}},orderFirstSavedAt:{order:when.toISOString()},orderPlacement:{spoof:{}}},1);
  assert.equal(result.state.compensations,undefined);
  assert.equal(result.state.orderFirstSavedAt,undefined);
  assert.equal(result.state.orderPlacement,undefined);
  await assert.rejects(store.replaceState({schedules:{}},2), /补偿/);
});

test('人工已审核的 0 分不能被撤销、普通移回或其他账号伪造撤销覆盖', () => {
  const move = fixture({person:'b'});
  const applied = [{path:['schedules']}], logs = history('transfer');
  Compensation.reconcile(fixture(),move,{applied,historyEntries:logs,now:when});
  const [receipt] = Object.values(move.compensations);
  receipt.reviewedPoints = 0;
  const undo = history('undo','撤销','transfer');
  const restored = {...structuredClone(move),...fixture()};
  assert.throws(()=>Compensation.reconcile(move,restored,{applied,history:logs,historyEntries:undo,now:when}),/已核分/);
  undo[0].user = '另一个账号';
  undo[0].actorId = 'user-b';
  for (const attempt of [undo,history('return')]) {
    const after = {...structuredClone(move),...fixture()};
    assert.throws(()=>Compensation.reconcile(move,after,{applied,history:logs,historyEntries:attempt,now:when}),/已核分/);
    assert.equal(move.compensations[receipt.id].reviewedPoints,0);
  }
});

test('拉长排期 / 从外协转入后撤销，不能把回退当成新的收费释放', () => {
  for (const [before,after] of [
    [fixture(),fixture({end:tue})],
    [fixture({external:true}),fixture({person:'b'})],
  ]) {
    const applied = [{path:['schedules']}], logs = history('extend');
    Compensation.reconcile(before,after,{applied,historyEntries:logs,now:when});
    assert.equal(after.compensations,undefined);
    Compensation.reconcile(after,before,{
      applied,history:logs,historyEntries:history('undo','撤销','extend'),now:when,
    });
    assert.equal(before.compensations,undefined);
  }
});

test('离线管理员作废初稿与正常取消使用同一补偿事务，原单保存在历史', async t => {
  const {app,store} = require('../server');
  const start = Domain.weekFor(Domain.shanghaiToday());
  const order = fixture({start,createdAt:'2025-01-01T00:00:00Z',taskType:'剪辑',
    items:[{id:'item',videoName:'开箱',productionType:'剪辑',grade:'C',score:10}]});
  store.document=order;
  t.mock.method(store,'persist',async()=>{});
  t.mock.method(store,'getUserById',async()=>({...actor,isPermissionAdmin:true}));
  const handler = app._router.stack.find(layer=>layer.route?.path==='/api/structured-orders/:id/void-initial').route.stack[0].handle;
  const result = await handler({body:{actor},params:{id:'order'}},{json:value=>value},err=>{throw err;});
  assert.equal(result.ok,true);
  assert.equal(Domain.tasks(result.state).size,0);
  const [receipt] = Object.values(result.state.compensations);
  assert.equal(receipt.points,7);
  const last = store.history.at(-1);
  assert.equal(last.voidedInitial.orderId,'order');
  assert.equal(last.releases[0].id,receipt.id);
  assert.equal(last.releases[0].items[0].videoName,'开箱');
});

test('模拟 PostgreSQL：取消和原单快照只使用原有事务，无额外查询', async () => {
  const {PostgresStore} = require('../server');
  let state, rows, committed = false;
  const client = {release(){},async query(sql,params){
    if (/SELECT revision, updated_at FROM app_state/.test(sql)) return {rows:[{revision:7,updated_at:new Date()}],rowCount:1};
    if (/SELECT revision FROM mutations/.test(sql)) return {rows:[],rowCount:0};
    if (/UPDATE app_state/.test(sql)) {
      state = JSON.parse(params[0]);
      return {rows:[{revision:8,updated_at:new Date()}],rowCount:1};
    }
    if (/INSERT INTO history_entries/.test(sql)) rows = JSON.parse(params[0]);
    if (/COMMIT/.test(sql)) committed = Boolean(state && rows);
    assert.doesNotMatch(sql,/^\s*SELECT .* FROM history_entries/i);
    return {rows:[],rowCount:1};
  }};
  const store = new PostgresStore('',{}, {pool:{connect:async()=>client,query:client.query}});
  const old = fixture({start:Domain.weekFor(Domain.shanghaiToday()),createdAt:'2025-01-01T00:00:00Z'});
  store.setStateCache({...old,_revision:7,_updated:Date.now()});
  store.lastMutationCleanupAt=Date.now();
  await store.applyPatch({mutationId:'cancel',changes:changes(old,{schedules:{}}),historyEntries:history('cancel','删除'),actor});
  assert.equal(committed,true);
  const [receipt] = Object.values(state.compensations);
  assert.equal(receipt.id,rows[0].data.releases[0].id);
  assert.equal(receipt.points,7);
  assert.equal(receipt.action,'delete');
  assert.equal(state.orderFirstSavedAt.order, '2025-01-01T00:00:00.000Z');
});
