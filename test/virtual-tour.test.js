const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {buildDocument}=require('../public/js/onboarding-virtual-host'),{createApi,memoryStorage}=require('../public/js/onboarding-virtual-runtime'),domain=require('../public/js/schedule-domain'),rules=require('../public/js/score-rules'),form=require('../public/js/structured-schedule');
test('teaching dates follow Shanghai entry date across weeks and years, avoiding long holidays',()=>{
 const {teachingCalendar}=require('../public/js/onboarding-virtual-runtime'),calendar=require('../public/js/work-calendar'),rest=date=>calendar.getDayInfo(date).kind==='rest';
 assert.equal(teachingCalendar('2026-12-04T12:00:00+08:00',rest).week,'2026-12-07');
 assert.equal(teachingCalendar('2026-12-11T12:00:00+08:00',rest).week,'2026-12-14');
 assert.equal(teachingCalendar('2026-12-31T12:00:00+08:00',rest).week,'2027-01-04');
 assert.equal(teachingCalendar('2026-12-06T16:01:00Z',rest).currentMonday,'2026-12-07');
 for(let n=0;n<730;n++){
  const reference=Date.parse('2026-01-01T02:00:00Z')+n*86400000,plan=teachingCalendar(reference,rest);
  assert.ok(plan.week>plan.currentMonday);assert.equal(new Date(plan.week+'T12:00:00Z').getUTCDay(),1);
  for(let d=0;d<3;d++){const date=new Date(Date.parse(plan.start+'T12:00:00Z')+d*86400000).toISOString().slice(0,10);assert.equal(rest(date),false);assert.ok(date>=plan.week&&date<new Date(Date.parse(plan.week+'T12:00:00Z')+7*86400000).toISOString().slice(0,10));}
 }
});
test('every step has an outside-frame restart without falsely completing the mandatory tutorial',()=>{
 const host=fs.readFileSync(path.join(__dirname,'../public/js/onboarding-virtual-host.js'),'utf8'),runtime=fs.readFileSync(path.join(__dirname,'../public/js/onboarding-virtual-runtime.js'),'utf8');
 assert.match(host,/卡住了？重新开始指引/);assert.match(host,/restart.onclick=.*nonce=crypto.randomUUID\(\)/);assert.doesNotMatch(runtime,/2026-12-03T10:00/);assert.doesNotMatch(runtime,/root.Date=class/);
 const restart=host.slice(host.indexOf('restart.onclick='),host.indexOf('function close()'));assert.doesNotMatch(restart,/complete\?\./);
});
test('tutorial retains real directory identities and projects but always starts with empty schedules',async()=>{
 const seed={teachers:[{id:'real-editor',name:'王文缘'}],contact:{userId:'real-contact',name:'陈泽松'},user:{id:'real-user'},projects:[{id:'rec-real',name:'实际项目',sourceIndex:9}]};
 const api=createApi({seed});assert.deepEqual(api.getState().internalPeople,seed.teachers);assert.deepEqual(api.getState().schedules,{});assert.equal(api.user.name,'陈泽松');assert.equal(api.project.id,'rec-real');assert.deepEqual((await (await api.fetch('/api/projects')).json()).projects,seed.projects);assert.equal(seed.teachers[0].name,'王文缘');
 const html=buildDocument('<head></head><script src="/js/project-catalog.js"></script>',{origin:'http://localhost:3475',nonce:'x',seed});assert.doesNotMatch(html,/src="\/js\/project-catalog.js"/);assert.match(html,/实际项目/);assert.match(html,/王文缘/);
});
test('free tutorial video creation respects the project the learner selected, not the latest project',async()=>{
 const projects=[{id:'rec-older',name:'已选项目',sourceIndex:1},{id:'rec-newest',name:'最新项目',sourceIndex:9}],api=createApi({seed:{projects}});
 const create=async project=>{const response=await api.fetch('/api/videos',{method:'POST',body:JSON.stringify({name:'自选视频',projectId:project.id,projectName:project.name})});return (await response.json()).video;};
 const a=await create(projects[0]),b=await create(projects[1]);assert.equal(a.projectId,'rec-older');assert.equal(b.projectId,'rec-newest');assert.notEqual(a.id,b.id);
 const result=await (await api.fetch('/api/videos?projectId=rec-older&query='+encodeURIComponent('自选'))).json();assert.equal(result.videos.length,1);assert.equal(result.videos[0].id,a.id);
});
test('virtual document reuses real assets but blocks network APIs/forms and real bootstrap',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8'),built=buildDocument(html,{origin:'http://127.0.0.1:3475',nonce:'test-nonce'});
 assert.match(built,/connect-src 'none'/);assert.match(built,/form-action 'none'/);assert.match(built,/onboarding-virtual-runtime\.js/);assert.match(built,/onboarding-virtual-boot\.js/);assert.doesNotMatch(built,/src="https:\/\//);assert.doesNotMatch(built,/src="\/js\/bootstrap\.js/);assert.ok(built.indexOf('onboarding-virtual-runtime.js')<built.indexOf('state-sync.js'));
 const host=fs.readFileSync(path.join(__dirname,'../public/js/onboarding-virtual-host.js'),'utf8');assert.match(host,/setAttribute\('sandbox','allow-scripts'\)/);assert.doesNotMatch(host,/allow-same-origin|allow-forms|allow-top-navigation/);assert.match(host,/event\.source!==frame\.contentWindow/);assert.match(host,/event\.data.nonce!==nonce/);
});
test('virtual storage and business changes exist only in the in-memory API; unsupported endpoints fail closed',async()=>{
 const first=memoryStorage(),second=memoryStorage();first.setItem('user','demo');assert.equal(second.getItem('user'),null);first.clear();assert.equal(first.length,0);
 const api=createApi({domain:()=>domain,rules:()=>rules,now:()=>Date.parse('2026-12-03T02:00:00Z')}),request=async(url,body)=>{const response=await api.fetch(url,body?{method:'POST',body:JSON.stringify(body)}:{});return {status:response.status,...await response.json()};};
 const asset=(await request('/api/videos',{name:'虚拟视频'})).video;const order=form.normalizeEntry({schemaVersion:2,taskType:'剪辑',projectId:api.project.id,projectName:api.project.name,startDate:'2026-12-07',endDate:'2026-12-07',contact:api.contact,items:[{productionType:'剪辑',videoName:asset.name,videoId:asset.id,productType:'剪辑',ruleId:'rule-2'}]});
 let result=await request('null/api/state/patch',{changes:[{path:['schedules','2026-12-07','demo-group','demo-editor_2026-12-07'],after:{exists:true,value:[order]}}],historyEntries:[{id:'h',content:'虚拟新增'}]});assert.equal(result.status,200);assert.equal(domain.tasks(result.state).size,1);assert.equal((await request('/api/videos?query='+encodeURIComponent(asset.name))).videos[0].initialOrderId,order.orderId);
 result=await request('/api/state/patch',{changes:[{path:['schedules','2026-12-07','demo-group','demo-editor_2026-12-07'],after:{exists:false}}]});assert.equal(domain.tasks(result.state).size,0);assert.equal((await request('/api/history')).history.length,1);assert.equal((await request('/api/unknown-dangerous-write',{delete:true})).status,403);
 assert.equal(createApi().getState()._revision,1);assert.equal(Object.keys(createApi().getState().videoCatalog).length,0);
});
