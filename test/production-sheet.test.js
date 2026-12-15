const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function fixture(){
  const listeners={};
  const body={scrollTop:0};
  const modal={dataset:{},style:{},querySelector:selector=>{
    if(selector==='[data-role="body"]')return body;
    if(['.structured-project-field','.structured-difficulty-link','[data-role="project-results"]'].includes(selector))return null;
    return {querySelectorAll:()=>[]};
  },addEventListener:(name,fn)=>(listeners[name]??=[]).push(fn)};
  const ctx={ScheduleScoreRules:require('../public/js/score-rules'),document:{getElementById:()=>modal,querySelector:()=>null}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/structured-schedule'),'utf8'),ctx);
  const api=ctx.ScheduleStructuredEditor;
  api.openEditor({projectsLoaded:true,date:'2026-12-17',entry:{schemaVersion:2,projectId:'p',projectName:'项目',taskType:'剪辑',items:[{productionType:'剪辑',productType:'AI类',ruleId:'rule-28'}]}});
  const fire=(type,action,value,tagName)=>{const target={tagName,value,dataset:{action,index:'0'},closest:s=>s==='[data-action]'?target:null};for(const fn of listeners[type])fn({target});};
  return {api,body,fire,choose:type=>fire('click','taskType',type,'BUTTON')};
}
test('a delayed project change from blur cannot clear the selection when picking a rule',()=>{
  const {api,fire}=fixture();
  fire('change','projectSearch','项目','INPUT');
  fire('change','ruleId','rule-21','SELECT');
  assert.equal(api.getDraft().projectId,'p');
  assert.equal(api.getDraft().items[0].score,6);
});
test('switching to shooting skips names and preserves the video draft and revision hours',()=>{
  const {api,body,fire,choose}=fixture();
  assert.match(body.innerHTML,/4.5 分/);
  choose('修改');fire('input','expectedHours','0.5','INPUT');
  choose('拍摄');
  assert.doesNotMatch(body.innerHTML,/data-action="videoName"/);
  choose('修改');
  assert.equal(api.getDraft().items[0].expectedHours,0.5);
  assert.equal(api.getDraft().items[0].ruleId,'rule-28');
  assert.match(body.innerHTML,/人工评分/);
});
