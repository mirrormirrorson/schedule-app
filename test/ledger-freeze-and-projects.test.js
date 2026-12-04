const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {FeishuEfficiencySync}=require('../lib/feishu-efficiency'),{frozenMonth}=require('../lib/ledger-policy');
const editor=require('../public/js/structured-schedule');
const make=clock=>{const sync=new FeishuEfficiencySync({directory:fs.mkdtempSync(path.join(os.tmpdir(),'ledger-policy-')),now:()=>new Date(clock.value),runner:async()=>{throw Error('External calls forbidden');}});sync.schedule=()=>{};sync.state.projects=[];return sync;};
const task=(id,date='2026-11-30')=>({kind:'structured-v1',schemaVersion:2,taskType:'修改',orderId:id,createdAt:date+'T01:00:00Z',startDate:date,endDate:date,projectName:'项目全名',projectSource:'temporary',items:[{id:'i',productionType:'修改',videoId:'v',videoName:'v',expectedHours:.5}]});
const snapshot=()=>({internalPeople:[{id:'p',name:'老师'}],schedules:{'2026-11-30':{g:{'p_2026-11-30':[task('one')]}}}});
test('cutoff is Shanghai next-month 11th midnight, not the start of the 10th',()=>{
 assert.equal(frozenMonth('2026-11','2026-12-10T15:59:59Z'),false);assert.equal(frozenMonth('2026-11','2026-12-10T16:00:00Z'),true);
 assert.equal(frozenMonth('2026-12','2026-12-16T00:00:00Z'),false);assert.equal(frozenMonth('2026-12','2027-01-10T16:00:00Z'),true);
});
test('frozen rows reject edits, deletion, backdated creation and pending delivery; moving old revision cannot recreate points in a new month',async()=>{
 const clock={value:'2026-12-10T12:00:00Z'},sync=make(clock),state=snapshot();sync.observe(state);const key=Object.keys(sync.state.observed)[0],row=sync.state.jobs[key].entry;sync.state.jobs={};sync.state.mappings[key]={record:'old',month:'2026-11'};
 clock.value='2026-12-10T16:00:00Z';state.schedules['2026-11-30'].g['p_2026-11-30'][0].items[0].expectedHours=2;sync.observe(state);assert.equal(Object.keys(sync.state.jobs).length,0);assert.ok(sync.status().frozenChanges.length);
 delete state.schedules['2026-11-30'].g['p_2026-11-30'];sync.observe(state);assert.equal(Object.keys(sync.state.jobs).length,0);assert.equal(sync.state.mappings[key].record,'old');
 state.schedules['2026-11-30'].g['p_2026-12-20']=[{...task('one','2026-12-20')}];sync.observe(state);assert.equal(Object.keys(sync.state.jobs).length,0);
 let writes=0;sync.write=async()=>{writes++;};sync.remove=async()=>{writes++;};await sync.deliver(key,{entry:row});await sync.deliver(key,{entry:null});assert.equal(writes,0);sync.close();
});
test('removing a person keeps performance; cancelling an unfrozen order still queues deletion',()=>{
 const sync=make({value:'2026-12-01T00:00:00Z'}),state=snapshot();sync.observe(state);const key=Object.keys(sync.state.observed)[0];sync.state.mappings[key]={record:'r'};sync.state.jobs={};
 state.internalPeople=[];sync.observe(state);assert.equal(Object.keys(sync.state.jobs).length,0);assert.equal(sync.state.mappings[key].record,'r');
 state.schedules={};sync.observe(state);assert.equal(sync.state.jobs[key].entry,null);sync.close();
});
test('all visible projects receive unique colors, repeat names share one, order does not affect assignment',()=>{
 const names=Array.from({length:200},(_,i)=>'项目'+i);editor.configureProjectColors(names);const colors=names.map(editor.projectColor);assert.equal(new Set(colors).size,names.length);editor.configureProjectColors(names.slice().reverse());assert.deepEqual(names.map(editor.projectColor),colors);
});
test('temporary project exact-match and explicit aliases resolve without guessing similar names',()=>{
 const sync=make({value:'2026-12-01T00:00:00Z'});sync.state.projects=[{id:'rec1',name:'项目全名'},{id:'rec2',name:'项目全名二'}];sync.state.videos.v={id:'v',name:'v',projectId:'',projectName:'项目全名'};
 assert.equal(sync.resolveProject('','项目全名').id,'rec1');assert.equal(sync.resolveProject('','项目'),null);sync.observe(snapshot());assert.equal(Object.values(sync.state.jobs)[0].entry.projectId,'rec1');
 sync.matchProject('手填项目名','rec2');assert.equal(sync.resolveProject('','手填项目名').id,'rec2');assert.equal(sync.sameProject({projectName:'手填项目名'},'rec2','项目全名二'),true);
 sync.state.projects.push({id:'rec3',name:'项目全名'});assert.equal(sync.resolveProject('','项目全名'),null);sync.close();
});
test('reference workload and sync UI do not claim precise free hours or equate saved with delivered',()=>{
 const form=fs.readFileSync(require.resolve('../public/js/structured-schedule'),'utf8'),status=fs.readFileSync(require.resolve('../public/js/feishu-sync-status'),'utf8');
 assert.match(form,/参考制作时间/);assert.match(form,/已有排期，请协调/);assert.doesNotMatch(form,/gauge\.innerHTML='<b>每日工时/);assert.doesNotMatch(form,/剩余 \$\{day\.remaining/);assert.match(form,/请先点击更新项目/);
 assert.match(status,/飞书：同步失败/);assert.match(status,/飞书：同步成功/);assert.match(status,/\/api\/feishu-sync\/retry/);assert.match(status,/document\.hidden/);
});
test('an entire initial task moved to another teacher is pending manual points, not an automatic zero award',()=>{
 const {summarizeEfficiency,performanceFields}=require('../lib/feishu-efficiency');const state=snapshot();state.internalPeople.push({id:'a',name:'原老师'});const entry=state.schedules['2026-11-30'].g['p_2026-11-30'][0];entry.taskType='剪辑';entry.items[0]={...entry.items[0],productionType:'剪辑',ruleId:'rule-7',grade:'B',score:9};
 const row=Object.values(summarizeEfficiency(state,{v:{initialPersonId:'a',initialPoints:9}}))[0];assert.equal(row.teacher,'老师');assert.equal(row.manualPoints,true);assert.equal(row.points,null);assert.equal(Object.hasOwn(performanceFields(row.key,row,[]),'积分'),false);
});
