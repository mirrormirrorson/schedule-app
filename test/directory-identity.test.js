const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'schedule-identity-test-'));
process.env.DB_PATH=path.join(directory,'db.json');process.env.DATABASE_URL='';process.env.FEISHU_LOCAL_SYNC='false';process.env.DINGTALK_LOGIN_REQUIRED='false';
const {DingTalkDirectory}=require('../lib/dingtalk-directory');let refreshes=0;
const original=DingTalkDirectory.prototype.refresh;
DingTalkDirectory.prototype.refresh=async function(){refreshes++;this.refreshedAt=Date.now();return this.people=[{userId:'verified-directory-id',name:'通讯录本人',department:'运营一部',departmentPath:'运营一部-测试组',thirdDepartment:'测试组'}];};
const {app,store}=require('../server');
test('directory-selected identity accepts only current directory member ID, rejects arbitrary names and reuses directory cache',async t=>{
 await store.init();const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));DingTalkDirectory.prototype.refresh=original;fs.rmSync(directory,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 const search=await(await fetch(base+'/api/identity/search?q=通讯录')).json();assert.equal(search.people.length,1);
 const select=userId=>fetch(base+'/api/user/select',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId,name:'冒用姓名'})});
 assert.equal((await select('fake-id')).status,400);
 const result=await(await select('verified-directory-id')).json();assert.equal(result.user.name,'通讯录本人');assert.equal(result.user.directoryPerson.userId,'verified-directory-id');
 await select('verified-directory-id');assert.equal(refreshes,1);
});
