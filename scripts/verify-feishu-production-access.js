// Read-only credential/resource preflight. Never prints tokens or credentials.
const BASE='WDqmbOJvwaVAcYsBOwicXi5vnpc';
async function main(){
 const recordsOnly=process.argv.includes('--records-only');
 if(!process.env.FEISHU_APP_ID||!process.env.FEISHU_APP_SECRET)throw Error('Missing managed Feishu credentials');
 const response=await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({app_id:process.env.FEISHU_APP_ID,app_secret:process.env.FEISHU_APP_SECRET}),signal:AbortSignal.timeout(20000)});
 const auth=await response.json();
 if(!response.ok||auth.code!==0||!auth.tenant_access_token){console.log(JSON.stringify({stage:'authentication',http:response.status,code:auth.code,success:false}));process.exitCode=2;return;}
 console.log(JSON.stringify({stage:'authentication',success:true}));
 if(process.argv.includes('--bot-info')){
  const r=await fetch('https://open.feishu.cn/open-apis/bot/v3/info',{headers:{Authorization:'Bearer '+auth.tenant_access_token},signal:AbortSignal.timeout(20000)}),body=await r.json();
  console.log(JSON.stringify({stage:'bot-info',http:r.status,code:body.code,success:r.ok&&body.code===0,name:body.bot?.app_name,openId:body.bot?.open_id}));return;
 }
 for(const [name,table] of [['projects','tblvkspdeoOEUxYu'],['videos','tblxxdcxPB4obKGf'],['performance','tblRt8Qozyr4nOQB']]){
  const resource=recordsOnly?'records?page_size=1':'fields?page_size=100';
  const r=await fetch(`https://open.feishu.cn/open-apis/bitable/v1/apps/${BASE}/tables/${table}/${resource}`,{headers:{Authorization:'Bearer '+auth.tenant_access_token},signal:AbortSignal.timeout(20000)}),body=await r.json();
  const ok=r.ok&&body.code===0;
  console.log(JSON.stringify({stage:recordsOnly?'record-read':'field-read',name,table,http:r.status,code:body.code,success:ok,sampleCount:ok?body.data?.items?.length:undefined,missingScopes:body.error?.permission_violations?.map(v=>v.subject)}));
  if(!ok)process.exitCode=2;
 }
}
main().catch(()=>{console.error('Feishu access preflight failed; credentials and tokens withheld');process.exitCode=1;});
