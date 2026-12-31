(function(root){
 const validContact=draft=>Boolean(draft?.contact?.userId&&draft.contact.name);
 const validProject=draft=>Boolean(validContact(draft)&&String(draft.projectName||'').trim()&&(draft.projectSource==='temporary'||draft.projectId));
 const validVideos=draft=>Boolean(draft?.items?.length&&draft.items.every(item=>item.productionType==='拍摄'||Boolean(item.videoId&&String(item.videoName||'').trim())));
 if(typeof module==='object'&&module.exports){module.exports={validContact,validProject,validVideos};return;}
 let active=null;
 root.startFreeScheduleTour=async function({complete,required=true}){
  active?.close();
  const d=document,w=window,editor=()=>w.ScheduleStructuredEditor,draft=()=>editor()?.getDraft?.();
  let index=0,anchor=null,closed=false,queued=false,savingId=null,startedDraftId=null;
  const newIds=new Set(),baseline=new Set(w.ScheduleDomain.tasks(data).keys()),listeners=[];
  const tasks=()=>w.ScheduleDomain.tasks(data);
  const selectedTask=()=>savingId&&tasks().get(savingId)||[...newIds].map(id=>tasks().get(id)).find(Boolean);
  const tip=d.createElement('aside');tip.className='tour-tip';tip.setAttribute('role','note');tip.setAttribute('aria-live','polite');
  const ring=d.createElement('div');ring.className='tour-ring';const badge=d.createElement('div');badge.className='tour-ribbon';badge.textContent='排班关联制作老师的绩效 · 视频名称很重要';
  const masks=Array.from({length:4},()=>{const el=d.createElement('div');el.className='tour-mask tour-live-mask';return el;});
  const banner=d.createElement('div');banner.className='tour-mandatory-banner';banner.setAttribute('role','alert');d.body.append(...masks,ring,tip,badge,banner);
  const on=(target,event,fn,capture=false)=>{target.addEventListener(event,fn,capture);listeners.push(()=>target.removeEventListener(event,fn,capture));};
  const close=()=>{if(closed)return;closed=true;observer.disconnect();for(const off of listeners)off();for(const {el}of callouts)el.remove();d.body.classList.remove('tour-video-entry','tour-video-manage');tip.remove();ring.remove();badge.remove();banner.remove();for(const mask of masks)mask.remove();if(active?.tip===tip)active=null;};
  active={tip,close};
  const callouts=[['[data-action="newVideo"]','点这里新增，才算登记成功'],['[data-video-manage="rename"]','这里修改名称'],['[data-video-manage="delete"]','这里删除视频']].map(([selector,label])=>{const el=d.createElement('div');el.className='tour-video-callout';el.hidden=true;el.textContent=label;d.body.append(el);return {selector,el};});
  const select=action=>d.querySelector('#structuredScheduleModal [data-action="'+action+'"]');
  const modalOpen=()=>!!draft()&&d.querySelector('#structuredScheduleModal')?.style.display!=='none';
  const block=()=>{const task=selectedTask();return task?[...d.querySelectorAll('.timeline-block')].find(el=>el.dataset.orderId===task.entry.orderId):null;};
  const form=()=>d.querySelector('#structuredScheduleModal [data-role="body"]');
  const at=key=>steps.findIndex(step=>step.key===key);
  const formKeys=new Set(['contact','project','missing','type','product','content','difficulty','difficultyClose','video','videoManage','save']);
  const steps=[
   {key:'overview',target:()=>d.querySelector('#overviewTable'),title:'新版排班来啦，一起上手！',text:'在总表练习，不写入真实排班或制作老师的绩效。\n每天 15 分为满档，先看老师当天还能接多少。\n重点记住：排班关联制作老师的绩效，视频名称一定填准确！',manual:true},
   {key:'week',target:()=>d.querySelector('[onclick="goToScheduleWeek()"]'),title:'准备排下周？从这里出发！',text:"排班关联制作老师的绩效，请按实际填写。点“去排班”，就到下一周啦。",click:true},
   {key:'cell',target:()=>[...d.querySelectorAll('.ov-cell')].find(el=>!el.querySelector('.ov-block')&&!el.classList.contains('timeoff-cell'))||d.querySelector('.ov-cell'),title:'想给哪位老师排班？右键对应日期',text:"右键老师对应的日期格。",done:()=>d.querySelector('#cellContextMenu')?.classList.contains('open')},
   {key:'add',target:()=>d.querySelector('#cellContextMenu button'),title:'点击“新增排班”',text:"点新增排班，一格可放多张单。",done:modalOpen},
   {key:'contact',target:()=>select('contact')?.closest('.structured-contact-field')||select('contact')?.closest('label'),title:'先找到这张单的对接人～',text:"输入姓名，点选搜索结果就好。部门有变化？点“更新通讯录”。",manual:true,valid:()=>validContact(draft()),invalid:'请先点击通讯录里的匹配姓名，所属部门出现后才能继续。'},
   {key:'project',target:()=>d.querySelector('.structured-project-field')?.parentElement||form(),title:'项目叫什么？搜一下就找到～',text:"输入关键词，再点项目结果。找不到可更新项目。",manual:true,valid:()=>validProject(draft()),invalid:'请先选好对接人，再点击一个项目；临时项目需填完整名称。'},
   {key:'missing',target:()=>d.querySelector('.structured-project-field'),title:'没找到项目？别急，先更新！',text:'点“更新项目”；仍没有再点“找不到项目?”，准确填写完整名称，项目同步后自动关联。',manual:true},
   {key:'type',target:()=>select('taskType')?.closest('.order-kind'),title:'选择实际制作类型',text:"初稿选「剪辑」，拍素材选「拍摄」。\n返修和加班都选「修改」，按每小时 2 分计算。",done:()=>['剪辑','拍摄','修改'].includes(draft()?.taskType)},
   {key:'product',skip:()=>draft()?.taskType!=='剪辑',target:()=>select('productType')?.closest('label'),title:'剪辑先选产品类型',text:"按实际工作选「剪辑」「AE动效」或「AI类」。",manual:true,valid:()=>draft()?.items?.every(item=>!!item.productType)},
   {key:'content',target:()=>d.querySelector('#structuredScheduleModal .structured-items')||form(),title:'选择制作内容或填写修改时间',text:"初稿看选项右侧的分数，例：营销号视频 5 分。\n拍摄选半天或全天，不用填视频名。\n修改先选已有视频或补全新视频信息，再填时间，2 小时就是 4 分。",manual:true,valid:()=>draft()?.items?.every(item=>item.productionType==='修改'?item.expectedHours>=0.1 && (item.ruleId||item.referenceLocked):!!item.ruleId),invalid:'请补齐每一项的制作内容；修改单请选已有视频或补齐新视频内容，再填至少 0.1 小时。'},
   {key:'difficulty',target:()=>select('guide'),title:'不确定难度？点这里查规则',text:'点击“如何判定视频难度升级？”，查看制作内容和升档条件。',done:()=>d.querySelector('#difficultyGuideModal')?.style.display==='flex'},
   {key:'difficultyClose',target:()=>d.querySelector('#difficultyGuideModal .structured-modal-foot button'),title:'规则看完啦，回来继续填单！',text:'按实际制作内容选级，最终分数人工复核。',done:()=>d.querySelector('#difficultyGuideModal')?.style.display==='none'},
   {key:'video',skip:()=>draft()?.taskType==='拍摄',target:()=>d.querySelector('#structuredScheduleModal .production-video-names')||form(),title:'视频名：搜索后，选择或新增',text:'① 输入准确的视频名称。\n② 已有视频：点下方同名结果；新视频：点击下方“＋ 新增”。\n只输入文字不算新增。同一视频不要另起两个名字。',manual:true,valid:()=>validVideos(draft()),invalid:'请点下方已有视频，或点击“＋ 新增”，再继续。'},
   {key:'videoManage',skip:()=>draft()?.taskType==='拍摄',target:()=>d.querySelector('#structuredScheduleModal .production-video-names')||form(),title:'想改名或删除？看结果右侧',text:'再点一次视频输入框，展开下拉结果。\n填错档位？点「编辑视频信息」改制作内容，保存前先看分数变化。\n「删除」只用于清理未被排班引用的误建视频。',manual:true},
   {key:'save',target:()=>d.querySelector('#structuredScheduleModal [onclick*="saveEditor"]'),title:'最后核对一下，没问题就保存！',text:"看看本单分数和每天的占用变化，再保存。\n正式排班保存会同步制作老师的绩效，月底人工复核。",done:()=>!!savingId&&tasks().has(savingId)&&!modalOpen()},
   {key:'span',target:()=>block()?.closest('tr')||d.querySelector('#overviewTable'),title:'需要跨天？选块后拖左右节点',text:"选中块，拖左右节点拉长到多天。",manual:true},
   {key:'move',target:()=>block()?.closest('tr')||d.querySelector('#overviewTable'),title:'需要改期或转交？拖动整个块',text:"按住排班块，拖到新日期或执行老师。\n排班周开始前可自由调整。本周新建或移入新位置，60 分钟内移走免补。拖回原位会撤回对应补偿。",manual:true},
   {key:'copy',target:()=>block()?.closest('tr')||d.querySelector('#overviewTable'),title:'复制：Ctrl+C → Ctrl+V',text:'选中复制，点目标格粘贴。粘贴后在原表单核对；原视频只能再下修改单。',manual:true},
   {key:'undo',target:()=>d.querySelector('#undoHint'),title:'误操作？Ctrl+Z 撤销',text:'Ctrl+Z 撤销上一步；Ctrl+Y 重做。',manual:true},
   {key:'history',target:()=>d.querySelector('[onclick="openHistoryDrawer()"]'),title:'看谁改过：点“查看修改记录”',text:'查原排班、分数和操作人。\n释放 5 分，按 2/3 四舍五入补 3 分。本周新下单 1 小时内纠错免补。',manual:true},
   {key:'leave',target:()=>d.querySelector('#overviewTable'),title:'请假：右键日期格 → 请假',text:'已有排期先移走或删除，再设请假。',manual:true},
   {key:'sync',target:()=>d.querySelector('#feishuSyncStatus'),title:'排班保存后，核对制作老师的绩效',text:'正式排班后，点击“转跳绩效表”查看明细；悬停按钮可查看同步状态。',manual:true},
   {key:'image',target:()=>d.querySelector('[onclick="copyImageToClipboard()"]'),title:'发给同事？点击“复制图片”',text:'复制当前周完整排班图，直接粘贴到聊天。',manual:true},
   {key:'feedback',target:()=>d.querySelector('[onclick="openFeedbackForm()"]'),title:'遇到问题，可以点“问题反馈”',text:"遇到问题点这里，填写后提交。",manual:true},
   {key:'cleanup',target:()=>block()||d.querySelector('#saveStatus'),title:'最后：清理仅用于学习新增的排班',text:"快上手啦！学习用单记得选中后按 Delete 删除，真实任务可别误删哦。",finish:true}
  ];
  function position(){
   tip.inert=false;ring.inert=false;for(const mask of masks)mask.inert=false;
   if(!anchor?.isConnected||!anchor.getClientRects().length){ring.hidden=true;masks.forEach(el=>el.hidden=true);Object.assign(tip.style,{left:'16px',top:'70px'});return;}
   ring.hidden=false;masks.forEach(el=>el.hidden=false);let r=anchor.getBoundingClientRect();const width=w.innerWidth,height=w.innerHeight,pad=5,videoStep=['video','videoManage'].includes(steps[index].key);
   d.body.classList.toggle('tour-video-entry',steps[index].key==='video');d.body.classList.toggle('tour-video-manage',steps[index].key==='videoManage');
   if(videoStep){const results=[...anchor.querySelectorAll('.video-name-results.is-open')].filter(el=>el.getClientRects().length).map(el=>el.getBoundingClientRect());r={left:r.left,right:Math.max(r.right,...results.map(box=>box.right)),top:r.top,bottom:Math.max(r.bottom,...results.map(box=>box.bottom))};}
   for(const {el}of callouts)el.hidden=true;
   const left=Math.max(0,r.left-pad),top=Math.max(0,r.top-pad),right=Math.min(width,r.right+pad),bottom=Math.min(height,r.bottom+pad);
   Object.assign(ring.style,{left:left+'px',top:top+'px',width:Math.max(0,right-left)+'px',height:Math.max(0,bottom-top)+'px'});
   [[0,0,width,top],[0,top,left,bottom-top],[right,top,width-right,bottom-top],[0,bottom,width,height-bottom]].forEach(([x,y,a,b],i)=>Object.assign(masks[i].style,{left:x+'px',top:y+'px',width:Math.max(0,a)+'px',height:Math.max(0,b)+'px'}));
   const box=tip.getBoundingClientRect(),x=r.right+16+box.width<width?r.right+16:Math.max(12,Math.min(r.left,width-box.width-12));
   const availableBottom=height-banner.getBoundingClientRect().height-40;
   const y=r.right+16+box.width<width?r.top:r.bottom+16+box.height<availableBottom?r.bottom+16:r.top-box.height-16;Object.assign(tip.style,{left:x+'px',top:Math.min(Math.max(65,y),Math.max(12,availableBottom-box.height))+'px'});
  }
  function currentProgress(){const visible=steps.filter(step=>!step.skip?.()),step=steps[index];return `${visible.indexOf(step)+1} / ${visible.length}`;}
  function cleanupSummary(){return [...newIds].map(id=>tasks().get(id)).filter(Boolean).map(task=>`${task.personName||task.personId} · ${task.start} · ${task.entry.projectName}`).join('；');}
  function show(){
   if(closed)return;const step=steps[index];anchor=step.target();tip.dataset.step=step.key;
   tip.innerHTML=`<small>操作指引 ${currentProgress()}</small><h3 tabindex="-1"></h3><p class="tour-description"></p>${step.finish?'<p class="tour-created"></p><label><input type="checkbox" id="tourAck">我已了解：正式排班关联制作老师的绩效，需如实填写并及时释放无用排期。</label>':''}<div><button type="button" data-tour-back ${index===0?'disabled':''}>上一步</button>${step.manual?'<button type="button" data-tour-next>下一步</button>':step.finish?'<button type="button" data-tour-finish disabled>完成指引</button>':'<span>完成操作后自动继续</span>'}</div><p class="tour-error" role="alert"></p>`;
   banner.textContent=step.key==='video'||step.key==='videoManage'?'视频名称不能重复！同一条视频不要起两个名字！':'排班关联制作老师的绩效！请及时新增、删除排班，信息一定填准确！';tip.classList.toggle('tour-video-warning',['video','videoManage'].includes(step.key));tip.querySelector('h3').textContent=step.title;tip.querySelector('.tour-description').textContent=step.text;
   if(step.finish){const summary=cleanupSummary();tip.querySelector('.tour-created').textContent=summary?'本次新增且仍在表内：'+summary:'本次未检测到仍在表内的新增单，请确认没有遗留学习排班。';}
   tip.querySelector('[data-tour-back]').onclick=()=>{let target=index-1;while(target>0&&steps[target].skip?.())target--;if(modalOpen()&&target<at('contact'))target=at('contact');if(target!==index){index=target;show();}else tip.querySelector('.tour-error').textContent='当前已在填单第一步；可点表单取消返回排班页。';};
   const next=tip.querySelector('[data-tour-next]');if(next)next.onclick=()=>{if(step.valid&&!step.valid()){tip.querySelector('.tour-error').textContent=step.invalid||'请先补齐当前字段';return;}advance();};
   tip.querySelector('#tourAck')?.addEventListener('change',event=>tip.querySelector('[data-tour-finish]').disabled=!event.target.checked);
   tip.querySelector('[data-tour-finish]')?.addEventListener('click',async event=>{event.target.disabled=true;try{await complete?.();close();}catch(error){tip.querySelector('.tour-error').textContent=error.message;event.target.disabled=false;}});
   anchor?.scrollIntoView({block:'center',inline:'nearest'});position();tip.querySelector('h3').focus();checkValidity();
  }
  function advance(){if(queued||index>=steps.length-1)return;queued=true;setTimeout(()=>{if(closed)return;index++;while(index<steps.length-1&&steps[index].skip?.())index++;queued=false;show();},0);}
  function checkValidity(){const step=steps[index],button=tip.querySelector('[data-tour-next]');if(button){button.disabled=Boolean(step.valid&&!step.valid());const error=tip.querySelector('.tour-error');error.textContent=button.disabled?(step.invalid||'请先补齐当前字段'):'';}}
  function check(){
   if(closed||queued)return;
   if(startedDraftId&&!baseline.has(startedDraftId)&&tasks().has(startedDraftId))newIds.add(startedDraftId);
   if(formKeys.has(steps[index].key)&&steps[index].key!=='contact'&&modalOpen()&&!validContact(draft())){index=at('contact');show();return;}
   if(formKeys.has(steps[index].key)&&!['contact','project'].includes(steps[index].key)&&modalOpen()&&!validProject(draft())){index=at('project');show();return;}
   if(formKeys.has(steps[index].key)&&!modalOpen()&&!(savingId&&tasks().has(savingId))){index=at('cell');show();return;}
   if(steps[index].key==='add'&&!modalOpen()&&!d.querySelector('#cellContextMenu')?.classList.contains('open')){index=at('cell');show();return;}
   const step=steps[index];if(step.skip?.()){advance();return;}anchor=step.target();position();checkValidity();
   if(step.finish){const summary=cleanupSummary();tip.querySelector('.tour-created').textContent=summary?'本次新增且仍在表内：'+summary:'本次未检测到仍在表内的新增单，请确认没有遗留学习排班。';}
   if(step.done?.())advance();
  }
  const observer=new MutationObserver(records=>{if(records.some(record=>!tip.contains(record.target)&&!masks.includes(record.target)&&record.target!==ring&&record.target!==badge&&!callouts.some(({el})=>el===record.target)))check();});
  observer.observe(d.body,{childList:true,subtree:true,attributes:true,attributeFilter:['style','class','hidden']});
  on(d,'click',event=>{const target=event.target;if(tip.contains(target))return;if(target.closest?.('#structuredScheduleModal [onclick*="saveEditor"]')){const entry=draft();if(entry){savingId=entry.orderId;if(!baseline.has(savingId))startedDraftId=savingId;}}if(steps[index].click&&anchor?.contains(target))advance();setTimeout(check,0);},true);
  for(const event of ['input','change','contextmenu','mouseup','keyup'])on(d,event,()=>setTimeout(check,0),true);
  on(d,'scroll',position,true);on(w,'resize',position);on(d,'keydown',event=>{if(event.key==='Escape'&&required){event.preventDefault();event.stopPropagation();return;}if(event.key==='Escape'&&!modalOpen())close();},true);
  if(modalOpen())index=at('contact');
  show();return active;
 };
})(typeof window!=='undefined'?window:globalThis);
