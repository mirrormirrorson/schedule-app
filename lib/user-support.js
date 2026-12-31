const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const GUIDE_VERSION='performance-launch-v1-20261204';
// Separate version in the existing account ledger: reading the notice is not
// completion of the mandatory tour, and release text edits must not reset it.
const NOTICE_VERSION='daily-points-15';
const STATUSES=new Set(['待处理','处理中','已解决']);
const SUPPORT_SCHEMA=`CREATE TABLE IF NOT EXISTS app_onboarding (user_id TEXT NOT NULL, version TEXT NOT NULL, completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(user_id,version));
CREATE TABLE IF NOT EXISTS app_feedback (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT NOT NULL, request_id TEXT NOT NULL, description TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, schedule_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '待处理', admin_reply TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(user_id,request_id));
CREATE INDEX IF NOT EXISTS app_feedback_created_idx ON app_feedback(created_at DESC,id DESC);`;
function invalid(message){const error=Error(message);error.status=400;throw error;}
function feedbackInput(body){
 const description=String(body.description||'').trim(),steps=String(body.steps||'').trim();
 if(description.length<5||description.length>3000)invalid('请填写5～3000字的问题描述');
 if(steps.length>2000)invalid('操作步骤最多2000字');
 const category=String(body.category||'使用问题');if(!['使用问题','显示异常','绩效与同步','功能建议','其他'].includes(category))invalid('请选择有效的问题类型');
 const scheduleDate=String(body.scheduleDate||'');if(scheduleDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(scheduleDate)||!Number.isFinite(Date.parse(scheduleDate))||new Date(scheduleDate).toISOString().slice(0,10)!==scheduleDate))invalid('排期日期格式错误');
 const requestId=String(body.requestId||'');if(!/^[a-zA-Z0-9_-]{8,100}$/.test(requestId))invalid('提交标识无效，请刷新重试');
 return {description,steps,category,scheduleDate,requestId};
}
class UserSupportStore{
 constructor({file,pool}){this.file=file;this.pool=pool;this.ready=null;this.queue=Promise.resolve();}
 async init(){
  if(!this.ready)this.ready=(async()=>{
   if(this.pool)await this.pool.query(SUPPORT_SCHEMA);
   else {this.state=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{guides:{},feedback:[]};}
  })().catch(error=>{this.ready=null;throw error;});return this.ready;
 }
 lock(fn){const run=this.queue.then(fn,fn);this.queue=run.catch(()=>{});return run;}
 persist(state=this.state){fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(state));fs.renameSync(this.file+'.tmp',this.file);}
 async onboarding(userId){
  await this.init();
  if(this.pool){
   const {rows}=await this.pool.query('SELECT version FROM app_onboarding WHERE user_id=$1 AND version IN ($2,$3)',[userId,GUIDE_VERSION,NOTICE_VERSION]);
   return {completed:rows.some(r=>r.version===GUIDE_VERSION),noticeAcknowledged:rows.some(r=>r.version===NOTICE_VERSION)};
  }
  const saved=this.state.guides[userId];
  return {completed:!!saved?.[GUIDE_VERSION],noticeAcknowledged:!!saved?.[NOTICE_VERSION]};
 }
 async guide(userId){return (await this.onboarding(userId)).completed;}
 async complete(userId,version=GUIDE_VERSION){
  await this.init();
  if(this.pool)await this.pool.query('INSERT INTO app_onboarding(user_id,version) VALUES($1,$2) ON CONFLICT DO NOTHING',[userId,version]);
  else await this.lock(()=>{
   const saved=this.state.guides[userId];
   if(saved?.[version])return;
   const guides={...this.state.guides,[userId]:{...saved,[version]:new Date().toISOString()}};
   this.persist({...this.state,guides});
   this.state.guides=guides;
  });
 }
 async create(actor,input){await this.init();
  if(this.pool){const result=await this.pool.query(`INSERT INTO app_feedback(id,user_id,user_name,request_id,description,steps,category,schedule_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(user_id,request_id) DO UPDATE SET request_id=EXCLUDED.request_id RETURNING *`,['fb_'+crypto.randomUUID(),actor.id,actor.name,input.requestId,input.description,input.steps,input.category,input.scheduleDate]);return result.rows[0];}
  return this.lock(()=>{const old=this.state.feedback.find(r=>r.user_id===actor.id&&r.request_id===input.requestId);if(old)return structuredClone(old);const now=new Date().toISOString(),row={id:'fb_'+crypto.randomUUID(),user_id:actor.id,user_name:actor.name,request_id:input.requestId,description:input.description,steps:input.steps,category:input.category,schedule_date:input.scheduleDate,status:'待处理',admin_reply:'',created_at:now,updated_at:now};this.state.feedback.push(row);this.persist();return structuredClone(row);});
 }
 async list(offset=0){await this.init();if(this.pool){const r=await this.pool.query('SELECT * FROM app_feedback ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET $1',[offset]);return {items:r.rows.slice(0,50),hasMore:r.rows.length>50};}const rows=[...this.state.feedback].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));return {items:structuredClone(rows.slice(offset,offset+50)),hasMore:rows.length>offset+50};}
 async update(id,{status,reply}){await this.init();if(!STATUSES.has(status))invalid('处理状态无效');if(typeof reply!=='string'||reply.length>2000)invalid('处理备注最多2000字');
  if(this.pool){const r=await this.pool.query('UPDATE app_feedback SET status=$2,admin_reply=$3,updated_at=NOW() WHERE id=$1 RETURNING *',[id,status,reply]);return r.rows[0];}
  return this.lock(()=>{const row=this.state.feedback.find(r=>r.id===id);if(!row)return null;Object.assign(row,{status,admin_reply:reply,updated_at:new Date().toISOString()});this.persist();return structuredClone(row);});
 }
}
function mountUserSupport(app,{support,authorize}){
 const safe=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status===400)return res.status(400).json({ok:false,error:error.message});next(error);}};
 const actor=async(req,res,admin=false)=>{const user=await authorize(req.method==='GET'?{id:req.query.actorId,name:req.query.actorName}:req.body.actor);if(!user||admin&&!user.isPermissionAdmin){res.status(403).json({ok:false,error:admin?'只有管理员可以查看和处理反馈':'请先选择姓名'});return null;}return user;};
 app.get('/api/onboarding',safe(async(req,res)=>{const user=await actor(req,res);if(user)res.json({ok:true,version:GUIDE_VERSION,noticeVersion:NOTICE_VERSION,...await support.onboarding(user.id)});}));
 app.post('/api/onboarding/notice',safe(async(req,res)=>{
  const user=await actor(req,res);if(!user)return;
  if(req.body.version!==NOTICE_VERSION||req.body.acknowledged!==true)return res.status(400).json({ok:false,error:'通知版本不匹配，请刷新后确认'});
  await support.complete(user.id,NOTICE_VERSION);
  res.json({ok:true,noticeVersion:NOTICE_VERSION,noticeAcknowledged:true});
 }));
 app.post('/api/onboarding/complete',safe(async(req,res)=>{const user=await actor(req,res);if(!user)return;if(req.body.version!==GUIDE_VERSION||req.body.acknowledged!==true)return res.status(400).json({ok:false,error:'请逐步阅读并确认绩效排班规则'});await support.complete(user.id);res.json({ok:true,version:GUIDE_VERSION});}));
 app.post('/api/feedback',safe(async(req,res)=>{const user=await actor(req,res);if(!user)return;const row=await support.create(user,feedbackInput(req.body));res.json({ok:true,id:row.id});}));
 app.get('/api/admin/feedback',safe(async(req,res)=>{if(!await actor(req,res,true))return;const offset=Number(req.query.offset||0);if(!Number.isSafeInteger(offset)||offset<0||offset>100000)invalid('分页参数错误');res.json({ok:true,...await support.list(offset)});}));
 app.post('/api/admin/feedback/:id',safe(async(req,res)=>{if(!await actor(req,res,true))return;const row=await support.update(req.params.id,{status:req.body.status,reply:req.body.reply});if(!row)return res.status(404).json({ok:false,error:'反馈不存在'});res.json({ok:true,item:row});}));
}
async function exportSupportBackup(client){
 const present=await client.query("SELECT to_regclass('public.app_onboarding') AS onboarding, to_regclass('public.app_feedback') AS feedback");
 const flags=present.rows[0]||{};
 const guides=flags.onboarding?await client.query('SELECT user_id,version,completed_at FROM app_onboarding ORDER BY user_id,version'):{rows:[]};
 const feedback=flags.feedback?await client.query('SELECT * FROM app_feedback ORDER BY created_at,id'):{rows:[]};
 return {appOnboarding:guides.rows,appFeedback:feedback.rows};
}
async function restoreSupportBackup(client,tables){
 for(const row of tables.appOnboarding||[])await client.query('INSERT INTO app_onboarding(user_id,version,completed_at) VALUES($1,$2,$3)',[row.user_id,row.version,row.completed_at]);
 for(const row of tables.appFeedback||[])await client.query('INSERT INTO app_feedback(id,user_id,user_name,request_id,description,steps,category,schedule_date,status,admin_reply,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[row.id,row.user_id,row.user_name,row.request_id,row.description,row.steps,row.category,row.schedule_date,row.status,row.admin_reply,row.created_at,row.updated_at]);
}
module.exports={GUIDE_VERSION,NOTICE_VERSION,SUPPORT_SCHEMA,UserSupportStore,feedbackInput,mountUserSupport,exportSupportBackup,restoreSupportBackup};
