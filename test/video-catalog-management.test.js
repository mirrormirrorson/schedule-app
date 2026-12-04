const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const domain=require('../public/js/schedule-domain'),{FeishuEfficiencySync,TABLES}=require('../lib/feishu-efficiency');
const make=()=>{const directory=fs.mkdtempSync(path.join(os.tmpdir(),'video-management-'));const sync=new FeishuEfficiencySync({directory,runner:async()=>{throw Error('External calls forbidden');}});sync.schedule=()=>{};return sync;};
const actor={id:'creator'},admin={id:'admin',isPermissionAdmin:true};
const entry=(items,type='剪辑')=>({kind:'structured-v1',schemaVersion:2,orderId:'order',taskType:type,createdAt:'2026-11-30T01:00:00Z',projectName:'项目',items});
const state=e=>({schedules:{'2026-11-30':{g:{'p_2026-11-30':[e]}}}});
test('same-order duplicate names normalize brackets, width, case and whitespace; separate orders remain valid',()=>{
 const items=[{id:'1',productionType:'剪辑',videoName:'《ＡＢＣ》',score:3,grade:'D',ruleId:'rule-4'},{id:'2',productionType:'剪辑',videoName:'abc',score:3,grade:'D',ruleId:'rule-4'}];
 assert.ok(domain.duplicateVideoName(entry(items)));assert.throws(()=>domain.validateTransition({},state(entry(items))),/该视频已在该排期中存在/);
 assert.ok(domain.duplicateVideoName(entry([{productionType:'拍摄',shootingVideos:items}],'拍摄')));
 const two=state(entry([items[0]]));two.schedules['2026-11-30'].g['p_2026-12-01']=[{...entry([items[1]]),orderId:'continuation'}];assert.throws(()=>domain.validateTransition({},two),/只能下一次剪辑单/);assert.doesNotThrow(()=>domain.validateTransition(two,structuredClone(two)));
 // Old duplicates cannot block unrelated changes or get silently deleted.
 const old=state(entry(items)),after=structuredClone(old);after.groups=[];assert.doesNotThrow(()=>domain.validateTransition(old,after));
});
test('catalog owner can rename unused asset, cannot collide or manage another creator, old unowned assets require admin',()=>{
 const sync=make(),v=sync.registerVideo({name:'误建',projectId:'p',projectName:'项目',creatorId:actor.id});
 sync.registerVideo({name:'已有',projectId:'p',projectName:'项目',creatorId:'other'});
 assert.throws(()=>sync.manageVideo(v.id,{actor:{id:'other'},name:'改名',snapshot:{}}),/自己新增/);
 assert.throws(()=>sync.manageVideo(v.id,{actor,name:'《已有》',snapshot:{}}),/同名/);
 assert.equal(sync.manageVideo(v.id,{actor,name:'修正',snapshot:{}}).id,v.id);assert.equal(sync.state.videos[v.id].name,'修正');
 const legacy=sync.registerVideo({name:'早期',projectId:'p',projectName:'项目'});assert.throws(()=>sync.manageVideo(legacy.id,{actor,remove:true,snapshot:{}}),/创建人/);sync.manageVideo(legacy.id,{actor:admin,remove:true,snapshot:{}});sync.close();
});
test('referenced videos including shooting cannot be removed/renamed; deletion is durable and excludes catalog search',async()=>{
 const sync=make(),v=sync.registerVideo({name:'视频',projectId:'p',projectName:'项目',creatorId:actor.id});
 const ref=state(entry([{id:'i',productionType:'拍摄',shootingVideos:[{videoId:v.id,videoName:v.name}]}],'拍摄'));
 for(const remove of [false,true])assert.throws(()=>sync.manageVideo(v.id,{actor,remove,name:'新名',snapshot:ref}),/已被排班引用/);
 sync.state.videoMappings[v.id]='only-this-record';const calls=[];sync.remove=async(...args)=>calls.push(args);
 sync.manageVideo(v.id,{actor,remove:true,snapshot:{}});assert.equal(sync.searchVideos({projectId:'p'}).length,0);
 const queued=JSON.parse(fs.readFileSync(sync.file,'utf8')).jobs['asset:'+v.id];assert.equal(queued.kind,'asset');
 await sync.deliver('asset:'+v.id,queued);assert.deepEqual(calls,[[TABLES.videos,'only-this-record']]);assert.equal(sync.state.videoMappings[v.id],undefined);
 assert.notEqual(sync.registerVideo({name:'视频',projectId:'p',projectName:'项目',creatorId:actor.id}).id,v.id);sync.close();
});
test('missing estimates remain unknown, never zero; interval rules retain raw hours',()=>{
 const rules=require('../public/js/score-rules');const missing=rules.filter(r=>domain.hours({productionType:r.productType==='拍摄'?'拍摄':'剪辑',ruleId:r.id},rules)===null);
 assert.deepEqual(missing.map(r=>r.id),['rule-21']);assert.equal(rules.find(r=>r.id==='rule-3').hours,'1.5-2小时');
});
