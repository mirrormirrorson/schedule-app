const test=require('node:test'),assert=require('node:assert/strict'),policy=require('../public/js/rollout-policy');
const config={startDate:'2026-12-14'},state=(date,entry)=>({schedules:{'2026-12-07':{g:{['teacher_'+date]:[entry]}}}}),legacy={note:'旧排班原内容'};
test('cutover preserves old content verbatim; new dates require explicit conversion',()=>{
 const old=state('2026-12-07',legacy);assert.equal(policy.validateTransition(old,old,config),true);assert.equal(policy.validateTransition(old,state('2026-12-07',{note:'旧方式编辑'}),config),true);
 assert.throws(()=>policy.validateTransition(old,state('2026-12-14',legacy),config),error=>error.code==='NEW_FORM_REQUIRED');
 const converted={kind:'structured-v1',schemaVersion:2,orderId:'new',startDate:'2026-12-14',endDate:'2026-12-15',items:[]};assert.equal(policy.validateTransition(old,state('2026-12-14',converted),config),true);assert.throws(()=>policy.validateTransition({},state('2026-12-13',{...converted,startDate:'2026-12-13'}),config),/旧日期/);
});
test('old cross-boundary tasks remain old and cannot mint new performance points',()=>{
 const old={kind:'structured-v1',schemaVersion:2,orderId:'old',startDate:'2026-12-11',endDate:'2026-12-15',items:[]};assert.equal(policy.validateTransition(state('2026-12-11',old),state('2026-12-11',old),config),true);assert.equal(policy.countable(old,'2026-12-11',config),false);assert.equal(policy.countable({...old,startDate:'2026-12-14'},'2026-12-14',config),true);
});
test('preexisting later legacy rows remain readable without automatic rewriting',()=>{const old=state('2026-12-14',legacy);assert.equal(policy.validateTransition(old,old,config),true);assert.throws(()=>policy.validateTransition(old,state('2026-12-14',{note:'changed'}),config),/新版排班单/);assert.equal(policy.validateTransition({},state('2026-12-14',legacy),{}),true);});
test('old structured schema cannot bypass the new-form requirement or generate performance',()=>{const old={kind:'structured-v1',orderId:'old-v1',items:[]};assert.throws(()=>policy.validateTransition({},state('2026-12-14',old),config),error=>error.code==='NEW_FORM_REQUIRED');assert.equal(policy.countable(old,'2026-12-14',config),false);assert.equal(policy.validateTransition(state('2026-12-14',old),state('2026-12-14',old),config),true);});
