const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const d=require('../public/js/schedule-domain');
const base=value=>({schedules:{'2026-11-30':{a:{'p_2026-11-30':value}}}});
const leave=(state,day='2026-11-30')=>({...structuredClone(state),timeOff:{[d.weekFor(day)]:{['p_'+day]:true}}});
test('leave rejects legacy and structured occupancy in every group, including cross-week spans',()=>{
 for(const value of ['旧排班',[{note:'旧排班'}],[{kind:'structured-v1',orderId:'one',startDate:'2026-11-30',endDate:'2026-12-07',items:[]} ]]){
  const state=base(value);assert.throws(()=>d.validateTransition(state,leave(state)),/已有排期/);
  if(Array.isArray(value)&&value[0].kind)assert.throws(()=>d.validateTransition(state,leave(state,'2026-12-07')),/已有排期/);
 }
 const state=base('');state.schedules['2026-11-30'].other={'p_2026-11-30':[{note:'其他组'}]};
 assert.throws(()=>d.validateTransition(state,leave(state)),/已有排期/);
});
test('empty dates allow leave; atomic move/delete then leave succeeds; unrelated historical conflicts preserved',()=>{
 for(const empty of ['',[],null,{},[{note:''}]])assert.equal(d.validateTransition(base(empty),leave(base(empty))),true);
 const state=base([{note:'工作'}]),after=leave(state);delete after.schedules['2026-11-30'].a['p_2026-11-30'];
 assert.equal(d.validateTransition(state,after),true);
 const conflict=leave(state);assert.equal(d.validateTransition(conflict,structuredClone(conflict)),true);
 const cancelled=structuredClone(conflict);cancelled.timeOff={};assert.equal(d.validateTransition(conflict,cancelled),true);
});
test('UI interception happens before any mutation, history, save or render',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/schedule-core'),'utf8');
 const fn=source.slice(source.indexOf('function toggleTimeOffFromContext('),source.indexOf('async function searchDingTalkContacts'));
 const state=base([{kind:'structured-v1',orderId:'span',startDate:'2026-11-30',endDate:'2026-12-02',items:[]}]);
 const before=JSON.stringify(state),messages=[];
 const context={data:state,ScheduleDomain:d,requireScheduleWeekEdit:()=>true,skey:(id,day)=>id+'_'+day,alert:message=>messages.push(message)};
 vm.createContext(context);vm.runInContext(fn,context);context.toggleTimeOffFromContext({personId:'p',date:'2026-12-01',week:'2026-11-30'});
 assert.equal(messages.length,1);assert.match(messages[0],/换档期或者删除/);assert.equal(JSON.stringify(state),before);
});
test('server merge rechecks current occupancy even if stale browser thought cell was empty',()=>{
 const {applyChanges,normalizeChanges}=require('../server');
 const state=base([{kind:'structured-v1',orderId:'span',startDate:'2026-11-30',endDate:'2026-12-07',items:[]}]);
 const before=JSON.stringify(state);
 const change=normalizeChanges([{path:['timeOff','2026-12-07','p_2026-12-07'],before:{exists:false},after:{exists:true,value:{updatedBy:'测试'}}}]);
 assert.throws(()=>applyChanges(state,change),error=>error.scheduleValidation&&/已有排期/.test(error.message));
 assert.equal(JSON.stringify(state),before);
 const empty=leave(base(''));
 assert.throws(()=>applyChanges(empty,normalizeChanges([{path:['schedules','2026-11-30','a','p_2026-11-30'],before:{exists:true,value:''},after:{exists:true,value:[{note:'不能占用请假日'}]}}])),/已有排期/);
});
