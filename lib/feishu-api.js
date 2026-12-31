const {revisionRequest,shouldUpdateRevision,canUpdateRevision,backfillPatch}=require('./ledger-policy');
const BASE='WDqmbOJvwaVAcYsBOwicXi5vnpc';
const TABLES={projects:'tblvkspdeoOEUxYu',videos:'tblxxdcxPB4obKGf',performance:'tblRt8Qozyr4nOQB'};
class FeishuApi{
 constructor({appId,appSecret,request=fetch}){if(!appId||!appSecret)throw Error('Missing managed Feishu credentials');this.appId=appId;this.appSecret=appSecret;this.request=request;this.schemas=new Map();}
 async token(){
  if(this.accessToken&&Date.now()<this.expiresAt)return this.accessToken;
  if(this.tokenPromise)return this.tokenPromise;
  this.tokenPromise=(async()=>{const response=await this.request('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({app_id:this.appId,app_secret:this.appSecret}),signal:AbortSignal.timeout(20000)}),body=await response.json();if(!response.ok||body.code!==0||!body.tenant_access_token)throw Error('Feishu authentication failed');this.accessToken=body.tenant_access_token;this.expiresAt=Date.now()+Math.max(60,Number(body.expire)-120)*1000;return this.accessToken;})().finally(()=>{this.tokenPromise=null;});return this.tokenPromise;
 }
 async call(table,suffix,{method='GET',body,signal}={},retry=true){
  if(!Object.values(TABLES).includes(table))throw Error('Feishu table outside production allowlist');
  const response=await this.request(`https://open.feishu.cn/open-apis/bitable/v1/apps/${BASE}/tables/${table}/${suffix}`,{method,headers:{Authorization:'Bearer '+await this.token(),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)}),result=await response.json();
  if(retry&&[99991661,99991663,99991664,99991668].includes(result.code)){this.accessToken=null;return this.call(table,suffix,{method,body,signal},false);}
  if(!response.ok||result.code!==0){const error=Error(`Feishu API refused operation (HTTP ${response.status}, code ${Number(result.code)||0})`);error.code=result.code;error.status=response.status;throw error;}
  return result.data||{};
 }
 async fields(table,signal){
  const cached=this.schemas.get(table);if(cached&&Date.now()-cached.at<6*3600000)return cached.fields;
  const fields=[];let token;do{signal?.throwIfAborted();const result=await this.call(table,'fields?'+new URLSearchParams({page_size:'100',...(token?{page_token:token}:{})}),{signal});fields.push(...result.items||[]);token=result.has_more?result.page_token:null;if(result.has_more&&!token)throw Error('Incomplete Feishu field page');}while(token);this.schemas.set(table,{fields,at:Date.now()});return fields;
 }
 async encode(table,fields){
  const schema=await this.fields(table),result={};
  for(const [name,value]of Object.entries(fields)){
   const field=schema.find(f=>f.field_name===name);if(!field)throw Error('Feishu schema field missing: '+name);
   if([19,20,1001,1002,1003,1004,1005].includes(field.type))throw Error('Cannot write calculated/system Feishu field');
   if(value===undefined)continue;
   if(value===null){result[name]=null;continue;}
   if(field.type===5){const normalized=typeof value==='number'?value:Date.parse(String(value).replace(' ','T')+( /Z$|[+-]\d\d:\d\d$/.test(value)?'':'+08:00'));if(!Number.isFinite(normalized))throw Error('Invalid Feishu date');result[name]=normalized;}
   else if([18,21].includes(field.type))result[name]=(Array.isArray(value)?value:[]).map(item=>typeof item==='string'?item:item.id);
   else if(field.type===3){const text=String(value);if(text&&!field.property?.options?.some(option=>option.name===text))throw Error('Unknown Feishu single-select value: '+name);result[name]=text||null;}
   else if(field.type===4){const names=(Array.isArray(value)?value:[String(value)]).filter(Boolean);if(names.some(name=>!field.property?.options?.some(option=>option.name===name)))throw Error('Unknown Feishu select value: '+name);result[name]=names;}
   else result[name]=value;
  }return result;
 }
 async find(table,key,value){const data=await this.call(table,'records/search?page_size=2',{method:'POST',body:{field_names:[key],filter:{conjunction:'and',conditions:[{field_name:key,operator:'is',value:[value]}]}}});if((data.items||[]).length>1||data.has_more)throw Error('Duplicate Feishu business ID');return data.items?.[0]?.record_id;}
 // Backfill never looks up a replacement record, inserts, deletes or submits
 // the original order again. On timeout, the retry re-reads the current value.
 async backfillPoints(key,proof,video,isCurrent){
  const table=video?TABLES.videos:TABLES.performance;
  const path='records/'+encodeURIComponent(proof.record);
  try{
   await this.fields(table);
   if(!isCurrent())return 'unverified';
   const {record}=await this.call(table,path);
   if(record?.record_id!==proof.record)return 'unverified';
   const {result,patch}=backfillPatch(record.fields,key,proof,video);
   if(!patch)return result;
   const fields=await this.encode(table,patch);
   if(!isCurrent())return 'unverified';
   const response=await this.call(table,path,{method:'PUT',body:{fields}});
   if(response.record?.record_id!==proof.record)throw Error('Cannot confirm Feishu point update');
   return result;
  }catch(error){if(error.code===1254043)return 'unverified';throw error;}
 }
 // A batch is just a transport optimization. Reuse the individual score
 // checks and reject partial/ambiguous replies so the caller can re-read.
 async backfillBatch(requests,video){
  if(!Array.isArray(requests)||requests.length>25)throw Error('Invalid Feishu point batch');
  const table=video?TABLES.videos:TABLES.performance;
  const outcomes=requests.map(()=>'unverified');
  const ids=requests.map(r=>r.proof.record);
  if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw Error('Invalid Feishu batch record IDs');
  const active=requests.map((r,i)=>i).filter(i=>requests[i].isCurrent());
  if(!active.length)return outcomes;
  const verify=(response,expected)=>{
   const {records,forbidden_record_ids,absent_record_ids}=response||{};
   if(!Array.isArray(records)||records.length!==expected.length||
      [forbidden_record_ids,absent_record_ids].some(v=>v!=null&&(!Array.isArray(v)||v.length)))
    throw Error('Incomplete Feishu point batch');
   const byId=new Map(records.map(record=>[record?.record_id,record]));
   if(expected.some(id=>!byId.has(id)))throw Error('Unexpected Feishu batch record IDs');
   return byId;
  };
  await this.fields(table);
  const record_ids=active.map(i=>ids[i]);
  const rows=verify(await this.call(table,'records/batch_get',{method:'POST',body:{record_ids}}),record_ids);
  const pending=[];
  for(const i of active){
   const {key,proof,isCurrent}=requests[i],fields=rows.get(ids[i]).fields;
   if(!fields||typeof fields!=='object'||Array.isArray(fields))throw Error('Missing Feishu batch record fields');
   if(!isCurrent())continue;
   const {result,patch}=backfillPatch(fields,key,proof,video);
   if(!patch)outcomes[i]=result;
   else pending.push({i,fields:await this.encode(table,patch)});
  }
  // A normal schedule edit can arrive while fetching/encoding the batch.
  const current=pending.filter(({i})=>requests[i].isCurrent());
  if(current.length){
   const records=current.map(({i,fields})=>({record_id:ids[i],fields}));
   verify(await this.call(table,'records/batch_update',{method:'POST',body:{records}}),records.map(r=>r.record_id));
   for(const {i} of current)outcomes[i]='updated';
  }
  return outcomes;
 }
 async write(table,fields,id,options={}){
  if(![TABLES.videos,TABLES.performance].includes(table))throw Error('Project source is read-only');
  const ledger=table===TABLES.performance;
  const compensation=ledger&&fields['需求大类']==='补偿';
  if(compensation){
   // A new select option requires separate permission. Mark the existing
   // text field on older Bases; don't put a release under another task type.
   const type=(await this.fields(table)).find(field=>field.field_name==='需求大类');
   if([3,4].includes(type?.type)&&!type.property?.options?.some(option=>option.name==='补偿')){
    fields={...fields};delete fields['需求大类'];
   }
  }
  const key=table===TABLES.videos?'视频ID':'汇总ID',data=await this.encode(table,fields);
  const revision=ledger&&fields['需求大类']==='修改';
  const auto=compensation?options.compensation:revision&&revisionRequest(fields,options.revision);
  let written=false;
  if(ledger&&(revision||compensation||String(data['积分']??'').trim()===''))delete data['积分'];
  const update=async recordId=>{
   const path='records/'+encodeURIComponent(recordId),patch={...data};
   if(shouldUpdateRevision(auto,recordId))patch['积分']=auto.points;
   // A revision can follow changed hours only on its own previously
   // auto-scored row. Never infer ownership from the amount alone.
   if(ledger&&Object.hasOwn(patch,'积分')){
    const remote=(await this.call(table,path)).record;
    if(!remote?.fields||typeof remote.fields!=='object'||Array.isArray(remote.fields))throw Error('Cannot verify existing performance points');
    const current=remote.fields['积分'];
    if(revision||compensation ? !canUpdateRevision(auto.previous,recordId,current) : String(current??'').trim()!=='')delete patch['积分'];
   }
   const result=await this.call(table,path,{method:'PUT',body:{fields:patch}});
   written=Object.hasOwn(patch,'积分');
   return result;
  };
  let result;
  if(id){
   try{result=await update(id);}
   catch(error){if(error.code!==1254043)throw error;id=null;}
  }
  if(!id){
   // A row may have been re-created under the same business ID since the
   // saved mapping was last used. Recheck before creating a duplicate.
   id=await this.find(table,key,fields[key]);
   if(id)result=await update(id);
   else{
    if(ledger&&!revision&&!compensation&&Number.isFinite(options.createPoints))data['积分']=options.createPoints;
    if(auto)data['积分']=auto.points;
    result=await this.call(table,'records',{method:'POST',body:{fields:data}});
    written=Object.hasOwn(data,'积分');
   }
  }
  const record=result.record?.record_id;if(!record)throw Error('Missing Feishu record ID');
  if(auto&&written)auto.written=true;
  return record;
 }
 async remove(table,id){if(!id)return;if(![TABLES.videos,TABLES.performance].includes(table))throw Error('Project source is read-only');try{await this.call(table,'records/'+encodeURIComponent(id),{method:'DELETE'});}catch(error){if(error.code!==1254043)throw error;}}
 async projects(signal){
  const schema=await this.fields(TABLES.projects,signal),ids=['fldOAPtAlA','fldLX1QHzt','fld1ypXt1e'],names=ids.map(id=>schema.find(f=>f.field_id===id)?.field_name);if(names.some(name=>!name))throw Error('Project source schema mismatch');
  const flatten=value=>Array.isArray(value)?value.flatMap(flatten):value&&typeof value==='object'?(value.text||value.name||value.value||''):String(value??'');
  const projects=[];let token;do{signal?.throwIfAborted();const result=await this.call(TABLES.projects,'records?'+new URLSearchParams({view_id:'vewoychZ6O',page_size:'200',field_names:JSON.stringify(names),...(token?{page_token:token}:{})}),{signal});for(const record of result.items||[]){const name=[flatten(record.fields[names[0]])].flat().join('');if(name)projects.push({id:record.record_id,name,departments:names.slice(1).flatMap(name=>[flatten(record.fields[name])].flat()).filter(Boolean),sourceIndex:projects.length});}token=result.has_more?result.page_token:null;if(result.has_more&&!token)throw Error('Incomplete project page');}while(token);return projects;
 }
}
module.exports={FeishuApi,BASE,TABLES};
