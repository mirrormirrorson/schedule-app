const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const form=require('../public/js/structured-schedule'),domain=require('../public/js/schedule-domain'),rules=require('../public/js/score-rules'),{FeishuEfficiencySync,summarizeEfficiency,performanceFields,TABLES}=require('../lib/feishu-efficiency');
const make=(count=5,rule='rule-25')=>form.normalizeEntry({schemaVersion:2,taskType:'拍摄',projectId:'recProject',projectName:'项目',startDate:'2026-12-07',endDate:'2026-12-08',contact:{userId:'staff',name:'对接人'},items:[{productionType:'拍摄',shootingQuantity:count,ruleId:rule}]});
const state=entry=>({internalPeople:[{id:'p',name:'老师'}],schedules:{'2026-12-07':{g:{'p_2026-12-07':[entry]}}},videoCatalog:{}});
test('a historical shoot still uses the old scale when an effective date is configured',()=>{
 const previous=process.env.POINT_SCALE_START;
 try {
  process.env.POINT_SCALE_START='2026-12-28';
  const order=make();
  assert.equal(order.items[0].score,9);
  assert.equal(make(1,'rule-24').items[0].score,6);
  assert.equal(domain.validateTransition({schedules:{}},state(order),{rules,videos:{}}),true);
  assert.equal(form.cloneForCopy(order).items[0].score,15);
 } finally {
  if(previous===undefined)delete process.env.POINT_SCALE_START;
  else process.env.POINT_SCALE_START=previous;
 }
});
test('shooting retains count/content/rating/dates but requires no video names or assets',()=>{
 const entry=make(),snapshot=state(entry);assert.match(form.summary(entry),/拍5-全天拍摄/);assert.match(form.summary(make(1,'rule-24')),/拍1-半天拍摄/);
 assert.equal(entry.items[0].videoName,'');assert.equal(entry.items[0].videoId,'');assert.deepEqual(entry.items[0].shootingVideos,[]);
 assert.equal(domain.validateTransition({schedules:{}},snapshot,{rules,videos:{}}),true);
 const rows=Object.values(summarizeEfficiency(snapshot));assert.equal(rows.length,1);assert.equal(rows[0].quantity,5);assert.equal(rows[0].points,15);assert.deepEqual(rows[0].videoIds,[]);assert.deepEqual(rows[0].videoNames,[]);
 const fields=performanceFields(rows[0].key,rows[0],[]);assert.equal(fields['视频名称'],'');assert.deepEqual(fields['视频'],[]);assert.equal(fields['视频条数'],5);
 const copy=form.cloneForCopy(entry);assert.equal(copy.items[0].shootingQuantity,5);assert.notEqual(copy.orderId,entry.orderId);
 const bad=make();bad.items[0].shootingQuantity=0;assert.throws(()=>domain.validateTransition({schedules:{}},state(bad),{rules,videos:{}}),/拍摄条数/);
});
test('shooting delivery writes one performance row and no asset directory rows, deletes in sync',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'shooting-no-assets-')),sync=new FeishuEfficiencySync({directory:dir,now:()=>new Date('2026-12-03T00:00:00Z')});sync.schedule=()=>{};const writes=[],deletes=[];
 sync.write=async(table,fields)=>{writes.push({table,fields});return 'remote-shoot';};sync.remove=async(table,id)=>deletes.push({table,id});
 try{sync.observe(state(make()));for(const job of Object.values(sync.state.jobs))job.due=0;await sync.flush();assert.equal(writes.length,1);assert.equal(writes[0].table,TABLES.performance);assert.equal(writes[0].fields['视频名称'],'');assert.equal(writes[0].fields['积分'],15);
 sync.observe({internalPeople:[{id:'p',name:'老师'}],schedules:{},videoCatalog:{}});for(const job of Object.values(sync.state.jobs))job.due=0;await sync.flush();assert.deepEqual(deletes,[{table:TABLES.performance,id:'remote-shoot'}]);
 }finally{sync.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('tutorial covers explicit creation and candidate actions, banner anchored to bottom',()=>{
 const root=path.join(__dirname,'..'),tour=fs.readFileSync(path.join(root,'public/js/onboarding-tour.js'),'utf8'),css=fs.readFileSync(path.join(root,'public/css/onboarding-tour.css'),'utf8');
 assert.match(tour,/video-name-results\.is-open/);assert.match(tour,/data-video-manage="rename"/);assert.match(tour,/data-video-manage="delete"/);assert.match(tour,/点击下方“＋ 新增/);assert.match(css,/tour-mandatory-banner\{[^}]*bottom:25px/);
});
