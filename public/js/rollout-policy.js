(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ScheduleRolloutPolicy=api;})(typeof window==='undefined'?null:window,function(){
 function config(){if(typeof window!=='undefined'&&window.ScheduleVirtualTutorial)return {};return typeof window!=='undefined'?window.ScheduleRolloutConfig||{}:{startDate:process.env.SCHEDULE_V2_START_DATE||''};}
 function active(value=config()){return /^\d{4}-\d{2}-\d{2}$/.test(value.startDate||'');}
 function isNew(day,value=config()){return !active(value)||String(day)>=value.startDate;}
 function countable(entry,day,value=config()){return !active(value)||entry.schemaVersion===2&&String(entry.startDate||day)>=value.startDate;}
 function entries(state){const list=[];for(const [week,groups]of Object.entries(state.schedules||{}))for(const [group,cells]of Object.entries(groups||{}))for(const [key,values]of Object.entries(cells||{})){const match=/^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);if(match&&Array.isArray(values))values.forEach(entry=>list.push({week,group,key,date:match[2],entry}));}return list;}
 function validateTransition(before,after,value=config()){
  if(!active(value))return true;const previous=entries(before),oldIds=new Map(previous.filter(t=>t.entry.orderId).map(t=>[t.entry.orderId,t]));
  for(const item of entries(after)){
   const structured=item.entry.kind==='structured-v1',old=oldIds.get(item.entry.orderId);
   if(structured&&isNew(item.date,value)&&item.entry.schemaVersion!==2&&(!old||old.key!==item.key||old.group!==item.group||JSON.stringify(old.entry)!==JSON.stringify(item.entry))){const error=Error('新版日期需补齐新版排班信息，旧结构不能直接计入制作老师的新版绩效');error.code='NEW_FORM_REQUIRED';throw error;}
   if(!structured&&isNew(item.date,value)&&!previous.some(p=>p.group===item.group&&p.key===item.key&&JSON.stringify(p.entry)===JSON.stringify(item.entry))){const error=Error('12月14日起请填写新版排班单；旧单移入新版日期需补齐信息，取消则保留原单');error.code='NEW_FORM_REQUIRED';throw error;}
   if(structured&&!isNew(item.entry.startDate||item.date,value)&&(!old||isNew(old.entry.startDate||old.date,value)))throw Error('12月13日及以前沿用旧排班方式，不能把制作老师的新版绩效单倒填到旧日期');
  }return true;
 }
 return {config,active,isNew,countable,entries,validateTransition};
});
