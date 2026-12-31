const test=require('node:test'),assert=require('node:assert/strict');
const {planVideoEdit}=require('../lib/video-catalog'),domain=require('../public/js/schedule-domain');
const {summarizeEfficiency}=require('../lib/feishu-efficiency');
const actor={id:'creator',name:'编导'},now='2026-12-14T04:00:00Z';
const task=(id,type='剪辑')=>({kind:'structured-v1',schemaVersion:2,orderId:id,taskType:type,createdAt:'2026-12-14T00:00:00Z',startDate:'2026-12-17',endDate:'2026-12-18',projectId:'recP',projectName:'项目',items:[{id:id+'-item',productionType:type,videoId:'v',videoName:'原片名',productType:'剪辑',ruleId:'rule-6',difficulty:'二级难度剪辑',grade:type==='剪辑'?'C':'',score:type==='剪辑'?10:2,expectedTime:'4-8小时',expectedHours:type==='修改'?1:0,referenceOnly:type==='修改',remark:'保留备注'}]});
const state=()=>({internalPeople:[{id:'p',name:'制作老师'}],videoCatalog:{v:{id:'v',name:'原片名',creatorId:'creator',projectId:'recP',projectName:'项目',ruleId:'rule-6',productType:'剪辑'}},schedules:{'2026-12-14':{g:{'p_2026-12-17':[task('initial')],'p_2026-12-18':[task('revision','修改')]}}}});
test('controlled video edit updates all references and scoring without minting a new video or revision',()=>{
 const before=state(),original=JSON.stringify(before),plan=planVideoEdit(before,'v',{actor,name:'正确片名',ruleId:'rule-7',reason:'与制作老师确认',expectedVersion:0,now});
 assert.equal(JSON.stringify(before),original);assert.equal(plan.video.id,'v');assert.equal(plan.video.initialPoints,15);assert.equal(plan.video.metadataRevision,1);assert.equal(plan.edits.length,2);
 const tasks=[...domain.tasks(plan.state).values()];assert.ok(tasks.every(t=>t.entry.items[0].videoName==='正确片名'));
 assert.equal(tasks[0].entry.items[0].score,15);assert.equal(tasks[1].entry.items[0].score,2);assert.equal(tasks[1].entry.items[0].expectedHours,1);assert.ok(tasks.every(t=>t.entry.items[0].remark==='保留备注'));
 assert.deepEqual(tasks.map(t=>t.entry.orderId),['initial','revision']);assert.ok(tasks.every(t=>t.entry.createdAt==='2026-12-14T00:00:00Z'));
 const rows=Object.values(summarizeEfficiency(plan.state,plan.state.videoCatalog));assert.equal(rows.find(r=>r.type==='剪辑').points,15);assert.ok(rows.every(r=>r.preserveReviewedPoints));assert.equal(rows.find(r=>r.type==='修改').revisions,1);assert.equal(domain.rowData(plan.state).find(row=>row.type==='修改').points,2);
});
test('ownership, optimistic version, duplicate names, retired rules and shooting rules are enforced; reason is optional',()=>{
 const s=state(),options={actor,name:'正确片名',ruleId:'rule-7',reason:'更正',now};
 assert.throws(()=>planVideoEdit(s,'v',{...options,actor:{id:'other'}}),/自己新增/);
 assert.throws(()=>planVideoEdit(s,'v',{...options,expectedVersion:2}),/已被更新/);
 assert.doesNotThrow(()=>planVideoEdit(s,'v',{...options,reason:''}));
 assert.throws(()=>planVideoEdit(s,'v',{...options,ruleId:'rule-24'}),/制作内容/);
 assert.throws(()=>planVideoEdit(s,'v',{...options,ruleId:'rule-4'}),/制作内容/);
 s.videoCatalog.other={id:'other',name:'正确片名',projectId:'recP',projectName:'项目'};assert.throws(()=>planVideoEdit(s,'v',options),/同名/);
 delete s.videoCatalog.other;assert.doesNotThrow(()=>planVideoEdit(s,'v',{...options,actor:{id:'admin',isPermissionAdmin:true}}));
});
test('frozen references block the edit atomically; ordinary patches cannot bypass the initial grade lock',()=>{
 const s=state(),options={actor,name:'新名',ruleId:'rule-7',reason:'更正',now:'2027-01-11T00:00:00Z'};
 assert.throws(()=>planVideoEdit(s,'v',options),/封账/);assert.equal(s.videoCatalog.v.name,'原片名');
 const next=structuredClone(s);next.schedules['2026-12-14'].g['p_2026-12-17'][0].items[0].score=15;
 assert.throws(()=>domain.validateTransition(s,next),/锁定/);
});
test('renaming an unused video stays supported without requiring an initial SKU',()=>{
 const s=state();s.schedules={};delete s.videoCatalog.v.ruleId;delete s.videoCatalog.v.productType;
 const result=planVideoEdit(s,'v',{actor,name:'修正名称',now});assert.equal(result.video.name,'修正名称');assert.equal(result.edits.length,0);assert.equal(result.video.initialOrderId,undefined);
});

test('video edit button is handled by click, not a form change event',()=>{
 const source=require('node:fs').readFileSync(require.resolve('../public/js/structured-schedule'),'utf8');
 const click=source.slice(source.indexOf('function handleClick('),source.indexOf('function bindDom('));
 const change=source.slice(source.indexOf('function onFieldChange('),source.indexOf('function handleClick('));
 assert.match(click,/action==='editVideoInfo'/);assert.doesNotMatch(change,/action==='editVideoInfo'/);
 assert.doesNotMatch(source,/data-video-dialog="reason"|已排班的视频须填写原因/);
});
