const test=require('node:test'),assert=require('node:assert/strict');
const {definitions,choice}=require('../lib/performance-choice-fields');
const rules=require('../public/js/score-rules');
const {performanceFields}=require('../lib/feishu-efficiency');
test('all score rules fit one canonical single-select option and labels are not duplicated',()=>{
 for(const field of definitions){assert.equal(field.type,'select');assert.equal(field.multiple,false);assert.equal(new Set(field.options.map(option=>option.name)).size,field.options.length);}
 for(const rule of rules){assert.equal(choice('制作内容',rule.content),rule.content);assert.equal(choice('难度分级',rule.difficulty),rule.difficulty);assert.equal(choice('等级',rule.grade),rule.grade);}
 assert.deepEqual(definitions.find(field=>field.name==='等级').options.map(option=>option.name),['S','A','B','C','D','E','F']);
});
test('empty selections stay empty, multiple or unknown values never become new fake options',()=>{
 assert.equal(choice('等级',[]),null);assert.equal(choice('制作内容',undefined),null);assert.equal(choice('等级',['B','B']),'B');
 assert.throws(()=>choice('等级',['B','C']),/单选/);assert.throws(()=>choice('等级','B、C'),/固定选项/);
 assert.throws(()=>choice('制作内容','任意新类型'),/固定选项/);
});
test('revision sync leaves difficulty, content and grade blank instead of adding an empty option',()=>{
 const fields=performanceFields('id',{schemaVersion:2,type:'修改',teacher:'王文缘',videoNames:['片名'],projectId:'recX',contact:'对接人',count:0,points:0,revisions:1,estimatedRevisionHours:.5,grades:[],actions:[],start:'2026-11-30',end:'2026-11-30',createdAt:'2026-11-30T00:00:00Z',quantity:1,hours:.5,ruleId:''},[]);
 assert.equal(fields['制作内容'],null);assert.equal(fields['难度分级'],null);assert.equal(fields['等级'],null);assert.equal(fields['积分'],0);
});
