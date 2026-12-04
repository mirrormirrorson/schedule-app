const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','public/js',name+'.js'),'utf8');
test('performance notices explicitly identify production teachers without changing feedback values',()=>{
 assert.match(read('rollout-ui'),/排班会关联制作老师的绩效/);
 const guide=read('onboarding-tour');assert.match(guide,/排班关联制作老师的绩效！/);assert.match(guide,/保存会同步制作老师的绩效/);
 assert.match(read('schedule-core'),/这个排班关联到制作老师的绩效，是否删除/);
 const support=read('user-support');assert.match(support,/<option value="绩效与同步">制作老师的绩效与同步<\/option>/);assert.match(support,/row.category==='绩效与同步'\?'制作老师的绩效与同步':row.category/);
});
