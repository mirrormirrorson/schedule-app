const test=require('node:test'),assert=require('node:assert/strict');const d=require('../public/js/schedule-domain');
const item={id:'i',productionType:'剪辑',videoName:'视频A',videoId:'v',ruleId:'r',score:15,grade:'B'};
const task=(seed={})=>({kind:'structured-v1',schemaVersion:2,taskType:'剪辑',orderId:'o',projectName:'项目',createdAt:'2026-11-27T01:00:00Z',startDate:'2026-11-30',endDate:'2026-12-01',items:[{...item}],...seed});
const state=entry=>({internalPeople:[{id:'p',name:'涂涂\n（涂玉铉）'}],schedules:{'2026-11-30':{g:{'p_2026-11-30':[entry]}}}});
test('video title identity normalizes book wrappers but never crosses project boundaries',()=>{assert.equal(d.titleKey(' 《Ａ》 '),d.titleKey('a'));assert.notEqual(d.videoKey({projectName:'甲'},item),d.videoKey({projectName:'乙'},item));});
test('cross-month score belongs to immutable Shanghai order month, not schedule end month',()=>{assert.equal(d.monthOfOrder(task()),'2026-11');const rows=d.rowData(state(task()));assert.equal(rows.length,1);assert.equal(rows[0].month,'2026-11');assert.equal(rows[0].teacher,'涂玉铉');});
test('fill first day before second; warning never blocks saving and editing occupancy can be excluded',()=>{const rules=[{id:'r',hours:'10-12小时'}];const a=d.allocation(task(),'2026-11-30',rules);assert.deepEqual(a.days.map(day=>day.draft),[7.5,4.5]);const b=d.allocation(task(),'2026-11-30',rules,{'2026-11-30':3});assert.deepEqual(b.days.map(day=>day.draft),[4.5,7.5]);assert.equal(d.allocation(task({endDate:'2026-11-30'}),'2026-11-30',rules).over,4.5);});
test('move and resize preserve one performance row id and points',()=>{const first=d.rowData(state(task()))[0],moved=d.rowData(state(task({startDate:'2026-12-02',endDate:'2026-12-04'})))[0];assert.equal(first.id,moved.id);assert.equal(first.points,moved.points);assert.equal(moved.month,'2026-11');});
test('same video initial order is unique, grade locked, existing date changes allowed',()=>{const before=state(task()),after=structuredClone(before);after.schedules['2026-11-30'].g['p_2026-11-30'].push(task({orderId:'copy',items:[{...item,id:'new'}]}));assert.throws(()=>d.validateTransition(before,after),/只能下一次剪辑单/);const changed=state(task({items:[{...item,score:30}]}));assert.throws(()=>d.validateTransition(before,changed),/锁定/);assert.equal(d.validateTransition(before,state(task({endDate:'2026-12-03'}))),true);});
test('shooting batch stays one row with five names and one base score; revisions never repeat base',()=>{const shoot=task({taskType:'拍摄',items:[{...item,productionType:'拍摄',shootingVideos:Array.from({length:5},(_,i)=>({videoId:'v'+i,videoName:'视频'+i})),grade:'C',score:10}]});const rows=d.rowData(state(shoot));assert.equal(rows.length,1);assert.equal(rows[0].quantity,5);assert.equal(rows[0].points,10);const revision=task({taskType:'修改',items:[{...item,productionType:'修改',expectedHours:.5}]});assert.equal(d.rowData(state(revision))[0].points,1);});
test('cross-day leave blocks tasks and unknown workload is never assumed to be zero-known',()=>{const next=state(task());next.timeOff={'2026-11-30':{'p_2026-12-01':true}};assert.throws(()=>d.validateTransition({},next),/请假/);assert.equal(d.taskHours(task(),[]).unknown,1);});
test('invalid dates, duplicate detail identities and editing initial identity are rejected',()=>{
 assert.throws(()=>d.date('2026-02-30'),/无效/);
 assert.throws(()=>d.validateTransition({},state(task({items:[item,{...item}]}))),/标识/);
 assert.throws(()=>d.validateTransition(state(task()),state(task({items:[{...item,videoName:'另一个视频'}]}))),/不能替换/);
});
test('asset ledger allows video reuse while preventing score changes',()=>{
 const videos={v:{name:'视频A',projectName:'项目',initialOrderId:'deleted',initialGrade:'B',initialPoints:15,ruleId:'r'}};
 assert.equal(d.validateTransition({},state(task()),{videos}),true);
 assert.equal(d.validateTransition({},state(task({items:[{...item,score:30}]})),{videos}),true);
 assert.throws(()=>d.validateTransition({},state(task({orderId:'deleted',items:[{...item,score:30}]})),{videos}),/评分已锁定/);
 assert.equal(d.validateTransition({},state(task({orderId:'deleted'})),{videos}),true);
});
test('workload excludes editing task and allocates existing cross-day task without multiplying hours',()=>{
 const before=state(task()),rules=[{id:'r',hours:'12小时'}];
 assert.deepEqual(d.workload(before,'p','o',rules).occupied,{});
 assert.deepEqual(d.workload(before,'p',null,rules).occupied,{'2026-11-30':7.5,'2026-12-01':4.5});
});
test('timeline lanes keep overlapping tasks apart and reuse lanes for later work',()=>{
 const {lanes}=require('../public/js/schedule-spans');
 const layout=lanes([{start:0,end:2},{start:1,end:1},{start:3,end:5}]);
 assert.deepEqual(layout.map(item=>item.lane),[0,1,0]);
});

test('point rollout keeps prior-week SKU and revision scores while a new order must use the current scale',t=>{
 const prev=process.env.POINT_SCALE_START;
 t.after(()=>{if(prev===undefined)delete process.env.POINT_SCALE_START;else process.env.POINT_SCALE_START=prev;});
 const rules=require('../public/js/score-rules');
 const at=score=>state(task({items:[{...item,ruleId:'rule-7',score}]}));
 const revision=state(task({taskType:'修改',items:[{...item,productionType:'修改',expectedHours:2,score:0}]}));
 process.env.POINT_SCALE_START='2026-12-07';
 assert.equal(d.validateTransition({},at(9),{rules}),true);
 assert.throws(()=>d.validateTransition({},at(15),{rules}),/评分须按/);
 assert.equal(d.rowData(revision)[0].points,0);
 process.env.POINT_SCALE_START='2026-11-30';
 assert.equal(d.validateTransition({},at(15),{rules}),true);
 assert.throws(()=>d.validateTransition({},at(9),{rules}),/评分须按/);
 assert.equal(d.rowData(revision)[0].points,4);
});
