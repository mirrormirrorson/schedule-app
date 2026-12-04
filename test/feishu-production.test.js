const test=require('node:test'),assert=require('node:assert/strict');
const {FeishuApi,TABLES}=require('../lib/feishu-api');
const {FeishuRepository,FeishuProductionSync,SCHEMA}=require('../lib/feishu-production-sync');
test('native API caches tokens/schema, preserves blanks and encodes Shanghai dates and links',async()=>{
 let auth=0,fields=0;const api=new FeishuApi({appId:'test',appSecret:'secret',request:async url=>({ok:true,json:async()=>url.includes('/auth/')?(auth++,{code:0,tenant_access_token:'token',expire:7200}):(fields++,{code:0,data:{items:[{field_name:'日期',type:5},{field_name:'项目',type:21},{field_name:'等级',type:3,property:{options:[{name:'A'}]}},{field_name:'分数',type:2}]}})})});
 const data=await api.encode(TABLES.performance,{'日期':'2026-12-14 00:00:00','项目':[{id:'rec1'}],'等级':'A','分数':0});assert.equal(data['日期'],Date.parse('2026-12-14T00:00:00+08:00'));assert.deepEqual(data['项目'],['rec1']);assert.equal(data['分数'],0);
 await api.encode(TABLES.performance,{'分数':null});assert.equal(auth,1);assert.equal(fields,1);await assert.rejects(api.encode(TABLES.performance,{'等级':'fake'}),/Unknown/);await assert.rejects(api.encode(TABLES.performance,{'missing':'value'}),/missing/);
});
test('source table is read-only, HTTP 200 error is failure, and errors never contain credentials',async()=>{
 const api=new FeishuApi({appId:'test',appSecret:'secret',request:async url=>({ok:true,status:200,json:async()=>url.includes('/auth/')?{code:0,tenant_access_token:'private-token',expire:7200}:{code:1254302,msg:'private-token'}})});
 await assert.rejects(api.write(TABLES.projects,{}),/read-only/);await assert.rejects(api.call(TABLES.projects,'records'),error=>error.code===1254302&&!error.message.includes('private-token'));await assert.rejects(api.call('unrelated','records'),/allowlist/);
});
test('native teacher selection uses existing options without creating new personnel options',async()=>{
 const api=new FeishuApi({appId:'a',appSecret:'s'});api.fields=async()=>[{field_name:'执行人',type:4,property:{options:[{name:'王文缘'}]}}];assert.deepEqual(await api.encode(TABLES.performance,{'执行人':'王文缘'}),{'执行人':['王文缘']});await assert.rejects(api.encode(TABLES.performance,{'执行人':'fake'}),/Unknown/);
});
test('write recovers a timed-out create by business key and preserves omitted manual fields',async()=>{
 const writes=[];const api=new FeishuApi({appId:'test',appSecret:'secret'});api.encode=async(t,fields)=>fields;api.find=async()=> 'existing';api.call=async(t,url,options)=>{writes.push({url,...options});return {record:{record_id:'existing'}};};
 await api.write(TABLES.performance,{'汇总ID':'stable','视频名称':'《test》'});assert.equal(writes.length,1);assert.equal(writes[0].method,'PUT');assert.equal(writes[0].url,'records/existing');assert.equal(Object.hasOwn(writes[0].body.fields,'积分'),false);
 api.call=async()=>({items:[{record_id:'a'},{record_id:'b'}]});await assert.rejects(FeishuApi.prototype.find.call(api,TABLES.performance,'汇总ID','stable'),/Duplicate/);
});
test('persistent queue coalesces writes, never reads SQL on status, and retries failed persistence before delivery',async()=>{
 const writes=[];let fail=true;const repo=new FeishuRepository({query:async(sql,params)=>{writes.push({sql,params});if(fail)throw Error('database unavailable');return {rows:[]};}});
 repo.save({jobs:{a:{entry:{points:0}}}});repo.save({jobs:{a:{entry:{points:1}}}});await assert.rejects(repo.drain(5),/paused/);assert.ok(repo.pending);fail=false;await repo.drain(5);assert.equal(JSON.parse(writes.at(-1).params[0]).jobs.a.entry.points,1);assert.equal(writes.at(-1).params[1],5);assert.doesNotMatch(writes.at(-1).sql,/RETURNING.*state|SELECT/);const count=writes.length;repo.save({jobs:{a:{entry:{points:1}}}});await repo.drain(5);assert.equal(writes.length,count);
 assert.match(SCHEMA,/AFTER UPDATE OF data ON app_state/);assert.match(SCHEMA,/dirty_revision=NEW.revision/);
});
test('production engine loads durable mappings without a local directory or idle database loop',async()=>{
 const sql=[];const sync=await FeishuProductionSync.create({pool:{query:async(text)=>{sql.push(text);return{rows:[{state:{observed:{},jobs:{},mappings:{keep:{record:'remote'}},projects:[{id:'rec1',name:'real'}],projectScope:'vewoychZ6O',projectOrder:'bottom-first',projectUpdated:Date.now()}}]};}},appId:'a',appSecret:'s'});
 assert.equal(sync.state.mappings.keep.record,'remote');assert.equal(sync.file,undefined);const count=sql.length;for(let i=0;i<50;i++){sync.status();sync.projects();}assert.equal(sql.length,count);sync.close();
});
test('a queue durability error blocks remote side effects',async()=>{
 let remote=0;const sync=await FeishuProductionSync.create({pool:{query:async()=>({rows:[{state:{}}]})},appId:'a',appSecret:'s'});sync.repository.save({jobs:{x:{}}});sync.repository.pool={query:async()=>{throw Error('down');}};sync.api.write=async()=>remote++;await assert.rejects(sync.write(TABLES.performance,{}),/paused/);assert.equal(remote,0);sync.close();
});
