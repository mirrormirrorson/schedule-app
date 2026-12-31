const test=require('node:test'),assert=require('node:assert/strict');
const editor=require('../public/js/structured-schedule'),domain=require('../public/js/schedule-domain');
const {performanceFields}=require('../lib/feishu-efficiency');
const rules=editor.RULES,active=rules.filter(r=>!r.retired);
test('seven current grades and exactly one new 7.5 SKU for each editing product',()=>{
 assert.equal(active.length,27);assert.equal(new Set(rules.map(r=>r.id)).size,rules.length);
 assert.deepEqual(Object.fromEntries(active.map(r=>[r.grade,r.score])),{F:2.5,E:5,D:7.5,C:10,B:15,A:20,S:30});
 for (const rule of active) {
   assert.equal(rule.score, {F:2.5,E:5,D:7.5,C:10,B:15,A:20,S:30}[rule.grade]);
   assert.doesNotMatch(rule.standard + rule.upgrade,/4\.5分SKU|B 档 9 分|6分档|E档3分|选6分/);
 }
 for(const type of ['剪辑','AE动效','AI类']){
  assert.equal(editor.selectableRules(type).filter(r=>r.score===7.5).length,1);
  assert.ok(editor.selectableRules(type).every(r=>!r.retired));
 }
});
test('old immutable grade snapshots remain readable and movable; copies use current grades',()=>{
 const old=editor.normalizeEntry({schemaVersion:2,taskType:'剪辑',orderId:'old',projectName:'项目',startDate:'2026-12-14',endDate:'2026-12-14',items:[{id:'item',productionType:'剪辑',videoName:'视频',productType:'剪辑',ruleId:'rule-4',grade:'D',score:3}]});
 assert.equal(old.items[0].grade,'D');assert.equal(old.items[0].score,3);
 assert.ok(editor.selectableRules('剪辑','rule-4').some(r=>r.id==='rule-4'));
 const state=e=>({internalPeople:[{id:'p',name:'老师'}],schedules:{'2026-12-14':{g:{['p_'+e.startDate]:[e]}}}});
 assert.doesNotThrow(()=>domain.validateTransition(state(old),state({...old,startDate:'2026-12-15',endDate:'2026-12-15'}),{rules}));
 const copy=editor.cloneForCopy(old);assert.equal(copy.items[0].ruleId,'rule-4-v2');assert.equal(copy.items[0].grade,'E');assert.equal(copy.items[0].score,5);
 assert.equal(editor.normalizeEntry({items:[{ruleId:'rule-2-v2'}]}).items[0].grade,'F');
});
test('new half-point and F-grade rows encode into the existing Feishu performance fields',()=>{
 for(const r of active.filter(r=>r.grade==='D'||r.grade==='F')){
  const fields=performanceFields('test',{schemaVersion:2,type:'剪辑',teacher:'老师',videoNames:['视频'],projectId:'recX',contact:'对接人',count:1,points:r.score,revisions:0,estimatedRevisionHours:0,grades:[r.grade],actions:[],start:'2026-12-14',end:'2026-12-14',createdAt:'2026-12-08T00:00:00Z',quantity:1,hours:3,ruleId:r.id},[]);
  assert.equal(fields['等级'],r.grade);assert.equal(fields['积分'],r.score);assert.equal(fields['制作内容'],r.content);
 }
});
