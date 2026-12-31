(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.ScheduleSpans=api;})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 function lanes(items){const ends=[];return items.sort((a,b)=>a.start-b.start||a.end-b.end).map(item=>{let lane=ends.findIndex(end=>end<item.start);if(lane<0)lane=ends.length;ends[lane]=item.end;return {...item,lane};});}
 // Fill spare vertical bands only when they are free over the whole date span.
 // A cross-day card remains one rectangle; never cover another day's task.
 function fillBands(layout,count){
  const occupied=Array.from({length:7},()=>Array(count).fill(null));
  const result=layout.map((item,index)=>({...item,topBand:item.lane,bottomBand:item.lane,owner:index}));
  for(const item of result)for(let day=item.start;day<=item.end;day++)occupied[day][item.lane]=item.owner;
  for(const item of result){
   const free=band=>{for(let day=item.start;day<=item.end;day++)if(occupied[day][band]!==null)return false;return true;};
   const claim=band=>{for(let day=item.start;day<=item.end;day++)occupied[day][band]=item.owner;};
   while(item.topBand>0&&free(item.topBand-1))claim(--item.topBand);
   while(item.bottomBand<count-1&&free(item.bottomBand+1))claim(++item.bottomBand);
  }
  return result;
 }
 function columnAt(cells,x){return cells.findIndex(cell=>{const rect=cell.closest('td').getBoundingClientRect();return x>=rect.left&&x<rect.right;});}
 // Fit release slips into the bottom band. Only cards over their dates give up
 // space; any extra height required by their content goes back to the other cards.
 function fitReceipts(bands,count,height,inset,reserved,natural,leaveHeight=0){
  const trim=bands.map(item=>item.bottomBand===count-1?
    Math.max(...reserved.slice(item.start,item.end+1)):0);
  const growth=Math.max(0,leaveHeight-(height*count+inset),Math.max(...reserved)-height,...bands.map((item,i)=>
    natural[i]+trim[i]-(item.bottomBand-item.topBand+1)*height-(item.topBand===0?inset:0)));
  return {growth,trim};
 }
 function cellAt(table,x,y){return [...table.querySelectorAll('.ov-cell')].find(cell=>{const r=cell.closest('td').getBoundingClientRect();return x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom;})||null;}
 // The preview pane and browser can change width without a state update.
 // Re-measure only the existing rows; do not rebuild the table or bind events again.
 const measurements=new WeakMap();
 const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(entries=>{
  for(const {target} of entries){
   const view=measurements.get(target);
   if(!view||!target.clientWidth||view.width===target.clientWidth)continue;
   view.width=target.clientWidth;
   for(const measure of view.rows)measure();
  }
 });
 function render(table,{state,week,resize}){
  const rows=[];
  const domain=window.ScheduleDomain,tasks=domain.tasks(state),last=domain.addDays(week,6);
  for(const row of table.querySelectorAll('tbody tr')){
   const cells=[...row.querySelectorAll('.ov-cell')];if(cells.length!==7)continue;
   const person=cells[0].dataset.pid,items=[];
   for(const cell of cells)for(const block of cell.querySelectorAll('.ov-block')){
    const task=tasks.get(block.dataset.orderId);const start=task?task.start:block.dataset.date,end=task?task.end:start;
    items.push({block,task,start:Math.max(0,(Date.parse(start)-Date.parse(week))/86400000),end:Math.min(6,(Date.parse(end)-Date.parse(week))/86400000)});
   }
   // Render a clipped continuation from the previous week without storing a second task.
   for(const task of tasks.values())if(task.personId===person&&task.start<week&&task.end>=week){
    const block=document.createElement('div');block.className='ov-block structured-entry';
    Object.assign(block.dataset,{gid:task.group,idx:task.index,pid:person,date:task.date,orderId:task.entry.orderId,note:task.entry.note});
    block.innerHTML=window.ScheduleStructuredEditor.compactCardHtml(task.entry);
    block.style.cssText=window.entryProjectStyle(task.entry,task.entry.note,task.group);
    items.push({block,task,start:0,end:Math.min(6,(Date.parse(task.end)-Date.parse(week))/86400000)});
   }
   const rowPoints=window.SchedulePointView?.prepare(cells,items,state,week);
   if(!items.length){rowPoints?.();continue;}
   for(const {block,task}of items)block.addEventListener('click',event=>{
    if(!block.isConnected||event.target.closest('.task-resize'))return;
    if(typeof window.selectScheduleBlock==='function')window.selectScheduleBlock(block,event);
    if(!task||window.ScheduleVirtualTutorial||event.ctrlKey||event.metaKey||event.shiftKey||event.detail>1)return;
    if(event.target.closest('.structured-card-names,.structured-card-contact')&&!event.target.closest('.point-total')){
     const clicked=cellAt(table,event.clientX,event.clientY);
     window.ovEntryEdit?.(block,task.personId,task.date,task.group,task.index,clicked?.dataset.date);
    }
   });
   // Legacy notes use the original flex column: one card fills the column while
   // multiple cards share its height. Empty timeline lanes must not create gaps.
   if(items.every(item=>!item.task)){
    row.classList.add('legacy-flex-row');
    const height=Math.max(60,...cells.map(cell=>cell.scrollHeight));
    for(const cell of cells)if(!cell.classList.contains('timeoff-cell'))cell.style.height=height+'px';
    rowPoints?.();
    continue;
   }
   const layout=lanes(items),count=Math.max(...layout.map(item=>item.lane))+1;
   cells.forEach(cell=>{if(cell.classList.contains('timeoff-cell'))return;cell.replaceChildren();cell.classList.remove('cell-empty');for(let lane=0;lane<count;lane++){const slot=document.createElement('div');slot.className='schedule-lane';slot.dataset.lane=lane;cell.appendChild(slot);}});
   for(const item of layout){
    const slot=cells[item.start]?.querySelector(`[data-lane="${item.lane}"]`);if(!slot)continue;
    slot.appendChild(item.block);item.block.classList.add('timeline-block');
    if(item.task?.entry.schemaVersion===2){
     item.block.classList.add('resizable-task');
     for(const side of ['start','end']){const handle=document.createElement('button');handle.type='button';handle.className='task-resize task-resize-'+side;handle.setAttribute('aria-label',side==='start'?'拖动调整开始日期':'拖动调整结束日期');
      handle.addEventListener('mousedown',event=>{event.stopPropagation();event.preventDefault();if(event.button!==0)return;
       let target=side==='start'?item.task.start:item.task.end;
       const original=target,oldLeft=item.block.style.left,oldWidth=item.block.style.width;
       const label=document.createElement('span');label.className='task-range-preview';item.block.appendChild(label);item.block.classList.add('task-resizing');
       const move=event=>{
        if(event.buttons!==1 || !item.block.isConnected){cleanup();return;}
        const col=columnAt(cells,event.clientX);if(col<0)return;const day=domain.addDays(week,col);target=side==='start'?(day>item.task.end?item.task.end:day):(day<item.task.start?item.task.start:day);const start=side==='start'?target:item.task.start,end=side==='end'?target:item.task.end;
        const first=Math.max(0,(Date.parse(start)-Date.parse(week))/86400000),last=Math.min(6,(Date.parse(end)-Date.parse(week))/86400000);
        item.block.style.left=(cells[first].getBoundingClientRect().left-cells[item.start].getBoundingClientRect().left)+'px';
        item.block.style.width=(cells[last].getBoundingClientRect().right-cells[first].getBoundingClientRect().left-8)+'px';label.textContent=start.slice(5)+' → '+end.slice(5);};
       const cleanup=()=>{
        window.removeEventListener('blur',cleanup);
        document.removeEventListener('visibilitychange',cleanup);
        document.removeEventListener('pointercancel',cleanup,true);
        document.removeEventListener('mousemove',move,true);document.removeEventListener('mouseup',up,true);document.removeEventListener('keydown',cancel,true);
        label.remove();item.block.classList.remove('task-resizing');item.block.style.left=oldLeft;item.block.style.width=oldWidth;
       };
       const cancel=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cleanup();}};
       const up=event=>{
        cleanup();
        if(event.button!==0||!item.block.isConnected||!table.contains(event.target)||!cellAt(table,event.clientX,event.clientY))return;
        if(target!==original)resize(item.task,side,target);
       };
       window.addEventListener('blur',cleanup);
       document.addEventListener('visibilitychange',cleanup);
       document.addEventListener('pointercancel',cleanup,true);
       document.addEventListener('mousemove',move,true);document.addEventListener('mouseup',up,true);
       document.addEventListener('keydown',cancel,true);
      });item.block.appendChild(handle);
     }
    }
   }
   const corners=rowPoints?.()||[];
   const bands=fillBands(layout,count);
   const leaveWithReceipts=cells.filter(cell=>cell.classList.contains('timeoff-cell')&&cell.querySelector('.point-comp-list'));
   const receipts=cells.map((cell,c)=>{
    const holder=cell.querySelector('.point-comp-list');
    if(!holder||cell.classList.contains('timeoff-cell'))return null;
    if(items.some(item=>item.start<=c&&c<=item.end))holder.classList.add('below-task');
    return holder;
   });
   if(corners.length)for(const item of bands){
    if(item.topBand===0)item.block.classList.add('point-top-block');
   }
   const measure=()=>{
    const bounds=cells.map(cell=>cell.getBoundingClientRect());
    // Only the first visible band needs clearance, including on a continued order.
    const inset=Math.max(0,...corners.map(corner=>corner.offsetHeight));
    if(corners.length)row.style.setProperty('--corner-height',inset+'px');
    for(const item of layout){
     item.block.style.width=(bounds[item.end].right-bounds[item.start].left-8)+'px';
     item.block.style.height='auto';
    }
    const gap=3; // Match the separation between old stacked notes.
    const natural=bands.map(item=>item.block.scrollHeight+gap);
    const height=Math.max(count===1?57:46,...bands.map((item,i)=>natural[i]-(item.topBand===0?inset:0)));
    const reserved=receipts.map(holder=>holder?holder.offsetHeight+gap:0);
    // A leave chip and receipts flow together. Match their combined height
    // without reserving a receipt band on unrelated dates (lane padding: 4 + 1).
    const leaveHeight=Math.max(0,...leaveWithReceipts.map(cell=>cell.offsetHeight-5));
    const {growth,trim}=fitReceipts(bands,count,height,inset,reserved,natural,leaveHeight);
    for(let lane=0;lane<count;lane++)for(const cell of cells){
     const slot=cell.querySelector(`[data-lane="${lane}"]`);
     if(slot)slot.style.height=(height+(lane===0?inset:0)+(lane===count-1?growth:0))+'px';
    }
    for(const [i,item] of bands.entries()){
     const extra=item.topBand===0?inset:0;
     item.block.style.top=((item.topBand-item.lane)*height-(item.lane>0?extra:0))+'px';
     item.block.style.height=((item.bottomBand-item.topBand+1)*height-gap)+extra+(item.bottomBand===count-1?growth:0)-trim[i]+'px';
    }
   };
   measure();
   rows.push(measure);
  }
  if(observer&&table.id==='overviewTable'){
   measurements.set(table,{width:table.clientWidth,rows});
   observer.observe(table);
  }
 }
 return {lanes,fillBands,fitReceipts,columnAt,cellAt,render};
});
