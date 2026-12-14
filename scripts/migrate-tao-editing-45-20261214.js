// Explicit one-time request: existing Tao editing orders, 3 -> matching D4.5.
// Default is read-only. Never changes global SKU rules or creates Base records.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const domain=require('../public/js/schedule-domain'),rules=require('../public/js/score-rules'),{planVideoEdit}=require('../lib/video-catalog'),{summarizeEfficiency}=require('../lib/feishu-efficiency');
const origin='https://schedule-app-4njk.onrender.com',base='WDqmbOJvwaVAcYsBOwicXi5vnpc',table='tblRt8Qozyr4nOQB';
const directory=path.resolve('production-backups/tao-45-migration-20261214'),cli=path.join(process.env.USERPROFILE,'.workbuddy/binaries/node/cli-connector-packages/node_modules/@larksuite/cli/bin/lark-cli.exe');fs.mkdirSync(directory,{recursive:true});
const save=(name,value)=>fs.writeFileSync(path.join(directory,name+'.json'),JSON.stringify(value,null,2));
const api=async(route,body)=>{const r=await fetch(origin+route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),v=await r.json();if(!r.ok)throw Error(JSON.stringify(v));return v;};
function lark(command,args=[]){const v=JSON.parse(execFileSync(cli,['base',command,'--profile','zhangyajing','--as','user','--format','json',...args],{encoding:'utf8',windowsHide:true,maxBuffer:8e6,timeout:45000}));assert.equal(v.ok,true);return v.data;}
const tableArgs=['--base-token',base,'--table-id',table];
const matrix=r=>r.record_id_list.map((id,n)=>({id,fields:Object.fromEntries(r.field_id_list.map((f,i)=>[f,r.data[n][i]]))}));
(async()=>{
const mode=process.argv.includes('--apply')?'apply':process.argv.includes('--verify')?'verify':'audit';
if(mode==='audit'){
 const state=await api('/api/state'),auth=await api('/api/auth/session');assert.equal(auth.required,false);const actor=(await api('/api/user/identify',{name:'张雅镜'})).user,targets=[];assert.equal(actor.name,'张雅镜');assert.ok(actor.id);
 for(const task of domain.tasks(state).values())if(/淘工厂|淘严选/.test(task.entry.projectName)&&task.entry.taskType==='剪辑')for(const item of task.entry.items||[])if(item.productionType==='剪辑'&&Number(item.score)===3){
  assert.equal(task.entry.schemaVersion,2);const old=rules.find(r=>r.id===item.ruleId),rule=rules.find(r=>!r.retired&&r.productType===item.productType&&r.score===4.5);assert.equal(old?.score,3);assert.ok(rule&&item.videoId);assert.ok(state.videoCatalog[item.videoId]);
  if(!targets.some(t=>t.videoId===item.videoId))targets.push({videoId:item.videoId,name:item.videoName,project:task.entry.projectName,projectId:task.entry.projectId,orderId:task.entry.orderId,itemId:item.id,person:task.personName,oldRuleId:item.ruleId,newRuleId:rule.id,grade:rule.grade,content:rule.content,version:state.videoCatalog[item.videoId].metadataRevision||0});
 }
 assert.equal(targets.length,8,'Re-audit changed scope rather than silently widen');
 let planned=state;for(const target of targets)planned=planVideoEdit(planned,target.videoId,{actor:{...actor,isPermissionAdmin:true},name:target.name,ruleId:target.newRuleId,now:new Date()}).state;
 const rows=Object.values(summarizeEfficiency(state,state.videoCatalog));for(const target of targets){const match=rows.filter(r=>r.type==='剪辑'&&r.videoId===target.videoId);assert.equal(match.length,1);assert.equal(match[0].points,3);target.key=match[0].key;}
 const resolved=lark('+url-resolve',['--url','https://bqgx3g5hv5y.feishu.cn/base/'+base+'?table='+table]);assert.equal(resolved.base_token,base);assert.equal(resolved.table_id,table);
 const schema=lark('+field-list',tableArgs);save('schema',schema);const field=name=>{const f=schema.fields.find(f=>f.name===name);assert.ok(f,'Missing '+name);return f.id;};
 const fields={key:field('汇总ID'),points:field('积分'),grade:field('等级'),content:field('制作内容'),name:field('视频名称'),teacher:field('执行人')};assert.equal(schema.fields.find(f=>f.id===fields.points).type,'number');
 const remote=lark('+record-list',[...tableArgs,'--filter-json',JSON.stringify({logic:'or',conditions:targets.map(t=>[fields.key,'==',t.key])}),'--limit','200']);save('feishu-before',remote);assert.ok(!remote.has_more,'Need complete target set');
 const records=matrix(remote);assert.equal(records.length,targets.length);for(const target of targets){const record=records.filter(r=>r.fields[fields.key]===target.key);assert.equal(record.length,1);target.recordId=record[0].id;target.oldPoints=record[0].fields[fields.points];assert.ok(String(record[0].fields[fields.name]).includes(target.name));}
 save('primary-before',state);save('plan',{actor,fields,targets,createdAt:new Date().toISOString()});console.log(JSON.stringify({mode,count:targets.length,projects:[...new Set(targets.map(t=>t.project))],points:targets.map(t=>({video:t.name,old:t.oldPoints,new:4.5}))}));return;
}
const plan=JSON.parse(fs.readFileSync(path.join(directory,'plan.json'),'utf8')),{actor,fields,targets}=plan;
if(mode==='apply'){
 const done=[];for(const target of targets){
  const current=await api('/api/state'),video=current.videoCatalog[target.videoId];assert.equal(video.metadataRevision||0,target.version,'Video changed since audit');assert.equal(video.name,target.name);
  const result=await api('/api/videos/'+target.videoId+'/manage',{actor,name:target.name,ruleId:target.newRuleId,expectedVersion:target.version});assert.equal(result.video.initialPoints,4.5);done.push({videoId:target.videoId,affectedOrders:result.affectedOrders});save('primary-applied',done);
 }
 // Explicit request to replace these 3-point final scores overrides previous blanket preservation.
 const written=[];for(const target of targets){const before=lark('+record-get',[...tableArgs,'--record-id',target.recordId]),record=matrix(before)[0];assert.equal(record.fields[fields.key],target.key);save('point-before-'+target.recordId,before);
  const points=record.fields[fields.points],blank=points===null||points===undefined||String(points).trim()==='';
  if(Number(points)===3||blank){lark('+record-upsert',[...tableArgs,'--record-id',target.recordId,'--json',JSON.stringify({[fields.points]:4.5})]);written.push({id:target.recordId,old:points,new:4.5});}else {written.push({id:target.recordId,preserved:points});}
  const after=lark('+record-get',[...tableArgs,'--record-id',target.recordId]),row=matrix(after)[0];assert.equal(row.fields[fields.points],Number(points)===3||blank?4.5:points);save('point-after-'+target.recordId,after);save('points-applied',written);
 }console.log(JSON.stringify({primaryUpdates:done,points:written}));return;
}
const state=await api('/api/state'),rows=Object.values(summarizeEfficiency(state,state.videoCatalog)),verified=[];
for(const target of targets){const video=state.videoCatalog[target.videoId];assert.equal(video.initialPoints,4.5);assert.equal(video.ruleId,target.newRuleId);const row=rows.find(r=>r.key===target.key);assert.equal(row.points,4.5);
 const remote=lark('+record-get',[...tableArgs,'--record-id',target.recordId]),record=matrix(remote)[0];assert.equal(record.fields[fields.key],target.key);assert.deepEqual(record.fields[fields.grade],['D']);assert.deepEqual(record.fields[fields.content],[target.content]);
 const expected=Number(target.oldPoints)===3||target.oldPoints===null||target.oldPoints===undefined?4.5:target.oldPoints;assert.equal(record.fields[fields.points],expected);save('verified-'+target.recordId,remote);verified.push({video:target.name,record:target.recordId,points:expected,rule:target.newRuleId});}
const sync=await api('/api/feishu-sync/status');assert.equal(sync.error,null);assert.equal(sync.pending,0);save('verification',{verifiedAt:new Date().toISOString(),verified,sync});save('primary-after',state);console.log(JSON.stringify({verified,sync}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
