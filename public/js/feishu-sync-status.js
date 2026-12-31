let feishuStatusTimer;
async function refreshFeishuSyncStatus(){
 if(window.ScheduleVirtualTutorial){const label=document.getElementById('feishuSyncStatus');if(label){label.textContent='转跳绩效表';label.className='btn performance-table-link';label.title='正式排班后点击这里，可打开制作老师的绩效表；教学中不跳转';label.onclick=event=>event.preventDefault();}return;}
 const el=document.getElementById('feishuSyncStatus'),retry=document.getElementById('feishuRetryButton');if(!el)return;
 if(el.disabled)return; // The offline copy has no external link or sync work.
 clearTimeout(feishuStatusTimer);let delay=30000;
 try{
  if(document.hidden){feishuStatusTimer=setTimeout(refreshFeishuSyncStatus,delay);return;}
  const response=await fetch('/api/feishu-sync/status',{cache:'no-store'});const state=await response.json();if(!response.ok||!state.ok)throw Error('状态读取失败');
  const inactive=['disabled','offline-preview-no-external-writes'].includes(state.mode);
  const pending=state.pending||0;
  const message=inactive?'飞书：未启用同步':state.error?'飞书：同步失败':pending||state.running?'飞书：同步中（'+pending+'）':state.frozenChanges?.length?'飞书：已封账月份的变更未同步':state.lastSuccess?'飞书：同步成功':'飞书：暂无待同步记录';
  el.dataset.syncStatus=message;
  el.className='btn performance-table-link'+(state.error?' sync-error':'');
  const detail=inactive?'当前为离线预览，不会写入飞书':state.frozenChanges?.length?'已封账月份不会再随网页改动；如需调整请人工复核':state.lastSuccess?'最近同步成功：'+new Date(state.lastSuccess).toLocaleString('zh-CN'):'保存后约60秒合并同步；此状态与排班保存状态独立';
  el.title='点击打开制作老师的绩效表\n'+message+'\n'+detail;
  if(retry)retry.hidden=inactive||!state.error;delay=pending?5000:30000;
 }catch(error){el.dataset.syncStatus='飞书：状态暂不可读取';el.className='btn performance-table-link sync-error';el.title='点击打开制作老师的绩效表\n飞书状态暂不可读取；排班保存与飞书同步是两条独立状态，请稍后重试';if(retry)retry.hidden=false;}
 feishuStatusTimer=setTimeout(refreshFeishuSyncStatus,delay);
}
async function retryFeishuSync(){
 const button=document.getElementById('feishuRetryButton');if(button)button.disabled=true;
 try{const response=await fetch('/api/feishu-sync/retry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({actor:currentUser?{id:currentUser.id,name:currentUser.name}:null})});const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'重试失败');await refreshFeishuSyncStatus();}catch(error){toast(error.message);}finally{if(button)button.disabled=false;}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshFeishuSyncStatus();});
refreshFeishuSyncStatus();
