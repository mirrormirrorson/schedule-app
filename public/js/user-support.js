// Versioned live-page guidance; the user's actions use normal schedule/search APIs.
(function(){
 let tutorial=null,ticket=0,feedbackOffset=0,feedbackRequest=0;
 function showScheduleNotice(version,isCurrent){
  const panel=document.createElement('dialog');
  panel.className='schedule-notice';
  panel.setAttribute('aria-labelledby','scheduleNoticeTitle');
  panel.innerHTML=`
   <header>
    <h2 id="scheduleNoticeTitle">每日排班基准从 9 分上调到 15 分</h2>
    <p>一条营销号视频 5 分，每人每天排 3 条刚好排满。</p>
    <p>修改单按预计工时自动计分：半小时 1 分，1 小时 2 分。</p>
    <p><span class="notice-meter">空余 <b>5/15</b></span> 表示已排 5 分，还能排 10 分。跨天任务按天均分。</p>
   </header>
   <section class="notice-reason">
    <h3>为什么新增「档期补偿单」？</h3>
    <p>剪辑老师为项目预留了档期，临时取消或改期时，可能来不及再接其他视频。为了补偿这段空档，我们新增了<strong>档期补偿单</strong>。</p>
   </section>
   <dl>
    <div><dt>什么时候补</dt><dd>进入排班当周，取消或移走任务，系统会给原执行老师自动留单。<strong>不用手动填，原档期可以继续接单。</strong></dd></div>
    <div><dt>怎么算分</dt><dd>按实际释放分数的 <strong>2/3</strong> 补偿，四舍五入，不封顶。<br>例如，<strong>释放 10 分，补 7 分。</strong>移回原位会撤回对应补偿。</dd></div>
    <div><dt>哪些情况不补</dt><dd>排班周开始前，取消或移动都不产生补偿单。<br>当周新建或移到新位置的任务，<strong>60 分钟内</strong>取消或再移走，新位置也不会留下补偿单。</dd></div>
   </dl>
   <p class="notice-reminder">排班关系到制作老师的绩效。任务有变，请尽早调整，方便老师接新单。</p>
   <p class="notice-reminder" role="alert" hidden></p>
   <footer><button type="button" class="btn btn-p" autofocus>我知道了</button></footer>`;
  document.body.appendChild(panel);
  return new Promise(resolve=>{
   const button=panel.querySelector('button'),error=panel.querySelector('[role="alert"]');
   tutorial={close:()=>panel.close()};
   panel.addEventListener('cancel',event=>event.preventDefault());
   button.onclick=async()=>{
    if(button.disabled||!isCurrent())return;
    if(typeof ensureScheduleIdentity==='function'&&!ensureScheduleIdentity(true))return;
    button.disabled=true;button.textContent='正在确认…';error.hidden=true;
    try{
     const result=await api('/api/onboarding/notice',{version,acknowledged:true});
     if(!result.noticeAcknowledged||result.noticeVersion!==version)throw Error('确认失败');
     panel.close();
    }catch{
     error.textContent='通知确认未保存，请检查网络后重试。';error.hidden=false;
     button.disabled=false;button.textContent='我知道了';button.focus();
    }
   };
   panel.addEventListener('keydown',event=>event.stopPropagation());
   panel.addEventListener('close',()=>{panel.remove();resolve();},{once:true});
   panel.showModal();
  });
 }
 function queryActor(){return new URLSearchParams({actorId:currentUser.id,actorName:currentUser.name});}
 async function api(url,body){const response=await fetch(API_BASE+url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,actor:permissionActor()})}:{});const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败，请重试');return result;}
 function modal(title,kind='support-form'){
  const overlay=document.createElement('div');overlay.className='support-overlay';overlay.innerHTML=`<section class="support-dialog ${kind}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h3>${esc(title)}</h3></header><div class="support-body"></div><footer></footer></section>`;document.body.appendChild(overlay);
  const previous=document.activeElement,background=[...document.body.children].filter(el=>el!==overlay).map(el=>[el,el.inert]);for(const [el]of background)el.inert=true;
  function trap(event){if(!overlay.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();return;}event.stopPropagation();if(event.key==='Escape'){event.preventDefault();return;}if(event.key==='Tab'){const list=[...overlay.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(el=>!el.disabled&&!el.hidden);const first=list[0],last=list.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}}
  overlay.addEventListener('keydown',trap);const block=event=>{if(!overlay.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();}};document.addEventListener('keydown',block,true);
  return {overlay,body:overlay.querySelector('.support-body'),footer:overlay.querySelector('footer'),close(){document.removeEventListener('keydown',block,true);overlay.remove();for(const [el,inert]of background)if(el.isConnected)el.inert=inert;previous?.focus?.();}};
 }
 window.initNewUserGuide=async function(){
  if(!currentUser?.id||window.ScheduleVirtualTutorial||document.getElementById('identityModal'))return;
  const userId=currentUser.id,sequence=++ticket;
  if(tutorial){tutorial.close();tutorial=null;}
  const isCurrent=()=>sequence===ticket&&currentUser?.id===userId;
  const wait=document.createElement('div');wait.className='tour-host';wait.innerHTML='<p class="tour-loading">正在检查首次操作指引…</p>';document.body.appendChild(wait);tutorial={close:()=>wait.remove()};
  try{
   const state=await api('/api/onboarding?'+queryActor());
   wait.remove();
   if(!isCurrent())return;
   if(state.noticeVersion&&!state.noticeAcknowledged){
    await showScheduleNotice(state.noticeVersion,isCurrent);
    if(!isCurrent())return;
   }
   tutorial=null;
   if(state.completed)return;
   tutorial=await startScheduleTour({version:state.version,required:true,complete:async()=>{if(currentUser?.id!==userId)throw Error('当前账号已改变，请刷新重试');await api('/api/onboarding/complete',{version:state.version,acknowledged:true});tutorial=null;}});
  }catch(error){
   if(!isCurrent()){wait.remove();return;}
   if(!wait.isConnected)document.body.appendChild(wait);
   tutorial={close:()=>wait.remove()};
   wait.querySelector('p').textContent=error.message;
   const retry=document.createElement('button');retry.className='btn';retry.textContent='重试读取指引';retry.onclick=()=>initNewUserGuide();wait.querySelector('p').appendChild(retry);
  }
 };
 window.replayUserGuide=async function(){if(!currentUser)return;const userId=currentUser.id;tutorial?.close();try{const state=await api('/api/onboarding?'+queryActor());if(currentUser?.id!==userId)return;tutorial=await startScheduleTour({version:state.version,required:!state.completed,complete:async()=>{if(currentUser?.id!==userId)throw Error('当前账号已改变，请刷新重试');await api('/api/onboarding/complete',{version:state.version,acknowledged:true});tutorial=null;}});}catch(error){toast(error.message);}};
 window.openFeedbackForm=function(){
  if(!currentUser)return toast('请先选择姓名');const dialog=modal('问题反馈');
  dialog.body.innerHTML=`<p class="support-intro">描述你遇到的情况，管理员可以在管理后台查看。请勿填写密码、密钥等敏感信息。</p><form id="feedbackForm"><label>问题类型<select name="category"><option>使用问题</option><option>显示异常</option><option value="绩效与同步">制作老师的绩效与同步</option><option>功能建议</option><option>其他</option></select></label><label>相关排期日期（可选）<input name="scheduleDate" type="date"></label><label class="support-wide">问题描述 <span>必填</span><textarea name="description" minlength="5" maxlength="3000" rows="4" required placeholder="例如：哪位老师、哪个视频、哪里不符合预期？"></textarea></label><label class="support-wide">操作步骤（可选）<textarea name="steps" maxlength="2000" rows="3" placeholder="先点击什么，再做了什么？你希望出现什么结果？"></textarea></label></form><p class="support-error" role="alert"></p>`;
  dialog.footer.innerHTML='<button class="btn" type="button">取消</button><button class="btn btn-p" type="submit" form="feedbackForm">提交反馈</button>';
  dialog.footer.firstChild.onclick=()=>dialog.close();const requestId=crypto.randomUUID(),form=dialog.body.querySelector('form');form.onsubmit=async event=>{event.preventDefault();const button=dialog.footer.lastChild;button.disabled=true;try{const result=await api('/api/feedback',{...Object.fromEntries(new FormData(form)),requestId});dialog.body.replaceChildren();const done=document.createElement('p');done.className='support-success';done.textContent='反馈已提交，管理员会查看处理。编号：'+result.id;dialog.body.appendChild(done);dialog.footer.innerHTML='<button class="btn btn-p" type="button">完成</button>';dialog.footer.firstChild.onclick=()=>dialog.close();dialog.footer.firstChild.focus();}catch(error){dialog.body.querySelector('.support-error').textContent=error.message;button.disabled=false;}};form.elements.category.focus();
 };
 window.loadFeedbackPanel=async function(reset=true){
  if(!isPermissionAdmin())return;const sequence=++feedbackRequest,panel=document.getElementById('feedbackList');if(reset){feedbackOffset=0;panel.replaceChildren();}const offset=feedbackOffset;const button=document.getElementById('feedbackMore');button.hidden=true;
  document.getElementById('feedbackMessage').textContent='读取中…';
  try{const result=await api('/api/admin/feedback?'+queryActor()+'&offset='+offset);if(!isPermissionAdmin()||sequence!==feedbackRequest)return;for(const row of result.items){const card=document.createElement('article');card.className='feedback-record';card.innerHTML=`<header><strong>${esc(row.category==='绩效与同步'?'制作老师的绩效与同步':row.category)} · ${esc(row.user_name)}</strong><small>${esc(new Date(row.created_at).toLocaleString('zh-CN',{hour12:false}))}</small></header><p class="feedback-description"></p><p class="feedback-steps"></p><small>相关日期：${esc(row.schedule_date||'未填写')} · ${esc(row.id)}</small><div class="feedback-actions"><select aria-label="处理状态">${['待处理','处理中','已解决'].map(status=>`<option ${row.status===status?'selected':''}>${status}</option>`).join('')}</select><input maxlength="2000" aria-label="处理备注" placeholder="处理备注（可选）"><button class="btn" type="button">保存处理结果</button></div><p class="support-error" role="status"></p>`;
    card.querySelector('.feedback-description').textContent=row.description;card.querySelector('.feedback-steps').textContent=row.steps?'操作步骤：'+row.steps:'';card.querySelector('input').value=row.admin_reply||'';card.querySelector('button').onclick=async()=>{const save=card.querySelector('button');save.disabled=true;try{await api('/api/admin/feedback/'+encodeURIComponent(row.id),{status:card.querySelector('select').value,reply:card.querySelector('input').value});card.querySelector('[role="status"]').textContent='已保存';}catch(error){card.querySelector('[role="status"]').textContent=error.message;}finally{save.disabled=false;}};panel.appendChild(card);}
   feedbackOffset=offset+result.items.length;button.hidden=!result.hasMore;document.getElementById('feedbackMessage').textContent=panel.children.length?'按提交时间从新到旧排列':'暂无问题反馈';
  }catch(error){if(sequence===feedbackRequest)document.getElementById('feedbackMessage').textContent=error.message;}
 };
})();
