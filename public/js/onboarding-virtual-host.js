(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.startScheduleTour=options=>root.ScheduleVirtualTutorial?root.startFreeScheduleTour(options):api.start(options);})(typeof window==='undefined'?null:window,function(){
 function buildDocument(html,{origin,nonce,seed}){
  if(!/^https?:\/\//.test(origin)||new URL(origin).origin!==origin)throw Error('Invalid static asset origin');
  const config=JSON.stringify({origin,nonce,seed}).replace(/</g,'\\u003c');
  const policy=`default-src 'none'; script-src ${origin} 'unsafe-inline'; style-src ${origin} 'unsafe-inline'; img-src ${origin} data: blob:; font-src ${origin} data:; connect-src 'none'; form-action 'none'; base-uri ${origin};`;
  const head=`<meta http-equiv="Content-Security-Policy" content="${policy}"><base href="${origin}/"><script>window.__VIRTUAL_TOUR_CONFIG=${config};</script><script src="/js/onboarding-virtual-runtime.js"></script>`;
  return html.replace(/<script[^>]+src="https?:[^>]*><\/script>/g,'').replace(/<script[^>]+src="\/js\/project-catalog\.js"[^>]*><\/script>/g,'').replace('<head>','<head>'+head).replace('/js/bootstrap.js','/js/onboarding-virtual-boot.js');
 }
 async function start(options={}){
  const {required=true,complete}=options,doc=document;const host=doc.createElement('section');host.className='virtual-tour-host';host.setAttribute('aria-label','操作指引');
  host.innerHTML='<p class="virtual-tour-loading">正在准备操作指引…</p>';
  const previousFocus=doc.activeElement,background=[...doc.body.children].map(el=>[el,el.inert]);doc.body.appendChild(host);for(const [el]of background)el.inert=true;
  const polling=typeof pollingTimer!=='undefined'&&Boolean(pollingTimer),presence=typeof presenceTimer!=='undefined'&&Boolean(presenceTimer);if(polling){clearInterval(pollingTimer);pollingTimer=null;}if(presence){clearInterval(presenceTimer);presenceTimer=null;}
  const frame=doc.createElement('iframe');frame.title='视频排班操作指引';frame.setAttribute('sandbox','allow-scripts');frame.setAttribute('referrerpolicy','no-referrer');let nonce=crypto.randomUUID(),closed=false,busy=false,template=null,seed=null;
  const restart=doc.createElement('button');restart.type='button';restart.className='virtual-tour-restart';restart.textContent='卡住了？重新开始指引';restart.disabled=true;restart.title='仅重置本次练习，不删除真实排班，也不会标记教程完成';
  restart.onclick=()=>{if(!template||closed)return;nonce=crypto.randomUUID();busy=false;frame.srcdoc=buildDocument(template,{origin:location.origin,nonce,seed});};host.append(restart);
  function close(){if(closed)return;closed=true;window.removeEventListener('message',receive);host.remove();for(const [el,inert]of background)if(el.isConnected)el.inert=inert;if(polling)startPolling();if(presence&&typeof requestPresencePulse==='function')requestPresencePulse();previousFocus?.focus?.();}
  async function receive(event){if(closed||busy||event.source!==frame.contentWindow||event.data?.type!=='schedule-virtual-tour'||event.data.nonce!==nonce||event.data.action!=='complete')return;busy=true;const generation=nonce;try{await complete?.();if(closed||nonce!==generation)return;frame.contentWindow.postMessage({nonce,action:'completed'},'*');close();}catch(error){if(closed||nonce!==generation)return;frame.contentWindow.postMessage({nonce,action:'error',message:error.message},'*');busy=false;}}
  window.addEventListener('message',receive);
  if(!required){const button=doc.createElement('button');button.type='button';button.textContent='返回原排班';button.className='virtual-tour-return';button.onclick=close;host.append(button);}
  try{
   const response=await fetch('/index.html',{cache:'no-store'});if(!response.ok)throw Error('教学界面加载失败');
   const projects=window.ScheduleProjectCatalog||[];
   const user=typeof currentUser==='undefined'?null:currentUser;
   let contact=user?.directoryPerson;
   if(!contact?.userId){const result=await fetch('/api/identity/search?q='+encodeURIComponent(user?.name||''));if(!result.ok)throw Error('无法读取对接人');const body=await result.json();contact=(body.people||[]).find(person=>person.name===user?.name);}
   const teachers=typeof data==='undefined'?[]:data.internalPeople||[];
   if(!teachers.length||!projects.length||!contact?.userId)throw Error('请先加载老师、项目及本人通讯录信息，再开始指引');
   seed={teachers,projects,contact,user};template=await response.text();
   if(closed)return {close};frame.srcdoc=buildDocument(template,{origin:location.origin,nonce,seed});host.querySelector('.virtual-tour-loading').remove();host.appendChild(frame);restart.disabled=false;
  }catch(error){const message=host.querySelector('.virtual-tour-loading');message.textContent=error.message+'，请点击重试';const retry=doc.createElement('button');retry.textContent='重试';retry.onclick=()=>{close();start(options);};message.append(retry);}
  return {close};
 }
 return {buildDocument,start};
});
