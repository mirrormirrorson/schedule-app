const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {projectRefreshSummary}=require('../lib/project-refresh-summary'),{DingTalkDirectory}=require('../lib/dingtalk-directory');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('project count distinguishes total from added, changed and removed, ignoring sort shifts',()=>{
 const before=[{id:'a',name:'甲',departments:['组1'],sourceIndex:1},{id:'b',name:'乙',departments:[]}];
 assert.deepEqual(projectRefreshSummary(before,[{...before[0],sourceIndex:20},before[1]]),{total:2,added:0,changed:0,removed:0});
 assert.deepEqual(projectRefreshSummary(before,[{...before[0],name:'甲改'},{id:'c',name:'丙'}]),{total:2,added:1,changed:1,removed:1});
});
test('manual directory refresh is shared across concurrent requests, throttled ten minutes and retries failures',async()=>{
 const directory=new DingTalkDirectory({});let calls=0;directory.refresh=async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,5));return [];};
 await Promise.all([directory.refreshManually(),directory.refreshManually(),directory.refreshManually()]);assert.equal(calls,1);assert.equal((await directory.refreshManually()).cached,true);assert.equal(calls,1);
 directory.lastManualRefresh=Date.now()-600001;await directory.refreshManually();assert.equal(calls,2);
 directory.lastManualRefresh=0;directory.refresh=async()=>{throw Error('failed');};await assert.rejects(directory.refreshManually());assert.equal(directory.lastManualRefresh,0);
});
test('searches use a shared six-hour directory cache rather than refetching on every form use',async()=>{
 const directory=new DingTalkDirectory({});let count=0;directory.refresh=async()=>{count++;directory.refreshedAt=Date.now();directory.people=[{name:'老师',department:'部门'}];};
 await directory.search('老');await directory.search('老');assert.equal(count,1);assert.equal(directory.cacheMs,21600000);
 directory.refreshedAt=Date.now()-directory.cacheMs-1;await directory.search('老');assert.equal(count,2);
});
test('required guide cannot pause; completion persists only on finish',()=>{
 const guide=read('public/js/onboarding-tour.js'),support=read('public/js/user-support.js');
 assert.doesNotMatch(guide,/data-tour-pause/);assert.match(guide,/tour-mandatory-banner/);assert.match(support,/required:!state.completed/);
 assert.equal((support.match(/api\('\/api\/onboarding\/complete'/g)||[]).length,2);assert.doesNotMatch(guide,/onboarding\/complete/);
});
test('cost guard: sync status reads in-memory status, manual directory refresh has no new timer or DB loop',()=>{
 const server=read('server.js'),directory=read('lib/dingtalk-directory.js'),form=read('public/js/structured-schedule.js');
 assert.match(server,/app\.get\('\/api\/feishu-sync\/status', \(req, res\) => res\.json/);
 assert.doesNotMatch(directory,/setInterval|setTimeout\([^,]*,\s*(?:1000|60000)\)/);
 assert.match(form,/新增 \$\{summary\.added/);assert.match(form,/placeholder="填写准确的项目名称"/);
});

test('hidden state polling sends no request and slow visible requests do not overlap',async()=>{
 const source=read('public/js/state-sync.js'),snippet=source.slice(source.indexOf('function startPolling()'),source.indexOf("window.addEventListener('online'"));
 const callbacks=[];let calls=0,resolve;
 const context={document:{hidden:true},pollingTimer:null,clearInterval(){},setInterval(fn){callbacks.push(fn);return 1;},API_BASE:'',fetch(){calls++;return new Promise(done=>{resolve=done;});},hasPendingSync:()=>false};
 require('node:vm').runInNewContext(snippet,context);context.startPolling();await callbacks[0]();assert.equal(calls,0);
 context.document.hidden=false;const first=callbacks[0]();await callbacks[0]();assert.equal(calls,1);resolve({ok:false});await first;
 const next=callbacks[0]();assert.equal(calls,2);resolve({ok:false});await next;
});
