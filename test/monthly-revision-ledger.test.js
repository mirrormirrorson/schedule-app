const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {summarizeEfficiency,FeishuEfficiencySync,performanceFields}=require('../lib/feishu-efficiency');
const task=(id,date,type='修改',video='v')=>({kind:'structured-v1',schemaVersion:2,orderId:id,taskType:type,startDate:date,endDate:date,createdAt:'2026-11-29T01:00:00Z',projectId:'recProject',projectName:'项目',contact:{name:'对接人'},items:[{id:'i',productionType:type,videoId:video,videoName:video,ruleId:type==='剪辑'?'rule-7':'',grade:type==='剪辑'?'B':'',score:type==='剪辑'?9:0,expectedHours:.5}]});
const snapshot=()=>({internalPeople:[{id:'a',name:'甲'},{id:'b',name:'乙'}],schedules:{'2026-11-30':{g:{'a_2026-11-30':[task('initial','2026-11-30','剪辑')],'a_2026-12-01':[task('r1','2026-12-01'),task('r2','2026-12-01')],'a_2026-12-02':[task('r3','2026-12-02')],'b_2026-12-02':[task('r4','2026-12-02')]}},'2027-01-04':{g:{'a_2027-01-04':[task('r5','2027-01-04')]}}}});
test('each revision is an independently scored row, distinct across months and performers',()=>{
 const s=snapshot(),rows=Object.values(summarizeEfficiency(s));assert.equal(rows.length,6);
 const revisions=rows.filter(r=>r.type==='修改'&&r.teacher==='甲'&&r.month==='2026-12');assert.equal(revisions.length,3);assert.equal(revisions.reduce((n,r)=>n+r.estimatedRevisionHours,0),1.5);const dec=revisions[0];assert.equal(dec.revisions,1);assert.equal(dec.quantity,1);assert.equal(dec.points,null);assert.equal(dec.accountingDate,'2026-12-01');assert.equal(dec.revisionNumber,1);
 const editing=rows.find(r=>r.type==='剪辑');assert.equal(editing.points,9);assert.equal(editing.month,'2026-11');assert.equal(editing.revisions,0);
 const key=dec.key;delete s.schedules['2026-11-30'].g['a_2026-12-02'];const updated=Object.values(summarizeEfficiency(s)).find(r=>r.key===key);assert.equal(updated.revisions,1);
 s.schedules['2026-11-30'].g['a_2026-12-01'][0].endDate='2027-01-02';assert.equal(Object.values(summarizeEfficiency(s)).find(r=>r.key===key).revisions,1);
 const fields=performanceFields(key,dec,[]);assert.equal(Object.hasOwn(fields,'积分'),false);assert.equal(fields['第几次修改'],1);assert.equal(fields['绩效归属日期'],'2026-12-01 00:00:00');
});
test('resync changes counts without clearing manually reviewed revision points or notes',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'monthly-revisions-'));const sync=new FeishuEfficiencySync({directory,runner:async()=>{throw Error('No external calls');}});sync.schedule=()=>{};
 sync.state.videos.v={id:'v',name:'v',projectId:'recProject',projectName:'项目'};
 const remote={};let n=0;sync.write=async(table,fields,id)=>{id||='record'+(++n);remote[id]={...remote[id],...fields};return id;};
 const s=snapshot(),row=()=>Object.values(summarizeEfficiency(s)).find(r=>r.type==='修改'&&r.month==='2026-12'&&r.teacher==='甲');
 const first=row();await sync.deliver(first.key,{entry:first});const record=sync.state.mappings[first.key].record;assert.equal(remote[record]['积分'],undefined);
 remote[record]['积分']=4.5;remote[record]['备注']='人工确认';delete s.schedules['2026-11-30'].g['a_2026-12-02'];await sync.deliver(first.key,{entry:row()});
 assert.equal(sync.state.mappings[first.key].record,record);assert.equal(remote[record]['积分'],4.5);assert.equal(remote[record]['备注'],'人工确认');assert.equal(remote[record]['修改次数'],1);sync.close();
});
test('durable per-video ordinal survives deletion, moving dates and changing teacher; new revisions never reuse a number',()=>{
 const sync=new FeishuEfficiencySync({directory:fs.mkdtempSync(path.join(os.tmpdir(),'revision-ordinal-')),now:()=>new Date('2026-12-01T00:00:00Z'),runner:async()=>{throw Error('No network');}});sync.schedule=()=>{};sync.state.videos.v={id:'v',name:'v',projectId:'recProject',projectName:'项目'};
 const state=snapshot();sync.observe(state);const numbers={...sync.state.videos.v.revisionNumbers};assert.equal(new Set(Object.values(numbers)).size,5);
 state.schedules['2026-11-30'].g['a_2026-12-01'].shift();const moved=state.schedules['2026-11-30'].g['a_2026-12-01'][0];moved.startDate='2026-12-15';moved.endDate='2026-12-16';state.schedules['2026-11-30'].g['b_2026-12-15']=[moved];delete state.schedules['2026-11-30'].g['a_2026-12-01'];sync.observe(state);assert.deepEqual(sync.state.videos.v.revisionNumbers,numbers);
 state.schedules['2026-11-30'].g['b_2026-12-15'].push(task('r6','2026-12-15'));sync.observe(state);assert.equal(sync.state.videos.v.revisionNumbers['r6:i'],6);sync.close();
});
test('shooting remains one batch row with several names and one score, editing continuation stays separate',()=>{
 const s=snapshot(),shoot=task('shoot','2026-12-02','拍摄');shoot.items=[{id:'batch',productionType:'拍摄',ruleId:'rule-24',grade:'C',score:6,shootingVideos:[{videoId:'v',videoName:'v'},{videoId:'other',videoName:'other'}]}];
 s.schedules['2026-11-30'].g['a_2026-12-02'].push(shoot);
 s.schedules['2026-11-30'].g['a_2026-12-03']=[task('continuation','2026-12-03','剪辑')];
 const rows=Object.values(summarizeEfficiency(s));const batch=rows.find(r=>r.type==='拍摄');assert.equal(batch.points,6);assert.equal(batch.quantity,2);assert.equal(batch.count,1);assert.equal(rows.filter(r=>r.type==='剪辑').length,1);assert.equal(rows.find(r=>r.type==='剪辑').points,9);
});

test('open legacy monthly mappings block unattended splitting; frozen legacy records stay untouched',()=>{
 const sync=new FeishuEfficiencySync({directory:fs.mkdtempSync(path.join(os.tmpdir(),'revision-migration-guard-')),now:()=>new Date('2026-12-01T00:00:00Z'),runner:async()=>{throw Error('No network');}});sync.schedule=()=>{};
 sync.state.mappings['revision:old']={record:'keep',month:'2026-11'};
 assert.throws(()=>sync.observe(snapshot()),/需先审计迁移/);
 sync.state.mappings['revision:old'].month='2026-10';sync.state.ledgerRows['revision:old']={month:'2026-10',sourceIds:[]};sync.state.observed['revision:old']='unchanged';
 sync.observe({internalPeople:[],schedules:{}});assert.equal(sync.state.mappings['revision:old'].record,'keep');assert.equal(sync.state.jobs['revision:old'],undefined);sync.close();
});

test('independent revision scores include manual zero and are never copied into a new revision',async()=>{
 const sync=new FeishuEfficiencySync({directory:fs.mkdtempSync(path.join(os.tmpdir(),'revision-zero-')),runner:async()=>{throw Error('No network');}});sync.schedule=()=>{};sync.state.videos.v={id:'v',name:'v',projectId:'recProject',projectName:'项目'};
 const remote={};let counter=0;sync.write=async(table,fields,id)=>{id||='remote'+(++counter);remote[id]={...remote[id],...fields};return id;};
 const rows=Object.values(summarizeEfficiency(snapshot())).filter(row=>row.type==='修改'&&row.month==='2026-12');
 await sync.deliver(rows[0].key,{entry:rows[0]});const first=sync.state.mappings[rows[0].key].record;remote[first]['积分']=0;
 await sync.deliver(rows[1].key,{entry:rows[1]});const second=sync.state.mappings[rows[1].key].record;assert.notEqual(first,second);assert.equal(remote[second]['积分'],undefined);
 await sync.deliver(rows[0].key,{entry:rows[0]});assert.equal(remote[first]['积分'],0);sync.close();
});
