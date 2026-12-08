const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('performance navigation uses exact production ledger, a safe new tab, and wider responsive workspace',()=>{
 const html=read('public/index.html'),css=read('public/css/production-form.css');
 assert.match(html,/<a id="feishuSyncStatus" class="btn performance-table-link" href="https:\/\/bqgx3g5hv5y\.feishu\.cn\/base\/WDqmbOJvwaVAcYsBOwicXi5vnpc\?table=tblRt8Qozyr4nOQB&amp;view=vewlDe8J4W" target="_blank" rel="noopener noreferrer"[^>]*>转跳绩效表<\/a>/);
 assert.match(css,/\.main \{ max-width:2200px;padding:20px 32px; \}/);
 assert.match(css,/@media\(max-width:800px\)\{\.main\{padding:16px;\}\}/);
});
test('sync refresh never overwrites the navigation label, and keeps status/error details without faster polling',async()=>{
 const element={textContent:'转跳绩效表',dataset:{},className:'btn performance-table-link',title:''};let state={ok:true,lastSuccess:Date.now(),pending:0},fail=false,delays=[];
 const context={window:{},document:{hidden:false,getElementById:id=>id==='feishuSyncStatus'?element:null,addEventListener(){}},fetch:async()=>{if(fail)throw Error('network');return {ok:true,json:async()=>state};},setTimeout:(_fn,delay)=>{delays.push(delay);return 1;},clearTimeout(){}};
 vm.createContext(context);vm.runInContext(read('public/js/feishu-sync-status.js').replace(/refreshFeishuSyncStatus\(\);\s*$/,''),context);
 await context.refreshFeishuSyncStatus();assert.equal(element.textContent,'转跳绩效表');assert.ok(element.title.includes('同步成功'));assert.equal(delays.at(-1),30000);
 state={ok:true,pending:2};await context.refreshFeishuSyncStatus();assert.equal(element.textContent,'转跳绩效表');assert.equal(delays.at(-1),5000);
 state={ok:true,error:'failure'};await context.refreshFeishuSyncStatus();assert.ok(element.className.includes('sync-error'));assert.ok(element.title.includes('同步失败'));
 fail=true;await context.refreshFeishuSyncStatus();assert.equal(element.textContent,'转跳绩效表');assert.ok(element.title.includes('暂不可读取'));
});
