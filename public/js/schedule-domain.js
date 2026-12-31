(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.ScheduleDomain=api;})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 const DAY=86400000;
 const text=value=>String(value??'').trim();
 function titleKey(value){let name=text(value).normalize('NFKC');while(/^《.*》$/u.test(name))name=name.slice(1,-1).trim();return name.replace(/\s+/g,' ').toLocaleLowerCase();}
 function duplicateVideoName(entry){const seen=new Set();for(const item of entry.items||[])for(const video of item.productionType==='拍摄'?(item.shootingVideos||[]):[item]){const key=titleKey(video.videoName);if(!key)continue;if(seen.has(key))return text(video.videoName);seen.add(key);}return '';}
 function date(value){const str=text(value).slice(0,10),time=Date.parse(str+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(str)||Number.isNaN(time)||new Date(time).toISOString().slice(0,10)!==str)throw Error('无效排班日期');return str;}
 function addDays(value,count){return new Date(Date.parse(date(value)+'T00:00:00Z')+count*DAY).toISOString().slice(0,10);}
 function dates(start,end=start){start=date(start);end=date(end);const count=(Date.parse(end)-Date.parse(start))/DAY;if(count<0||count>365)throw Error('排班结束日期不能早于开始日期，且跨度不能超过一年');return Array.from({length:count+1},(_,i)=>addDays(start,i));}
 function range(entry,anchor){const start=date(entry.startDate||anchor),end=date(entry.endDate||start);dates(start,end);return {start,end};}
 function monthOfOrder(entry){const time=new Date(entry.createdAt);if(Number.isNaN(time.getTime()))throw Error('缺少下单时间');return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).format(time);}
 function fullName(name){const match=String(name||'').match(/[（(]([^）)]+)[）)]/);return text(match?match[1]:name).replace(/\s+/g,'');}
 function videoKey(entry,item){return text(entry.projectName).normalize('NFC')+'\u0000'+titleKey(item.videoName);}
 function initialKey(entry,item){return item.videoId?'id:'+item.videoId:'name:'+videoKey(entry,item);}
 function shanghaiToday(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));}
 function pastRemovals(before,after,now=new Date()){
  const today=shanghaiToday(now),old=tasks(before),next=tasks(after),removed=[];
  for(const [id,task]of old){if(task.start>=today)continue;const current=next.get(id);if(!current||task.entry.items.some(item=>!current.entry.items.some(value=>value.id===item.id)))removed.push({id,date:task.start,person:task.personName,project:task.entry.projectName});}
  const countLegacy=state=>{const counts=new Map();for(const groups of Object.values(state.schedules||{}))for(const cells of Object.values(groups||{}))for(const entries of Object.values(cells||{}))for(const entry of (Array.isArray(entries)?entries:[entries]))if(entry&&entry.kind!=='structured-v1'){const key=JSON.stringify(entry);counts.set(key,(counts.get(key)||0)+1);}return counts;};
  const beforeCounts=countLegacy(before),afterCounts=countLegacy(after);
  for(const [week,groups]of Object.entries(before.schedules||{}))for(const [group,cells]of Object.entries(groups||{}))for(const [key,entries]of Object.entries(cells||{})){const match=/^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);if(!match||match[2]>=today)continue;const current=after.schedules?.[week]?.[group]?.[key]||[];for(const entry of (Array.isArray(entries)?entries:[entries]))if(entry&&entry.kind!=='structured-v1'&&!current.some?.(value=>JSON.stringify(value)===JSON.stringify(entry))&&(afterCounts.get(JSON.stringify(entry))||0)<(beforeCounts.get(JSON.stringify(entry))||0))removed.push({id:key,date:match[2],person:match[1],project:entry.note||''});}
  return removed;
 }
 function hours(item,rules=[]){
  if(item.productionType==='修改')return Number(item.expectedHours)>0?Number(item.expectedHours):null;
  const rule=rules.find(rule=>rule.id===item.ruleId);if(!rule)return null;
  const raw=String(item.productionType==='拍摄'?rule.duration:rule.hours||'');
  const numbers=(raw.match(/\d+(?:\.\d+)?/g)||[]).map(Number);return numbers.length?Math.max(...numbers):null;
 }
 function taskHours(entry,rules=[]){let total=0,unknown=0;for(const item of entry.items||[]){const value=hours(item,rules);if(value===null)unknown++;else total+=value;}return {hours:total,unknown};}
 function allocation(entry,anchor,rules=[],occupied={}){
  const span=range(entry,anchor),list=dates(span.start,span.end),estimate=taskHours(entry,rules);let remaining=estimate.hours;
  const days=list.map((day,index)=>{const existing=Number(occupied[day]||0),available=Math.max(0,7.5-existing);const draft=index===list.length-1?remaining:Math.min(remaining,available);remaining=Math.max(0,remaining-draft);return {date:day,existing,draft,remaining:Math.max(0,7.5-existing-draft),over:Math.max(0,existing+draft-7.5)};});
  return {days,total:estimate.hours,unknown:estimate.unknown,over:days.reduce((sum,day)=>sum+day.over,0)};
 }
 function tasks(state){
  const result=new Map();const people=[...(state.internalPeople||[]),...(state.externalPeople||[]),...Object.values(state.weekPeople||{}).flat()];
  for(const [week,groups]of Object.entries(state.schedules||{}))for(const [group,cells]of Object.entries(groups||{}))for(const [key,entries]of Object.entries(cells||{})){
   const match=/^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);if(!match||!Array.isArray(entries))continue;
   entries.forEach((entry,index)=>{if(entry?.kind!=='structured-v1'||!entry.orderId)return;if(result.has(entry.orderId))throw Error('同一排班任务被重复存储，请刷新后检查');const person=people.find(person=>person.id===match[1]);result.set(entry.orderId,{entry,personId:match[1],personName:person?.name||match[1],external:Boolean(entry.external||person?._cat==='external'||(state.externalPeople||[]).some(p=>p.id===match[1])),date:match[2],week,group,index,...range(entry,match[2])});});
  }return result;
 }
 function occupiedOn(state,personId,day){
  day=date(day);
  const present=value=>Array.isArray(value)?value.some(present):typeof value==='string'?Boolean(value.trim()):Boolean(value&&typeof value==='object'&&(value.kind==='structured-v1'||text(value.text)||text(value.note)||text(value.content)));
  for(const groups of Object.values(state.schedules||{}))for(const cells of Object.values(groups||{}))if(present(cells?.[personId+'_'+day]))return true;
  return [...tasks(state).values()].some(task=>task.personId===personId&&task.start<=day&&task.end>=day);
 }
 function pointPolicy() {return typeof module==='object'&&module.exports?require('./schedule-points'):globalThis.SchedulePoints;}
 function validateTransition(before,after,options={}){
  const rollout=typeof module==='object'&&module.exports?require('./rollout-policy'):globalThis.ScheduleRolloutPolicy;rollout?.validateTransition(before,after,options.rollout);
  for(const [week,cells]of Object.entries(after.timeOff||{}))for(const [key,value]of Object.entries(cells||{})){
   if(!value)continue;
   const match=/^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);
   if(!match)continue;
   if(occupiedOn(after,match[1],match[2])&&(!before.timeOff?.[week]?.[key]||!occupiedOn(before,match[1],match[2])))throw Error('该老师已有排期，请先给排期换档期或者删除排期，再设置请假（跨天排期也算占用）');
  }
  const previous=tasks(before),next=tasks(after),drafts=new Map();
  for(const task of next.values())for(const item of task.entry.items||[])if(item.productionType==='剪辑'){const key=initialKey(task.entry,item);if(!drafts.has(key))drafts.set(key,[]);drafts.get(key).push({task,item});}
  for(const task of next.values()){
   // A newly-copied legacy block must not bypass the same-video initial-order guard.
   if(task.entry.schemaVersion!==2)for(const item of task.entry.items||[]){if(item.productionType!=='剪辑')continue;const owners=drafts.get(initialKey(task.entry,item))||[],oldTask=previous.get(task.entry.orderId),oldItem=oldTask?.entry.items.find(value=>value.id===item.id);if(owners.length>1&&(!oldItem||oldItem.productionType!=='剪辑'||initialKey(oldTask.entry,oldItem)!==initialKey(task.entry,item)))throw Error('一个视频只能下一次剪辑单，请下修改单；跨天请拉长原排班块');}
   if(task.entry.schemaVersion!==2)continue;
   const old=previous.get(task.entry.orderId);if(old&&old.entry.createdAt!==task.entry.createdAt)throw Error('下单时间和制作老师的绩效月份不能随编辑更改');
   if(!['剪辑','拍摄','修改'].includes(task.entry.taskType))throw Error('请选择制作类型');
   if(!task.entry.items?.length||task.entry.items.some(item=>item.productionType!==task.entry.taskType))throw Error('一张排班单只能包含同一种制作类型');
   const itemIds=task.entry.items.map(item=>item.id);
   if(itemIds.some(id=>!id)||new Set(itemIds).size!==itemIds.length)throw Error('视频明细标识重复或缺失，请刷新后重试');
   if((!old||JSON.stringify(old.entry.items)!==JSON.stringify(task.entry.items))&&duplicateVideoName(task.entry))throw Error('该视频已在该排期中存在');
   if(task.entry.taskType==='拍摄'&&task.entry.items.length!==1)throw Error('一张拍摄单只能包含一个拍摄批次');
   if(old&&old.entry.schemaVersion===2&&old.entry.taskType!==task.entry.taskType)throw Error('已保存排班单不能直接更改制作类型，请新建对应单据');
   for(const day of dates(task.start,task.end))if(after.timeOff?.[weekFor(day)]?.[task.personId+'_'+day]&&(!old||old.personId!==task.personId||day<old.start||day>old.end))throw Error('跨天排班包含请假日期，请先调整日期或取消请假');
   for(const item of task.entry.items){
    if(!titleKey(item.videoName)&&item.productionType!=='拍摄')throw Error('请填写视频名称');
    if(!task.external&&item.productionType==='修改'&&!(Number(item.expectedHours)>0))throw Error('请填写预计修改时间');
    if(item.productionType==='拍摄'){const count=Number(item.shootingQuantity??item.shootingVideos?.length??1);if(!Number.isSafeInteger(count)||count<1||count>10000)throw Error('请填写有效拍摄条数');}
    if(!task.external&&options.videos&&item.productionType!=='拍摄'){
     const videos=item.productionType==='拍摄'?(item.shootingVideos||[]):[item];
     if(!videos.length)throw Error('请填写拍摄视频');
     for(const video of videos){const asset=options.videos[video.videoId];if(!asset||asset.deletedAt||titleKey(asset.name)!==titleKey(video.videoName)||text(asset.projectName).normalize('NFC')!==text(task.entry.projectName).normalize('NFC'))throw Error('视频与项目关联无效，请重新选择视频');
      if(item.productionType==='修改'&&item.referenceOnly&&!old?.entry.items.some(value=>value.id===item.id)&&!asset.ruleId&&!(options.rules||[]).some(rule=>rule.id===item.ruleId&&rule.productType!=='拍摄'))throw Error('新视频请先补齐产品类型和制作内容');
      if(item.productionType==='修改'&&asset.ruleId&&(!old?.entry.items.some(value=>value.id===item.id)||JSON.stringify(old.entry.items.find(value=>value.id===item.id))!==JSON.stringify(item))&&(item.ruleId!==asset.ruleId||item.productType!==asset.productType))throw Error('已有视频的产品类型和制作内容不能修改，请重新选择该视频自动关联');
     }
     if(item.productionType==='剪辑'){const asset=options.videos[item.videoId];if(asset?.initialOrderId&&next.has(asset.initialOrderId)&&(asset.initialGrade!==item.grade||Number(asset.initialPoints)!==Number(item.score)||asset.ruleId!==item.ruleId))throw Error('视频初稿评分已锁定，不能通过删除明细后重加绕过');}
    }
    if(!task.external&&item.productionType!=='修改'&&options.rules){
     const rule=options.rules.find(rule=>rule.id===item.ruleId);
     // Existing snapshots keep their original tariff. Copying, substituting or
     // transferring an external order cannot inherit that exception.
     const saved=!old?.external&&old?.entry.items.find(i=>i.id===item.id);
     const unchanged=saved&&['productionType','ruleId','videoId','grade','score','productType'].every(k=>saved[k]===item[k]);
     const score=rule&&!rule.retired&&pointPolicy()?.applies(task.start)===false?rule.score*3/5:rule?.score;
     if(!unchanged&&(!rule||rule.grade!==item.grade||Number(score)!==Number(item.score)))throw Error('评分须按制作内容规则计算');
    }
    if(item.productionType!=='剪辑')continue;
    const owners=drafts.get(initialKey(task.entry,item))||[];
    const oldItem=old?.entry.items.find(candidate=>candidate.id===item.id);
    if(owners.length>1&&(!oldItem||oldItem.productionType!=='剪辑'||initialKey(old.entry,oldItem)!==initialKey(task.entry,item)))throw Error('一个视频只能下一次剪辑单，请下修改单；跨天请拉长原排班块');
    if(oldItem&&(videoKey(old.entry,oldItem)!==videoKey(task.entry,item)||oldItem.videoId!==item.videoId))throw Error('已下初稿的视频和项目不能替换，请作废后重新下单');
    const canonical=owners.slice().sort((a,b)=>String(a.task.entry.createdAt).localeCompare(String(b.task.entry.createdAt))||a.task.entry.orderId.localeCompare(b.task.entry.orderId))[0];
    if(canonical&&owners.length>1&&(canonical.item.ruleId!==item.ruleId||canonical.item.grade!==item.grade||Number(canonical.item.score)!==Number(item.score)))throw Error('同一视频的评分须保持一致，请沿用已有视频的制作内容');
    if(oldItem&&oldItem.ruleId&&(oldItem.ruleId!==item.ruleId||Number(oldItem.score)!==Number(item.score)||oldItem.grade!==item.grade))throw Error('初稿等级和分数已锁定，不能直接修改');
   }
  }return true;
 }
 function weekFor(value){const day=new Date(date(value)+'T00:00:00Z').getUTCDay();return addDays(value,-((day+6)%7));}
 function workload(state,personId,excludeOrderId,rules=[]){
  const occupied={},unknown={};
  const list=[...tasks(state).values()].filter(task=>task.personId===personId&&task.entry.orderId!==excludeOrderId).sort((a,b)=>a.start.localeCompare(b.start)||a.entry.orderId.localeCompare(b.entry.orderId));
  for(const task of list){const estimate=allocation(task.entry,task.date,rules,occupied);for(const day of estimate.days){occupied[day.date]=(occupied[day.date]||0)+day.draft;if(estimate.unknown)unknown[day.date]=true;}}
  for(const groups of Object.values(state.schedules||{}))for(const cells of Object.values(groups||{}))for(const [key,value] of Object.entries(cells||{})){const match=/^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);if(match?.[1]!==personId)continue;const entries=Array.isArray(value)?value:[value];if(entries.some(entry=>entry&&entry.kind!=='structured-v1'))unknown[match[2]]=true;}
  return {occupied,unknown};
 }
 function rowData(state,rules=[]){
  const rows=[];for(const task of tasks(state).values()){
   const rollout=typeof module==='object'&&module.exports?require('./rollout-policy'):globalThis.ScheduleRolloutPolicy;if(rollout&&!rollout.countable(task.entry,task.date))continue;
   if(task.external||!(state.internalPeople||[]).some(p=>p.id===task.personId)||task.entry.schemaVersion!==2)continue;
   const {entry}=task,month=monthOfOrder(entry),base={taskId:entry.orderId,teacher:fullName(task.personName),month,start:task.start,end:task.end,projectId:entry.projectId,projectName:entry.projectName,contact:entry.contact?.name||'',department:entry.contact?.departmentPath||entry.contact?.department||'',type:entry.taskType,createdAt:entry.createdAt};
   const items=entry.taskType==='拍摄'?[entry.items[0]]:entry.items;
   for(const item of items){const shooting=entry.taskType==='拍摄',videos=shooting?(item.shootingVideos||[item]):[item];rows.push({...base,id:entry.orderId+':'+(shooting?'shooting':item.id),videoIds:shooting?[]:videos.map(video=>video.videoId),videoNames:shooting?[]:videos.map(video=>video.videoName),quantity:shooting?(item.shootingQuantity||item.shootingVideos?.length||1):videos.length,ruleId:item.ruleId||'',grade:item.grade||'',points:entry.taskType==='修改'&&pointPolicy()?.applies(task.start)?pointPolicy().itemPoints(item):Number(item.score||0),hours:hours(item,rules),revisions:entry.taskType==='修改'?1:0});}
  }return rows;
 }
 return {titleKey,duplicateVideoName,date,addDays,dates,range,monthOfOrder,fullName,videoKey,initialKey,shanghaiToday,pastRemovals,hours,taskHours,allocation,tasks,weekFor,occupiedOn,validateTransition,rowData,workload};
});
