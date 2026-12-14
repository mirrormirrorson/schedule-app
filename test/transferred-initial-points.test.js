const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {FeishuEfficiencySync,summarizeEfficiency,TABLES}=require('../lib/feishu-efficiency');
const {FeishuApi}=require('../lib/feishu-api');
const created='2026-12-14T03:46:23.091Z';
const entry=()=>({kind:'structured-v1',schemaVersion:2,taskType:'剪辑',orderId:'o',createdAt:created,startDate:'2026-12-17',endDate:'2026-12-18',projectId:'recP',projectName:'项目',items:[{id:'i',videoId:'v',videoName:'视频',productionType:'剪辑',productType:'剪辑',ruleId:'rule-6',grade:'C',score:6}]});
const video=()=>({id:'v',name:'视频',projectId:'recP',projectName:'项目',createdAt:created,initialOrderId:'o',initialPersonId:'a',initialPoints:6,performanceOrigins:{a:{createdAt:created}}});
const snapshot=(person='a')=>({internalPeople:[{id:'a',name:'甲'},{id:'b',name:'乙'},{id:'c',name:'丙'}],videoCatalog:{v:video()},schedules:{'2026-12-14':{g:{[person+'_2026-12-17']:[entry()]}}}});
function engine(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'transfer-points-')),clock={value:'2026-12-14T04:00:00Z'};
 const sync=new FeishuEfficiencySync({directory:dir,now:()=>new Date(clock.value),runner:async()=>{throw Error('Network forbidden');}});sync.schedule=()=>{};
 const remote=new Map(),requests=[];let next=0;
 const api=new FeishuApi({appId:'fixture',appSecret:'fixture'});api.encode=async(table,fields)=>({...fields});
 api.find=async(table,key,value)=>[...remote].find(([id,row])=>row.table===table&&row.fields[key]===value)?.[0];
 api.call=async(table,url,options={})=>{
  requests.push({table,url,method:options.method||'GET',fields:options.body?.fields});
  const id=url.split('/')[1];
  if(url==='records'&&options.method==='POST'){const id='rec'+(++next);remote.set(id,{table,fields:{...options.body.fields}});return {record:{record_id:id}};}
  if(!remote.has(id)){const e=Error('missing');e.code=1254043;throw e;}
  if(options.method==='DELETE'){remote.delete(id);return {};}
  if(options.method==='PUT'){Object.assign(remote.get(id).fields,options.body.fields);return {record:{record_id:id}};}
  return {record:{record_id:id,fields:{...remote.get(id).fields}}};
 };
 sync.write=(table,fields,id,options)=>api.write(table,fields,id,options);sync.remove=(table,id)=>api.remove(table,id);
 const flush=async()=>{for(const job of Object.values(sync.state.jobs))job.due=0;await sync.flush();};
 t.after(()=>{sync.close();fs.rmSync(dir,{recursive:true,force:true});});
 return {sync,clock,remote,requests,flush,rows:()=>[...remote.values()].filter(r=>r.table===TABLES.performance)};
}
test('transfer before first delivery creates one current-teacher row with C6, never an empty initial score',async t=>{
 const e=engine(t);e.sync.observe(snapshot('a'));e.sync.observe(snapshot('b'));await e.flush();
 assert.equal(e.rows().length,1);assert.equal(e.rows()[0].fields['执行人'],'乙');assert.equal(e.rows()[0].fields['积分'],6);
});
test('transfer after delivery removes former teacher row and creates only one C6 award; same-teacher date moves retain it',async t=>{
 const e=engine(t);e.sync.observe(snapshot('a'));await e.flush();assert.equal(e.rows()[0].fields['积分'],6);
 const moved=snapshot('b');e.sync.observe(moved);await e.flush();assert.equal(e.rows().length,1);assert.equal(e.rows()[0].fields['执行人'],'乙');assert.equal(e.rows()[0].fields['积分'],6);
 moved.schedules['2026-12-14'].g['b_2026-12-17'][0].endDate='2026-12-19';e.sync.observe(moved);await e.flush();assert.equal(e.rows().length,1);assert.equal(e.rows()[0].fields['积分'],6);
});
for(const score of [0,4.5,'0'])test('transfer resync preserves a human score '+JSON.stringify(score)+' and remarks',async t=>{
 const e=engine(t),state=snapshot('b');e.sync.observe(state);await e.flush();const row=e.rows()[0];row.fields['积分']=score;row.fields['备注']='人工确认';
 state.schedules['2026-12-14'].g['b_2026-12-17'][0].endDate='2026-12-20';e.sync.observe(state);await e.flush();assert.equal(row.fields['积分'],score);assert.equal(row.fields['备注'],'人工确认');
 assert.equal(Object.hasOwn(e.requests.filter(r=>r.table===TABLES.performance&&r.method==='PUT').at(-1).fields,'积分'),false);
});
test('existing blank transfer row is repaired, and a missing remote record is recreated with C6',async t=>{
 const e=engine(t),state=snapshot('b');e.sync.observe(state);await e.flush();e.rows()[0].fields['积分']=null;
 state.schedules['2026-12-14'].g['b_2026-12-17'][0].endDate='2026-12-19';e.sync.observe(state);await e.flush();assert.equal(e.rows()[0].fields['积分'],6);
 for(const [id,row]of e.remote)if(row.table===TABLES.performance)e.remote.delete(id);
 state.schedules['2026-12-14'].g['b_2026-12-17'][0].endDate='2026-12-20';e.sync.observe(state);await e.flush();assert.equal(e.rows().length,1);assert.equal(e.rows()[0].fields['积分'],6);
});
test('frozen month prevents both original-row deletion and new transfer-row creation',async t=>{
 const e=engine(t);e.sync.observe(snapshot('a'));await e.flush();e.clock.value='2027-01-11T00:00:00Z';const before=e.requests.length;e.sync.observe(snapshot('b'));await e.flush();assert.equal(e.requests.length,before);assert.equal(e.rows()[0].fields['执行人'],'甲');
});
test('historic duplicate initial orders do not multiply a transferred base score',()=>{
 const state=snapshot('b'),other=entry();other.orderId='duplicate';other.items[0].id='duplicate-item';other.createdAt='2026-12-15T00:00:00Z';state.schedules['2026-12-14'].g['c_2026-12-17']=[other];
 const rows=Object.values(summarizeEfficiency(state,state.videoCatalog));assert.equal(rows.reduce((sum,r)=>sum+(r.points||0),0),6);assert.equal(rows.find(r=>r.teacher==='乙').points,6);assert.equal(rows.find(r=>r.teacher==='丙').points,0);
});
test('video metadata edits update base rating but retain already-filled final points and human remarks',async t=>{
 const e=engine(t),state=snapshot('a');e.sync.observe(state);await e.flush();const remote=e.rows()[0];remote.fields['积分']=4.5;remote.fields['备注']='已人工复核';
 const item=state.schedules['2026-12-14'].g['a_2026-12-17'][0].items[0];Object.assign(item,{ruleId:'rule-7',grade:'B',score:9});state.videoCatalog.v.metadataRevision=1;
 e.sync.observe(state);await e.flush();assert.equal(remote.fields['积分'],4.5);assert.equal(remote.fields['备注'],'已人工复核');assert.equal(remote.fields['等级'],'B');
 assert.equal(Object.values(e.sync.state.ledgerRows)[0].points,9);assert.equal(e.rows().length,1);
});
