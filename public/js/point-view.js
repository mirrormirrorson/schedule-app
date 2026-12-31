(function(root){
  'use strict';
  const domain=root.ScheduleDomain, calc=root.SchedulePoints;
  const standard=15, amount=n=>Math.round(n*100)/100;
  const start=root.ScheduleRolloutConfig?.pointScaleStart||domain.weekFor(domain.shanghaiToday());
  const applies=date=>root.ScheduleVirtualTutorial||calc.applies(date);
  const safe=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const short=day=>day.slice(5).replace('-','/');
  function loads(state,pid,exclude){
    const result={};
    for(const t of domain.tasks(state).values()){
      if(t.personId!==pid||t.entry.orderId===exclude||t.entry.schemaVersion!==2)continue;
      for(const day of domain.dates(t.start,t.end))result[day]=amount((result[day]||0)+calc.dailyPoints(t.entry,day,t.date));
    }
    return result;
  }
  function meter(total){
    const div=document.createElement('div');
    const remaining=amount(standard-total);
    const status=remaining<0?'over':remaining===0?'full':'free';
    div.className='point-meter '+status;
    div.innerHTML='<b>'+total+'<small>/'+standard+'</small></b>'+
      (status==='free'?'<span>空余</span>':'');
    const detail=remaining<0?'超出 '+(-remaining)+' 分':remaining===0?'已排满':'还可排 '+remaining+' 分';
    div.setAttribute('aria-label','当天已排 '+total+' 分，'+detail+'。补偿不占档。');
    return div;
  }
  function prepare(cells,items,state,week){
    const pid=cells[0].dataset.pid;
    const booked=Array(7).fill(0), ledger=Object.values(state.compensations||{}).filter(c=>!c.reversed&&c.personId===pid&&c.date>=week&&c.date<=cells[6].dataset.date);
    const enabled=applies(week);
    if(!enabled&&!ledger.length)return;
    for(const {block,task,start,end} of items){
      if(!task||task.entry.schemaVersion!==2||!enabled)continue;
      const points=calc.points(task.entry);
      const total=document.createElement('span');
      total.className='point-total';
      total.textContent=points+' 分';
      const days=domain.dates(task.start,task.end);
      const breakdown=days.map(day=>short(day)+'：'+calc.dailyPoints(task.entry,day,task.date)+' 分').join('  ');
      block.title='点文字编辑 · 点分数选中后可复制、删除或拉伸';
      total.title='整单 '+points+' 分'+(days.length>1?'，按 '+days.length+' 天分摊\n'+breakdown:'')+'\n单击选中排班块';
      (block.querySelector('.structured-card-contact')||block).append(total);
      for(let c=start;c<=end;c++)booked[c]=amount(booked[c]+calc.dailyPoints(task.entry,cells[c].dataset.date,task.date));
    }
    return ()=>{
      const corners=[];
      cells.forEach((cell,c)=>{
        const day=cell.dataset.date, releases=ledger.filter(row=>row.date===day);
        // A continued block has no DOM child on its later days. Use the daily
        // allocation, not the presence of an element in this particular cell.
        if(enabled&&booked[c]>0&&!cell.classList.contains('timeoff-cell')&&root.WorkCalendar.getDayInfo(day).kind!=='rest'){
          const corner=meter(booked[c]);
          cell.prepend(corner);
          corners.push(corner);
        }
        if(!releases.length)return;
        // Receipts belong to the released date, never to the draggable order.
        const holder=document.createElement('div');holder.className='point-comp-list';
        for(const row of releases){
          const button=document.createElement('button');button.type='button';button.className='point-comp';
          button.textContent='原档期释放，补'+(row.reviewedPoints??row.points)+'分';
          button.title=row.projectName+' · '+(row.reviewedPoints!=null?'已核分':row.reviewRequired?'待复核':'不占档')+' · 点击查看明细';
          button.setAttribute('aria-label',button.textContent+'，'+button.title);
          button.addEventListener('mousedown',event=>event.stopPropagation());
          button.addEventListener('click',event=>{event.stopPropagation();dialog('档期补偿明细',history([row],true));});
          holder.appendChild(button);
        }
        if(cell.classList.contains('cell-empty'))cell.replaceChildren();
        cell.append(holder);
      });
      return corners;
    };
  }
  function history(rows,detail=false){
    return (rows||[]).map(r=>{
      const title=r.replay|| (r.reversed?'已撤销':r.eligible===false?'免补':(r.merged?'再补 ':'补 ')+safe(r.points)+' 分');
      const returns=(r.withdrawals||[]).map(w=>'<div class="point-return"><b>撤回 '+safe(w.points)+' 分</b> '+
        safe(w.personName)+' · '+safe(w.dates.map(short).join('、'))+' 已回到原位</div>').join('');
      const calculation=r.merged?' · 合并后 '+safe(r.merged.base)+' × 2/3 ≈ '+safe(r.merged.total)+' 分（原补 '+safe(r.merged.was)+' 分）':
        r.eligible!==false?' · '+safe(r.eligiblePoints??r.releasePoints)+' × 2/3 ≈ '+safe(r.points)+' 分':'';
      const actor=r.actor?.name||r.actor;
      const dayList=(r.dates||[r.date]).map(short).join('、');
      const names=r.videoNames?.map(v=>'《'+safe(v)+'》').join('、');
      const lines=(r.items||[]).map(i=>{
        const rule=root.ScheduleScoreRules?.find(rule=>rule.id===i.ruleId);
        const work=r.taskType==='修改'?safe(i.expectedHours)+' 小时':safe(rule?.content||i.grade||r.taskType);
        return '<div>'+safe(i.videoName||'拍摄 '+(i.shootingQuantity||1)+' 条')+' · '+work+' · '+safe(i.score)+' 分</div>';
      }).join('');
      return '<article class="point-detail"><div><b>'+title+'</b> '+safe(r.personName)+' · '+safe(dayList)+' · '+safe(r.taskType)+'</div>'+
        '<strong>'+safe(r.projectName)+'</strong>'+(lines||(names?'<div>'+names+'</div>':''))+
        '<div>原单 '+safe(r.originalPoints)+' 分'+(r.replay?'':' · 释放 '+safe(r.releasePoints)+' 分'+calculation)+'</div>'+
        '<div>'+safe(r.reason)+(r.reviewRequired?' · 多次释放，需复核':'')+'</div>'+returns+
        (r.reviewedPoints!=null?'<strong>人工已核定 '+safe(r.reviewedPoints)+' 分</strong>':'')+
        (r.id&&!detail?'<small>原单：'+safe(r.orderId)+'</small>':'')+
        (detail?'<p>对接人：'+safe(r.contact||'未填')+'<br>当时所选账号：'+safe(actor||'未记录')+' · '+safe(new Date(r.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}))+
         (r.toPersonName?'<br>调整后：'+safe(r.toPersonName)+' · '+safe(r.toStart):'')+'<br>原单编号：'+safe(r.orderId)+'</p><p>补偿归原执行人，不占用当天档期。最终分数由月底人工复核。</p>':'')+'</article>';
    }).join('');
  }
  function confirm(overlay,rows){
    const move=rows.every(r=>r.action==='move'),del=rows.every(r=>r.action==='delete');
    const replay=rows[0].replay;
    const label=replay||(move?'移动':del?'删除':'调整');
    const claims=rows.filter(r=>r.eligible);
    const returned=rows.flatMap(r=>r.withdrawals||[]);
    const total=claims.reduce((sum,r)=>sum+(r.merged?.total??r.points),0);
    const withdrawn=returned.reduce((sum,w)=>sum+w.points,0);
    const result=(text,points,calculation='',kind='')=>'<div class="point-impact'+kind+'"><span>'+text+'</span><strong>'+safe(points)+' 分</strong>'+calculation+'</div>';
    const calculation=claims.map(r=>{
      const base=r.eligiblePoints??r.releasePoints;
      const who=claims.length>1?safe(r.personName)+' · '+safe(short(r.dates?.[0]||r.date))+'　':'';
      const original=base!==r.originalPoints?'原单 '+safe(r.originalPoints)+' 分，计补 ':'';
      const rule=r.restoring?'恢复原补偿 '+safe(r.points)+' 分':
        r.merged?(r.merged.base!=null?safe(r.merged.base)+' × 2/3 ≈ '+safe(r.merged.total)+' 分（四舍五入）<br>':'')+
          '原补 '+safe(r.merged.was)+' 分，本次新增 '+safe(r.points)+' 分':
        original+safe(base)+' × 2/3 ≈ '+safe(r.points)+' 分（四舍五入）';
      return '<div class="point-math">'+who+rule+'</div>';
    }).join('');
    const caption=claims.some(r=>r.merged)?'合并后，原档期补偿共':claims.some(r=>r.restoring)?'将恢复原档期补偿':'原档期将留下补偿单';
    const headline=claims.length?result(caption,total,calculation):'';
    const returns=returned.map(w=>'<div class="point-math">'+safe(w.personName)+' · '+
      safe(w.dates.map(short).join('、'))+' 撤回 '+safe(w.points)+' 分</div>').join('');
    const summary=headline+(returned.length?result('将撤回原档期补偿',withdrawn,returns,' point-return'):'');
    const details=rows.map(r=>{
      const days=(r.eligible&&r.parts?.length?r.parts.map(p=>p.date):r.dates||[r.date]).map(short).join('、');
      const names=(r.videoNames||[]).map(name=>'《'+safe(name)+'》').join('、');
      return '<article class="point-release-line"><b>'+safe(r.personName)+' · '+safe(days)+' · '+safe(r.taskType)+'</b>'+
        '<div>'+safe(r.projectName)+'</div>'+(names?'<div>'+names+'</div>':'')+
        (!r.eligible?'<div>'+safe(r.reason)+'</div>':'')+'</article>';
    }).join('');
    overlay.querySelector('h3').textContent='确认'+label+'排班？';
    const body=overlay.querySelector('.support-body');
    body.id='releaseImpact';
    overlay.querySelector('[role="dialog"]').setAttribute('aria-describedby',body.id);
    body.innerHTML=summary+details+
      '<p>本次'+label+'会影响制作老师的绩效。补偿不占档期。'+(move&&!replay&&claims.length?'<br>移回原位会撤回对应补偿。':'')+'</p>';
    overlay.querySelector('[data-confirm]').textContent=del&&!replay?'该排班已释放，确认删除':'确认'+label;
  }
  function dialog(title,body){
    const panel=document.createElement('dialog');
    panel.setAttribute('role','dialog');
    panel.className='point-sheet';panel.setAttribute('aria-label',title);
    panel.innerHTML='<header><h3>'+safe(title)+'</h3><button type="button" aria-label="关闭">×</button></header><section>'+body+'</section>';
    panel.addEventListener('keydown',e=>e.stopPropagation());
    panel.addEventListener('close',()=>panel.remove());
    panel.querySelector('button').onclick=()=>panel.close();
    panel.onclick=e=>{if(e.target===panel)panel.close();};
    document.body.append(panel);panel.showModal();
    return panel;
  }
  function guide(){
    dialog('排班填写说明',
      '<h4>01　安排初稿或拍摄</h4><p>右键空格，选「新增排班」。剪辑先搜视频，找不到再点「新增」。一条营销号 5 分，排三条刚好 15 分。同一视频只下一次初稿，跨天请拖长原单。半天拍摄 10 分，全天 15 分，按一批计。</p>'+
      '<h4>02　返修和加班都填修改单</h4><p>选原项目、原视频，填预计修改时间，系统按每小时 2 分自动计分。半小时 1 分，2 小时 4 分。所有修改单都占当天档期。</p>'+
      '<h4>03　纠错、移动和撤销</h4><p>点任务文字编辑，点「编辑视频信息」可纠正制作内容。拖动整块可转交；点分数选中后可拉伸边缘、复制或删除。Ctrl + Z 撤销自己的上一步。</p>'+
      '<h4>04　释放档期，系统自动留单</h4><p>排班周开始前可自由移动或取消。本周新建的单，首次保存后 60 分钟内免补。其他本周单按释放分数的 2/3 四舍五入，不封顶。例：取消 10 分单，弹窗会提示补 7 分，确认后才会在原位留单，不占档期。</p>'+
      '<h4>05　连续拖动怎么算？</h4><p>新位置单独计时，60 分钟内移走免补。例：上周排好的 10 分单，本周从周一拖到周二，再立即拖到周三，只有周一补 7 分。马上拖回周一，这 7 分也会撤回。</p>'+
      '<p>如果在周二停留超过 60 分钟后才移走，周二也会补偿。跨天单只补实际释放的日期。每次调整都能查历史，已核分的补偿请联系管理员复核。</p>');
  }
  function totals(state,first,last){
    const people=new Map(),tasks=domain.tasks(state);
    const list=(state.internalPeople||[]);
    const row=(id,name)=>{
      if(!people.has(id))people.set(id,{name:domain.fullName(name),剪辑:0,拍摄:0,修改:0,comp:0,review:0});
      return people.get(id);
    };
    for(const person of list)row(person.id,person.name);
    for(const task of tasks.values()){
      if(task.external||task.entry.schemaVersion!==2||task.start>last||task.end<first)continue;
      const rec=row(task.personId,task.personName);
      for(const d of domain.dates(task.start,task.end)){
        if(d>=first&&d<=last)rec[task.entry.taskType]+=Math.round(100*calc.dailyPoints(task.entry,d,task.date));
      }
    }
    for(const r of Object.values(state.compensations||{})){
      if(r.reversed||r.date<first||r.date>last)continue;
      row(r.personId,r.personName)[r.reviewRequired&&r.reviewedPoints==null?'review':'comp']+=Math.round((r.reviewedPoints??r.points)*100);
    }
    const rows=[...people.values()].map(r=>({...r,scheduled:r.剪辑+r.拍摄+r.修改}));
    const sum=k=>rows.reduce((s,r)=>s+r[k],0)/100;
    return {rows,total:sum('scheduled'),comp:sum('comp'),review:sum('review')};
  }
  function breakdown(state,week){
    const panel=dialog('制作老师分数预览','<div class="point-tabs"></div><div class="point-summary"></div>');
    const last=domain.addDays(week,6);
    const ranges=[['本周',week,last]];
    for(const month of new Set([week.slice(0,7),last.slice(0,7)])){
      const end=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
      ranges.push([Number(month.slice(5))+' 月',month+'-01'<start?start:month+'-01',end]);
    }
    for(const [label,from,to] of ranges){
      const btn=document.createElement('button');btn.type='button';btn.textContent=label;
      panel.querySelector('.point-tabs').append(btn);
      btn.onclick=()=>{
        for(const el of panel.querySelectorAll('.point-tabs button'))el.setAttribute('aria-pressed',String(el===btn));
        const info=totals(state,from,to);
        panel.querySelector('.point-summary').innerHTML='<p>'+from+' 至 '+to+' · 按排班日期分摊，仅统计内部老师</p>'+
          '<div class="point-table-wrap"><table><thead><tr><th>执行人</th><th>剪辑</th><th>拍摄</th><th>修改</th><th>补偿</th><th>预计合计</th></tr></thead><tbody>'+
          info.rows.map(r=>'<tr><td>'+safe(r.name)+'</td>'+[r.剪辑,r.拍摄,r.修改,r.comp,r.scheduled+r.comp].map(n=>'<td>'+n/100+'</td>').join('')+'</tr>').join('')+
          '</tbody></table></div><p>任务 '+info.total+' 分 ＋ 补偿 '+info.comp+' 分 ＝ <b>'+amount(info.total+info.comp)+' 分</b></p>'+
          (info.review?'<p>另有 '+info.review+' 分重复释放待复核，暂不计入预计合计。</p>':'')+
          '<p>自 '+start+' 起试算，补偿归原执行人。预览不含飞书人工调整，不是最终结算分。</p>';
      };
      if(label==='本周')btn.click();
    }
    const help=document.createElement('button');
    help.type='button';help.textContent='填写说明';help.onclick=guide;
    panel.querySelector('.point-tabs').append(help);
  }
  function setupHelp(state,week){
    const links=document.querySelector('.page-help-links');
    if(!links||root.ScheduleVirtualTutorial)return;
    let button=links.querySelector('[data-points]');
    if(!applies(week)){button?.remove();return;}
    if(!button){
      button=document.createElement('button');button.type='button';button.dataset.points='';
      button.textContent='分数与规则';links.prepend(button);
    }
    button.onclick=()=>breakdown(state,week);
  }
  root.SchedulePointView={applies,loads,prepare,history,confirm,setupHelp};
})(window);
