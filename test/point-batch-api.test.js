'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {FeishuApi,TABLES}=require('../lib/feishu-api');

function fixture(video=false){
  const api=new FeishuApi({appId:'mock',appSecret:'mock',request:()=>assert.fail('offline')});
  const source=new Map(),calls=[];
  const add=(id,value,type='剪辑')=>{
    const key='key'+id;
    const fields=video?{'视频ID':key,'初稿基础分':value,'初稿等级':'D'}:
      {'汇总ID':key,'执行人':['甲'],'需求大类':type,'积分':value,'等级':'D','备注':'不改'};
    source.set(id,{record_id:id,fields});
    const proof={record:id,type,teacher:'甲',points:5,previous:type==='修改'?null:3};
    if(type==='剪辑')Object.assign(proof,{grade:'E',previousGrade:'D'});
    return {key,proof,isCurrent:()=>true};
  };
  api.fields=async()=>['积分','等级','初稿基础分','初稿等级'].map(field_name=>({field_name,type:2}));
  api.call=async(table,path,{method,body})=>{
    assert.equal(method,'POST');assert.equal(table,video?TABLES.videos:TABLES.performance);
    calls.push({path,body});
    if(path==='records/batch_get')return {records:body.record_ids.map(id=>source.get(id)).reverse()};
    assert.equal(path,'records/batch_update');
    return {records:body.records.map(({record_id})=>({record_id})).reverse()};
  };
  return {api,add,source,calls};
}
test('批量：乱序回包，逐条核对业务 ID、老师、旧分，修改仅补空白',async()=>{
  const {api,add,source,calls}=fixture();
  const requests=[add('a',3),add('b',0),add('c',6),add('d',5),add('e',null,'修改'),
    add('f',0,'修改'),add('g',3),add('h',3),add('i',null)];
  source.get('g').fields.执行人=['乙'];source.get('h').fields.汇总ID='wrong';
  assert.deepEqual(await api.backfillBatch(requests,false),['updated','protected','protected',
    'unchanged','updated','protected','unverified','unverified','protected']);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].body,{records:[{record_id:'a',fields:{积分:5,等级:'E'}},
    {record_id:'e',fields:{积分:5}}]});
});
test('批量：目录和绩效隔离，写前再次排除过期任务',async()=>{
  const {api,add,calls}=fixture(true);
  let count=0;
  const requests=[add('a',3),add('b',0),{...add('c',3),isCurrent:()=>++count<3}];
  assert.deepEqual(await api.backfillBatch(requests,true),['updated','protected','unverified']);
  assert.deepEqual(calls[1].body,{records:[{record_id:'a',fields:{初稿基础分:5,初稿等级:'E'}}]});
});
test('批量：提前拒绝重复 ID、超限，全部受保护时不写',async()=>{
  const {api,add,calls}=fixture();
  await assert.rejects(api.backfillBatch([add('a',3),add('a',3)],false),/record IDs/);
  await assert.rejects(api.backfillBatch(Array.from({length:26},(_,i)=>add(String(i),3)),false),/batch/);
  assert.deepEqual(await api.backfillBatch([],false),[]);
  assert.equal(calls.length,0);
  assert.deepEqual(await api.backfillBatch([add('a',0)],false),['protected']);
  assert.equal(calls.length,1);
});
test('批量：读写缺行、重复行、禁读或缺失列表均回退逐条重查',async()=>{
  for(const step of ['records/batch_get','records/batch_update']){
    for(const alter of [r=>r.records.pop(),r=>r.records[1]=r.records[0],
      r=>r.absent_record_ids=['a'],r=>r.forbidden_record_ids=['a']]){
      const {api,add,calls}=fixture(),call=api.call;
      api.call=async(...args)=>{const r=await call(...args);if(args[1]===step)alter(r);return r;};
      await assert.rejects(api.backfillBatch([add('a',3),add('b',3)],false),/Feishu/);
      assert.equal(calls.at(-1).path,step);
    }
  }
});
