const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function fixture(options={}){
  const listeners={};
  const body={scrollTop:0},gauge={},liveOutput={};
  const modal={dataset:{},style:{},querySelector:selector=>{
    if(selector==='[data-role="body"]')return body;
    if(['.structured-project-field','.structured-difficulty-link','[data-role="project-results"]'].includes(selector))return null;
    return {querySelectorAll:()=>[],querySelector:()=>null,setAttribute(){}};
  },addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn)};
  const ctx={
    ScheduleScoreRules:require('../public/js/score-rules'),
    ScheduleDomain:require('../public/js/schedule-domain'),
    SchedulePoints:require('../public/js/schedule-points'),
    SchedulePointView:{applies:date=>date>='2026-12-28'},
    document:{getElementById:()=>modal,querySelector:s=>s.endsWith('.task-workload')?gauge:null},
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/structured-schedule'),'utf8'),ctx);
  const api=ctx.ScheduleStructuredEditor;
  api.openEditor({projectsLoaded:true,date:'2026-12-28',entry:{schemaVersion:2,projectId:'p',projectName:'项目',startDate:'2026-12-28',taskType:'剪辑',items:[{productionType:'剪辑',productType:'AI类',ruleId:'rule-28'}]},...options});
  const fire=(type,action,value,tagName)=>{const target={tagName,value,dataset:{action,index:'0'},closest:s=>s==='[data-action]'?target:s==='.video-work-item'?{querySelector:()=>liveOutput}:null};for(const fn of listeners[type])fn({target,preventDefault(){}});};
  return {ctx,api,body,gauge,liveOutput,fire,choose:type=>fire('click','taskType',type,'BUTTON')};
}
test('a delayed project change from blur cannot clear the selection when picking a rule',()=>{
  const {api,fire}=fixture();
  fire('change','projectSearch','项目','INPUT');
  fire('change','ruleId','rule-21','SELECT');
  assert.equal(api.getDraft().projectId,'p');
  assert.equal(api.getDraft().items[0].score,10);
});
test('saved draft keeps its original rating across a move; copy review uses the destination week',()=>{
  const entry={orderId:'order',schemaVersion:2,taskType:'剪辑',startDate:'2026-12-28',endDate:'2026-12-29',
    items:[{id:'i',productionType:'剪辑',productType:'剪辑',ruleId:'rule-6',grade:'C',score:6}]};
  const {api}=fixture({mode:'edit',entry});
  assert.equal(api.getDraft().items[0].score,6);
  const copy=api.cloneForCopy(entry);
  assert.equal(copy.items[0].score,10);
  api.openEditor({entry:copy,mode:'add',copyMode:true,date:'2026-12-21',projectsLoaded:true});
  assert.equal(api.getDraft().items[0].score,6);
  assert.equal(api.getDraft().startDate,'2026-12-21');
  assert.equal(api.getDraft().endDate,'2026-12-22');
});
test('video correction previews only linked orders, keeps revision hours, and shows the daily impact',async()=>{
  const video={id:'v',name:'片名',ruleId:'rule-5-v2',productType:'剪辑'};
  const entry={orderId:'order',schemaVersion:2,taskType:'剪辑',startDate:'2026-12-28',
    items:[{id:'i',productionType:'剪辑',videoId:'v',videoName:video.name,productType:'剪辑',ruleId:video.ruleId,grade:'E',score:5}]};
  const revision={...entry,orderId:'revision',taskType:'修改',startDate:'2026-12-29',
    items:[{...entry.items[0],productionType:'修改',expectedHours:2,score:4}]};
  const relatedOrders=[{personName:'甲',entry},{personName:'乙',entry:revision},
    {personName:'丙',entry:{...entry,items:[{...entry.items[0],videoId:'other'}]}}];
  const {ctx,fire,api}=fixture({mode:'edit',entry,relatedOrders,dailyPoints:{'2026-12-28':10}});
  const listeners={},preview={};
  const dialog={style:{},addEventListener:(k,fn)=>{listeners[k]=fn;},querySelector:s=>{
    if(s==='input')return {focus(){}};
    if(s==='[data-video-dialog="ruleId"]')return {value:'rule-6'};
    if(s==='[data-video-dialog="preview"]')return preview;
    return {};
  }};
  let opened;
  ctx.document.getElementById=()=>opened;
  ctx.document.body={appendChild(el){opened=el;}};
  ctx.document.createElement=()=>dialog;
  ctx.URLSearchParams=URLSearchParams;
  ctx.fetch=async()=>({json:async()=>({videos:[video]})});
  fire('click','editVideoInfo','','BUTTON');
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(opened.innerHTML,/关联 2 张排班单/);
  listeners.change({target:{dataset:{videoDialog:'ruleId'}}});
  assert.match(preview.innerHTML,/甲 · 剪辑.*2026-12-28.*5 → 10 分/);
  assert.match(preview.innerHTML,/乙 · 修改.*2026-12-29.*4 分（按时长）/);
  assert.doesNotMatch(preview.innerHTML,/丙/);
  assert.match(preview.innerHTML,/15 → <strong>20 分/);
  assert.equal(api.getDraft().items[0].score,5);
});
test('switching to shooting skips names and preserves the video draft and revision hours',()=>{
  const {api,body,fire,choose}=fixture();
  assert.match(body.innerHTML,/7\.5 分/);
  choose('修改');fire('input','expectedHours','0.5','INPUT');
  choose('拍摄');
  assert.doesNotMatch(body.innerHTML,/data-action="videoName"/);
  choose('修改');
  assert.equal(api.getDraft().items[0].expectedHours,0.5);
  assert.equal(api.getDraft().items[0].ruleId,'rule-28');
  assert.match(body.innerHTML,/data-revision-score[^>]*>1 分/);
  assert.equal(api.getDraft().items[0].score,1);
});
test('revision input and half-hour controls update the same score and daily preview',()=>{
  const {api,body,fire,choose,gauge,liveOutput}=fixture({dailyPoints:{'2026-12-28':12}});
  choose('修改');
  assert.match(body.innerHTML,/含加班 · 每小时 2 分，半小时 1 分/);
  assert.match(body.innerHTML,/初稿制作内容/);
  assert.match(body.innerHTML,/data-action="expectedHours"[\s\S]*自动计分<output for="revision-hours-0" data-revision-score/);
  assert.doesNotMatch(body.innerHTML,/人工评分|data-action="score"|rule-option-score/);
  fire('input','expectedHours','2','INPUT');
  assert.equal(liveOutput.textContent,'4 分');
  assert.equal(api.getDraft().items[0].score,4);
  assert.match(gauge.innerHTML,/12 → <strong>16 分/);
  assert.match(gauge.innerHTML,/超出 1 分/);
  fire('click','hoursLess','','BUTTON');
  assert.match(body.innerHTML,/data-revision-score[^>]*>3 分/);
  assert.match(gauge.innerHTML,/已排满/);
  fire('input','expectedHours','0.1','INPUT');
  assert.equal(liveOutput.textContent,'0.2 分');
  assert.match(gauge.innerHTML,/可排 2.8 分/);
  fire('input','expectedHours','','INPUT');
  assert.equal(liveOutput.textContent,'—');
  assert.equal(api.getDraft().items[0].score,0);
  assert.match(gauge.innerHTML,/待填写/);
});
test('relinking a draft video preserves the time-based revision score through save',async()=>{
  const {api,ctx,body,fire}=fixture();
  const video={id:'v',name:'原视频',ruleId:'rule-6',productType:'剪辑',initialPoints:10};
  ctx.URLSearchParams=URLSearchParams;
  ctx.clearTimeout=clearTimeout;
  ctx.fetch=async()=>({ok:true,json:async()=>({ok:true,videos:[video]})});
  ctx.document.getElementById().querySelectorAll=()=>[];
  let saved;
  api.openEditor({mode:'edit',date:'2026-12-28',projectsLoaded:true,onSave:entry=>{saved=entry;},
    entry:{orderId:'revision',schemaVersion:2,startDate:'2026-12-28',taskType:'修改',
      projectId:'p',projectName:'项目',contact:{userId:'u',name:'对接人'},
      items:[{id:'r',productionType:'修改',videoId:video.id,videoName:video.name,expectedHours:1,score:10}]}});
  assert.match(body.innerHTML,/data-revision-score[^>]*>2 分/);
  fire('input','expectedHours','0.5','INPUT');
  await api.saveEditor();
  assert.equal(saved.items[0].referenceLocked,true);
  assert.equal(saved.items[0].ruleId,video.ruleId);
  assert.equal(saved.items[0].expectedHours,0.5);
  assert.equal(saved.items[0].score,1);
});
test('editing a multi-day order apportions points and never counts the original twice',()=>{
  const entry={schemaVersion:2,taskType:'剪辑',startDate:'2026-12-28',endDate:'2026-12-29',
    items:[{id:'i',productionType:'剪辑',productType:'剪辑',ruleId:'rule-4-v2',score:5}]};
  const {gauge,fire}=fixture({mode:'edit',entry,dailyPoints:{'2026-12-28':10,'2026-12-29':12.5}});
  assert.match(gauge.innerHTML,/12.5 → <strong>12.5 分/);
  assert.match(gauge.innerHTML,/15 → <strong>15 分/);
  fire('click','taskMore','','BUTTON');
  assert.match(gauge.innerHTML,/已填小计/);
  assert.match(gauge.innerHTML,/15 → <strong>15 分/);
});
test('old-week shooting and revision retain historical ratings; copying creates a new-scale draft',()=>{
  const entry={schemaVersion:2,taskType:'拍摄',startDate:'2026-12-21',
    items:[{id:'i',productionType:'拍摄',ruleId:'rule-25',score:9}]};
  const {body,gauge,api}=fixture({mode:'edit',date:entry.startDate,entry});
  assert.doesNotMatch(gauge.innerHTML,/point-preview/);
  assert.match(body.innerHTML,/9 分/);
  assert.equal(api.getDraft().items[0].score,9);
  assert.equal(api.cloneForCopy(entry).items[0].score,15);
  const revision={...entry,taskType:'修改',items:[{id:'m',productionType:'修改',ruleId:'rule-4-v2',score:0,expectedHours:2}]};
  assert.equal(api.normalizeEntry(revision).items[0].score,0);
  assert.equal(api.cloneForCopy(revision).items[0].score,4);
});
