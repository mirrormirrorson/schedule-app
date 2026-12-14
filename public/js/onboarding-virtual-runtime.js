// Opaque-origin tutorial runtime: all business APIs and storage are in this frame's memory.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else api.install(root,root.__VIRTUAL_TOUR_CONFIG);})(typeof window==='undefined'?null:window,function(){
 const clone=value=>JSON.parse(JSON.stringify(value));
 function teachingCalendar(reference=Date.now(),isRest=date=>[0,6].includes(new Date(date+'T12:00:00Z').getUTCDay())){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(reference)),part=type=>parts.find(item=>item.type===type).value;
  const today=part('year')+'-'+part('month')+'-'+part('day'),base=new Date(today+'T12:00:00Z'),day=base.getUTCDay(),add=(date,n)=>new Date(Date.parse(date+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
  const currentMonday=add(today,-((day+6)%7)),nextMonday=add(currentMonday,7);
  for(let offset=0;offset<12;offset++){const week=add(nextMonday,offset*7);for(let n=0;n<=4;n++){const start=add(week,n);if([0,1,2].every(delta=>!isRest(add(start,delta))))return {today,currentMonday,week,start};}}
  throw Error('未找到适合练习的工作周，请重新开始指引');
 }
 function memoryStorage(){const map=new Map();return {get length(){return map.size;},key:index=>[...map.keys()][index]??null,getItem:key=>map.get(String(key))??null,setItem:(key,value)=>map.set(String(key),String(value)),removeItem:key=>map.delete(String(key)),clear:()=>map.clear()};}
 function createApi({now=()=>Date.now(),domain=()=>globalThis.ScheduleDomain,rules=()=>globalThis.ScheduleScoreRules,seed}={}){
  const contact=clone(seed?.contact||{userId:'demo-contact',name:'教学用户',department:'示例小组',departmentPath:'运营一部-示例小组',thirdDepartment:'示例小组'}),user={id:seed?.user?.id||'demo-user',name:contact.name,directoryPerson:contact,isPermissionAdmin:false,permissions:{canScoreRadar:false,canManageRadarFields:false}};
  const projects=clone(seed?.projects||[{id:'recVirtualProject',name:'示例项目：品牌视频',sourceIndex:1,departments:['示例小组']}]);
  let state={internalPeople:clone(seed?.teachers||[{id:'demo-editor',name:'示例老师'}]),externalPeople:[],groups:[{id:'demo-group',name:'总表',color:'#3773b7'}],conditionRules:[],schedules:{},timeOff:{},weekPeople:{},weekGroups:{},history:[],videoCatalog:{},_revision:1,_updated:now()},ordinal=0;
  const calls=[],unsupported=[];let clipboard='';
  const project=projects.slice().sort((a,b)=>(b.sourceIndex||0)-(a.sourceIndex||0)||String(a.id).localeCompare(String(b.id)))[0];
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','ETag':'"virtual-'+state._revision+'"'}});
  function manageMemoryVideo(id,body){
   const video=state.videoCatalog[id];if(!video||video.deletedAt)throw Error('视频不存在');
   const tasks=[...domain().tasks(state).values()].filter(t=>t.entry.items.some(i=>i.videoId===id));
   if(body.remove){if(tasks.length)throw Error('视频已被排班引用，不能删除');video.deletedAt=new Date(now()).toISOString();return {ok:true,video:clone(video)};}
   if(body.expectedVersion!==undefined&&Number(body.expectedVersion)!==Number(video.metadataRevision||0))throw Error('视频信息已被更新，请重新打开后修改');
   const name=String(body.name||'').trim();if(!name)throw Error('请填写视频名称');
   if(Object.values(state.videoCatalog).some(v=>v.id!==id&&!v.deletedAt&&v.projectId===video.projectId&&domain().titleKey(v.name)===domain().titleKey(name)))throw Error('该项目内已有同名视频');
   const rule=body.ruleId?(rules()||[]).find(r=>r.id===body.ruleId&&!r.retired&&r.productType!=='拍摄'):null;
   if(body.ruleId&&!rule)throw Error('请选择当前有效的制作内容');if(tasks.length&&!String(body.reason||'').trim())throw Error('请填写修改原因');
   const before=video.name;video.name=name;if(rule)Object.assign(video,{ruleId:rule.id,productType:rule.productType});
   for(const task of tasks){for(const item of task.entry.items)if(item.videoId===id){item.videoName=name;if(rule){Object.assign(item,{ruleId:rule.id,productType:rule.productType,difficulty:rule.difficulty,expectedTime:rule.hours||''});if(item.productionType==='剪辑')Object.assign(item,{grade:rule.grade,score:rule.score});else item.referenceLocked=true;}}task.entry.note=globalThis.ScheduleStructuredEditor?.summary(task.entry)||task.entry.note;}
   video.metadataRevision=Number(video.metadataRevision||0)+1;state.history.push({action:'modify',content:'编辑视频信息：'+before+' → '+name,videoId:id,reason:body.reason||''});state._revision++;reconcile();return {ok:true,video:clone(video),state:clone(state),affectedOrders:tasks.length};
  }
  function reconcile(){const assets=state.videoCatalog;for(const asset of Object.values(assets)){for(const key of ['initialOrderId','initialGrade','initialPoints','initialPersonId'])delete asset[key];}
   for(const task of domain()?.tasks(state).values()||[])for(const item of task.entry.items||[]){const asset=assets[item.videoId];if(asset&&item.productionType==='剪辑')Object.assign(asset,{initialOrderId:task.entry.orderId,initialGrade:item.grade,initialPoints:item.score,initialPersonId:task.personId,ruleId:item.ruleId,productType:item.productType});}
  }
  async function fetchMemory(input,init={}){const raw=String(typeof input==='string'?input:input.url).replace(/^null(?=\/)/,''),url=new URL(raw,'https://virtual.invalid'),route=url.pathname,method=init.method||'GET';calls.push({route,method});const body=init.body?JSON.parse(init.body):{};
   try{
    if(route==='/api/auth/session')return reply({required:false,user});
    if(route==='/api/user/select')return reply({ok:true,user});
    if(route==='/api/identity/search'||route==='/api/dingtalk/directory/search'||route==='/api/directory/search')return reply({ok:true,people:[contact]});
    if(route.includes('directory')||route.includes('contacts'))return reply({ok:true,people:[contact],contacts:[contact]});
    if(route==='/api/projects'||route==='/api/projects/refresh')return reply({ok:true,projects,matches:{},updated:now(),cached:true,summary:{total:projects.length,added:0,changed:0,removed:0}});
    if(route==='/api/state'&&method==='GET')return reply(clone(state));
    if(route==='/api/ping')return reply({_revision:state._revision,_updated:state._updated});
    if(route==='/api/state/patch'){
     const next=clone(state);for(const change of body.changes||[]){if(!Array.isArray(change.path)||change.path.some(key=>['__proto__','constructor','prototype'].includes(key)))throw Error('Invalid virtual path');let owner=next;for(const key of change.path.slice(0,-1))owner=owner[key]??={};const key=change.path.at(-1);if(change.after?.exists)owner[key]=clone(change.after.value);else delete owner[key];}
     domain()?.validateTransition(state,next,{rules:rules()||[],videos:state.videoCatalog});state=next;state.history.push(...clone(body.historyEntries||[]));state._revision++;state._updated=now();reconcile();return reply({ok:true,state:clone(state),conflicts:[]});
    }
    if(route==='/api/history')return reply({history:clone(state.history)});
    if(route==='/api/videos'&&method==='GET')return reply({ok:true,videos:Object.values(state.videoCatalog).filter(video=>!video.deletedAt&&video.name.includes(url.searchParams.get('query')||'')&&(!url.searchParams.has('projectId')||video.projectId===(url.searchParams.get('projectId')||'')&&(!video.projectId?video.projectName===url.searchParams.get('projectName'):true))).map(clone)});
    if(route==='/api/videos'&&method==='POST'){const name=String(body.name||'').trim();if(!name)throw Error('请填写视频名称');const chosen=body.projectId?projects.find(p=>p.id===body.projectId):body.projectName?{id:'',name:body.projectName}:project;if(!chosen)throw Error('请选择项目');let video=Object.values(state.videoCatalog).find(v=>!v.deletedAt&&v.name===name&&v.projectId===chosen.id&&v.projectName===chosen.name);if(!video){video={id:'demo-video-'+(++ordinal),name,projectId:chosen.id,projectName:chosen.name,creatorId:user.id,createdAt:new Date(now()).toISOString()};state.videoCatalog[video.id]=video;}return reply({ok:true,video:clone(video)});}
    if(/^\/api\/videos\/[^/]+\/manage$/.test(route))return reply(manageMemoryVideo(decodeURIComponent(route.split('/')[3]),body));
    if(route==='/api/feishu-sync/status')return reply({ok:true,pending:0,mode:'virtual-tutorial',lastSuccess:null});
    if(route==='/api/presence')return reply({ok:true,editors:[]});
    if(route==='/api/onboarding')return reply({completed:true,version:'virtual'});
    unsupported.push({route,method});return reply({ok:false,error:'虚拟教学不支持此操作，不会访问真实接口'},403);
   }catch(error){return reply({ok:false,error:error.message},400);}
  }
  return {fetch:fetchMemory,user,contact,project,projects,storage:memoryStorage(),calls,unsupported,getState:()=>clone(state),clipboard:{writeText:async text=>{clipboard=String(text);},readText:async()=>clipboard,write:async()=>{clipboard='排班图片';}}};
 }
 function install(root,config){if(!config?.nonce||!config?.origin)throw Error('Virtual tutorial configuration missing');
  root.ScheduleTeachingCalendar=teachingCalendar;
  if(!config.seed?.teachers?.length||!config.seed?.projects?.length||!config.seed?.contact?.userId)throw Error('缺少老师或项目信息');
  const api=createApi({now:()=>root.Date.now(),domain:()=>root.ScheduleDomain,rules:()=>root.ScheduleScoreRules,seed:config.seed});root.ScheduleVirtualTutorial=true;root.VirtualSchedule=api;root.ScheduleProjectCatalog=api.projects;
  Object.defineProperty(root,'localStorage',{value:api.storage});Object.defineProperty(root,'sessionStorage',{value:memoryStorage()});Object.defineProperty(root.navigator,'clipboard',{value:api.clipboard});Object.defineProperty(root.navigator,'sendBeacon',{value:()=>false});root.fetch=api.fetch;
  root.XMLHttpRequest=class{open(){throw Error('Virtual tutorial blocks network requests');}};root.WebSocket=class{constructor(){throw Error('Virtual tutorial blocks sockets');}};root.EventSource=class{constructor(){throw Error('Virtual tutorial blocks events');}};
  api.storage.setItem('schedule_directory_user_v2',api.contact.userId);
  root.virtualTutorialComplete=()=>new Promise((resolve,reject)=>{function receive(event){if(event.source!==root.parent||event.data?.nonce!==config.nonce)return;if(event.data.action==='completed'){root.removeEventListener('message',receive);resolve();}if(event.data.action==='error'){root.removeEventListener('message',receive);reject(Error(event.data.message));}}root.addEventListener('message',receive);root.parent.postMessage({type:'schedule-virtual-tour',nonce:config.nonce,action:'complete'},config.origin);});
 }
  return {createApi,memoryStorage,install,teachingCalendar};
});
