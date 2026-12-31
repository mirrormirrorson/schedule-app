const crypto=require('node:crypto');
const {FeishuEfficiencySync}=require('./feishu-efficiency');
const {FeishuApi}=require('./feishu-api');
const {ProjectRefresh}=require('./project-refresh');
const empty=()=>({observed:{},jobs:{},mappings:{},projects:[],projectUpdated:0});
// The small dirty marker commits with app_state. It is not a polling queue.
const SCHEMA=`CREATE TABLE IF NOT EXISTS app_feishu_sync (
 id SMALLINT PRIMARY KEY CHECK(id=1), state JSONB NOT NULL DEFAULT '{}'::jsonb,
 observed_revision BIGINT NOT NULL DEFAULT 0, dirty_revision BIGINT NOT NULL DEFAULT 0,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 INSERT INTO app_feishu_sync(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
 CREATE OR REPLACE FUNCTION schedule_feishu_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN UPDATE app_feishu_sync SET dirty_revision=NEW.revision WHERE id=1; RETURN NEW; END $$;
 DROP TRIGGER IF EXISTS schedule_feishu_dirty_trigger ON app_state;
 CREATE TRIGGER schedule_feishu_dirty_trigger AFTER UPDATE OF data ON app_state
 FOR EACH ROW EXECUTE FUNCTION schedule_feishu_dirty();`;
class FeishuRepository{
 constructor(pool){this.pool=pool;this.pending=null;this.savedHash=null;this.writing=null;}
 async init(){await this.pool.query(SCHEMA);const result=await this.pool.query('SELECT state,observed_revision,dirty_revision FROM app_feishu_sync WHERE id=1');return result.rows[0];}
 save(state){const json=JSON.stringify(state),hash=crypto.createHash('sha256').update(json).digest('hex');if(hash===this.savedHash&&!this.pending)return;this.pending={json,hash};}
 async drain(revision){
  if(this.writing){await this.writing;if(this.pending)return this.drain(revision);return;}
  this.writing=(async()=>{while(this.pending){const pending=this.pending;this.pending=null;try{await this.pool.query('UPDATE app_feishu_sync SET state=$1::jsonb, observed_revision=GREATEST(observed_revision,$2), updated_at=NOW() WHERE id=1',[pending.json,Number(revision)||0]);this.savedHash=pending.hash;}catch(error){if(!this.pending)this.pending=pending;throw Error('Feishu queue persistence failed; delivery paused');}}})().finally(()=>{this.writing=null;});return this.writing;
 }
}
class FeishuProductionSync extends FeishuEfficiencySync{
 static async create({pool,appId,appSecret,request,debounceMs=60000,getSnapshot}){
  const repository=new FeishuRepository(pool),row=await repository.init(),api=new FeishuApi({appId,appSecret,request});
  const sync=new FeishuProductionSync({databaseUrl:'postgres-managed',directory:'unused-production',debounceMs,persistence:{initialState:{...empty(),...(row.state||{})},save:state=>repository.save(state)},repository,api,getSnapshot});
  // During a rolling deploy let the previous worker finish its in-flight
  // request before rechecking any interrupted conversion against live rows.
  const resumeAt=Date.now()+45000;
  for(const job of Object.values(sync.state.jobs))if(job.kind==='points')job.due=Math.max(job.due,resumeAt);
  return sync;
 }
 constructor(options){super(options);this.repository=options.repository;this.api=options.api;this.getSnapshot=options.getSnapshot;this.sourceRevision=0;this.persistError=null;}
 observe(snapshot){
  this.sourceRevision=Number(snapshot._revision)||this.sourceRevision;
  super.observe(snapshot);
  // One coalesced persistence after a change, not one database read per status poll.
  clearTimeout(this.persistTimer);this.persistTimer=setTimeout(()=>this.durable().catch(()=>{}),50);this.persistTimer.unref?.();
 }
 async durable(){try{await this.repository.drain(this.sourceRevision);this.persistError=null;}catch(error){this.persistError=error.message;throw error;}}
 async write(table,fields,id,options){await this.durable();return this.api.write(table,fields,id,options);}
 async remove(table,id){await this.durable();return this.api.remove(table,id);}
 async flush(){
  if(this.closed||this.running)return;
  try{
   // Current state is cached by PostgresStore. Catch a failed enqueue/crash signal
   // before delivery without downloading app_state or scanning SQL on a timer.
   if(this.getSnapshot){const snapshot=await this.getSnapshot();if(Number(snapshot._revision)!==this.sourceRevision)this.observe(snapshot);}
   await this.durable();await super.flush();await this.durable();
  }catch(error){this.persistError='Feishu queue unavailable; retrying without discarding jobs';clearTimeout(this.timer);this.timer=setTimeout(()=>this.flush(),60000);this.timer.unref?.();}
 }
 projectRefresh = new ProjectRefresh(this);
 projects(){return this.projectRefresh.cached();}
 refreshProjects(){return this.projectRefresh.refresh();}
 saveEvidence(){throw Error('修改凭证请在飞书绩效表上传');}
 async call(){throw Error('Legacy CLI operations are disabled in production');}
 status(){return {...super.status(),mode:'production-api-postgres-outbox',projectRefresh:this.projectRefresh.status(),...(this.persistError?{error:this.persistError}:{} )};}
 close(){this.projectRefresh.close();clearTimeout(this.persistTimer);super.close();}
}
module.exports={FeishuProductionSync,FeishuRepository,SCHEMA};
