const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),os=require('node:os'),path=require('node:path');
const domain=require('../public/js/schedule-domain'),spans=require('../public/js/schedule-spans');
const {summarizeEfficiency,FeishuEfficiencySync}=require('../lib/feishu-efficiency');
const item={id:'i',videoId:'v',videoName:'同视频',productionType:'剪辑',ruleId:'rule-7',grade:'B',score:9};
const entry=(id,start,end=start,type='剪辑')=>({kind:'structured-v1',schemaVersion:2,taskType:type,orderId:id,createdAt:start+'T01:00:00Z',projectId:'recProject',projectName:'项目',startDate:start,endDate:end,items:[{...item,productionType:type,expectedHours:.5}],contact:{name:'甲'}});
const snapshot=()=>({internalPeople:[{id:'p',name:'老师甲'},{id:'q',name:'老师乙'}],schedules:{'2026-11-30':{g:{'p_2026-11-30':[entry('first','2026-11-30')]}},'2026-12-07':{g:{'p_2026-12-07':[entry('continue','2026-12-07')],'p_2026-12-08':[entry('rev','2026-12-08','2026-12-08','修改')]}}}});
test('teacher-video continuation merges across weeks and months; score once, explicit dates and revisions retained',()=>{
 const state=snapshot(),rows=Object.values(summarizeEfficiency(state));assert.equal(rows.length,2);const row=rows.find(r=>r.type==='剪辑'),revision=rows.find(r=>r.type==='修改');
 assert.equal(row.points,9);assert.equal(row.count,1);assert.equal(row.revisions,0);assert.equal(revision.revisions,1);assert.equal(revision.points,null);assert.equal(revision.estimatedRevisionHours,.5);assert.equal(row.month,'2026-11');assert.equal(revision.month,'2026-12');assert.equal(row.start,'2026-11-30');assert.equal(row.end,'2026-12-07');assert.equal(row.actions.length,2);
 const key=row.key;delete state.schedules['2026-11-30'].g['p_2026-11-30'];assert.equal(Object.values(summarizeEfficiency(state))[0].key,key);
 state.schedules['2026-12-07'].g['q_2026-12-09']=[entry('other','2026-12-09','2026-12-09','修改')];
 const next=Object.values(summarizeEfficiency(state));assert.equal(next.length,3);assert.equal(next.find(r=>r.teacher==='老师乙').points,null);
});
test('legacy repeated editing blocks remain readable; new repeated initial orders are rejected',()=>{
 const state=snapshot();assert.throws(()=>domain.validateTransition({},state),/只能下一次剪辑单/);assert.equal(domain.validateTransition(state,structuredClone(state)),true);
 state.schedules['2026-12-07'].g['p_2026-12-07'][0].items[0].score=18;
 assert.throws(()=>domain.validateTransition(snapshot(),state),/评分须保持一致|锁定/);
});
test('physical day hit-test ignores overlaid span and still targets its already occupied Tuesday',()=>{
 const cells=Array.from({length:7},(_,index)=>({dataset:{date:domain.addDays('2026-11-30',index)},closest:()=>({getBoundingClientRect:()=>({left:index*100,right:(index+1)*100,top:0,bottom:100})})}));
 const table={querySelectorAll:()=>cells};assert.equal(spans.cellAt(table,150,40),cells[1]);assert.equal(spans.columnAt(cells,150),1);assert.equal(spans.cellAt(table,900,40),null);
});
test('resize moves visible block live but commits only on release; Escape cancels without saving',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/schedule-spans'),'utf8');
 assert.match(source,/item\.block\.style\.left=/);assert.match(source,/item\.block\.style\.width=/);assert.match(source,/event\.key==='Escape'/);assert.match(source,/if\(target!==original\)resize/);
 assert.match(source,/fillBands\(layout,count\)/);assert.match(source,/item\.block\.style\.height=\(\(item\.bottomBand-item\.topBand\+1\)\*height-gap\)/);
});
test('export bounds width, locks eight columns and keeps structured readable cards',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/view-export'),'utf8');assert.match(source,/width:1350px/);assert.match(source,/table-layout:fixed/);assert.match(source,/index<8/);assert.match(source,/compactCardHtml\(b.entry\)/);
});
test('name picker discards old manual cache, requires choosing results and default contact applies only to new orders',()=>{
 const identity=fs.readFileSync(require.resolve('../public/js/identity-history'),'utf8'),form=fs.readFileSync(require.resolve('../public/js/structured-schedule'),'utf8');
 assert.match(identity,/schedule_directory_user_v2/);assert.doesNotMatch(identity,/schedule_user_v1/);assert.match(identity,/if \(!chosen/);assert.match(identity,/api\/identity\/search/);assert.match(form,/options.entry\|\|\{[^\n]*contact:options.defaultContact/);
});
test('model migration reuses original remote row instead of deleting manual fields',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-merge-mapping-'));
 const sync=new FeishuEfficiencySync({directory,runner:async()=>{throw Error('network forbidden');}});sync.schedule=()=>{};
 sync.state.mappings['first:i']={record:'existing',uploaded:{}};sync.state.observed['first:i']='old';
 sync.observe(snapshot());const row=Object.values(summarizeEfficiency(snapshot()))[0];assert.equal(sync.state.mappings[row.key].record,'existing');assert.equal(sync.state.jobs['first:i'],undefined);sync.close();
 fs.rmSync(directory,{recursive:true,force:true});
});
test('ledger keeps first order month after deleting earliest block; continuation never resets its month or awards another base score',()=>{
 const state=snapshot(),ledger={v:{initialPersonId:'p',initialPoints:9,performanceOrigins:{p:{createdAt:'2026-11-30T01:00:00Z'}}}};
 delete state.schedules['2026-11-30'].g['p_2026-11-30'];
 const row=Object.values(summarizeEfficiency(state,ledger))[0];assert.equal(row.month,'2026-11');assert.equal(row.points,9);assert.equal(row.count,1);
 state.schedules['2026-12-07'].g['q_2026-12-09']=[entry('second-teacher','2026-12-09')];
 const other=Object.values(summarizeEfficiency(state,ledger)).find(row=>row.teacher==='老师乙');assert.equal(other.points,0);assert.equal(other.month,'2026-12');
});
