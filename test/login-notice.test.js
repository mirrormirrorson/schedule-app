const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const express = require('express');
const {UserSupportStore, mountUserSupport, NOTICE_VERSION, GUIDE_VERSION}=require('../lib/user-support');
const script = name => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', name + '.js'), 'utf8');

function page(store = new Map(), completed = true) {
  const children = [], requests = [], tours = [];
  const ctx = {
    URLSearchParams, API_BASE:'', currentUser:{id:'a',name:'甲'},
    document:{
      getElementById:id=>children.find(el=>el.id===id),
      body:{appendChild:el=>children.push(el)},
      createElement(tag){
        const events = {}, button = {focus(){}},error={};
        return {
          tag, button, error, events, setAttribute(){}, querySelector:s=>s==='button'?button:error,
          addEventListener:(name,fn)=>{ events[name]=fn; },
          showModal(){ this.open=true; },
          close(){ if(this.open){this.open=false;queueMicrotask(events.close);} },
          remove(){ const i=children.indexOf(this);if(i!==-1)children.splice(i,1); }
        };
      }
    },
    permissionActor(){return ctx.currentUser;},
    async fetch(url,opts){
      requests.push([url,opts?.method||'GET']);
      if(opts?.method==='POST'){
        const {actor,version,acknowledged}=JSON.parse(opts.body);
        assert.equal(url,'/api/onboarding/notice');
        assert.equal(version,NOTICE_VERSION);
        assert.equal(acknowledged,true);
        if(ctx.failOnce){ctx.failOnce=false;throw Error('offline');}
        store.set(actor.id,true);
      }
      const id=ctx.currentUser.id;
      return {ok:true,json:async()=>({ok:true,version:GUIDE_VERSION,completed,noticeVersion:NOTICE_VERSION,noticeAcknowledged:!!store.get(id)})};
    },
    async startScheduleTour(options){
      assert.equal(children.length,0,'login notice and tutorial must not stack');
      tours.push(options);
      return {close(){}};
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(script('user-support'),ctx);
  return {ctx,children,requests,tours};
}

const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
test('notice precedes the required guide and never writes completion or schedule data',async()=>{
  const {ctx,children,requests,tours} = page(new Map(),false);
  const starting = ctx.initNewUserGuide();
  await nextTurn();
  assert.equal(children.length,1);
  assert.equal(children[0].open,true);
  const text=children[0].innerHTML.replace(/<[^>]+>/g,'');
  assert.match(text,/从 9 分上调到 15 分[\s\S]*剪辑老师[\s\S]*来不及再接其他视频[\s\S]*档期补偿单[\s\S]*什么时候补[\s\S]*哪些情况不补/);
  assert.doesNotMatch(text,/加班|免补/);
  for (const phrase of ['按天均分','半小时 1 分','1 小时 2 分','排班周开始前','60 分钟内','2/3','不封顶','10 分，补 7 分','移回原位','不用手动填','制作老师的绩效']) {
    assert.ok(text.includes(phrase),phrase);
  }
  assert.equal(requests.length,1);
  let cancelled=false;
  children[0].events.cancel({preventDefault(){cancelled=true;}});
  assert.equal(cancelled,true);
  assert.equal(requests.length,1);
  children[0].button.onclick();
  children[0].button.onclick();
  await starting;
  assert.equal(tours[0].required,true);
  assert.equal(requests.length,2);
  assert.match(requests[0][0],/^\/api\/onboarding\?/);
  assert.equal(requests[0][1],'GET');
  assert.deepEqual(requests[1],['/api/onboarding/notice','POST']);
});

test('acknowledgement survives a fresh device, switching back and signing in again',async()=>{
  const store = new Map();
  async function dismiss({ctx,children}) {
    const starting = ctx.initNewUserGuide();
    await nextTurn();
    assert.equal(children[0].tag,'dialog');
    children[0].button.onclick();
    await starting;
    assert.equal(children.length,0);
  }
  await dismiss(page(store));
  const refreshed = page(store);
  const starting = refreshed.ctx.initNewUserGuide();
  assert.equal(refreshed.requests.length,1);
  await starting;
  refreshed.ctx.currentUser={id:'b',name:'乙'};
  await dismiss(refreshed);
  refreshed.ctx.currentUser={id:'a',name:'甲'};
  await refreshed.ctx.initNewUserGuide();
  assert.equal(refreshed.children.length,0);
  refreshed.ctx.initDingTalkLogin=async()=>false;
  await vm.runInNewContext(script('bootstrap'),refreshed.ctx);
  const returning=page(store,false);
  await returning.ctx.initNewUserGuide();
  assert.equal(returning.requests.length,1);
  assert.equal(returning.tours[0].required,true);
});

test('failed acknowledgement retains the notice and retry must succeed before entering the tour',async()=>{
  const store=new Map();
  const {ctx,children,tours}=page(store,false);
  const starting=ctx.initNewUserGuide();
  await nextTurn();
  ctx.failOnce=true;
  await children[0].button.onclick();
  assert.equal(store.size,0);
  assert.equal(tours.length,0);
  assert.equal(children[0].open,true);
  assert.equal(children[0].error.hidden,false);
  assert.equal(children[0].button.disabled,false);
  await children[0].button.onclick();
  await starting;
  assert.equal(store.get('a'),true);
  assert.equal(tours.length,1);
});

test('identity selection and tutorial sandbox stay clear; stale identity cannot start a guide',async()=>{
  const {ctx,children,requests} = page();
  children.push({id:'identityModal'});
  await ctx.initNewUserGuide();
  assert.equal(children.length,1);
  children.pop();
  ctx.ScheduleVirtualTutorial=true;
  await ctx.initNewUserGuide();
  assert.equal(children.length,0);
  ctx.ScheduleVirtualTutorial=false;
  const pending=ctx.initNewUserGuide();
  await nextTurn();
  ctx.currentUser=null;
  children[0].button.onclick();
  children[0].close();
  await pending;
  assert.equal(requests.length,1);
  assert.equal(requests[0][1],'GET');
});

test('notice API persists only for the verified account and cannot mark the tour complete',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'notice-api-'));
  const file=path.join(dir,'support.json'),support=new UserSupportStore({file});
  const app=express();app.use(express.json());
  const actor={id:'a',name:'甲'};
  mountUserSupport(app,{support,authorize:async a=>a?.id===actor.id&&a?.name===actor.name?actor:null});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve)); fs.rmSync(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port+'/api/onboarding';
  const get=()=>fetch(base+'?actorId=a&actorName=甲').then(r=>r.json());
  const post=body=>fetch(base+'/notice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const state=await get();
  assert.equal(state.noticeAcknowledged,false);
  const body={actor,version:state.noticeVersion,acknowledged:true};
  assert.equal((await post({...body,actor:{id:'a',name:'乙'}})).status,403);
  assert.equal((await post({...body,version:GUIDE_VERSION})).status,400);
  assert.equal((await post({...body,acknowledged:false})).status,400);
  assert.equal((await get()).noticeAcknowledged,false);
  assert.equal((await post(body)).status,200);
  assert.equal((await post(body)).status,200);
  assert.equal((await get()).noticeAcknowledged,true);
  const reload=new UserSupportStore({file});
  assert.deepEqual(await reload.onboarding('a'),{completed:false,noticeAcknowledged:true});
  await reload.complete('b');
  assert.deepEqual(await reload.onboarding('b'),{completed:true,noticeAcknowledged:false});
  reload.persist=()=>{throw Error('disk full');};
  await assert.rejects(reload.complete('b',NOTICE_VERSION),/disk full/);
  assert.equal((await reload.onboarding('b')).noticeAcknowledged,false);
});

test('one indexed PostgreSQL lookup for both flags and a single idempotent notice insert',async()=>{
  const queries=[];
  const pool={query:async(sql,args)=>{queries.push({sql,args});return {rows:[{version:NOTICE_VERSION}]};}};
  const support=new UserSupportStore({pool});
  assert.deepEqual(await support.onboarding('a'),{completed:false,noticeAcknowledged:true});
  await support.complete('a',NOTICE_VERSION);
  assert.equal(queries.length,3);
  assert.match(queries[1].sql,/SELECT version FROM app_onboarding/);
  assert.deepEqual(queries[1].args,['a',GUIDE_VERSION,NOTICE_VERSION]);
  assert.match(queries[2].sql,/ON CONFLICT DO NOTHING/);
  assert.deepEqual(queries[2].args,['a',NOTICE_VERSION]);
});
