// Disposable file database; all external integrations explicitly disabled.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-video-edit-'));
Object.assign(process.env,{PORT:'3484',DB_PATH:path.join(dir,'db.json'),DATABASE_URL:'',FEISHU_SYNC_ENABLED:'false',FEISHU_LOCAL_SYNC:'false',FEISHU_LOCAL_OFFLINE:'false',DINGTALK_NOTIFY_ENABLED:'false',DINGTALK_GROUP_NOTIFY_ENABLED:'false',DINGTALK_LOGIN_REQUIRED:'false',DINGTALK_CLIENT_ID:'',DINGTALK_CLIENT_SECRET:'',SCHEDULE_V2_START_DATE:'2026-12-14'});
const {start,store}=require('../server');
(async()=>{await start();const state=await store.getState();await store.replaceState({...state,internalPeople:[{id:'p',name:'验收制作老师'}],groups:[{id:'g',name:'验收组'}],schedules:{}},state._revision);const actor=await store.identify('张雅镜');
const post=async(route,body)=>{const r=await fetch('http://127.0.0.1:3484'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),value=await r.json();if(!r.ok)throw Error(JSON.stringify(value));return value;};
const {video}=await post('/api/videos',{actor,name:'浏览器验收视频',projectId:'recP',projectName:'验收项目'});
const entry={kind:'structured-v1',schemaVersion:2,orderId:'browser-video-info',taskType:'剪辑',createdAt:new Date().toISOString(),startDate:'2026-12-21',endDate:'2026-12-22',projectId:'recP',projectName:'验收项目',contact:{userId:actor.id,name:actor.name},items:[{id:'browser-item',productionType:'剪辑',videoId:video.id,videoName:video.name,ruleId:'rule-6',productType:'剪辑',difficulty:'二级难度剪辑',grade:'C',score:6}]};
await post('/api/state/patch',{actor,mutationId:crypto.randomUUID(),changes:[{path:['schedules','2026-12-21','g','p_2026-12-21'],before:{exists:false},after:{exists:true,value:[entry]}}]});
fs.writeFileSync(path.resolve('production-backups/video-info-fixture.json'),JSON.stringify({actor,video,entry}));console.log('ISOLATED FIXTURE READY on 3484');
})().catch(e=>{console.error(e);process.exitCode=1;});
