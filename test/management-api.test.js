const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'management-api-'));process.env.DB_PATH=path.join(dir,'db.json');delete process.env.DATABASE_URL;
const {app,store}=require('../server');
test('patch and full-state APIs reject internal deletion; external deletion with score cleanup and additions work',async t=>{
 await store.init();let state=await store.getState();await store.replaceState({...state,internalPeople:[{id:'i',name:'内部'}],externalPeople:[{id:'e',name:'外协'}],weekPeople:{},personRadarFields:[],personRadarScores:{e:{r:4}}},state._revision);
 const user=await store.identify('普通权限验收');const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 const post=async(route,body)=>{const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
 state=await store.getState();const original=state._revision;
 let result=await post('/api/state/patch',{actor:user,mutationId:'forbidden-internal-1',changes:[{path:['internalPeople'],before:{exists:true,value:state.internalPeople},after:{exists:true,value:[]}}]});assert.equal(result.status,403);assert.equal((await store.getState())._revision,original);
 result=await post('/api/state',{...state,actor:user,internalPeople:[]});assert.equal(result.status,403);assert.equal((await store.getState())._revision,original);
 result=await post('/api/state/patch',{actor:user,mutationId:'external-removal-1',changes:[{path:['externalPeople'],before:{exists:true,value:state.externalPeople},after:{exists:true,value:[]}},{path:['personRadarScores','e'],before:{exists:true,value:{r:4}},after:{exists:false}}]});assert.equal(result.status,200);
 state=await store.getState();result=await post('/api/state/patch',{actor:user,mutationId:'internal-addition-1',changes:[{path:['internalPeople'],before:{exists:true,value:state.internalPeople},after:{exists:true,value:[...state.internalPeople,{id:'new',name:'新增内部'}]}}]});assert.equal(result.status,200);
 state=await store.getState();result=await post('/api/state',{...state,actor:user,personRadarFields:[{id:'evil',name:'绕过'}]});assert.equal(result.status,403);
});
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
