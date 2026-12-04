const test=require('node:test'),assert=require('node:assert/strict'),d=require('../public/js/schedule-domain');
const make=(id,date='2026-12-01',type='剪辑',videoId='v',name='视频')=>({kind:'structured-v1',schemaVersion:2,orderId:id,taskType:type,projectId:'p',projectName:'项目',createdAt:'2026-11-30T01:00:00Z',startDate:date,endDate:date,items:[{id:'i',videoId,videoName:name,productionType:type,expectedHours:.5,ruleId:'rule-2',grade:'E',score:1.5}]});
const state=entries=>({internalPeople:[{id:'p',name:'老师'}],schedules:{'2026-11-30':{g:{'p_2026-12-01':entries}}}});
test('editing uniqueness spans teachers and weeks; revisions are independent while moves/resizes remain valid',()=>{
 const before=state([make('a')]),after=structuredClone(before);after.schedules['2026-12-07']={g:{'other_2026-12-08':[make('b','2026-12-08')]}};assert.throws(()=>d.validateTransition(before,after),/只能下一次剪辑单/);
 after.schedules['2026-12-07'].g['other_2026-12-08']=[make('b','2026-12-08','修改')];assert.equal(d.validateTransition(before,after),true);
 const moved=state([make('a')]);moved.schedules['2026-11-30'].g['p_2026-12-01'][0].endDate='2026-12-04';assert.equal(d.validateTransition(before,moved),true);
 const unrelated=state([make('a'),make('new','2026-12-01','剪辑','different')]);assert.equal(d.validateTransition(before,unrelated),true);
});
test('past removal catches yesterday, cross-day tasks, item removal and legacy blocks but not moves or roster removal',()=>{
 const now=new Date('2026-12-02T00:00:00Z'),before=state([make('a')]);assert.equal(d.pastRemovals(before,state([]),now).length,1);
 const spanning=state([make('a')]);spanning.schedules['2026-11-30'].g['p_2026-12-01'][0].endDate='2026-12-04';assert.equal(d.pastRemovals(spanning,state([]),now).length,1);
 const moved=state([make('a','2026-12-03')]);assert.equal(d.pastRemovals(before,moved,now).length,0);
 const roster=structuredClone(before);roster.internalPeople=[];assert.equal(d.pastRemovals(before,roster,now).length,0);
 const two=state([make('a')]);two.schedules['2026-11-30'].g['p_2026-12-01'][0].items.push({...two.schedules['2026-11-30'].g['p_2026-12-01'][0].items[0],id:'2',videoId:'other'});assert.equal(d.pastRemovals(two,before,now).length,1);
 assert.equal(d.pastRemovals(state([{note:'旧排期'}]),state([]),now).length,1);
});
test('Shanghai midnight defines past days, today/future deletion does not require the past warning',()=>{
 const current=state([make('a','2026-12-02')]);assert.equal(d.pastRemovals(current,state([]),new Date('2026-12-02T15:59:59Z')).length,0);assert.equal(d.pastRemovals(current,state([]),new Date('2026-12-02T16:00:00Z')).length,1);
 assert.equal(d.pastRemovals(state([make('future','2026-12-05')]),state([]),new Date('2026-12-02T00:00:00Z')).length,0);
});

test('new legacy-schema copies cannot bypass initial uniqueness; unchanged historical rows remain readable',()=>{
 const entry=make('a');delete entry.schemaVersion;const before=state([entry]);const copied={...structuredClone(entry),orderId:'copied',items:entry.items.map(item=>({...item,id:'new-item'}))};assert.throws(()=>d.validateTransition(before,state([entry,copied])),/只能下一次剪辑单/);assert.equal(d.validateTransition(before,before),true);
});
