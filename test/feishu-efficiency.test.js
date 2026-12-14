const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { FeishuEfficiencySync, summarizeEfficiency, performanceFields, bookTitle } = require('../lib/feishu-efficiency');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(),'video-efficiency-'));
const item = { id:'i1',videoId:'v1',videoName:'同一条视频',productionType:'剪辑',ruleId:'rule-7',score:9,grade:'B',expectedTime:'6-8小时' };
const order = (id,items,date='2026-11-24') => ({kind:'structured-v1',orderId:id,projectId:'p',projectName:'项目',createdAt:date,items});
const state = () => ({internalPeople:[{id:'a',name:'老师甲'},{id:'b',name:'老师乙'}],schedules:{'2026-11-23':{g:{'a_2026-11-24':[order('o1',[item])],'b_2026-11-25':[order('o2',[{...item,id:'i2',productionType:'修改',expectedHours:.5,actualHours:.75,score:18,remark:'修正字幕'}],'2026-11-25')]}}}});
test('tidied performance payload never recreates removed fields or overwrites linked department and manual fields',()=>{
 const row={teacher:'梳子（张颖蕙）',videoNames:['222','《已有书名号》'],videoName:'ignored',projectId:'recVerified',contact:'对接人',count:1,revisions:0,points:9,estimatedRevisionHours:0,grades:['B'],actions:[]};
 const fields=performanceFields('stable-id',row,[]);
 assert.equal(fields['执行人'],'张颖蕙');assert.equal(fields['视频名称'],'《222》\n《已有书名号》');assert.deepEqual(fields['所属项目'],[{id:'recVerified'}]);
 for(const removed of ['月份','老师','项目名称','公司所有项目','制作预计时间','所属部门','备注','实际修改时长','修改凭证'])assert.equal(Object.hasOwn(fields,removed),false,removed);
 assert.equal(Number.isInteger(fields['制作次数']),true);assert.equal(Number.isInteger(fields['修改次数']),true);
 assert.equal(bookTitle(bookTitle('标题')),bookTitle('标题'));assert.equal(bookTitle(''), '');
});
test('v2 performance follows a stable task-video identity and explicit dates without overwriting manual table fields',async()=>{
 const sync=new FeishuEfficiencySync({directory:temp(),now:()=>new Date('2026-12-01T00:00:00Z'),runner:async()=>({})});
 const video=sync.registerVideo({name:item.videoName,projectId:'p',projectName:'项目'});
 const entry={...order('task',[{...item,videoId:video.id}]),schemaVersion:2,taskType:'剪辑',startDate:'2026-11-30',endDate:'2026-12-01'};
 const snapshot={internalPeople:[{id:'a',name:'涂涂（涂玉铉）'}],schedules:{'2026-11-30':{g:{'a_2026-11-30':[entry]}}}};
 const first=Object.values(summarizeEfficiency(snapshot))[0];
 entry.endDate='2026-12-02';const moved=Object.values(summarizeEfficiency(snapshot))[0];
 assert.equal(first.key,moved.key);assert.equal(moved.month,'2026-11');assert.equal(moved.points,9);
 const writes=[];sync.write=async(table,fields)=>{writes.push({table,fields});return 'remote';};
 await sync.deliver(moved.key,{entry:moved});const fields=writes.at(-1).fields;
 assert.equal(fields['执行人'],'涂玉铉');assert.equal(fields['预计完成时间'],'2026-12-02 00:00:00');assert.equal(Object.hasOwn(fields,'备注'),false);assert.equal(Object.hasOwn(fields,'实际修改时长'),false);sync.close();
});
test('one monthly teacher-video row, cross-teacher revisions share video without earning initial points',()=>{
 const rows=Object.values(summarizeEfficiency(state()));
 assert.equal(rows.length,2);
 assert.equal(rows.find(r=>r.teacher==='老师甲').points,9);
 const revision=rows.find(r=>r.teacher==='老师乙');
 assert.equal(revision.points,0);assert.equal(revision.revisions,1);assert.equal(revision.actualRevisionHours,.75);assert.equal(revision.videoId,'v1');
 const snapshot=state(); snapshot.schedules['2026-11-23'].g['a_2026-11-24'].push(order('o3',[{...item,id:'i3',productionType:'修改',expectedHours:1}]));
 assert.equal(Object.values(summarizeEfficiency(snapshot)).length,2);
 assert.equal(Object.values(summarizeEfficiency(snapshot)).find(r=>r.teacher==='老师甲').revisions,1);
});
test('a reused initial video cannot award draft points a second time',()=>{
 const snapshot=state();snapshot.schedules['2026-11-23'].g['b_2026-11-25'].push(order('o4',[{...item,id:'i4'}],'2026-11-26'));
 assert.equal(Object.values(summarizeEfficiency(snapshot)).reduce((n,r)=>n+r.points,0),9);
});

test('five shooting video names produce one performance row and link all videos without multiplying points',async()=>{
 const sync=new FeishuEfficiencySync({directory:temp(),now:()=>new Date('2026-12-01T00:00:00Z'),runner:async()=>({})});
 const videos=Array.from({length:5},(_,i)=>sync.registerVideo({name:'拍摄'+i,projectId:'p',projectName:'项目'}));
 const shooting={...item,id:'shoot1',productionType:'拍摄',ruleId:'rule-24',score:6,shootingVideos:videos.map(v=>({videoId:v.id,videoName:v.name}))};
 const snapshot={internalPeople:[{id:'a',name:'老师甲'}],schedules:{'2026-11-23':{g:{'a_2026-11-24':[order('shoot-order',[shooting])]}}}};
 const rows=Object.values(summarizeEfficiency(snapshot));assert.equal(rows.length,1);assert.equal(rows[0].points,6);assert.equal(rows[0].videoName.split('\n').length,5);
 const writes=[];sync.write=async(table,fields)=>{writes.push({table,fields});return 'record-'+writes.length;};
 await sync.deliver(rows[0].key,{entry:rows[0]});
 const fields=writes.at(-1).fields;assert.equal(fields['视频'].length,5);assert.equal(fields['积分'],6);assert.equal(fields['制作次数'],1);assert.equal(fields['视频名称'],'《拍摄0》\n《拍摄1》\n《拍摄2》\n《拍摄3》\n《拍摄4》');
 shooting.shootingVideos.pop();const updated=Object.values(summarizeEfficiency(snapshot));assert.equal(updated[0].key,rows[0].key);assert.equal(updated[0].videoIds.length,4);sync.close();
});
test('catalog identity is stable within project and separate across projects; only two test tables writable',async()=>{
 const sync=new FeishuEfficiencySync({directory:temp(),runner:async()=>({})});
 const first=sync.registerVideo({name:'视频',projectId:'p',projectName:'项目'});
 assert.equal(sync.registerVideo({name:'视频',projectId:'p',projectName:'项目'}).id,first.id);
 assert.notEqual(sync.registerVideo({name:'视频',projectId:'q',projectName:'另一个项目'}).id,first.id);
 await assert.rejects(sync.write('tblLWwzeyED9aFEY',{}),/allowlisted/);
 await assert.rejects(sync.write('tbljxPVA82jCVBYX',{}),/allowlisted/);
 assert.throws(()=>sync.saveEvidence(Buffer.from('x'),'run.exe'),/支持/);
 const file=sync.saveEvidence(Buffer.from('test'),'test.pdf'); assert.ok(file.id);assert.equal(sync.state.files[file.id].size,4);sync.close();
});

test('project record aliases reuse existing videos without rewriting historical identities',()=>{
 const sync=new FeishuEfficiencySync({directory:temp(),runner:async()=>({})});
 const video=sync.registerVideo({name:'已有视频',projectId:'old',projectName:'同一项目'});
 sync.state.projects=[{id:'new',name:'同一项目'},{id:'other',name:'其他项目'}];
 assert.equal(sync.searchVideos({projectId:'new',projectName:'同一项目'})[0].id,video.id);
 assert.equal(sync.registerVideo({name:'已有视频',projectId:'new',projectName:'同一项目'}).id,video.id);
 assert.equal(video.projectId,'old');assert.equal(Object.keys(sync.state.videos).length,1);
 assert.equal(sync.searchVideos({projectId:'other',projectName:'同一项目'}).length,0);
 assert.equal(sync.sameProject(video,'new','同一项目'),true);sync.close();
});
