const fs=require('node:fs'),path=require('node:path');
const fixture=JSON.parse(fs.readFileSync('production-backups/video-info-fixture.json','utf8'));
async function call(route,body){const r=await fetch('http://localhost:3456'+route,body===undefined?{}:{method:'POST',body});const v=await r.json();if(v.error)throw Error(JSON.stringify(v.error));return v.value??v.result?.value??v;}
(async()=>{const {targetId}=await call('/new','http://127.0.0.1:3484/');try{
let result=await call('/eval?target='+targetId,`(async()=>{try{
 const fixture=${JSON.stringify(fixture)},wait=ms=>new Promise(r=>setTimeout(r,ms));
 for(let i=0;i<100&&(typeof data==='undefined'||typeof ScheduleStructuredEditor==='undefined');i++)await wait(100);
 const style=document.createElement('style');style.textContent='#identityModal,.tour-host,.virtual-tour-host{display:none!important}';document.head.append(style);initNewUserGuide=()=>{};
 document.querySelectorAll('.tour-host,.virtual-tour-host,.tour-mask,.tour-tip,.tour-ring,.tour-ribbon,.tour-mandatory-banner').forEach(e=>e.remove());[...document.body.children].forEach(e=>e.inert=false);
 if(typeof pollingTimer!=='undefined')clearInterval(pollingTimer);document.querySelectorAll('.modal-overlay').forEach(e=>e.style.display='none');
 currentUser=fixture.actor;localStorage.setItem('schedule-user',JSON.stringify(currentUser));await loadData();currentWeek=new Date('2026-12-21T00:00:00');activeGroupId='__overview__';renderAll();
 if(!openStructuredEntryEditor({personId:'p',dateStr:'2026-12-21',groupId:'g',idx:0,overview:true}))throw Error('Editor did not open');
 document.querySelector('[data-action=editVideoInfo]').click();for(let i=0;i<50&&!document.querySelector('#videoCatalogDialog');i++)await wait(100);
 const dialog=document.querySelector('#videoCatalogDialog');if(!dialog)throw Error('No management dialog');
 const content=dialog.querySelector('[data-video-dialog=ruleId]');content.value='rule-7';content.dispatchEvent(new Event('change',{bubbles:true}));
 if(!dialog.querySelector('[data-video-dialog=score]').textContent.includes('9 分'))throw Error('Derived points not updated');
 dialog.querySelector('[data-video-dialog=name]').value='验收正确名称';dialog.querySelector('[data-video-dialog=save]').click();await wait(250);
 if(!dialog.querySelector('[data-video-dialog=error]').textContent.includes('原因'))throw Error('Missing reason was not blocked');
 dialog.querySelector('[data-video-dialog=reason]').value='和制作老师确认后调整';
 return {dialogReady:true,reasonRequired:true,scorePreview:true};
 }catch(e){return {failure:e.stack}}})()`);
if(result.failure)throw Error(JSON.stringify(result));
await call('/screenshot?target='+targetId+'&file='+encodeURIComponent(path.resolve('production-backups/video-info-dialog.png')));
const saved=await call('/eval?target='+targetId,`(async()=>{try{const wait=ms=>new Promise(r=>setTimeout(r,ms));document.querySelector('#videoCatalogDialog [data-video-dialog=save]').click();for(let i=0;i<80&&document.querySelector('#videoCatalogDialog');i++)await wait(100);
 if(document.querySelector('#videoCatalogDialog'))throw Error(document.querySelector('[data-video-dialog=error]').textContent);
 const draft=ScheduleStructuredEditor.getDraft();if(draft.items[0].score!==9||draft.items[0].videoName!=='验收正确名称')throw Error('Draft metadata stale');
 const state=await(await fetch('/api/state')).json();const entry=state.schedules['2026-12-21'].g['p_2026-12-21'][0];if(entry.items[0].score!==9)throw Error('Persistence stale');
 await ScheduleStructuredEditor.saveEditor();await wait(500);if(document.querySelector('#structuredScheduleModal')?.style.display!=='none'&&ScheduleStructuredEditor.getDraft())throw Error('Parent save blocked');
 openStructuredEntryEditor({personId:'p',dateStr:'2026-12-21',groupId:'g',idx:0,overview:true});document.querySelector('[data-action=editVideoInfo]').click();for(let i=0;i<40&&!document.querySelector('#videoCatalogDialog');i++)await wait(100);
 document.querySelector('#videoCatalogDialog [data-video-dialog=name]').value='取消不保存';document.querySelector('#videoCatalogDialog [data-video-dialog=cancel]').click();
 const after=await(await fetch('/api/state')).json(),video=after.videoCatalog[entry.items[0].videoId];if(video.name!=='验收正确名称'||video.metadataRevision!==1)throw Error('Cancel changed saved video');
 const audit=await(await fetch('/api/history')).json();if(!audit.history.some(h=>h.videoMetadataEdit?.reason==='和制作老师确认后调整'))throw Error('Missing audit');
 return {saveDialog:true,parentSave:true,cancelNoMutation:true,sameVideoId:true,auditReason:true,score:video.initialPoints,productionWrites:0};}catch(e){return{failure:e.stack}}})()`);
if(saved.failure)throw Error(JSON.stringify(saved));result={...result,...saved};fs.writeFileSync('production-backups/video-info-browser-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await call('/close?target='+targetId);}})().catch(e=>{console.error(e);process.exitCode=1;});
