const crypto=require('node:crypto'),domain=require('../public/js/schedule-domain');
const clone=value=>JSON.parse(JSON.stringify(value||{}));
function reconcileCatalog(catalog,snapshot){
 const result=clone(catalog),active=new Map();
 const tasks=[...domain.tasks(snapshot).values()].sort((a,b)=>String(a.entry.createdAt).localeCompare(String(b.entry.createdAt))||a.entry.orderId.localeCompare(b.entry.orderId));
 for(const task of tasks)for(const item of task.entry.items||[]){const asset=result[item.videoId];if(!asset)continue;
  if(item.productionType==='剪辑'&&!active.has(asset.id))active.set(asset.id,{task,item});
  if(item.productionType==='修改'&&!asset.ruleId&&item.ruleId){asset.ruleId=item.ruleId;asset.productType=item.productType||'';}
  if(item.productionType==='修改'){const id=task.entry.orderId+':'+item.id;asset.revisionNumbers||={};asset.nextRevisionNumber=Math.max(Number(asset.nextRevisionNumber)||0,...Object.values(asset.revisionNumbers).map(Number),0);if(!asset.revisionNumbers[id])asset.revisionNumbers[id]=++asset.nextRevisionNumber;}
 }
 for(const asset of Object.values(result)){
  const initial=active.get(asset.id),previousOrder=asset.initialOrderId,previousPerson=asset.initialPersonId,previousCreated=asset.performanceOrigins?.[previousPerson]?.createdAt;
  for(const key of ['initialOrderId','initialItemId','initialPersonId','initialGrade','initialPoints','performanceOrigins'])delete asset[key];
  if(!initial)continue;
  const {task,item}=initial;asset.initialOrderId=task.entry.orderId;asset.initialItemId=item.id;asset.initialPersonId=previousOrder===task.entry.orderId&&(!previousCreated||previousCreated===task.entry.createdAt)?previousPerson||task.personId:task.personId;
  asset.initialGrade=item.grade||'';asset.initialPoints=Number(item.score||0);asset.ruleId=item.ruleId||'';asset.productType=item.productType||'';
  asset.performanceOrigins={[task.personId]:{createdAt:task.entry.createdAt}};
  if(asset.initialPersonId!==task.personId)asset.performanceOrigins[asset.initialPersonId]={createdAt:previousCreated||task.entry.createdAt};
 }
 return result;
}
function sameProject(video,id,name){const key=String(name||'').trim().normalize('NFC');return Boolean(id&&video.projectId===id)||Boolean(key&&String(video.projectName||'').trim().normalize('NFC')===key);}
function registerVideo(catalog,{name,projectId='',projectName='',creatorId='',matchesProject=sameProject}){
 name=String(name||'').trim().normalize('NFC');if(!name||name.length>120)throw Error('视频名称需为1至120字');if(!projectId&&!String(projectName).trim())throw Error('请先选择项目');
 const existing=Object.values(catalog).find(video=>!video.deletedAt&&matchesProject(video,projectId,projectName)&&domain.titleKey(video.name)===domain.titleKey(name));if(existing)return existing;
 const id='video_'+crypto.randomUUID();return catalog[id]={id,name,projectId,projectName,projectKey:projectId||'temporary:'+projectName,creatorId,createdAt:new Date().toISOString()};
}
function manageVideo(catalog,id,{actor,name,remove,snapshot}){
 const video=catalog[id];if(!video||video.deletedAt)throw Error('视频不存在或已删除');if(!actor?.id||(!actor.isPermissionAdmin&&video.creatorId!==actor.id))throw Error('只能管理自己新增的视频；早期无创建人记录请联系管理员');
 if([...domain.tasks(snapshot).values()].some(task=>task.entry.items.some(item=>(item.productionType==='拍摄'?item.shootingVideos||[]:[item]).some(value=>value.videoId===id))))throw Error('视频已被排班引用，不能直接修改或删除；请先调整或删除相关排班');
 if(remove)video.deletedAt=new Date().toISOString();else{name=String(name||'').trim().normalize('NFC');if(!name||name.length>120)throw Error('视频名称需为1至120字');if(Object.values(catalog).some(value=>value.id!==id&&!value.deletedAt&&sameProject(value,video.projectId,video.projectName)&&domain.titleKey(value.name)===domain.titleKey(name)))throw Error('该项目内已有同名视频');video.name=name;}
 return video;
}
function planVideoEdit(snapshot,id,{actor,name,ruleId,reason='',expectedVersion,now=new Date()}){
 const next=clone(snapshot),catalog=next.videoCatalog=reconcileCatalog(next.videoCatalog||{},next),video=catalog[id];
 if(!video||video.deletedAt)throw Error('视频不存在或已删除');
 const tasks=[...domain.tasks(next).values()].filter(t=>t.entry.items.some(i=>i.videoId===id||(i.shootingVideos||[]).some(v=>v.videoId===id)));
 const people=(next.internalPeople||[]).filter(p=>actor?.name&&domain.fullName(p.name)===actor.name.trim());
 const assigned=people.length===1&&tasks.some(t=>!t.external&&t.personId===people[0].id&&t.entry.taskType==='剪辑');
 if(!actor?.id||(!actor.isPermissionAdmin&&video.creatorId!==actor.id&&!assigned))throw Error('只能编辑自己新增的视频或本人负责的初稿；其他视频请联系管理员');
 if(expectedVersion!==undefined&&Number(expectedVersion)!==Number(video.metadataRevision||0))throw Error('视频信息已被更新，请重新打开后修改');
 name=String(name??video.name).trim().normalize('NFC');reason=String(reason||'').trim();
 if(!name||name.length>120)throw Error('视频名称需为1至120字');if(reason.length>200)throw Error('修改原因不能超过200字');
 if(Object.values(catalog).some(v=>v.id!==id&&!v.deletedAt&&sameProject(v,video.projectId,video.projectName)&&domain.titleKey(v.name)===domain.titleKey(name)))throw Error('该项目内已有同名视频');
 const rules=require('../public/js/score-rules'),selected=ruleId===undefined?video.ruleId||'':String(ruleId||''),rule=selected?rules.find(r=>r.id===selected):null;
 if(selected&&(!rule||rule.productType==='拍摄'||(rule.retired&&selected!==video.ruleId)))throw Error('请选择当前有效的制作内容');
 if(!selected&&video.ruleId)throw Error('请选择制作内容，不能清空已有评分规则');
 const changed=name!==video.name||(selected||'')!==(video.ruleId||'');
 if(!changed)return {state:next,video,edits:[],changed:false};
 const {frozenMonth}=require('./ledger-policy');
 for(const task of tasks){
  if(task.entry.schemaVersion!==2||task.entry.taskType==='拍摄')throw Error('该视频关联旧格式排班，请联系管理员核对');
  const month=task.entry.taskType==='修改'?task.start.slice(0,7):domain.monthOfOrder(task.entry);
  if(frozenMonth(month,now))throw Error('该视频关联已封账记录，不能直接修改，请联系管理员人工核对');
  if(task.entry.items.some(i=>i.videoId!==id&&domain.titleKey(i.videoName)===domain.titleKey(name)))throw Error('该视频已在该排期中存在');
 }
 const before={name:video.name,ruleId:video.ruleId||'',productType:video.productType||'',grade:video.initialGrade||'',score:video.initialPoints??null};
 video.name=name;if(rule){video.ruleId=rule.id;video.productType=rule.productType;}
 const stamp=new Date(now).toISOString(),edits=[];
 for(const task of tasks){
  const old=clone(task.entry);
  for(const item of task.entry.items)if(item.videoId===id){
   item.videoName=name;
   if(rule){Object.assign(item,{ruleId:rule.id,productType:rule.productType,difficulty:rule.difficulty,expectedTime:rule.hours||''});
    if(item.productionType==='剪辑'){
     if(selected!==before.ruleId){
      const score=require('../public/js/schedule-points').applies(task.start)?rule.score:rule.score*3/5;
      Object.assign(item,{grade:rule.grade,score,manualScore:false});
     }
    }
    else {item.referenceLocked=true;item.referenceOnly=true;}
   }
  }
  task.entry.updatedAt=stamp;task.entry.note=require('../public/js/structured-schedule').summary(task.entry);
  edits.push({...task,before:old});
 }
 const reconciled=reconcileCatalog(catalog,next);next.videoCatalog=reconciled;const result=reconciled[id];
 result.metadataRevision=Number(video.metadataRevision||0)+1;result.metadataEditedAt=stamp;
 result.metadataEdit={actor:actor.name||actor.id,reason,before,after:{name,ruleId:selected,productType:rule?.productType||video.productType||'',grade:rule?.grade||'',score:rule?.score??null}};
 return {state:next,video:result,edits,changed:true};
}
module.exports={reconcileCatalog,registerVideo,manageVideo,sameProject,planVideoEdit};
