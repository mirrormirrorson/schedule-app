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
module.exports={reconcileCatalog,registerVideo,manageVideo,sameProject};
