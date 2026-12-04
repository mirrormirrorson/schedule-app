const test=require('node:test'),assert=require('node:assert/strict'),express=require('express');
const {DingTalkAuth}=require('../lib/dingtalk-auth');
async function fixture(t,options={}){
 const user={id:'local1',name:'测试老师'},calls=[];
 let clock=1000;
 const auth=new DingTalkAuth({enabled:true,corpId:'corp',redirectUri:'http://localhost:3477/auth/dingtalk/callback',bindings:{staff:{name:user.name,localUserId:user.id}},
  resolveUser:async id=>id===user.id?user:null,now:()=>clock,
  client:{clientId:'app',clientSecret:'never-expose',credentialsConfigured:true,request:async(url,request)=>{calls.push({url,request});return url.includes('userAccessToken')?{accessToken:'private-token',corpId:options.wrongCorp?'foreign':'corp'}:{unionId:'union'};}},
  directoryCall:async route=>route.includes('getbyunionid')?{userid:options.unbound?'unknown':'staff',contact_type:options.external?1:0}:{userid:options.unbound?'unknown':'staff',name:user.name,active:true},...options.auth});
 const app=express();app.use(express.json());auth.mount(app);
 app.get('/api/state',(_,res)=>res.json({secret:'protected'}));
 app.post('/api/state/patch',(req,res)=>res.json(req.body));
 app.get('/api/health',(_,res)=>res.json({ok:true}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const request=(route,init={})=>fetch(base+route,{redirect:'manual',...init});
 const start=async()=>{const r=await request('/auth/dingtalk/start');return {state:new URL(r.headers.get('location')).searchParams.get('state'),cookie:r.headers.get('set-cookie').split(';')[0]};};
 const login=async()=>{const s=await start(),r=await request('/auth/dingtalk/callback?authCode=one&state='+s.state,{headers:{cookie:s.cookie}});return r;};
 return {auth,request,start,login,calls,tick:()=>clock+=6*60000};
}
test('anonymous APIs protected, health available, invalid state cannot exchange token',async t=>{
 const f=await fixture(t);assert.equal((await f.request('/api/state')).status,401);assert.equal((await f.request('/api/health')).status,200);
 assert.equal((await f.request('/auth/dingtalk/callback?state=forged&authCode=code')).status,400);assert.equal(f.calls.length,0);
 const s=await f.start();f.tick();assert.equal((await f.request('/auth/dingtalk/callback?state='+s.state+'&code=x',{headers:{cookie:s.cookie}})).status,400);
});
test('verified login uses opaque cookie, prevents replay, actor spoofing and cross-site writes; logout revokes',async t=>{
 const f=await fixture(t),s=await f.start();
 const result=await f.request('/auth/dingtalk/callback?authCode=one&state='+s.state,{headers:{cookie:s.cookie}});
 assert.equal(result.status,302);assert.equal(result.headers.get('location'),'/');
 const header=result.headers.get('set-cookie');assert.match(header,/HttpOnly/);assert.ok(!header.includes('private-token'));
 const cookie=/schedule_session=[^; ,]+/.exec(header)[0];
 assert.equal((await f.request('/api/state',{headers:{cookie}})).status,200);
 assert.equal((await f.request('/auth/dingtalk/callback?state='+s.state+'&code=one',{headers:{cookie:s.cookie}})).status,400);
 const post={method:'POST',headers:{cookie,'Content-Type':'application/json',origin:'http://localhost:3477'},body:JSON.stringify({actor:{id:'admin',name:'管理员'},historyEntries:[{user:'伪造'}]})};
 const body=await (await f.request('/api/state/patch',post)).json();assert.deepEqual(body.actor,{id:'local1',name:'测试老师'});assert.equal(body.historyEntries[0].user,'测试老师');
 assert.equal((await f.request('/api/state/patch',{...post,headers:{...post.headers,origin:'https://evil.example'}})).status,403);
 assert.equal((await f.request('/api/user/identify',post)).status,403);
 await f.request('/api/auth/logout',{method:'POST',headers:{cookie,origin:'http://localhost:3477'}});
 assert.equal((await f.request('/api/state',{headers:{cookie}})).status,401);
});
test('wrong company, external member and unreviewed identity cannot log in',async t=>{
 for(const option of [{wrongCorp:true},{external:true},{unbound:true}]){
  const f=await fixture(t,option),r=await f.login();assert.notEqual(r.headers.get('location'),'/');assert.ok(!String(r.headers.get('set-cookie')).includes('schedule_session='));
 }
});
test('callback rejects insecure remote URL; disabled mode preserves existing local behavior',async t=>{
 assert.throws(()=>new DingTalkAuth({enabled:true,redirectUri:'http://evil.example/auth/dingtalk/callback'}),/HTTPS/);
 const f=await fixture(t,{auth:{enabled:false}});assert.equal((await f.request('/api/state')).status,200);assert.deepEqual(await(await f.request('/api/auth/session')).json(),{required:false});
});
