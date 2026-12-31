'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {FeishuApi,TABLES}=require('../lib/feishu-api');
const {FeishuProductionSync}=require('../lib/feishu-production-sync');
const {performanceFields,summarizeEfficiency}=require('../lib/feishu-efficiency');
const {auditPerformance}=require('../lib/performance-audit');
const {migratePointScale}=require('../lib/point-scale-migration');

const date='2026-12-17', now=new Date('2026-12-25T02:00:00Z');
function policy(t){
  const saved={...process.env};
  for(const name of ['POINT_SCALE_START','POINT_SCALE_BACKFILL']){
    delete process.env[name];
    t.after(()=>{if(saved[name]==null)delete process.env[name];else process.env[name]=saved[name];});
  }
  return ()=>{process.env.POINT_SCALE_START=process.env.POINT_SCALE_BACKFILL='2026-12-14';};
}
function source(){
  const entries=['剪辑','修改','拍摄'].map((type,i)=>({
    kind:'structured-v1',schemaVersion:2,orderId:'order'+i,taskType:type,createdAt:'2026-12-15T02:00:00Z',
    startDate:date,endDate:date,projectId:'recP',projectName:'项目',contact:{name:'甲'},
    items:[{id:'i'+i,productionType:type,...(i===2?
      {ruleId:'rule-25',score:9,shootingQuantity:1,productType:'拍摄',grade:'B'}:
      {videoId:'v',videoName:'片子',productType:'剪辑',ruleId:'rule-5',score:i===0?3:null,
        grade:i===0?'D':'',expectedHours:i===1?2:0})}]
  }));
  return {_revision:4,internalPeople:[{id:'p',name:'小一（甲）'}],
    schedules:{'2026-12-14':{g:{['p_'+date]:entries}}},
    videoCatalog:{v:{id:'v',name:'片子',projectId:'recP',projectName:'项目',initialPoints:3,initialGrade:'D'}}};
}
function fakeService(){
  const api=new FeishuApi({appId:'mock',appSecret:'mock',request:()=>assert.fail('offline only')});
  const records={}, puts=[], batches=[];
  api.batches=batches;
  api.fields=async()=>[{field_name:'需求大类',type:3,property:{options:['剪辑','拍摄','修改'].map(name=>({name}))}}];
  api.encode=async(_,fields)=>({...fields});
  api.call=async(table,path,{method='GET',body}={})=>{
    assert.ok([TABLES.performance,TABLES.videos].includes(table));
    if(path==='records/batch_get'){
      batches.push([table,body.record_ids.length]);
      return {records:body.record_ids.slice().reverse().map(record_id=>({record_id,fields:records[record_id]}))};
    }
    if(path==='records/batch_update'){
      for(const {record_id,fields} of body.records){
        puts.push([record_id,fields]);Object.assign(records[record_id],fields);
      }
      return {records:body.records.slice().reverse()};
    }
    const id=decodeURIComponent(path.split('/')[1]||'new');
    if(method==='GET')return {record:{record_id:id,fields:records[id]}};
    assert.ok(['POST','PUT'].includes(method));
    puts.push([id,body.fields]);
    records[id]={...records[id],...body.fields};
    return {record:{record_id:id,fields:records[id]}};
  };
  api.find=async()=>null;
  return {api,records,puts};
}
function engine(api,state={observed:{},mappings:{},jobs:{},projects:[]}){
  const sync=new FeishuProductionSync({api,now:()=>now,repository:{async drain(){}},
    persistence:{initialState:state,save(){}},debounceMs:0});
  sync.schedule=()=>{};
  return sync;
}
function fixture(t){
  const enable=policy(t);
  const snapshot=source(), {api,records,puts}=fakeService();
  const sync=engine(api);
  sync.observe(snapshot);
  const state=sync.state;
  for(const [id,row] of Object.entries(state.ledgerRows)){
    state.mappings[id]={record:row.type,month:row.month,personId:row.personId};
    records[row.type]={...performanceFields(id,row,[]),'执行人':[row.teacher],'备注':'保留'};
  }
  state.videoMappings.v='catalog';
  records.catalog={'视频ID':'v','初稿基础分':3,'初稿等级':'D'};
  state.jobs={};
  sync.close();
  enable();
  return {api,records,puts,state,next:migratePointScale(snapshot).state};
}

test('原单、修改、拍摄与目录只更新核实过的分数和对应等级，重启不重复投递',async t=>{
  const {api,records,puts,state,next}=fixture(t);
  const initial=engine(api,state);initial.observe(next);
  assert.equal(initial.status().pointBackfill.pending,3);
  assert.equal(initial.status().pointBackfill.videos.pending,1);
  initial.close();
  const sync=engine(api,JSON.parse(JSON.stringify(initial.state)));sync.observe(next);
  await sync.flush();
  assert.equal(sync.status().pending,0);
  assert.equal(sync.status().pointBackfill.updated,3);
  assert.equal(sync.status().pointBackfill.videos.updated,1);
  assert.deepEqual(api.batches,[[TABLES.performance,3]]);
  assert.deepEqual(Object.fromEntries(puts),{剪辑:{积分:5,等级:'E'},修改:{积分:4},
    拍摄:{积分:15},catalog:{初稿基础分:5,初稿等级:'E'}});
  assert.equal(records.剪辑.备注,'保留');
  assert.deepEqual(sync.state.mappings[records.修改.汇总ID].autoRevision,{record:'修改',points:4});
  const again=engine(api,JSON.parse(JSON.stringify(sync.state)));
  sync.close();again.observe(next);await again.flush();again.close();
  assert.equal(puts.length,4);
  assert.equal(again.status().pointBackfill.pending,0);
});

test('批量写回后回执中断，逐条重新核实，不重复改分',async t=>{
  const {api,records,puts,state,next}=fixture(t);
  const call=api.call;
  api.call=async(...args)=>{
    const result=await call(...args);
    return args[1]==='records/batch_update'?{records:[]}:result;
  };
  records.修改.积分=0;
  const sync=engine(api,state);sync.observe(next);await sync.flush();sync.close();
  assert.equal(sync.status().pending,0);
  assert.equal(sync.status().pointBackfill.mode,'single');
  assert.equal(sync.status().pointBackfill.unchanged,2);
  assert.equal(sync.status().pointBackfill.protected,1);
  assert.equal(puts.length,3);
  assert.equal(records.修改.积分,0);
});

test('保留人工 0 分、其他人工分、被清空的基础分；目录独立检查',async t=>{
  const {api,records,puts,state,next}=fixture(t);
  records.修改.积分=0;records.剪辑.积分=3.5;records.拍摄.积分=null;records.catalog.初稿基础分='0';
  const sync=engine(api,state);sync.observe(next);await sync.flush();sync.close();
  assert.equal(sync.status().pointBackfill.protected,3);
  assert.equal(sync.status().pointBackfill.videos.protected,1);
  assert.deepEqual(puts,[]);
  assert.equal(sync.state.mappings[records.修改.汇总ID].autoRevision,undefined);
});

test('无旧票据、错人、原行丢失不补写，不创建替代行',async t=>{
  const {api,records,puts,state,next}=fixture(t);
  delete state.ledgerRows[records.拍摄.汇总ID];records.修改.执行人=['乙'];
  records.剪辑.汇总ID='wrong';delete records.catalog;
  const sync=engine(api,state);sync.observe(next);await sync.flush();sync.close();
  assert.equal(sync.status().pointBackfill.unverified,3);
  assert.equal(sync.status().pointBackfill.videos.unverified,1);
  assert.deepEqual(puts,[]);
});

test('中断后重放：已成功写入的行不重复 PUT，不把已有修改分认作自动分',async t=>{
  const {api,records,puts,state,next}=fixture(t);
  const first=engine(api,state);first.observe(next);
  const checkpoint=JSON.parse(JSON.stringify(first.state));
  await first.flush();first.close();
  const retry=engine(api,checkpoint);retry.observe(next);await retry.flush();retry.close();
  assert.equal(puts.length,4);
  assert.equal(retry.status().pointBackfill.unchanged,3);
  assert.equal(retry.state.mappings[records.修改.汇总ID].autoRevision,undefined);
});

test('补偿按原日期关联项目，无补偿选项时用文本标记；调整跟随原自动分，人工 0 不覆盖',async t=>{
  policy(t)();
  const {api,records,puts}=fakeService();
  const sync=engine(api),snapshot=source();snapshot.schedules={};
  snapshot.compensations={a:{id:'a',orderId:'order',personId:'p',personName:'小一（甲）',
    taskType:'剪辑',date,dates:[date],createdAt:now.toISOString(),videoNames:['片子'],projectId:'recP',
    projectName:'项目',action:'move',originalPoints:10,eligiblePoints:10,points:7}};
  sync.observe(snapshot);await sync.flush();
  const first=puts[0][1];
  assert.equal(first.积分,7);assert.equal(first.需求大类,undefined);
  assert.equal(first.视频名称,'【档期补偿】《片子》');
  assert.equal(first.视频条数,0);assert.deepEqual(first.所属项目,[{id:'recP'}]);
  assert.equal(first.绩效归属日期,date+' 00:00:00');
  const audit=await auditPerformance({snapshot,sync:{state:sync.state,api:{call:async()=>({
    items:[{record_id:'new',fields:first}],has_more:false,total:1})}},month:'2026-12',now});
  assert.deepEqual(audit.issues,[]);
  snapshot.compensations.a.points=5;sync.observe(snapshot);await sync.flush();
  assert.equal(records.new.积分,5);
  records.new.积分=0;
  snapshot.compensations.a.points=3;sync.observe(snapshot);await sync.flush();
  assert.equal(records.new.积分,0);
  assert.equal(Object.hasOwn(puts.at(-1)[1],'积分'),false);sync.close();
  snapshot.internalPeople=[];
  assert.deepEqual(summarizeEfficiency(snapshot),{});
});
