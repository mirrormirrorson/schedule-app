const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'video-info-api-'));process.env.DB_PATH=path.join(dir,'db.json');delete process.env.DATABASE_URL;delete process.env.FEISHU_LOCAL_SYNC;delete process.env.FEISHU_LOCAL_OFFLINE;
const {app,store}=require('../server');
test('video information API commits catalog, all schedule references and audit together; public patch has no edit privilege',async t=>{
 await store.init();const initial=await store.getState();await store.replaceState({...initial,internalPeople:[{id:'p',name:'制作老师'}],groups:[{id:'g',name:'组'}],schedules:{}},initial._revision);
 const user=await store.identify('张雅镜'),other=await store.identify('无权限用户'),server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 t.after(()=>new Promise(r=>server.close(r)));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const origin='http://127.0.0.1:'+server.address().port,post=async(url,body)=>{const r=await fetch(origin+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 const created=await post('/api/videos',{actor:user,name:'原片名',projectId:'recP',projectName:'项目'});assert.equal(created.status,200);const video=created.video;
 const stamp=new Date().toISOString(),entry={kind:'structured-v1',schemaVersion:2,orderId:'one',taskType:'剪辑',createdAt:stamp,startDate:'2026-12-21',endDate:'2026-12-22',projectId:'recP',projectName:'项目',items:[{id:'i',productionType:'剪辑',videoId:video.id,videoName:video.name,ruleId:'rule-6',productType:'剪辑',difficulty:'二级难度剪辑',grade:'C',score:10}]};
 let result=await post('/api/state/patch',{actor:user,mutationId:crypto.randomUUID(),changes:[{path:['schedules','2026-12-21','g','p_2026-12-21'],before:{exists:false},after:{exists:true,value:[entry]}}]});assert.equal(result.status,200);
 const bad=await post('/api/videos/'+video.id+'/manage',{actor:other,name:'新名',ruleId:'rule-7',reason:'更正'});assert.equal(bad.status,400);
 result=await post('/api/videos/'+video.id+'/manage',{actor:user,name:'正确片名',ruleId:'rule-7',expectedVersion:0});assert.equal(result.status,200,result.error);assert.equal(result.affectedOrders,1);assert.equal(result.video.initialPoints,15);
 const current=result.state.schedules['2026-12-21'].g['p_2026-12-21'][0];assert.equal(current.items[0].score,15);assert.equal(current.items[0].videoName,'正确片名');assert.equal(current.orderId,'one');assert.equal(current.createdAt,stamp);
 const persisted=JSON.parse(fs.readFileSync(process.env.DB_PATH,'utf8'));assert.equal(persisted.videoCatalog[video.id].metadataRevision,1);assert.equal(Object.keys(persisted.compensations||{}).length,0);assert.ok(persisted.history.some(h=>h.videoId===video.id&&h.videoMetadataEdit?.after?.name==='正确片名'));
 const stale=await post('/api/videos/'+video.id+'/manage',{actor:user,name:'旧页面覆盖',ruleId:'rule-6',reason:'更正',expectedVersion:0});assert.equal(stale.status,400);
 const tampered=structuredClone(current);tampered.items[0].score=20;tampered.items[0].ruleId='rule-10';tampered.items[0].grade='A';
 const bypass=await post('/api/state/patch',{actor:user,videoEdit:{id:video.id,actor:user,name:'正确片名',ruleId:'rule-10'},mutationId:crypto.randomUUID(),changes:[{path:['schedules','2026-12-21','g','p_2026-12-21'],before:{exists:true,value:[current]},after:{exists:true,value:[tampered]}}]});assert.equal(bypass.status,400);
});
