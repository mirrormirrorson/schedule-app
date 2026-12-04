const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const express=require('express');const {UserSupportStore,mountUserSupport,GUIDE_VERSION}=require('../lib/user-support');
test('guide persists by account/version, feedback is idempotent and independently durable without schedule writes',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'support-isolated-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'support.json'),support=new UserSupportStore({file});
 assert.equal(await support.guide('a'),false);await support.complete('a');await support.complete('a');assert.equal(await support.guide('a'),true);assert.equal(await support.guide('b'),false);
 const input={requestId:'request-123',description:'<script>不是HTML</script>',steps:'先移动，再保存',category:'显示异常',scheduleDate:'2027-01-01'};
 const [one,two]=await Promise.all([support.create({id:'a',name:'甲'},input),support.create({id:'a',name:'甲'},input)]);assert.equal(one.id,two.id);assert.equal((await support.list()).items.length,1);
 const reload=new UserSupportStore({file});assert.equal(await reload.guide('a'),true);assert.equal((await reload.list()).items[0].description,input.description);await reload.update(one.id,{status:'已解决',reply:'已修复'});assert.equal((await reload.list()).items[0].admin_reply,'已修复');
 assert.deepEqual(fs.readdirSync(dir),['support.json']);
});
test('feedback and tutorial API validate accounts, admin access, acknowledgments and payloads',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'support-api-'));const support=new UserSupportStore({file:path.join(dir,'support.json')});
 const app=express();app.use(express.json());const normal={id:'u',name:'普通'},admin={id:'a',name:'管理员',isPermissionAdmin:true};mountUserSupport(app,{support,authorize:async actor=>actor?.id==='a'&&actor?.name==='管理员'?admin:actor?.id==='u'&&actor?.name==='普通'?normal:null});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const post=async(url,body)=>{const r=await fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {code:r.status,...await r.json()};};
 let result=await fetch(base+'/api/onboarding?actorId=u&actorName=普通').then(r=>r.json());assert.equal(result.completed,false);
 assert.equal((await post('/api/onboarding/complete',{actor:normal,version:'old',acknowledged:true})).code,400);
 assert.equal((await post('/api/onboarding/complete',{actor:normal,version:GUIDE_VERSION,acknowledged:false})).code,400);
 assert.equal((await post('/api/onboarding/complete',{actor:normal,version:GUIDE_VERSION,acknowledged:true})).code,200);
 assert.equal((await fetch(base+'/api/onboarding?actorId=u&actorName=普通').then(r=>r.json())).completed,true);
 assert.equal((await post('/api/feedback',{actor:normal,description:'短',requestId:'request-1'})).code,400);
 assert.equal((await post('/api/feedback',{actor:{id:'u',name:'伪造'},description:'有效问题的说明',requestId:'request-1'})).code,403);
 const record=await post('/api/feedback',{actor:normal,description:'有效问题的说明',requestId:'request-1',category:'使用问题'});assert.equal(record.code,200);
 assert.equal((await fetch(base+'/api/admin/feedback?actorId=u&actorName=普通')).status,403);
 result=await fetch(base+'/api/admin/feedback?actorId=a&actorName=管理员').then(r=>r.json());assert.equal(result.items.length,1);assert.equal(result.items[0].user_name,'普通');
 assert.equal((await post('/api/admin/feedback/'+record.id,{actor:normal,status:'已解决',reply:''})).code,403);
 assert.equal((await post('/api/admin/feedback/'+record.id,{actor:admin,status:'不存在',reply:''})).code,400);
 assert.equal((await post('/api/admin/feedback/'+record.id,{actor:admin,status:'已解决',reply:'处理好了'})).code,200);
 assert.equal((await post('/api/admin/feedback/missing',{actor:admin,status:'已解决',reply:''})).code,404);
});
test('postgres support uses dedicated parameterized small queries, not schedule app_state',async()=>{
 const queries=[],pool={query:async(sql,args)=>{queries.push({sql,args});if(sql.includes('RETURNING'))return {rows:[{id:'record'}]};return {rows:[]};}};const support=new UserSupportStore({pool});
 await support.guide('user');await support.complete('user');await support.create({id:'user',name:'姓名'},{requestId:'request-1',description:'描述',steps:'',category:'使用问题',scheduleDate:''});await support.list(50);await support.update('record',{status:'已解决',reply:'备注'});
 assert.equal(queries.filter(q=>q.sql.startsWith('CREATE')).length,1);assert.ok(queries.every(q=>!q.sql.includes('app_state')));assert.ok(queries.some(q=>q.sql.includes('LIMIT 51 OFFSET $1')&&q.args[0]===50));assert.ok(queries.find(q=>q.sql.includes('UPDATE app_feedback')).args.includes('备注'));
});

test('support backup supports older databases and restores manual feedback with bound parameters',async()=>{
 const {exportSupportBackup,restoreSupportBackup}=require('../lib/user-support');
 const old={query:async()=>({rows:[{}]})};assert.deepEqual(await exportSupportBackup(old),{appOnboarding:[],appFeedback:[]});
 const feedback={id:'fb',user_id:'u',user_name:'甲',request_id:'request-1',description:'问题',steps:'操作',category:'使用问题',schedule_date:'2027-01-01',status:'已解决',admin_reply:'处理意见',created_at:'2026-12-01',updated_at:'2026-12-01'},guide={user_id:'u',version:GUIDE_VERSION,completed_at:'2026-12-01'};
 const queries=[],client={query:async(sql,args)=>{queries.push({sql,args});return {rows:sql.includes('to_regclass')?[{onboarding:true,feedback:true}]:sql.startsWith('SELECT user_id')?[guide]:sql.startsWith('SELECT *')?[feedback]:[]};}};
 const exported=await exportSupportBackup(client);assert.deepEqual(exported,{appOnboarding:[guide],appFeedback:[feedback]});await restoreSupportBackup(client,exported);assert.ok(queries.some(q=>q.sql.startsWith('INSERT INTO app_feedback')&&q.args[9]==='处理意见'));assert.ok(queries.every(q=>!q.sql.includes('处理意见')));
});
