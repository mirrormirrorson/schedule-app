const test = require('node:test');
const assert = require('node:assert/strict');
const { DingTalkClient } = require('../lib/dingtalk-notifier');
const { DingTalkDirectory } = require('../lib/dingtalk-directory');

test('directory reuses app credentials, filters inactive users and caches searches', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    let payload;
    if (url.includes('/v1.0/oauth2/accessToken')) {
      payload = { accessToken: 'safe-token', expireIn: 7200 };
    } else if (url.includes('/department/listsub')) {
      payload = options.body.includes('"dept_id":1')
        ? { errcode: 0, result: [{ dept_id: 2, name: '运营一部' }] }
        : { errcode: 0, result: [] };
    } else if (url.includes('/user/list')) {
      payload = options.body.includes('"dept_id":2')
        ? { errcode: 0, result: { list: [
          { userid: 'u-1', name: '在职老师', active: true },
          { userid: 'u-2', name: '离职老师', active: false },
        ], has_more: false } }
        : { errcode: 0, result: { list: [], has_more: false } };
    } else {
      payload = { errcode: 404, errmsg: 'unexpected test URL' };
    }
    return { ok: true, json: async () => payload };
  };
  const client = new DingTalkClient({ clientId: 'app-key', clientSecret: 'app-secret', fetchImpl });
  assert.equal(client.configured, false);
  assert.equal(client.credentialsConfigured, true);
  const directory = new DingTalkDirectory({ client, cacheMs: 60 * 60 * 1000 });

  assert.deepEqual(await directory.search('老师'), [
    { userId: 'u-1', name: '在职老师', department: '运营一部', thirdDepartment: '运营一部', departmentPath: '运营一部' },
  ]);
  const callCount = calls.length;
  assert.deepEqual(await directory.search('在职'), [
    { userId: 'u-1', name: '在职老师', department: '运营一部', thirdDepartment: '运营一部', departmentPath: '运营一部' },
  ]);
  assert.equal(calls.length, callCount, 'second search should use the in-memory snapshot');
});
test('directory selects deepest department and preserves the complete operating-department path',async()=>{
 const directory=new DingTalkDirectory({client:{credentialsConfigured:true},rootDeptId:679021886});
 directory.listSubDepartments=async id=>id===679021886?[{dept_id:2,name:'小葵花组'}]:id===2?[{dept_id:3,name:'内容团队'}]:[];
 directory.listDepartmentUsers=async()=>[{userid:'same',name:'同一老师',active:true}];
 const people=await directory.refresh();
 assert.equal(people.length,1);assert.equal(people[0].department,'内容团队');assert.equal(people[0].thirdDepartment,'小葵花组');assert.equal(people[0].departmentPath,'运营一部-小葵花组-内容团队');
});
