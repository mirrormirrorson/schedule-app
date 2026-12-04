// Authorized release tooling. Secrets stay in this process and Render, never stdout/files.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {Pool}=require('pg');const {readConsistentBackup}=require('./backup-export');
const {serializePlainBackup,loadBackup,sha256}=require('../lib/backup-format');
const {FeishuApi,TABLES}=require('../lib/feishu-api');
const arg=name=>process.argv[process.argv.indexOf(name)+1];
async function managedEnvironment(){
 const target=arg('--render-target');if(!/^[A-F0-9]{32}$/.test(target||''))throw Error('Render target required');
 const code=`(()=>{if(location.origin!=='https://dashboard.render.com'||location.pathname!=='/web/srv-d9g8rnsm0tmc73bhhn6g/env')throw Error('Wrong managed service');const keys=[...document.querySelectorAll('input[name$=envVarKey]')],values=[...document.querySelectorAll('textarea[placeholder=value]')];if(keys.length!==values.length)throw Error('Environment form not open');return Object.fromEntries(keys.map((key,i)=>[key.value,values[i].value]));})()`;
 const response=await fetch('http://localhost:3456/eval?target='+target,{method:'POST',body:code}),result=await response.json();
 let env=result.value??result.result?.value;if(typeof env==='string')env=JSON.parse(env);if(!env?.DATABASE_URL||!env?.FEISHU_APP_ID||!env?.FEISHU_APP_SECRET)throw Error('Managed environment unavailable ('+Object.keys(result).join(',')+'; keys '+Object.keys(env||{}).length+')');return env;
}
async function main(){
 const env=await managedEnvironment(),api=new FeishuApi({appId:env.FEISHU_APP_ID,appSecret:env.FEISHU_APP_SECRET});
 const directory=path.join(__dirname,'../production-backups','release-'+new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(directory,{recursive:true});
 if(process.argv.includes('--backup')){
  const pool=new Pool({connectionString:env.DATABASE_URL,ssl:{rejectUnauthorized:false},max:1,idleTimeoutMillis:1000,connectionTimeoutMillis:15000});
  try{const payload=await readConsistentBackup(pool,env.DATABASE_URL),buffer=serializePlainBackup(payload),file=path.join(directory,'production.json');fs.writeFileSync(file,buffer,{flag:'wx'});loadBackup(buffer);const snapshot=payload.tables.appState.data;
   fs.writeFileSync(path.join(directory,'state.json'),JSON.stringify({...snapshot,_revision:Number(payload.tables.appState.revision),_updated:payload.tables.appState.updated_at}),{flag:'wx'});
   // Additional notification state, kept separately so old rollback tools never replay messages.
   const sidecars={};for(const name of ['notification_outbox','group_notification_outbox','app_feishu_sync']){const present=await pool.query('SELECT to_regclass($1) AS name',['public.'+name]);if(present.rows[0].name)sidecars[name]=(await pool.query('SELECT * FROM '+name)).rows;}fs.writeFileSync(path.join(directory,'notification-and-sync-sidecars.json'),JSON.stringify(sidecars),{flag:'wx'});
   console.log(JSON.stringify({stage:'production-backup',directory,revision:Number(payload.tables.appState.revision),counts:payload.counts,bytes:buffer.length,sha256:sha256(buffer),verified:true}));
  }finally{await pool.end();}
 }
 if(process.argv.includes('--verify-pg-outbox')){
  const pool=new Pool({connectionString:env.DATABASE_URL,ssl:{rejectUnauthorized:false},max:1,connectionTimeoutMillis:15000}),client=await pool.connect();
  try{await client.query('BEGIN');const namespace='release_check_'+crypto.randomBytes(8).toString('hex');await client.query('CREATE SCHEMA '+namespace);await client.query('SET LOCAL search_path TO '+namespace);await client.query('CREATE TABLE app_state(id SMALLINT PRIMARY KEY,data JSONB,revision BIGINT); INSERT INTO app_state VALUES(1,\'{}\',1)');const {FeishuRepository}=require('../lib/feishu-production-sync');const repository=new FeishuRepository(client);await repository.init();await client.query('UPDATE app_state SET data=\'{"check":true}\',revision=2 WHERE id=1');const result=await client.query('SELECT dirty_revision FROM app_feishu_sync WHERE id=1');if(Number(result.rows[0].dirty_revision)!==2)throw Error('Transactional queue marker failed');repository.save({jobs:{probe:{entry:{points:null},due:1}},mappings:{probe:{record:'verified'}}});await repository.drain(2);const restarted=new FeishuRepository(client),recovered=await restarted.init();if(recovered.state.jobs.probe.entry.points!==null||recovered.state.mappings.probe.record!=='verified'||Number(recovered.observed_revision)!==2)throw Error('Persistent queue restart recovery failed');await client.query('ROLLBACK');console.log(JSON.stringify({stage:'postgres-outbox-ddl',transactionalMarker:true,restartRecovery:true,rolledBack:true,productionStateUntouched:true}));}
  finally{await client.query('ROLLBACK').catch(()=>{});client.release();await pool.end();}
  if(process.argv.includes('--sql-only'))return;
 }
 const schemas={};for(const [name,table]of Object.entries(TABLES))schemas[name]=await api.fields(table);
 if(process.argv.includes('--clean-local-test-rows')){
  const source=path.join(process.env.LOCALAPPDATA,'Temp/schedule-structured-preview-20261120/feishu-efficiency-test/feishu-sync.json'),cache=JSON.parse(fs.readFileSync(source,'utf8'));
  const expected=new Map([[TABLES.performance,new Map(Object.entries(cache.mappings||{}).filter(([,v])=>v.record).map(([key,v])=>[v.record,key]))],[TABLES.videos,new Map(Object.entries(cache.videoMappings||{}).map(([key,id])=>[id,key]))]]);
  const backups={};for(const table of expected.keys()){const page=await api.call(table,'records?page_size=100');if(page.has_more)throw Error('Unexpected test table size; cleanup stopped');backups[table]=page.items||[];}
  for(const [table,ids]of expected)for(const [id,key]of ids){const record=backups[table].find(r=>r.record_id===id);if(!record)continue;const field=table===TABLES.performance?'汇总ID':'视频ID';if(record.fields[field]!==key)throw Error('Test mapping identity mismatch; cleanup stopped');}
  fs.writeFileSync(path.join(directory,'feishu-test-rows-before-cleanup.json'),JSON.stringify(backups),{flag:'wx'});
  const removed={};for(const [table,ids]of expected){removed[table]=0;for(const record of backups[table])if(ids.has(record.record_id)){await api.remove(table,record.record_id);removed[table]++;}}
  const remaining={};for(const table of expected.keys()){const page=await api.call(table,'records?page_size=1');remaining[table]={sampleCount:page.items?.length||0,hasMore:!!page.has_more};if((page.items||[]).some(record=>expected.get(table).has(record.record_id)))throw Error('Test cleanup readback failed');}
  console.log(JSON.stringify({stage:'old-local-test-cleanup',backupDirectory:directory,removed,remaining}));
 }
 const projects=await api.projects();console.log(JSON.stringify({stage:'api-projects',projectCount:projects.length,schemas:Object.fromEntries(Object.entries(schemas).map(([k,v])=>[k,v.length])),encoding:schemas.performance.filter(f=>['执行人','所属项目','等级','需求大类'].includes(f.field_name)).map(f=>({name:f.field_name,type:f.type}))}));
 if(process.argv.includes('--smoke-feishu')){
  const marker='release-probe:'+crypto.randomUUID();let video,performance;
  try{
   video=await api.write(TABLES.videos,{'视频ID':marker,'视频名称':'发布验证（自动清理）','项目名称':projects[0]?.name||'','项目ID':projects[0]?.id||''});
   const teacher=schemas.performance.find(f=>f.field_name==='执行人')?.property?.options?.[0]?.name;
   if(!teacher)throw Error('Existing teacher options missing');
   const fields={'汇总ID':marker,'执行人':teacher,'所属项目':[{id:projects[0].id}],'视频名称':'《发布验证（自动清理）》','视频':[{id:video}],'积分':0,'需求大类':'修改','制作次数':0,'修改次数':1,'第几次修改':1,'拍摄或剪辑时间':'2026-12-14 00:00:00'};
   performance=await api.write(TABLES.performance,fields);
   await api.write(TABLES.performance,{'汇总ID':marker,'积分':3},performance);
   await api.write(TABLES.performance,{'汇总ID':marker,'修改次数':2},performance);
   const row=await api.call(TABLES.performance,'records/'+performance);
   // Bitable may return numeric cells as decimal strings; distinguish a blank
   // from zero before numeric comparison. Never coerce blank scores into zero.
   const score=row.record?.fields?.['积分'],count=row.record?.fields?.['修改次数'];
   if(score===null||score===''||score===undefined||Number(score)!==3||Number(count)!==2)throw Error('Manual score preservation/readback failed');
   console.log(JSON.stringify({stage:'api-write-readback',createdUpdated:true,manualScorePreserved:true}));
  }finally{
   // Recover a successful create with lost response before cleanup as well.
   performance||=await api.find(TABLES.performance,'汇总ID',marker);
   video||=await api.find(TABLES.videos,'视频ID',marker);
   await api.remove(TABLES.performance,performance);await api.remove(TABLES.videos,video);
   if(await api.find(TABLES.performance,'汇总ID',marker)||await api.find(TABLES.videos,'视频ID',marker))throw Error('Release probe cleanup incomplete');
   console.log(JSON.stringify({stage:'api-probe-cleanup',remaining:0}));
  }
 }
}
main().catch(error=>{console.error(JSON.stringify({ok:false,error:/Feishu|schema|project|Managed|Environment|Wrong|backup|probe|preservation/.test(error.message)?error.message:'Release preflight failed; sensitive details withheld'}));process.exitCode=1;});
