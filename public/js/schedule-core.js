// ========================= 工具 =========================
function getMonday(d) {
  const dt = new Date(d);
  const day = dt.getDay();
  dt.setDate(dt.getDate() - day + (day===0?-6:1));
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
}
function fmtDate(d) { return `${d.getMonth()+1}/${d.getDate()}`; }
function fmtFull(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function fmtExportDate(d) { return `${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`; }
function weekDates(monday) {
  const ds = [];
  for (let i=0;i<7;i++) { const d=new Date(monday); d.setDate(monday.getDate()+i); ds.push(d); }
  return ds;
}
function wsKey() { return fmtFull(currentWeek); }
function skey(personId, dateStr) { return `${personId}_${dateStr}`; }
let selectedScheduleBlock=null;
function overviewCellForEvent(event) {
  const table = document.getElementById('overviewTable');
  const anchor = event.target.closest('#overviewTable .ov-cell');
  if (event.target.closest('#overviewTable .timeline-block') && window.ScheduleSpans) {
    return window.ScheduleSpans.cellAt(table, event.clientX, event.clientY) || anchor;
  }
  return anchor;
}
function selectScheduleBlock(block,event={}){
 document.querySelectorAll('#overviewTable .task-selected').forEach(el=>el.classList.remove('task-selected'));
 if(event.ctrlKey||event.metaKey||event.shiftKey){selectedScheduleBlock=null;return;}
 const {gid,pid,date,idx}=block.dataset,entries=getEntries(gid,pid,date),index=Number(idx);
 if(!entries[index] || (block.dataset.orderId && block.dataset.orderId !== entries[index].orderId))return;
 selectedScheduleBlock={group:gid,personId:pid,date,index,snapshot:JSON.stringify(entries)};block.classList.add('task-selected');
}
document.addEventListener('mousedown',event=>{if(event.target.closest?.('#overviewTable .ov-cell')&&!event.target.closest('.ov-block')){selectedScheduleBlock=null;document.querySelectorAll('#overviewTable .task-selected').forEach(el=>el.classList.remove('task-selected'));}},true);
function deleteSelectedScheduleBlock(){
 const selected=selectedScheduleBlock;if(!selected)return false;
 if(!requireScheduleWeekEdit(window.ScheduleDomain.weekFor(selected.date)))return true;
 const entries=getEntries(selected.group,selected.personId,selected.date);
 const target=selected.invalidated ? -1 : unchangedBlockIndex(entries,JSON.parse(selected.snapshot),selected.index);
 if(target<0){selected.invalidated=true;toast('排班已更新，请重新选择要删除的单');renderAll();return true;}
 const next=entries.filter((_,index)=>index!==target);
 applyConfirmedScheduleChanges([{personId:selected.personId,dateStr:selected.date,groupId:selected.group,oldVal:entries,newVal:next}],{type:'deleteBlock'});return true;
}
// The original index is meaningful only in the captured snapshot. Old text
// blocks have no stable ID, so require their entire cell to be unchanged.
function unchangedBlockIndex(entries, snapshot, index) {
  const original = snapshot[index];
  if (!original) return -1;
  if (!original.orderId) return JSON.stringify(entries) === JSON.stringify(snapshot) ? index : -1;
  const found = entries.findIndex(entry => entry.orderId === original.orderId);
  return found >= 0 && JSON.stringify(entries[found]) === JSON.stringify(original) ? found : -1;
}
function esc(s) { const d=document.createElement('div'); d.textContent=s; return d.innerHTML; }
function calendarDayInfo(date) {
  return window.WorkCalendar
    ? window.WorkCalendar.getDayInfo(date)
    : { kind: (date.getDay() === 0 || date.getDay() === 6) ? 'rest' : 'work', mark: (date.getDay() === 0 || date.getDay() === 6) ? '休' : '班', name: '', adjusted: false };
}
function calendarHeaderHTML(date, dayIndex) {
  const info = calendarDayInfo(date);
  const title = info.name ? ` title="${esc(info.name)}"` : '';
  const adjusted = info.adjusted ? ' calendar-day-adjusted' : '';
  return `<th class="calendar-day calendar-day-${info.kind}${adjusted}"${title}>${fmtDate(date)}<br><small>${DAY_NAMES[dayIndex]} <span class="calendar-mark">${info.mark}</span></small></th>`;
}
const SCHEDULE_OPEN_HOUR_SHANGHAI = 14;
function scheduleWeekKey(now = typeof schedulePreviewNow==='function'?schedulePreviewNow():new Date()) {
  // 排班周始终是下一周；开放时间只控制能否填写，不能改变“排班周”指向。
  const shifted = new Date(new Date(now).getTime() + 8 * 60 * 60 * 1000);
  const day = shifted.getUTCDay();
  const daysToNextMonday = day === 0 ? 1 : 8 - day;
  shifted.setUTCDate(shifted.getUTCDate() + daysToNextMonday);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2,'0')}-${String(shifted.getUTCDate()).padStart(2,'0')}`;
}
function isScheduleWeekOpen(now = typeof schedulePreviewNow==='function'?schedulePreviewNow():new Date()) {
  const shifted = new Date(new Date(now).getTime() + 8 * 60 * 60 * 1000);
  return shifted.getUTCDay() !== 1 || shifted.getUTCHours() >= SCHEDULE_OPEN_HOUR_SHANGHAI;
}
function isFutureScheduleWeek(weekKey = wsKey()) { return String(weekKey || '') > scheduleWeekKey(); }
function canEditScheduleWeek(weekKey = wsKey(), now = typeof schedulePreviewNow==='function'?schedulePreviewNow():new Date()) {
  if(typeof window!=='undefined'&&window.ScheduleVirtualTutorial)return true;
  const isAdmin = typeof isPermissionAdmin === 'function' && isPermissionAdmin();
  const targetWeek = scheduleWeekKey(now);
  if (String(weekKey || '') > targetWeek) return isAdmin;
  if (String(weekKey || '') === targetWeek && !isScheduleWeekOpen(now)) return isAdmin;
  return true;
}
function requireScheduleWeekEdit(weekKey = wsKey(), notify = true) {
  if (typeof ensureScheduleIdentity === 'function' && !ensureScheduleIdentity(notify)) return false;
  const allowed = canEditScheduleWeek(weekKey);
  if (!allowed && notify) toast('还未进入排班时间，请于周一下午 2:00 后再填写');
  return allowed;
}
function autoResizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

// 模板在显式编辑时才拷贝；翻周不能产生本地补丁、阻塞远程更新。
function allPeople() {
  return [
    ...data.internalPeople.map(p => ({...p, _cat: 'internal'})),
    ...data.externalPeople.map(p => ({...p, _cat: 'external'})),
  ];
}

// 读取周名单时不修改状态，历史周始终沿用原名单。
function rawWeekPeople() {
  return data.weekPeople?.[wsKey()] ?? buildPeopleFromTemplate();
}

// 排班表始终先展示全部内部人员，再展示外协人员；同一分类内保留原有顺序。
// 返回展示副本，不重排数据库中的周人员数组，避免仅浏览页面就产生数据写入。
function orderWeekPeopleForDisplay(list) {
  return (list || [])
    .map((person, index) => ({ person, index }))
    .sort((left, right) => {
      const leftRank = left.person && left.person._cat === 'external' ? 1 : 0;
      const rightRank = right.person && right.person._cat === 'external' ? 1 : 0;
      return leftRank - rightRank || left.index - right.index;
    })
    .map(item => item.person);
}

function weekPeople() {
  return orderWeekPeopleForDisplay(rawWeekPeople());
}

function buildPeopleFromTemplate() {
  return [
    ...data.internalPeople.map(p => ({ id: p.id, name: p.name, _cat: 'internal' })),
    ...data.externalPeople.map(p => ({ id: p.id, name: p.name, _cat: 'external' })),
  ];
}

function hasWeekData(ws) {
  const hasSchedules = Boolean(data.schedules[ws]
    && Object.values(data.schedules[ws]).some(g => Object.keys(g).length > 0));
  const hasTimeOff = Boolean(data.timeOff && data.timeOff[ws] && Object.keys(data.timeOff[ws]).length > 0);
  return hasSchedules || hasTimeOff;
}

// 标记当前周已锁定（增删改人员时调用）
function lockWeekPeople() {
  if (!data.weekPeopleLocked) data.weekPeopleLocked = {};
  data.weekPeopleLocked[wsKey()] = true;
  saveData();
}

// ========================= 每周期小组（模板拷贝） =========================
function weekGroups(ws = wsKey()) {
  const existing = data.weekGroups?.[ws];
  if (existing && (ws < scheduleWeekKey() || data.weekGroupLocked?.[ws] || hasWeekData(ws))) {
    return existing;
  }
  return data.groups.map(group => ({ ...group }));
}

// 只在写入时固定本周对应的人员和组；不能给浏览过的每一周都写入默认值。
function materializeWeek(ws) {
  data.weekPeople ??= {};
  data.weekPeople[ws] ??= buildPeopleFromTemplate();
  data.weekGroups ??= {};
  data.weekGroups[ws] = weekGroups(ws);
  data.weekGroupLocked ??= {};
  data.weekGroupLocked[ws] = true;
}

function lockWeekGroups(persist = true) {
  if (!data.weekGroupLocked) data.weekGroupLocked = {};
  data.weekGroupLocked[wsKey()] = true;
  if (persist) saveData();
}

// 在所有列表（默认+各周）中查找人员信息
function findPersonInAll(id) {
  // 默认人员
  let p = data.internalPeople.find(x => x.id === id);
  if (p) return { name: p.name, cat: 'internal' };
  p = data.externalPeople.find(x => x.id === id);
  if (p) return { name: p.name, cat: 'external' };
  // 各周数据
  if (data.weekPeople) {
    for (const ws of Object.keys(data.weekPeople)) {
      p = data.weekPeople[ws].find(x => x.id === id);
      if (p) return { name: p.name, cat: p._cat };
    }
  }
  return null;
}

function findPersonList(id) {
  // 先在当前周找
  const wp = rawWeekPeople();
  const wpFound = wp.find(p => p.id === id);
  if (wpFound) return { list: wp, cat: wpFound._cat, weekPeople: true };

  // 再在默认人员中找
  if (data.internalPeople.find(p => p.id === id)) return { list: data.internalPeople, cat: 'internal' };
  if (data.externalPeople.find(p => p.id === id)) return { list: data.externalPeople, cat: 'external' };
  return null;
}

// ========================= 数组化数据模型 =========================
// 单元格数据统一为 entries 数组。旧排班仍保留 {note}；新排班使用 structured-v1 对象。
// 两种格式长期兼容，避免上线后强制迁移历史真实数据。
function isStructuredEntry(entry) {
  return Boolean(window.ScheduleStructuredEditor && window.ScheduleStructuredEditor.isStructured(entry));
}

function normalizeOneEntry(entry) {
  if (isStructuredEntry(entry)) return window.ScheduleStructuredEditor.normalizeEntry(entry);
  const raw = entry && (typeof entry === 'string' ? entry : entry.note);
  const note = typeof raw === 'string' ? raw.replace(/\u2424/g, '\n').replace(/\r/g, '').replace(/^\n+|\n+$/g, '') : '';
  return note.trim() ? { note } : null;
}

function normEntries(v) {
  if (!v) return [];
  const source = Array.isArray(v) ? v : [v];
  return source.map(normalizeOneEntry).filter(Boolean);
}

function getEntries(groupId, personId, dateStr) {
  const ws = window.ScheduleDomain.weekFor(dateStr);
  if (!data.schedules[ws] || !data.schedules[ws][groupId]) return [];
  return normEntries(data.schedules[ws][groupId][skey(personId, dateStr)]);
}

function setEntries(groupId, personId, dateStr, arr) {
  const ws = window.ScheduleDomain.weekFor(dateStr);
  if (arr?.length) materializeWeek(ws);
  if (!data.schedules[ws]) data.schedules[ws] = {};
  if (!data.schedules[ws][groupId]) data.schedules[ws][groupId] = {};
  const key = skey(personId, dateStr);
  const clean = (arr || []).map(normalizeOneEntry).filter(Boolean);
  for(const entry of clean) if(entry.schemaVersion===2&&entry.startDate!==dateStr){
    const duration=(Date.parse(entry.endDate)-Date.parse(entry.startDate))/86400000;
    entry.startDate=dateStr;
    entry.endDate=window.ScheduleDomain.addDays(dateStr,Math.max(0,duration||0));
  }
  if (clean.length) data.schedules[ws][groupId][key] = clean;
  else delete data.schedules[ws][groupId][key];
}

function entryPlainText(entry) {
  if (isStructuredEntry(entry)) return window.ScheduleStructuredEditor.summary(entry);
  return String(entry && entry.note || '').trim();
}

function cloneEntryForCopy(entry) {
  if (isStructuredEntry(entry)) return window.ScheduleStructuredEditor.cloneForCopy(entry);
  return { note: entryPlainText(entry) };
}

function cloneEntriesForCopy(entries) {
  return (entries || []).map(cloneEntryForCopy).filter(entry => entryPlainText(entry));
}

function structuredEntryHtml(entry) {
  return window.ScheduleStructuredEditor.compactCardHtml(entry);
}

function entryProjectStyle(entry, note = '', groupId = activeGroupId) {
  // Legacy notes retain the production condition/group palette, not the new
  // automatically assigned project colours. Read existing rules only.
  if (!isStructuredEntry(entry)) {
    const rule=(data.conditionRules||[]).find(rule=>rule.text && String(note).includes(rule.text));
    if(rule)return `color:#222;background:${hexToRgba(rule.color,0.30)};font-weight:600;`;
    const groups=weekGroups(),index=groups.findIndex(group=>group.id===groupId);
    const color=groups[index]?.color||COLORS[Math.max(0,index)%COLORS.length];
    return `color:${color};background:${hexToRgba(color,0.12)};border-left:3px solid ${color};`;
  }
  const editor=window.ScheduleStructuredEditor;
  const fill=editor.projectColor(editor.projectNameFor(entry,note));
  return `color:#222;background:${fill};font-weight:600;`;
}
function prepareVisibleProjectColors(){
  const editor=window.ScheduleStructuredEditor;if(!editor?.configureProjectColors)return;
  const start=wsKey(),end=fmtFull(weekDates(currentWeek)[6]),names=[];
  for(const [week,groups]of Object.entries(data.schedules||{}))for(const cells of Object.values(groups||{}))for(const [key,entries]of Object.entries(cells||{}))for(const entry of Array.isArray(entries)?entries:[]){
    if(!isStructuredEntry(entry))continue;
    const anchor=key.slice(-10),first=entry.startDate||anchor,last=entry.endDate||first;
    if(first<=end&&last>=start)names.push(editor.projectNameFor(entry,entry.note||''));
  }
  editor.configureProjectColors(names,data.conditionRules||[]);
}

function getCellEntries(personId, dateStr) {
  return getEntries(activeGroupId, personId, dateStr);
}

function setCellEntries(personId, dateStr, arr) {
  setEntries(activeGroupId, personId, dateStr, arr);
}

// 兼容旧调用：getCell 返回首个 entry（无则 null），.note 仍可访问
function getCell(personId, dateStr) {
  const arr = getCellEntries(personId, dateStr);
  return arr.length ? arr[0] : null;
}

function setCellValue(personId, dateStr, val) {
  if (Array.isArray(val)) { setCellEntries(personId, dateStr, val); return; }
  setCellEntries(personId, dateStr, val ? [{ note: val }] : []);
}

// ========================= Toast =========================
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity='0'; setTimeout(()=>t.remove(),300); }, 1500);
}

// ========================= 撤销/重做 =========================
let _opSeq = 0;
function showPastDeletionConfirmation(removals,onConfirm,releases=[]){
  if(document.getElementById('pastDeletionModal'))return;
  const overlay=document.createElement('div');overlay.id='pastDeletionModal';overlay.className='modal-overlay';overlay.style.cssText='display:flex;z-index:35000';
  overlay.innerHTML=`<section class="support-dialog" role="dialog" aria-modal="true" aria-labelledby="pastDeletionTitle"><header><h3 id="pastDeletionTitle">确认删除过往排班</h3></header><div class="support-body"><p>这个排班关联到制作老师的绩效，是否删除？</p><p>${removals.length>1?`本次涉及 ${removals.length} 条过往排班。`:''}请先确认档期确已释放。</p></div><footer><button class="btn" type="button" data-cancel>取消</button><button class="btn btn-p" type="button" data-confirm>该排班已释放，确认删除</button></footer></section>`;
  if(releases.length) window.SchedulePointView?.confirm(overlay,releases);
  document.body.appendChild(overlay);const close=()=>overlay.remove();overlay.querySelector('[data-cancel]').onclick=close;overlay.querySelector('[data-confirm]').onclick=()=>{close();onConfirm();};overlay.addEventListener('keydown',event=>{event.stopPropagation();if(event.key==='Escape')close();if(event.key==='Tab'){event.preventDefault();const buttons=[...overlay.querySelectorAll('button')];buttons[(buttons.indexOf(document.activeElement)+1)%2].focus();}});overlay.querySelector('[data-cancel]').focus();
}
// Apply only the orders this action actually changed. An unrelated order may
// have been added, moved or edited while the user was deciding what to do.
function mergeOrderChanges(before, desired, current) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (same(before, current)) return desired;
  if ([...before, ...desired].some(entry => !entry.orderId)) return null;
  const old = new Map(before.map(entry => [entry.orderId, entry]));
  const next = new Map(desired.map(entry => [entry.orderId, entry]));
  const affected = new Set([...old.keys(), ...next.keys()]);
  for (const id of affected) {
    if (same(old.get(id), next.get(id))) {
      affected.delete(id);
      continue;
    }
    if (!same(old.get(id), current.find(entry => entry.orderId === id))) return null;
  }
  const merged = current
    .filter(entry => !affected.has(entry.orderId) || next.has(entry.orderId))
    .map(entry => affected.has(entry.orderId) ? next.get(entry.orderId) : entry);
  desired.forEach((entry, index) => {
    if (!old.has(entry.orderId)) merged.splice(index, 0, entry);
  });
  return merged;
}

function applyConfirmedScheduleChanges(changes,opMeta,confirmedQuote=null){
  if (typeof ensureScheduleIdentity === 'function' && !ensureScheduleIdentity(true)) return false;
  const cloned=JSON.parse(JSON.stringify(changes));
  for (const ch of cloned) {
    const current = getEntries(ch.groupId || activeGroupId, ch.personId, ch.dateStr);
    const next = mergeOrderChanges(normEntries(ch.oldVal), normEntries(ch.newVal), current);
    if (!next) { toast('排班已被更新，请重新确认后操作'); return false; }
    ch.oldVal = current;
    ch.newVal = next;
  }
  for(const ch of cloned)setEntries(ch.groupId||activeGroupId,ch.personId,ch.dateStr,ch.newVal||[]);
  if(pushUndo(cloned,opMeta,{confirmedQuote})===false)return false;
  saveData();if(opMeta?.type==='deleteBlock')selectedScheduleBlock=null;renderAll();return true;
}
function reviewLegacyMigration(changes,opMeta){
 const form=window.ScheduleStructuredEditor,policy=window.ScheduleRolloutPolicy;if(!form||!policy?.active())return;
 const planned=JSON.parse(JSON.stringify(changes)),entries=[],contexts=[];
 for(const change of planned){if(!policy.isNew(change.dateStr))continue;const group=change.groupId||activeGroupId,person=weekPeople().find(p=>p.id===change.personId);change.newVal=(change.newVal||[]).map(entry=>{
  if(isStructuredEntry(entry)&&entry.schemaVersion===2||(change.oldVal||[]).some(old=>JSON.stringify(old)===JSON.stringify(entry)))return entry;
  const converted=form.normalizeEntry({schemaVersion:2,startDate:change.dateStr,endDate:change.dateStr,taskType:'',external:(data.externalPeople||[]).some(p=>p.id===change.personId)});entries.push(converted);contexts.push({personName:person?.name||'',date:change.dateStr,dailyPoints:window.SchedulePointView?.loads(data,change.personId),relatedOrders:[...window.ScheduleDomain.tasks(data).values()],external:converted.external,recentKey:currentUser?.id,defaultContact:currentUser?.directoryPerson,searchContacts:searchDingTalkContacts,legacyNote:entry.note||''});return converted;
 });}
 if(!entries.length)return;toast('旧排班移入新版日期，请补齐信息；取消不会移动原单');
 setTimeout(()=>form.openCopyReview({entries,contexts,migration:true,actor:currentUser?{id:currentUser.id,name:currentUser.name}:null,validate(){const after=JSON.parse(JSON.stringify(data));for(const change of planned){const week=window.ScheduleDomain.weekFor(change.dateStr),group=change.groupId||activeGroupId;after.schedules[week]||={};after.schedules[week][group]||={};after.schedules[week][group][skey(change.personId,change.dateStr)]=change.newVal||[];}window.ScheduleDomain.validateTransition(data,after);},onConfirm:()=>applyConfirmedScheduleChanges(planned,opMeta)}),0);
}
function scheduleOperationId() {
  return 'op_' + Date.now() + '_' + (++_opSeq) + '_' + Math.random().toString(36).slice(2, 6);
}

function pendingOrderWarning(changes) {
  return typeof hasUnconfirmedOrderChange === 'function' && hasUnconfirmedOrderChange(changes)
    ? '这张排班单还在保存，请等显示“排班已保存”后再操作。' : '';
}

// Exclude the calculation timestamp: the displayed dates and amounts must
// still match after merging any concurrent edits and rechecking grace periods.
function releaseQuote(removed, releases) {
  if (!removed.length && !releases.some(r => r.eligible || r.withdrawals?.length)) return null;
  return JSON.stringify([removed, releases.map(({createdAt, ...row}) => row)]);
}

function pushUndo(changes, opMeta, options={}) {
  if (changes.length === 0) return;
  let releases=[];
  // Validate the whole logical operation before creating history/outbox entries.
  // This also covers bulk copy, fill handle and cross-person moves.
  if(window.ScheduleDomain){
    const before=JSON.parse(JSON.stringify(data));
    for(const change of changes){if(!change.personId||!change.dateStr)continue;const week=window.ScheduleDomain.weekFor(change.dateStr),group=change.groupId||activeGroupId;before.schedules[week]||={};before.schedules[week][group]||={};const key=skey(change.personId,change.dateStr);if(!change.oldVal||(Array.isArray(change.oldVal)&&!change.oldVal.length))delete before.schedules[week][group][key];else before.schedules[week][group][key]=JSON.parse(JSON.stringify(change.oldVal));}
    const warning = pendingOrderWarning(changes);
    if (warning) { data = before; toast(warning); renderAll(); return false; }
    try{window.ScheduleDomain.validateTransition(before,data);}catch(error){data=before;toast(error.message);renderAll();if(error.code==='NEW_FORM_REQUIRED')reviewLegacyMigration(changes,opMeta);return false;}
    const removed=window.ScheduleDomain.pastRemovals(before,data);
    releases=window.ScheduleVirtualTutorial ? [] : (window.SchedulePoints?.preview(before,data)||[]);
    if(releases.some(r=>r.locked)){
      data=before;toast('原档期的补偿已核分，请联系管理员复核后再调整。');renderAll();return false;
    }
    const quote=releaseQuote(removed,releases);
    if(quote!==(options.confirmedQuote??null)){
      const planned=JSON.parse(JSON.stringify(changes)),meta=opMeta;
      data=before;renderAll();
      if(!quote){toast('补偿已变化，请重新操作');return false;}
      showPastDeletionConfirmation(removed,()=>{
        if(applyConfirmedScheduleChanges(planned,meta,quote)&&meta?.type==='copy')window.ScheduleStructuredEditor.closeCopyReview();
      },releases);
      return false;
    }
  }
  const opId = scheduleOperationId();
  logChanges(changes, opId, opMeta);
  // Use the committed values: moving a block normalizes its dates and identity.
  const recorded = changes.map(ch => ({
    ...ch, oldVal: normEntries(ch.oldVal),
    newVal: getEntries(ch.groupId || activeGroupId, ch.personId, ch.dateStr),
  }));
  undoStack.push({
    changes: recorded, groupId: activeGroupId, week: wsKey(), opId, releases,
    actorId: currentUser?.id, move: opMeta?.type === 'move' ? { ...opMeta } : null,
  });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack = [];
  updateUndoHint();
  return true;
}

// Undo/redo restores the original settlement, not a new move at today's rate.
// Undoing an addition is the exception: it releases a slot for the first time.
function replayReleases(action,isUndo,after) {
  if(window.ScheduleVirtualTutorial||!window.SchedulePoints)return [];
  const original=action.releases||[];
  if(!isUndo)return original.map(r=>({...r,replay:'重做'}));
  const rows=[];
  for(const r of original){
    if(r.eligible)rows.push({...r,replay:'撤销',eligible:false,points:0,reason:'恢复原排班',merged:null,
      withdrawals:[{personName:r.personName,dates:r.parts?.map(p=>p.date)||r.dates,points:r.points}]});
    for(const w of r.withdrawals||[])rows.push({...r,replay:'撤销',personId:w.personId,personName:w.personName,dates:w.dates,
      eligible:true,restoring:true,points:w.points,merged:null,withdrawals:[],parts:null});
  }
  const oldIds=new Set(action.changes.flatMap(ch=>ch.oldVal.map(e=>e.orderId)));
  if(!action.changes.some(ch=>ch.newVal.some(e=>e.orderId&&!oldIds.has(e.orderId))))return rows;
  const firstRemoval=window.SchedulePoints.preview(data,after).filter(r=>!oldIds.has(r.orderId)&&r.action==='delete');
  return rows.concat(firstRemoval.map(r=>({...r,replay:'撤销'})));
}

// Check the whole operation before touching the live table or either stack.
// Rebuild the plan after confirmation: a colleague can edit while it is open.
function replayHistory(isUndo, confirmedQuote) {
  if (editing) commitEdit();
  const source = isUndo ? undoStack : redoStack;
  const action = source.at(-1);
  const label = isUndo ? '撤销' : '重做';
  if (!action) { toast('没有可' + label + '的操作'); return; }
  if (action.actorId !== currentUser?.id) { toast('不能' + label + '其他账号的操作'); return; }
  const warning = pendingOrderWarning(action.changes);
  if (warning) { toast(warning); return; }
  if (!requireScheduleWeekEdit(action.week)) return;
  const domain = window.ScheduleDomain;
  const after = JSON.parse(JSON.stringify(data));
  const plan = [];
  for (const ch of action.changes) {
    const group = ch.groupId || action.groupId;
    const week = domain.weekFor(ch.dateStr);
    const current = getEntries(group, ch.personId, ch.dateStr);
    const next = mergeOrderChanges(isUndo ? ch.newVal : ch.oldVal, isUndo ? ch.oldVal : ch.newVal, current);
    if (!next) { toast('目标排班已被修改、转交或删除，不能' + label); return; }
    if (next.length && getTimeOff(ch.personId, ch.dateStr, week)) {
      toast('请假格不能恢复排班，请先右键取消请假');
      return;
    }
    after.schedules[week] ||= {};
    after.schedules[week][group] ||= {};
    after.schedules[week][group][skey(ch.personId, ch.dateStr)] = next;
    plan.push({ group, personId: ch.personId, dateStr: ch.dateStr, next });
  }
  try { domain.validateTransition(data, after); }
  catch (error) { toast(error.message); return; }
  const removed = domain.pastRemovals(data, after);
  const releases = replayReleases(action,isUndo,after);
  const quote = releaseQuote(removed,releases);
  if (quote !== (confirmedQuote??null)) {
    if(!quote){toast('补偿已变化，请重新操作');return;}
    showPastDeletionConfirmation(removed, () => {
      if (source.at(-1) !== action) toast(label + '记录已变化，请重新操作');
      else if (isUndo) undo(quote);
      else redo(quote);
    },releases);
    return;
  }
  for (const ch of plan) setEntries(ch.group, ch.personId, ch.dateStr, ch.next);
  source.pop();
  (isUndo ? redoStack : undoStack).push(action);
  const needRerender = action.groupId !== activeGroupId || action.week !== wsKey();
  if (action.week !== wsKey()) {
    currentWeek = new Date(action.week + 'T00:00:00');
    updateWeekUI();
  }
  activeGroupId = action.groupId;
  if (action.move) {
    // An inverse move is a new operation, not a deletion and replay of the
    // earlier actor's audit record. Queue it together with the changed cells.
    const move = action.move;
    logChanges(action.changes, scheduleOperationId(), {
      ...move, via: isUndo ? '撤销' : '重做', originalOpId: action.opId,
      fromPerson: isUndo ? move.toPerson : move.fromPerson,
      fromDate: isUndo ? move.toDate : move.fromDate,
      toPerson: isUndo ? move.fromPerson : move.toPerson,
      toDate: isUndo ? move.fromDate : move.toDate,
    });
  } else {
    const entries=action.changes.map(ch=>isUndo?{...ch,oldVal:ch.newVal,newVal:ch.oldVal}:ch);
    logChanges(entries,scheduleOperationId(),{via:label,originalOpId:action.opId});
  }
  saveData();
  clearSelection();
  updateUndoHint();
  if (needRerender) renderAll(); else if (activeGroupId === '__overview__') renderOverview(); else renderEditTable();
  return action;
}

async function undo(confirmedQuote=null) {
  const action = replayHistory(true, confirmedQuote);
  if (!action) return;

  toast('已撤销');
}

async function redo(confirmedQuote=null) {
  const action = replayHistory(false, confirmedQuote);
  if (!action) return;

  toast('已重做');
}

function updateUndoHint() {
  const el = document.getElementById('undoHint');
  el.textContent = undoStack.length > 0 ? `可撤销 ${undoStack.length} 步` : '';
}

// ========================= 选区 =========================
function clearSelection() {
  selectedScheduleBlock=null;
  sel = null; selAnchor = null; activeCell = null; selExtra = new Set();
  updateFillHandle();
  if (typeof presenceClearCell === 'function') presenceClearCell();
}

function getRadarFields() {
  if (!Array.isArray(data.personRadarFields)) return [];
  return data.personRadarFields
    .filter(field => field && field.id && String(field.name || '').trim())
    .slice(0, 8);
}

function getPersonRadarScores(personId) {
  const scores = data.personRadarScores && data.personRadarScores[personId];
  return scores && typeof scores === 'object' && !Array.isArray(scores) ? scores : {};
}

function normalizeRadarScore(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(10, Math.round(number)));
}

// 请假是“人员 × 日期”的单一状态，各小组与总览共读；原有排班只隐藏、不删除。
function getTimeOff(personId, dateStr, weekKey = wsKey()) {
  const week = data.timeOff && data.timeOff[weekKey];
  return Boolean(week && week[skey(personId, dateStr)]);
}

function timeOffCellHTML(personId, dateStr) {
  const hiddenCount = getScheduleInfo(personId, dateStr).length;
  const suffix = hiddenCount ? `；原有 ${hiddenCount} 项排班已保留，取消请假后恢复` : '';
  return `<div class="timeoff-chip" title="已标记请假${suffix}"><span>请假</span>${hiddenCount ? `<small>原排班已保留</small>` : ''}</div>`;
}

function appendTimeOffHistory(action, context) {
  appendHistory([{
    user: userName(), ts: new Date().toISOString(), week: context.week || wsKey(),
    group: '休假', groupId: '__timeoff__',
    person: context.person || resolvePersonName(context.personId), personId: context.personId,
    date: context.date, weekday: weekdayName(context.date), action,
    content: '休假', detail: action === 'leaveSet' ? { old: '', new: '休假' } : { old: '休假', new: '' },
  }]);
}

function toggleTimeOffFromContext(context) {
  if (!context || !context.personId || !context.date) return;
  const week = context.week || wsKey();
  if (!requireScheduleWeekEdit(week)) return;
  if (!data.timeOff?.[week]?.[skey(context.personId, context.date)] && ScheduleDomain.occupiedOn(data, context.personId, context.date)) {
    alert('该老师已有排期，请先给排期换档期或者删除排期，再设置请假。跨天排期覆盖的日期也算占用。');
    return;
  }
  if (!data.timeOff || typeof data.timeOff !== 'object') data.timeOff = {};
  if (!data.timeOff[week] || typeof data.timeOff[week] !== 'object') data.timeOff[week] = {};
  const key = skey(context.personId, context.date);
  const isCancel = Boolean(data.timeOff[week][key]);
  if (isCancel) {
    delete data.timeOff[week][key];
    if (!Object.keys(data.timeOff[week]).length) delete data.timeOff[week];
  } else {
    materializeWeek(week);
    data.timeOff[week][key] = { updatedBy: userName(), updatedAt: new Date().toISOString() };
    if (!data.weekPeopleLocked) data.weekPeopleLocked = {};
    data.weekPeopleLocked[week] = true;
  }
  appendTimeOffHistory(isCancel ? 'leaveClear' : 'leaveSet', { ...context, week });
  saveData();
  renderAll();
  toast(isCancel
    ? '已取消请假，原有排班已恢复显示'
    : '已标记请假');
}

async function searchDingTalkContacts(query) {
  const keyword = String(query || '').trim();
  if (!keyword || typeof currentUser === 'undefined' || !currentUser) return [];
  const params = new URLSearchParams({
    q: keyword,
    limit: '20',
    actorId: currentUser.id,
    actorName: currentUser.name,
  });
  const response = await fetch(`${API_BASE}/api/dingtalk-directory/search?${params}`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || '钉钉通讯录查询失败');
  return Array.isArray(payload.people) ? payload.people : [];
}

// A catalog save can update the order while the outer editor stays open.
// Accept only catalog fields reflected in that editor, not a colleague's
// simultaneous changes to contact, dates, effort, item membership, etc.
function matchesEditorCatalogUpdate(original, updated, draft) {
  if (!updated) return false;
  const expected = { ...original, note: updated.note, updatedAt: updated.updatedAt };
  expected.items = original.items.map((item, index) => {
    const remote = updated.items[index];
    if (!item.videoId || remote?.id !== item.id || remote.videoId !== item.videoId) return item;
    const local = draft.items.find(row => row.id === item.id && row.videoId === item.videoId);
    if (!local) return item;
    const copy = { ...item };
    for (const field of ['videoName', 'ruleId', 'productType', 'difficulty', 'expectedTime',
      'grade', 'score', 'manualScore', 'referenceLocked', 'referenceOnly']) {
      if (remote[field] !== item[field] && remote[field] === local[field]) copy[field] = remote[field];
    }
    return copy;
  });
  return JSON.stringify(expected) === JSON.stringify(updated);
}

function openStructuredEntryEditor({ personId, dateStr, groupId, idx, overview = false, focusDate }) {
  if (!window.ScheduleStructuredEditor) return false;
  const entries = getEntries(groupId, personId, dateStr);
  const original = idx >= 0 ? entries[idx] : null;
  if (idx >= 0 && !original) { toast('排班已更新，请重新选择'); return true; }
  const rollout=window.ScheduleRolloutPolicy;
  if(rollout?.active()&&!rollout.isNew(dateStr)&&!isStructuredEntry(original))return false;
  if (idx >= 0 && original && !isStructuredEntry(original)&&!rollout?.active()) return false;
  const person = weekPeople().find(item => item.id === personId);
  const group = weekGroups().find(item => item.id === groupId);
  const domain=window.ScheduleDomain;
  const editorActorId = currentUser?.id;
  let catalogResult;
  function planSave(savedEntry) {
    if (editorActorId !== currentUser?.id || (typeof ensureScheduleIdentity === 'function' && !ensureScheduleIdentity(true))) {
      throw Error('当前姓名已变更，请重新打开排班单');
    }
    const current = getEntries(groupId, personId, dateStr);
    const next = current.slice();
    if (idx < 0) next.push(savedEntry);
    else {
      let snapshot = entries;
      if (catalogResult !== undefined) {
        if (!matchesEditorCatalogUpdate(original, catalogResult, savedEntry)) {
          throw Error('视频信息已保存，但原排班也有更新，请重新打开核对后再保存');
        }
        snapshot = entries.slice();
        snapshot[idx] = catalogResult;
      }
      const index = unchangedBlockIndex(current, snapshot, idx);
      if (index < 0) throw Error('原排班已被修改、转交或删除，请重新打开核对后再保存');
      next[index] = savedEntry;
    }
    const warning = pendingOrderWarning([{ oldVal: current, newVal: next }]);
    if (warning) throw Error(warning);
    return { current, next };
  }
  const usage=domain?.workload(data,personId,original?.orderId,window.ScheduleScoreRules)||{occupied:{},unknown:{}};
  if (typeof presenceStartEditing === 'function') {
    presenceStartEditing({ mode: overview ? 'overview' : 'group', personId, dateStr, groupId, taskIndex: idx });
  }
  window.ScheduleStructuredEditor.openEditor({
    mode: original ? 'edit' : 'new',
    entry: isStructuredEntry(original)&&(!rollout?.active()||!rollout.isNew(dateStr)||original.schemaVersion===2)?original:undefined,
    personName: person ? person.name : '',
    external: Boolean(person && (person._cat === 'external' || (data.externalPeople || []).some(p => p.id === personId))),
    recentKey: currentUser ? currentUser.id : '',
    actor: currentUser ? { id: currentUser.id, name: currentUser.name } : null,
    defaultContact: currentUser?.directoryPerson || null,
    date: dateStr,
    focusDate,
    occupied: usage.occupied,
    dailyPoints: window.SchedulePointView?.loads(data,personId,original?.orderId)||{},
    relatedOrders: domain?[...domain.tasks(data).values()]:[],
    existingScheduleDays:domain?[...domain.tasks(data).values()].filter(t=>t.personId===personId&&t.entry.orderId!==original?.orderId).flatMap(t=>domain.dates(t.start,t.end)):[],
    unknownWorkload: usage.unknown,
    validateSave(savedEntry) {
      const { next } = planSave(savedEntry);
      if(!domain)return;
      const proposed=JSON.parse(JSON.stringify(data));
      const week=domain.weekFor(dateStr);
      proposed.schedules[week] ||= {};
      proposed.schedules[week][groupId] ||= {};
      proposed.schedules[week][groupId][skey(personId,dateStr)]=next;
      domain.validateTransition(data,proposed);
    },
    groupName: group ? group.name : '',
    canAdminOverride: typeof isPermissionAdmin === 'function' && isPermissionAdmin(),
    directorySource: 'dingtalk',
    searchContacts: searchDingTalkContacts,
    async onVoided(){await loadData();undoStack=[];redoStack=[];renderAll();toast('初稿单已作废，视频可重新下初稿');},
    async onVideoUpdated(updatedState) {
      // Keep the original snapshot until we can compare the actual draft.
      const updated = original?.orderId && domain.tasks(updatedState).get(original.orderId);
      catalogResult = updated && updated.personId === personId && updated.group === groupId && updated.date === dateStr
        ? normalizeOneEntry(updated.entry) : null;
      await loadData();undoStack=[];redoStack=[];renderAll();toast('视频信息已保存；飞书已有积分保留，请人工复核新基础分');
    },
    onCancel() {
      if (typeof presenceStopEditing === 'function') presenceStopEditing();
    },
    onSave(savedEntry) {
      let plan;
      try { plan = planSave(savedEntry); }
      catch (error) { toast(error.message); return; }
      const { current, next } = plan;
      setEntries(groupId, personId, dateStr, next);
      if (pushUndo([{ personId, dateStr, groupId, oldVal: current, newVal: next }])) saveData();
      if (typeof presenceStopEditing === 'function') presenceStopEditing();
      renderAll();
    },
  });
  return true;
}

function beginNewScheduleFromContext(context) {
  if (!context || !context.personId || !context.date) return;
  if (!requireScheduleWeekEdit(context.week || wsKey())) return;
  if (getTimeOff(context.personId, context.date, context.week || wsKey())) {
    toast('该人员当天已请假，请先右键取消请假');
    return;
  }
  if (context.overview) {
    const cell = document.querySelector(`#overviewTable .ov-cell[data-pid="${context.personId}"][data-date="${context.date}"]`);
    if (!cell) return;
    if (context.groupId) ovEntryEdit(cell, context.personId, context.date, context.groupId, -1);
    else ovPickGroupForNew(context.personId, context.date, cell);
    return;
  }
  const cell = document.querySelector(`#editTable .cell[data-pid="${context.personId}"][data-date="${context.date}"]`);
  if (!cell) return;
  const row = Number(cell.dataset.r);
  const column = Number(cell.dataset.c);
  if (Number.isInteger(row) && Number.isInteger(column)) selectCell(row, column);
  startEditDOM(cell, context.personId, context.date, -1);
}

function splitRadarLabel(value, maxChars = 6) {
  const remaining = Array.from(String(value || '').trim());
  if (remaining.length === 0) return [''];
  const lines = [];
  while (remaining.length > maxChars) {
    let cut = maxChars;
    for (let index = maxChars; index >= 3; index--) {
      if (/[、，,\/｜·＆&\s]/.test(remaining[index - 1])) { cut = index; break; }
    }
    lines.push(remaining.splice(0, cut).join('').trim());
  }
  if (remaining.length) lines.push(remaining.join('').trim());
  return lines.filter(Boolean);
}

function resolvePersonRadar(personId) {
  const fields = getRadarFields();
  const scores = getPersonRadarScores(personId);
  if (fields.length < 3 || !fields.some(field => Object.prototype.hasOwnProperty.call(scores, field.id))) return null;
  return { fields, scores };
}

function buildPersonRadarSVG(fields, scores, options = {}) {
  const width = Number(options.width) || 340;
  const height = Number(options.height) || 270;
  const safeFields = (fields || []).slice(0, 8);
  if (safeFields.length < 3) return '<div class="person-radar-empty">至少需要 3 个字段</div>';
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width * 0.255, height * 0.29);
  const labelRadius = radius + 27;
  const point = (index, distance) => {
    const angle = -Math.PI / 2 + index * Math.PI * 2 / safeFields.length;
    return [cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance];
  };
  const pointsText = points => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const grid = [2, 4, 6, 8, 10].map(level => {
    const points = safeFields.map((_, index) => point(index, radius * level / 10));
    return `<polygon class="radar-grid" points="${pointsText(points)}"></polygon>`;
  }).join('');
  const axes = safeFields.map((_, index) => {
    const [x, y] = point(index, radius);
    return `<line class="radar-axis" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"></line>`;
  }).join('');
  const values = safeFields.map((field, index) => point(index, radius * normalizeRadarScore(scores[field.id]) / 10));
  const markers = values.map(([x, y]) => `<circle class="radar-marker" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2"></circle>`).join('');
  const labels = safeFields.map((field, index) => {
    const [x, y] = point(index, labelRadius);
    const anchor = x > cx + 5 ? 'start' : x < cx - 5 ? 'end' : 'middle';
    const dy = y > cy + 5 ? 7 : y < cy - 5 ? -2 : 4;
    const lines = splitRadarLabel(field.name);
    const lineHeight = 13;
    const firstY = y + dy - (lines.length - 1) * lineHeight / 2;
    const tspans = lines.map((line, lineIndex) => `<tspan x="${x.toFixed(1)}" y="${(firstY + lineIndex * lineHeight).toFixed(1)}">${esc(line)}</tspan>`).join('');
    return `<text class="radar-label" x="${x.toFixed(1)}" text-anchor="${anchor}">${tspans}</text>`;
  }).join('');
  return `<svg class="person-radar-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">
    ${grid}${axes}<polygon class="radar-value" points="${pointsText(values)}"></polygon>${markers}${labels}
  </svg>`;
}

function buildRadarScoreLegend(fields, scores) {
  return fields.map(field => `<span><b>${esc(field.name)}</b><em>${normalizeRadarScore(scores[field.id])}</em></span>`).join('');
}

function personNameHTML(person) {
  const radar = resolvePersonRadar(person.id);
  const radarClass = radar ? ' has-radar' : '';
  const radarAttrs = radar ? ' tabindex="0" aria-describedby="personRadarTooltip" title="悬停预览，单击固定雷达图"' : '';
  return `<span class="person-name${radarClass}"${radarAttrs} data-person-id="${esc(person.id)}">${esc(person.name)}</span>`;
}

function initPersonRadarTooltip() {
  if (document.getElementById('personRadarTooltip')) return;
  const tooltip = document.createElement('div');
  tooltip.id = 'personRadarTooltip';
  tooltip.className = 'person-radar-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('aria-hidden', 'true');
  tooltip.innerHTML = '<strong class="person-radar-tooltip-name"></strong><div class="person-radar-tooltip-chart"></div><div class="person-radar-tooltip-legend"></div><small class="person-radar-tooltip-hint">任务雷达 · 满分 10 分</small>';
  document.body.appendChild(tooltip);

  let activeTarget = null;
  let pinnedTarget = null;
  const hide = () => {
    activeTarget = null;
    tooltip.classList.remove('visible');
    tooltip.classList.remove('pinned');
    tooltip.setAttribute('aria-hidden', 'true');
  };
  const show = (target, pinned = false) => {
    const radar = resolvePersonRadar(target.dataset.personId);
    if (!radar) { hide(); return; }
    activeTarget = target;
    tooltip.querySelector('.person-radar-tooltip-name').textContent = target.textContent.trim();
    tooltip.querySelector('.person-radar-tooltip-chart').innerHTML = buildPersonRadarSVG(radar.fields, radar.scores, { width: 520, height: 350 });
    tooltip.querySelector('.person-radar-tooltip-legend').innerHTML = buildRadarScoreLegend(radar.fields, radar.scores);
    tooltip.querySelector('.person-radar-tooltip-hint').textContent = pinned
      ? '已固定 · 点击空白处关闭'
      : '任务雷达 · 满分 10 分 · 单击姓名可固定';
    tooltip.classList.add('visible');
    tooltip.classList.toggle('pinned', pinned);
    tooltip.setAttribute('aria-hidden', 'false');
    const anchor = target.getBoundingClientRect();
    const box = tooltip.getBoundingClientRect();
    let left = anchor.left + anchor.width / 2 - box.width / 2;
    let top = anchor.bottom + 10;
    left = Math.max(10, Math.min(left, window.innerWidth - box.width - 10));
    if (top + box.height > window.innerHeight - 10) top = anchor.top - box.height - 10;
    tooltip.style.left = `${Math.max(10, left)}px`;
    tooltip.style.top = `${Math.max(10, top)}px`;
  };

  document.addEventListener('mouseover', event => {
    if (pinnedTarget) return;
    const target = event.target.closest && event.target.closest('.person-name[data-person-id]');
    if (target && target !== activeTarget) show(target);
  });
  document.addEventListener('mouseout', event => {
    if (pinnedTarget) return;
    const target = event.target.closest && event.target.closest('.person-name[data-person-id]');
    if (target && !target.contains(event.relatedTarget)) hide();
  });
  document.addEventListener('focusin', event => {
    if (pinnedTarget) return;
    const target = event.target.closest && event.target.closest('.person-name[data-person-id]');
    if (target) show(target);
  });
  document.addEventListener('focusout', event => {
    if (!pinnedTarget && event.target.closest && event.target.closest('.person-name[data-person-id]')) hide();
  });
  document.addEventListener('click', event => {
    const target = event.target.closest && event.target.closest('.person-name[data-person-id]');
    if (target && resolvePersonRadar(target.dataset.personId)) {
      pinnedTarget = target;
      show(target, true);
      return;
    }
    if (pinnedTarget && !tooltip.contains(event.target)) {
      pinnedTarget = null;
      hide();
    }
  }, true);
  document.addEventListener('keydown', event => {
    const target = event.target.closest && event.target.closest('.person-name[data-person-id]');
    if (target && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      pinnedTarget = target;
      show(target, true);
    } else if (event.key === 'Escape' && pinnedTarget) {
      pinnedTarget = null;
      hide();
    }
  });
  window.addEventListener('scroll', () => { if (!pinnedTarget) hide(); }, true);
  window.addEventListener('resize', () => {
    if (pinnedTarget && pinnedTarget.isConnected) show(pinnedTarget, true);
    else { pinnedTarget = null; hide(); }
  });
}

function syncPresenceActiveCell() {
  if (!activeCell || activeGroupId === '__overview__') return;
  const people = weekPeople();
  const dates = weekDates(currentWeek);
  const person = people[activeCell.r];
  const date = dates[activeCell.c];
  if (!person || !date) return;
  syncPresenceCell(person.id, fmtFull(date));
}

function syncPresenceCell(personId, dateStr, status = 'selected') {
  const handler = status === 'dragging' ? window.presenceStartDragging : window.presenceSelectCell;
  if (typeof handler !== 'function' || activeGroupId === '__overview__' || !personId || !dateStr) return;
  handler({ mode: 'group', personId, dateStr, groupId: activeGroupId, taskIndex: -1 });
}

function selectCell(r, c) {
  sel = { r1: r, c1: c, r2: r, c2: c };
  selAnchor = { r, c };
  activeCell = { r, c };
  syncPresenceActiveCell();
}

function selectRange(r, c) {
  if (!selAnchor) { selAnchor = { r, c }; }
  sel = {
    r1: Math.min(selAnchor.r, r), c1: Math.min(selAnchor.c, c),
    r2: Math.max(selAnchor.r, r), c2: Math.max(selAnchor.c, c),
  };
}

function isSelected(r, c) {
  if (selExtra.has(`${r},${c}`)) return true;
  if (!sel) return false;
  return r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2;
}

function getSelectedCells() {
  const people = weekPeople();
  const cells = [];
  const added = new Set();

  // 主选区
  if (sel) {
    for (let r = sel.r1; r <= sel.r2; r++) {
      for (let c = sel.c1; c <= sel.c2; c++) {
        if (r < people.length && c < 7) {
          cells.push({ r, c, person: people[r], dateStr: fmtFull(weekDates(currentWeek)[c]) });
          added.add(`${r},${c}`);
        }
      }
    }
  }
  // Ctrl+点击追加的格子
  selExtra.forEach(key => {
    if (!added.has(key)) {
      const [r, c] = key.split(',').map(Number);
      if (r < people.length && c < 7) {
        cells.push({ r, c, person: people[r], dateStr: fmtFull(weekDates(currentWeek)[c]) });
      }
    }
  });
  return cells;
}

// ========================= 总览表选区 =========================
function highlightOverviewSelection() {
  const table = document.getElementById('overviewTable');
  if (!table) return;
  table.querySelectorAll('.cell.selected').forEach(el => el.classList.remove('selected'));
  if (!sel) return;
  for (let r = sel.r1; r <= sel.r2; r++) {
    for (let c = sel.c1; c <= sel.c2; c++) {
      const el = table.querySelector(`[data-r="${r}"][data-c="${c}"]`);
      if (el) el.classList.add('selected');
    }
  }
  selExtra.forEach(key => {
    const [r, c] = key.split(',').map(Number);
    const el = table.querySelector(`[data-r="${r}"][data-c="${c}"]`);
    if (el) el.classList.add('selected');
  });
}

function getOverviewSelectedCells() {
  const people = weekPeople();
  const dates = weekDates(currentWeek);
  const cells = [];
  const added = new Set();
  const table = document.getElementById('overviewTable');
  if (!table) return cells;
  if (sel) {
    for (let r = sel.r1; r <= sel.r2; r++) {
      for (let c = sel.c1; c <= sel.c2; c++) {
        if (r < people.length && c < 7) {
          const el = table.querySelector(`[data-r="${r}"][data-c="${c}"]`);
          const gid = el ? el.dataset.gid : '';
          cells.push({ r, c, person: people[r], dateStr: fmtFull(dates[c]), gid });
          added.add(`${r},${c}`);
        }
      }
    }
  }
  selExtra.forEach(key => {
    if (!added.has(key)) {
      const [r, c] = key.split(',').map(Number);
      if (r < people.length && c < 7) {
        const el = table.querySelector(`[data-r="${r}"][data-c="${c}"]`);
        const gid = el ? el.dataset.gid : '';
        cells.push({ r, c, person: people[r], dateStr: fmtFull(dates[c]), gid });
      }
    }
  });
  return cells;
}

// ========================= 剪贴板 =========================
// 统一剪贴板格式：系统剪贴板用 TSV（\t 列、\n 行），单元格内换行用 \u2424 占位；
// 内部 clipData = { rows, cols, data, blockData, mask }，data 内换行用真实 \n；
// mask 保留 Ctrl+点击形成的非连续选区，使跨表粘贴不会把空隙当成待覆盖单元格。
// 总览表与小组表共用该格式，因此复制粘贴无需进入编辑态即可选区操作，且跨表一致。
function parseGridText(text) {
  text = ScheduleGridClipboard.normalizeClipboardText(text);
  // 不含制表符时视为单个单元格，保留内部换行，避免多行文本被拆成多格
  if (!text.includes('\t')) {
    return { rows: 1, cols: 1, data: [[(text || '').trim()]] };
  }
  const lines = text.split('\n');
  const data = lines.map(l => l.split('\t').map(c => c.replace(/\u2424/g, '\n').trim()));
  const rows = data.length, cols = Math.max(1, ...data.map(r => r.length));
  data.forEach(r => { while (r.length < cols) r.push(''); });
  return { rows, cols, data };
}
function writeClipboardGrid(clip) {
  try {
    const text = ScheduleGridClipboard.serializeClipboardText(clip);
    navigator.clipboard.writeText(text);
  } catch (e) {}
}
// 把若干 note 合并成单元格字符串：trim、过滤空字符串，避免多余空行
function joinNotes(notes) {
  return notes.map(n => String(n || '').trim()).filter(n => n).join('\n');
}
async function readClipboardGrid() {
  try {
    const text = await navigator.clipboard.readText();
    if (text && text.trim() !== '') {
      // 如果系统剪贴板内容与当前内部 clipData 的拼接结果一致，优先使用内部 blockData 以保留独立块结构
      if (clipData && clipData.data && clipData.data.length) {
        if (ScheduleGridClipboard.clipboardTextMatches(clipData, text)) {
          return { rows: clipData.rows, cols: clipData.cols, data: clipData.data, blockData: clipData.blockData, mask: clipData.mask, kind: clipData.kind };
        }
      }
      const d = parseGridText(text);
      if (d && d.rows > 0 && d.cols > 0) return d;
    }
  } catch (e) {}
  if (clipData && clipData.data && clipData.data.length) {
    return { rows: clipData.rows, cols: clipData.cols, data: clipData.data, blockData: clipData.blockData, mask: clipData.mask, kind: clipData.kind };
  }
  return null;
}
function copySelectedScheduleBlock() {
  const selected = selectedScheduleBlock;
  if (!selected) return false;
  const entries = getEntries(selected.group, selected.personId, selected.date);
  if (selected.invalidated || JSON.stringify(entries) !== selected.snapshot || !entries[selected.index]) {
    selected.invalidated = true;
    toast('排班已更新，请重新选择要复制的独立块');
    return true;
  }
  const entry = JSON.parse(JSON.stringify(entries[selected.index]));
  clipData = { kind: 'schedule-block', rows: 1, cols: 1, data: [[entryPlainText(entry)]], blockData: [[[entry]]], mask: [[true]] };
  writeClipboardGrid(clipData);
  toast('已复制 1 个独立块');
  return true;
}
function copySelection() {
  if (copySelectedScheduleBlock()) return;
  const isOv = activeGroupId === '__overview__';
  if (isOv) return copyOverviewSelection();

  const cells = getSelectedCells();
  if (cells.length === 0) return;

  const minR = Math.min(...cells.map(c => c.r)), maxR = Math.max(...cells.map(c => c.r));
  const minC = Math.min(...cells.map(c => c.c)), maxC = Math.max(...cells.map(c => c.c));
  const dates = weekDates(currentWeek);
  const rows = maxR - minR + 1, cols = maxC - minC + 1;
  const data = Array.from({ length: rows }, () => Array(cols).fill(''));
  const blockData = Array.from({ length: rows }, () => Array(cols).fill(null));
  cells.forEach(({ r, c, person }) => {
    const dateStr = fmtFull(dates[c]);
    if (getTimeOff(person.id, dateStr)) return;
    const entries = getCellEntries(person.id, dateStr);
    data[r - minR][c - minC] = joinNotes(entries.map(entryPlainText));
    if (entries.length > 0) blockData[r - minR][c - minC] = entries.map(e => JSON.parse(JSON.stringify(e)));
  });
  const mask = ScheduleGridClipboard.buildMask(rows, cols, cells, minR, minC);
  clipData = { rows, cols, data, blockData, mask };
  writeClipboardGrid(clipData);
  toast(`已复制 ${cells.length} 个单元格`);
}

function copyOverviewSelection() {
  const cells = getOverviewSelectedCells();
  if (cells.length === 0) return;
  const minR = Math.min(...cells.map(c => c.r)), maxR = Math.max(...cells.map(c => c.r));
  const minC = Math.min(...cells.map(c => c.c)), maxC = Math.max(...cells.map(c => c.c));
  const rows = maxR - minR + 1, cols = maxC - minC + 1;
  const data = Array.from({ length: rows }, () => Array(cols).fill(''));
  const blockData = Array.from({ length: rows }, () => Array(cols).fill(null));
  cells.forEach(({ r, c, person, dateStr }) => {
    if (getTimeOff(person.id, dateStr)) return;
    const blocks = getScheduleInfo(person.id, dateStr);
    data[r - minR][c - minC] = joinNotes(blocks.map(b => b.note || ''));
    if (blocks.length > 0) blockData[r - minR][c - minC] = blocks.map(b => JSON.parse(JSON.stringify(b.entry || { note: b.note })));
  });
  const mask = ScheduleGridClipboard.buildMask(rows, cols, cells, minR, minC);
  clipData = { rows, cols, data, blockData, mask };
  writeClipboardGrid(clipData);
  toast(`已复制 ${cells.length} 个单元格`);
}

function reviewStructuredCopies(changes) {
  // Stage copies before history/outbox/save. Cancelling leaves the original cells untouched.
  changes.forEach(change=>setEntries(change.groupId||activeGroupId,change.personId,change.dateStr,change.oldVal||[]));
  if (!window.ScheduleStructuredEditor) return applyConfirmedScheduleChanges(changes,{type:'copy'});
  if(window.ScheduleRolloutPolicy?.active())for(const change of changes){if(!window.ScheduleRolloutPolicy.isNew(change.dateStr))continue;change.newVal=(change.newVal||[]).map(entry=>{
    if(isStructuredEntry(entry)&&entry.schemaVersion===2||(change.oldVal||[]).some(old=>JSON.stringify(old)===JSON.stringify(entry)))return entry;
    const converted=window.ScheduleStructuredEditor.normalizeEntry({schemaVersion:2,startDate:change.dateStr,endDate:change.dateStr,taskType:'',external:(data.externalPeople||[]).some(p=>p.id===change.personId)});converted._migrationNote=entry.note||'';converted.items.forEach(item=>item.nameConfirmed=false);return converted;
  });}
  const copied = [];
  (changes || []).forEach(change => {
    (change.newVal || []).forEach(entry => {
      if (isStructuredEntry(entry) && entry.items.some(item => item.nameConfirmed === false)) copied.push(entry);
    });
  });
  if (!copied.length) return applyConfirmedScheduleChanges(changes,{type:'copy'});
  renderAll();
  window.ScheduleStructuredEditor.openCopyReview({
    entries: copied,
    migration:copied.some(entry=>entry._migrationNote!==undefined),
    contexts:copied.map(entry=>{const change=changes.find(ch=>ch.newVal.includes(entry));return {personName:weekPeople().find(p=>p.id===change.personId)?.name,date:change.dateStr,dailyPoints:window.SchedulePointView?.loads(data,change.personId),relatedOrders:[...window.ScheduleDomain.tasks(data).values()],external:entry.external,recentKey:currentUser?.id,defaultContact:currentUser?.directoryPerson,searchContacts:searchDingTalkContacts,legacyNote:entry._migrationNote,validateCopy(saved){const after=JSON.parse(JSON.stringify(data)),week=window.ScheduleDomain.weekFor(change.dateStr),group=change.groupId||activeGroupId;after.schedules[week]||={};after.schedules[week][group]||={};after.schedules[week][group][skey(change.personId,change.dateStr)]=[...(change.oldVal||[]),saved];window.ScheduleDomain.validateTransition(data,after);}};}),
    actor: currentUser ? { id: currentUser.id, name: currentUser.name } : null,
    validate(entryChanges){const after=JSON.parse(JSON.stringify(data));for(const ch of changes){const week=window.ScheduleDomain.weekFor(ch.dateStr),group=ch.groupId||activeGroupId;after.schedules[week]||={};after.schedules[week][group]||={};after.schedules[week][group][skey(ch.personId,ch.dateStr)]=ch.newVal||[];}window.ScheduleDomain.validateTransition(data,after);},
    onConfirm() {
      const result=applyConfirmedScheduleChanges(changes,{type:'copy'});if(result)toast(`已确认 ${copied.length} 张复制排班单`);return result;
    },
  });
}

async function pasteToSelection() {
  if (!requireScheduleWeekEdit()) return;
  const selectedActor = () => typeof currentUser === 'undefined' ? null : currentUser?.id;
  const actorId = selectedActor();
  const isOv = activeGroupId === '__overview__';
  const clip = await readClipboardGrid();
  if (!clip || actorId !== selectedActor() || !requireScheduleWeekEdit()) return;

  let cells = isOv ? getOverviewSelectedCells() : getSelectedCells();

  // 无选区时，从激活单元格开始（单格起点）
  if (cells.length === 0 && activeCell) {
    const dates = weekDates(currentWeek);
    const people = weekPeople();
    const person = people[activeCell.r];
    if (person && activeCell.c < 7) {
      const cell = { r: activeCell.r, c: activeCell.c, person, dateStr: fmtFull(dates[activeCell.c]) };
      if (isOv) {
        const el = document.querySelector(`#overviewTable [data-r="${activeCell.r}"][data-c="${activeCell.c}"]`);
        cell.gid = el ? (el.dataset.gid || '') : '';
      }
      cells = [cell];
    }
  }
  if (cells.length === 0) { toast('请先选中目标单元格'); return; }

  const dates = weekDates(currentWeek);
  const people = weekPeople();
  const resolveCell = (r, c) => {
    const person = people[r];
    if (!person || c < 0 || c >= 7) return null;
    const cell = { r, c, person, dateStr: fmtFull(dates[c]) };
    if (isOv) {
      const el = document.querySelector(`#overviewTable [data-r="${r}"][data-c="${c}"]`);
      cell.gid = el ? (el.dataset.gid || '') : '';
    }
    return cell;
  };
  const pastePlan = ScheduleGridClipboard.buildPastePlan(cells, clip, resolveCell);
  const expandedFromSingleAnchor = cells.length === 1 && pastePlan.length > 1;

  const changes = [];
  let blockedByTimeOff = 0;
  const useBlocks = Boolean(clip.blockData);
  pastePlan.forEach(({ cell: { person, dateStr, gid }, sr, sc }) => {
    const srcBlocks = useBlocks ? clip.blockData[sr][sc] : null;
    if (getTimeOff(person.id, dateStr)) {
      blockedByTimeOff += 1;
      return;
    }
    if (isOv) {
      const groupId = gid || (weekGroups()[0] ? weekGroups()[0].id : '');
      const oldEntries = getEntries(groupId, person.id, dateStr);
      const oldVal = oldEntries.map(e => e.note).join('\n');
      if (srcBlocks && srcBlocks.length > 0) {
        const copiedEntries = cloneEntriesForCopy(srcBlocks);
        const newEntries = clip.kind === 'schedule-block' ? oldEntries.concat(copiedEntries) : copiedEntries;
        const newVal = newEntries.map(e => e.note).join('\n');
        if (clip.kind === 'schedule-block' || oldVal !== newVal) {
          setEntries(groupId, person.id, dateStr, newEntries);
          changes.push({ personId: person.id, dateStr, groupId, oldVal: oldEntries, newVal: newEntries });
        }
      } else {
        const newVal = clip.data[sr][sc] || '';
        if (oldVal !== newVal) {
          setEntries(groupId, person.id, dateStr, newVal ? [{ note: newVal }] : []);
          changes.push({ personId: person.id, dateStr, groupId, oldVal: oldEntries, newVal: newVal ? [{ note: newVal }] : [] });
        }
      }
    } else {
      const oldEntries = getCellEntries(person.id, dateStr);
      const oldVal = oldEntries.map(e => e.note).join('\n');
      if (srcBlocks && srcBlocks.length > 0) {
        const copiedEntries = cloneEntriesForCopy(srcBlocks);
        const newEntries = clip.kind === 'schedule-block' ? oldEntries.concat(copiedEntries) : copiedEntries;
        const newVal = newEntries.map(e => e.note).join('\n');
        if (clip.kind === 'schedule-block' || oldVal !== newVal) {
          setCellEntries(person.id, dateStr, newEntries);
          changes.push({ personId: person.id, dateStr, oldVal: oldEntries, newVal: newEntries });
        }
      } else {
        const newVal = clip.data[sr][sc] || '';
        if (oldVal !== newVal) {
          setCellEntries(person.id, dateStr, newVal ? [{ note: newVal }] : []);
          changes.push({ personId: person.id, dateStr, oldVal: oldEntries, newVal: newVal ? [{ note: newVal }] : [] });
        }
      }
    }
  });

  if (changes.length > 0) {
    reviewStructuredCopies(changes);
  }
  if (expandedFromSingleAnchor) {
    const anchor = pastePlan[0].cell;
    sel = { r1: anchor.r, c1: anchor.c, r2: anchor.r, c2: anchor.c };
    selAnchor = { r: anchor.r, c: anchor.c };
    activeCell = { r: anchor.r, c: anchor.c };
    selExtra = new Set(pastePlan.slice(1).map(({ cell }) => `${cell.r},${cell.c}`));
  }
  if (isOv) { renderAll(); highlightOverviewSelection(); }
  else renderEditTable();
  toast(blockedByTimeOff
    ? `已粘贴 ${changes.length} 个单元格，跳过 ${blockedByTimeOff} 个请假格`
    : `已粘贴 ${changes.length} 个单元格`);
}

// ========================= 填充 =========================
function fillDown() {
  if (!requireScheduleWeekEdit()) return;
  if (!sel || (sel.r2 - sel.r1 === 0 && sel.c2 - sel.c1 === 0)) return;

  const dates = weekDates(currentWeek);
  const changes = [];

  const people = weekPeople();
  // 对每一列，用该列第一行的值填充到下面所有行
  for (let c = sel.c1; c <= sel.c2; c++) {
    if (sel.r1 >= people.length) break;
    const dateStr = fmtFull(dates[c]);
    if (getTimeOff(people[sel.r1].id, dateStr)) continue;
    const srcEntries = getCellEntries(people[sel.r1].id, dateStr);

    for (let r = sel.r1 + 1; r <= sel.r2; r++) {
      if (r >= people.length) break;
      const personId = people[r].id;
      if (getTimeOff(personId, dateStr)) continue;
      const oldEntries = getCellEntries(personId, dateStr);
      const copiedEntries = cloneEntriesForCopy(srcEntries);
      if (JSON.stringify(oldEntries) !== JSON.stringify(copiedEntries)) {
        setCellEntries(personId, dateStr, copiedEntries);
        changes.push({ personId, dateStr, oldVal: oldEntries, newVal: copiedEntries });
      }
    }
  }

  if (changes.length > 0) {
    renderEditTable();
    reviewStructuredCopies(changes);
    toast('已填充');
  }
}

// 填充柄拖拽填充
function startFillDrag(e) {
  if (!sel) return;
  if (!requireScheduleWeekEdit()) return;
  fillDragging = true;
  fillStart = { r: sel.r2, c: sel.c2 };
  fillEnd = null;
  e.preventDefault();
}

function updateFillDrag(e) {
  if (!fillDragging) return;

  // 根据鼠标位置估算目标行列
  let cellEl = document.elementFromPoint(e.clientX, e.clientY);
  if (!cellEl) cellEl = estimateCellFromPoint(e.clientX, e.clientY);
  if (!cellEl) return;

  const endR = parseInt(cellEl.dataset.r);
  const endC = parseInt(cellEl.dataset.c);

  // 限制在有效范围内
  const people = weekPeople();
  const clampedR = Math.max(0, Math.min(people.length - 1, endR));
  const clampedC = Math.max(0, Math.min(6, endC));

  fillEnd = { r: clampedR, c: clampedC };

  // 预览高亮整个目标区域
  renderEditTable();
  const pr1 = Math.min(sel.r1, fillEnd.r);
  const pc1 = Math.min(sel.c1, fillEnd.c);
  const pr2 = Math.max(sel.r2, fillEnd.r);
  const pc2 = Math.max(sel.c2, fillEnd.c);
  if (pr2 > sel.r2 || pr1 < sel.r1 || pc2 > sel.c2 || pc1 < sel.c1) {
    highlightFillPreview(pr1, pc1, pr2, pc2);
  }
}

function endFillDrag() {
  if (!requireScheduleWeekEdit()) {
    fillDragging = false; fillStart = null; fillEnd = null;
    renderEditTable();
    return;
  }
  if (!fillDragging || !fillEnd) {
    fillDragging = false; fillStart = null; fillEnd = null;
    renderEditTable();
    return;
  }

  const dates = weekDates(currentWeek);
  const changes = [];
  const people = weekPeople();
  const maxR = people.length - 1;

  // 填充范围（支持四向）
  const fr1 = Math.min(sel.r1, fillEnd.r);
  const fc1 = Math.min(sel.c1, fillEnd.c);
  const fr2 = Math.max(sel.r2, fillEnd.r);
  const fc2 = Math.max(sel.c2, fillEnd.c);

  for (let r = fr1; r <= fr2; r++) {
    for (let c = fc1; c <= fc2; c++) {
      // 跳过原选区内的格子
      if (r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2) continue;
      if (r > maxR || c > 6) continue;

      // 源：按原选区循环映射
      const srcR = sel.r1 + (((r - sel.r1) % (sel.r2 - sel.r1 + 1)) + (sel.r2 - sel.r1 + 1)) % (sel.r2 - sel.r1 + 1);
      const srcC = sel.c1 + (((c - sel.c1) % (sel.c2 - sel.c1 + 1)) + (sel.c2 - sel.c1 + 1)) % (sel.c2 - sel.c1 + 1);

      if (srcR > maxR || srcC > 6) continue;

      const srcEntries = getCellEntries(people[srcR].id, fmtFull(dates[srcC]));
      if (getTimeOff(people[srcR].id, fmtFull(dates[srcC]))) continue;

      const personId = people[r].id;
      const dateStr = fmtFull(dates[c]);
      if (getTimeOff(personId, dateStr)) continue;
      const oldEntries = getCellEntries(personId, dateStr);

      const copiedEntries = cloneEntriesForCopy(srcEntries);
      if (JSON.stringify(oldEntries) !== JSON.stringify(copiedEntries)) {
        setCellEntries(personId, dateStr, copiedEntries);
        changes.push({ personId, dateStr, oldVal: oldEntries, newVal: copiedEntries });
      }
    }
  }

  if (changes.length > 0) {
    reviewStructuredCopies(changes);
    toast(`已填充 ${changes.length} 个单元格`);
  }

  fillDragging = false; fillStart = null; fillEnd = null;
  sel = { r1: fr1, c1: fc1, r2: fr2, c2: fc2 };
  activeCell = { r: fr1, c: fc1 };
  renderEditTable();
}

function highlightFillPreview(r1, c1, r2, c2) {
  // 高亮填充预览范围（排除原选区）
  const els = document.querySelectorAll('#editTable [data-r]');
  els.forEach(el => {
    const r = parseInt(el.dataset.r);
    const c = parseInt(el.dataset.c);
    // 在预览范围内但不在原选区内
    if (r >= r1 && r <= r2 && c >= c1 && c <= c2 &&
        !(r >= sel.r1 && r <= sel.r2 && c >= sel.c1 && c <= sel.c2)) {
      el.classList.add('selected');
      el.style.opacity = '0.5';
    }
  });
}

function updateFillHandle() {
  const handle = document.getElementById('fillHandle');
  if (!sel || (sel.r1 === sel.r2 && sel.c1 === sel.c2 && !sel)) {
    handle.style.display = 'none';
    return;
  }

  // 找右下角单元格
  const cellEl = document.querySelector(`#editTable [data-r="${sel.r2}"][data-c="${sel.c2}"]`);
  if (!cellEl) { handle.style.display = 'none'; return; }

  const tableWrap = document.querySelector('.table-wrap');
  const wrapRect = tableWrap.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();

  handle.style.display = 'block';
  handle.style.left = (cellRect.right - wrapRect.left - 4) + 'px';
  handle.style.top = (cellRect.bottom - wrapRect.top - 4) + 'px';
}

// ========================= 渲染编辑表格 =========================
function renderEditTable() {
  prepareVisibleProjectColors();
  const group = weekGroups().find(g => g.id === activeGroupId);
  if (!group) return;

  const gi = weekGroups().findIndex(g => g.id === activeGroupId);
  const color = COLORS[gi % COLORS.length];
  const dates = weekDates(currentWeek);

  const people = weekPeople();
  let html = '<thead><tr><th>姓名</th>';
  dates.forEach((d, i) => html += calendarHeaderHTML(d, i));
  html += '</tr></thead><tbody>';

  if (people.length === 0) {
    html += '<tr><td colspan="8" style="padding:40px;color:var(--text2);text-align:center;">暂无人员，点击下方添加</td></tr>';
    html += `<tr class="add-row" onclick="quickAddPerson('internal')">
      <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;">
        <span class="add-hint">+ 添加内部人员</span>
      </td>
    </tr>`;
    html += `<tr class="add-row" onclick="quickAddPerson('external')">
      <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;background:#fefce8;">
        <span class="add-hint">+ 添加外协人员</span>
      </td>
    </tr>`;
  } else {
    let lastCat = null;
    people.forEach((person, r) => {
      // 分类分隔行
      if (person._cat !== lastCat) {
        const label = person._cat === 'internal' ? '内部人员' : '外协人员';
        html += `<tr class="section-row"><td colspan="8" style="padding:8px 16px;background:#f3f4f6;font-size:12px;font-weight:600;color:var(--text2);text-align:left;border-bottom:2px solid var(--border);">${label}</td></tr>`;
        lastCat = person._cat;
      }
      html += `<tr class="${person._cat === 'external' ? 'row-external' : ''}"><td>${personNameHTML(person)}${canRemoveSchedulePerson(person)?`<span class="row-del" onclick="event.stopPropagation();removePersonFromWeek('${person.id}')" title="从本周移除">×</span>`:''}</td>`;
      dates.forEach((date, c) => {
        const ds = fmtFull(date);
        const entries = getCellEntries(person.id, ds);
        const timeOff = getTimeOff(person.id, ds);
        const selClass = isSelected(r, c) ? ' selected' : '';
        const activeClass = (activeCell && activeCell.r === r && activeCell.c === c) ? ' active-cell' : '';
        const isEdit = editing && editing.personId === person.id && editing.dateStr === ds;
        const editClass = isEdit ? ' editing' : '';
        const emptyClass = (entries.length === 0 && !timeOff && !isEdit) ? ' cell-empty' : '';
        const timeOffClass = timeOff ? ' timeoff-cell' : '';
        html += `<td><div class="cell${selClass}${activeClass}${editClass}${emptyClass}${timeOffClass}"
          data-r="${r}" data-c="${c}" data-pid="${person.id}" data-date="${ds}"
          style="position:relative;">`;
        if (timeOff) {
          html += timeOffCellHTML(person.id, ds);
        } else if (isEdit && editing.idx >= 0) {
          html += `<textarea placeholder="输入任务" id="editInput"></textarea>`;
        } else {
          if (entries.length === 0 && !isEdit) html += '-';
          else {
            entries.forEach((e, idx) => {
              const style = entryProjectStyle(e,e.note);
              html += `<div class="et-block${isStructuredEntry(e) ? ' structured-entry' : ''}" style="${style}" data-idx="${idx}">${isStructuredEntry(e)
                ? structuredEntryHtml(e)
                : esc(e.note.replace(/\r/g, '').replace(/^\n+|\n+$/g, '')).replace(/\n/g, '<br>')}</div>`;
            });
            if (isEdit) html += `<div class="et-block et-new-block"><textarea placeholder="输入新的排班" id="editInput"></textarea></div>`;
          }
        }
        html += '</div></td>';
      });
      html += '</tr>';
    });
    // 底部始终显示两个添加按钮
    html += `<tr class="add-row" onclick="quickAddPerson('internal')">
      <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;">
        <span class="add-hint">+ 添加内部人员</span>
      </td>
    </tr>`;
    html += `<tr class="add-row" onclick="quickAddPerson('external')">
      <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;background:#fefce8;">
        <span class="add-hint">+ 添加外协人员</span>
      </td>
    </tr>`;
  }
  html += '</tbody>';

  document.getElementById('editTable').innerHTML = html;
  updateFillHandle();

  if (editing) {
    const ta = document.getElementById('editInput');
    if (ta) {
      const entries = getCellEntries(editing.personId, editing.dateStr);
      const v = (editing.idx >= 0 && entries[editing.idx]) ? entries[editing.idx].note : '';
      ta.value = v;
      ta.focus();
      ta.selectionStart = ta.value.length;
    }
  }

  // 重新绑定填充柄事件
  const handle = document.getElementById('fillHandle');
  handle.onmousedown = startFillDrag;
  handle.onmouseup = endFillDrag;
  if (typeof renderRemoteCellPresence === 'function') renderRemoteCellPresence();
}

// ========================= 鼠标交互 =========================
let clickTimer = null;
let mouseDownCell = null;     // { r, c, personId, dateStr, el }
let mouseMoved = false;
let lastClickCell = null;

// 拖拽移动
let cellDrag = null;          // { personId, dateStr, r, c, val, sourceEl }
let dragStarted = false;
const DRAG_THRESHOLD = 5;
const GRAB_EDGE = 6;          // 边缘多少像素内不算中心区

// A mouseup can be delivered to another tab, a context menu, or an iframe.
// Never carry a drag across that interruption into the next pointer gesture.
function cancelScheduleDrag() {
  if (ovDrag) cleanupOvDrag();
  if (cellDrag) cleanupDrag();
  mouseDownCell = null;
}
window.addEventListener?.('blur', cancelScheduleDrag);
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelScheduleDrag(); });
document.addEventListener('pointercancel', cancelScheduleDrag, true);
document.addEventListener('contextmenu', cancelScheduleDrag, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') cancelScheduleDrag(); }, true);

function validScheduleDrag(drag) {
  return drag.actorId === currentUser?.id && drag.sourceEl.isConnected !== false
    && !document.hidden && drag.week === wsKey() && drag.view === activeGroupId;
}

// 判断鼠标是否在单元格中心区域（非边缘）
function isInGrabZone(cellEl, e) {
  const rect = cellEl.getBoundingClientRect();
  const nearEdge =
    e.clientX - rect.left < GRAB_EDGE ||
    rect.right - e.clientX < GRAB_EDGE ||
    e.clientY - rect.top < GRAB_EDGE ||
    rect.bottom - e.clientY < GRAB_EDGE;
  return !nearEdge;
}

function findCellAtPoint(x, y) {
  if(activeGroupId==='__overview__'){
    const cell=[...document.querySelectorAll('#overviewTable .ov-cell')].find(cell=>{const rect=cell.getBoundingClientRect();return x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;});
    if(cell)return cell;
  }
  // 使用 elementsFromPoint 获取该坐标上的所有元素（包括被 overflow 裁剪的）
  const els = document.elementsFromPoint(x, y);
  for (const el of els) {
    const cell = el.closest('[data-r]');
    if (cell) return cell;
  }
  return null;
}

// 当鼠标在表格外时，估算最近的有效行列
function estimateCellFromPoint(x, y) {
  const tableEl = document.getElementById('editTable');
  if (!tableEl) return null;
  const rect = tableEl.getBoundingClientRect();
  const people = weekPeople();

  let r, c;
  // 估算行：计算相对于表格顶部的偏移
  if (y < rect.top) {
    r = 0;
  } else if (y > rect.bottom) {
    r = people.length - 1;
  } else {
    // 在表格内但找不到 data-r（可能在名字列或分隔行），用 y 比例估算
    const theadH = tableEl.querySelector('thead')?.getBoundingClientRect().height || 40;
    const rowH = 62; // 估算行高
    r = Math.floor((y - rect.top - theadH) / rowH);
    r = Math.max(0, Math.min(people.length - 1, r));
  }

  // 估算列：计算相对于表格左边的偏移
  if (x < rect.left + 90) {
    c = 0; // 名字列左侧 → 第一列
  } else if (x > rect.right) {
    c = 6; // 表格右侧 → 最后一列
  } else {
    const colW = (rect.width - 90) / 7;
    c = Math.floor((x - rect.left - 90) / colW);
    c = Math.max(0, Math.min(6, c));
  }

  // 查找对应单元格
  const cellEl = tableEl.querySelector(`[data-r="${r}"][data-c="${c}"]`);
  return cellEl;
}

function syncDraggingCell(cellEl) {
  if (!cellDrag || !cellEl) return;
  const personId = cellEl.dataset.pid;
  const dateStr = cellEl.dataset.date;
  if (!personId || !dateStr) return;
  const key = `${personId}\u0000${dateStr}`;
  if (cellDrag.presenceTargetKey === key) return;
  cellDrag.presenceTargetKey = key;
  syncPresenceCell(personId, dateStr, 'dragging');
}

// 全局 mousemove：检测抓手区域 + 拖拽/选区
document.addEventListener('mousemove', function(e) {
  const drag = ovDrag || cellDrag;
  if (drag && (e.buttons !== 1 || !validScheduleDrag(drag))) {
    cancelScheduleDrag();
    return;
  }
  // 总览拖拽
  if (ovDrag) {
    const dx = e.clientX - ovDrag._startX;
    const dy = e.clientY - ovDrag._startY;

    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }

    if (!ovDragStarted && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      ovDragStarted = true;
      ovDrag.sourceEl.style.opacity = '0.3';
      ovDrag.sourceEl.style.border = '2px dashed var(--primary)';
    }

    if (ovDragStarted) {
      document.querySelectorAll('#overviewTable .drag-target').forEach(el => {
        el.classList.remove('drag-target'); el.style.background = ''; el.style.border = '';
      });
      const targetEl = window.ScheduleSpans.cellAt(document.getElementById('overviewTable'),e.clientX,e.clientY);
      if (targetEl) {
        const cell = targetEl.closest('#overviewTable [data-pid]');
        if (cell && cell !== ovDrag.sourceEl) {
          cell.classList.add('drag-target');
          cell.style.background = '#eef2ff';
          cell.style.border = '2px dashed var(--primary)';
        }
      }
    }
    return;
  }

  if (editing) return;
  if (fillDragging) { updateFillDrag(e); return; }

  // === 拖拽移动进行中 ===
  if (cellDrag && mouseDownCell) {
    const dx = e.clientX - cellDrag._startX;
    const dy = e.clientY - cellDrag._startY;

    if (!dragStarted && (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD)) {
      dragStarted = true;
      cellDrag.sourceEl.style.opacity = '0.3';
      cellDrag.sourceEl.style.border = '2px dashed var(--primary)';
      cellDrag.sourceEl.style.cursor = 'grabbing';
      syncDraggingCell(cellDrag.sourceEl);
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    }

    if (dragStarted) {
      document.querySelectorAll('#editTable [data-r].drag-target').forEach(el => {
        el.classList.remove('drag-target');
        el.style.background = '';
        el.style.border = '';
      });
      const targetEl = findCellAtPoint(e.clientX, e.clientY);
      syncDraggingCell(targetEl || cellDrag.sourceEl);
      if (targetEl && targetEl !== cellDrag.sourceEl) {
        targetEl.classList.add('drag-target');
        targetEl.style.background = '#eef2ff';
        targetEl.style.border = '2px dashed var(--primary)';
      }
    }
    return;
  }

  // === 空闲状态：检测抓手区域 ===
  if (!mouseDownCell && !cellDrag) {
    const cellEl = e.target.closest('#editTable [data-r]');
    // 先清除上一个抓手格子的样式
    document.querySelectorAll('#editTable [data-r].grab-zone').forEach(el => {
      el.classList.remove('grab-zone');
      el.style.cursor = '';
    });

    if (cellEl) {
      const entry = getCell(cellEl.dataset.pid, cellEl.dataset.date);
      if (entry && entry.note && isInGrabZone(cellEl, e)) {
        cellEl.classList.add('grab-zone');
        cellEl.style.cursor = 'grab';
      }
    }
    return;
  }

  // === 选区拖拽 ===
  if (!mouseDownCell) return;
  let cellEl = findCellAtPoint(e.clientX, e.clientY);
  if (!cellEl) cellEl = estimateCellFromPoint(e.clientX, e.clientY);
  if (!cellEl) return;
  const r = parseInt(cellEl.dataset.r);
  const c = parseInt(cellEl.dataset.c);
  if (r !== mouseDownCell.r || c !== mouseDownCell.c) {
    mouseMoved = true;
    selectRange(r, c);
    syncPresenceCell(cellEl.dataset.pid, cellEl.dataset.date);
    updateSelectionVisual();
  }
});

document.addEventListener('mousedown', function(e) {
  if (ovDrag || cellDrag) cancelScheduleDrag();
  if (e.button !== 0) return;
  if (e.target.closest('.modal-overlay, [role="dialog"]')) return;
  if (fillDragging) return;
  if (e.target.closest('#fillHandle') || e.target.closest('.fill-handle')) return;
  if (editing) return;
  if (e.target.closest('#overviewTable textarea')) return;

  // ===== 总览表单元格 =====
  // 必须用 .ov-cell 而不是 [data-pid]，否则点击小组块时会拿到没有 data-r/data-c 的块元素
  const ovCell = overviewCellForEvent(e);
  if (ovCell && activeGroupId === '__overview__') {
    const pid = ovCell.dataset.pid;
    const date = ovCell.dataset.date;
    if (!pid || !date) return;
    const r = parseInt(ovCell.dataset.r);
    const c = parseInt(ovCell.dataset.c);

    mouseDownCell = { r, c, personId: pid, dateStr: date, el: ovCell };
    lastClickCell = { ...mouseDownCell };
    mouseMoved = false;
    dragStarted = false;
    cellDrag = null;

    // Ctrl+点击 → 追加选区
    if (e.ctrlKey || e.metaKey) {
      const key = `${r},${c}`;
      if (selExtra.has(key)) selExtra.delete(key); else selExtra.add(key);
      activeCell = { r, c };
      if (!sel) sel = { r1: r, c1: c, r2: r, c2: c };
      highlightOverviewSelection();
      return;
    }

    // 普通点击 → 立刻选中
    selExtra = new Set();
    sel = { r1: r, c1: c, r2: r, c2: c };
    activeCell = { r, c };
    highlightOverviewSelection();

    // 准备拖拽（mousemove 超过阈值才真正开始）。拖拽以「单块」为单位。
    const blk = e.target.closest('.ov-block');
    if (blk && blk.dataset.gid && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      ovDrag = {
        groupId: blk.dataset.gid, personId: pid, dateStr: blk.dataset.date,
        grabbedDate: date, _startX: e.clientX, _startY: e.clientY,
        actorId: currentUser?.id, week: wsKey(), view: activeGroupId,
        note: blk.dataset.note || '', idx: parseInt(blk.dataset.idx) || 0,
        snapshot: getEntries(blk.dataset.gid, pid, blk.dataset.date),
        sourceEl: blk, r, c
      };
    }
    return;
  }

  // ===== 小组表单元格 =====
  const cellEl = e.target.closest('#editTable [data-r]');
  if (!cellEl) return;

  const r = parseInt(cellEl.dataset.r);
  const c = parseInt(cellEl.dataset.c);
  const personId = cellEl.dataset.pid;
  const dateStr = cellEl.dataset.date;
  mouseDownCell = { r, c, personId, dateStr, el: cellEl };
  lastClickCell = { ...mouseDownCell };
  mouseMoved = false;
  dragStarted = false;
  cellDrag = null;

  const entries = getCellEntries(personId, dateStr);
  const hasContent = entries.length > 0;

  // 更新选区状态
  if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
    selExtra = new Set();
    selectCell(r, c);
    updateSelectionVisual();
  }

  // 仅在「抓手区域」（鼠标在格子中心 + 有内容）时才激活拖拽移动；以被点击的具体块为单位
  if (hasContent && !e.shiftKey && !e.ctrlKey && !e.metaKey && isInGrabZone(cellEl, e)) {
    const blk = e.target.closest('.et-block');
    const idx = blk ? parseInt(blk.dataset.idx) : 0;
    const note = (entries[idx] && entries[idx].note) || (entries[0] && entries[0].note) || '';
    cellDrag = {
      personId, dateStr, r, c, gid: activeGroupId, idx, note,
      _startX: e.clientX, _startY: e.clientY,
      actorId: currentUser?.id, week: wsKey(), view: activeGroupId,
      snapshot: entries,
      sourceEl: cellEl,
    };
    cellEl.style.cursor = 'grabbing';
  }
});

document.addEventListener('mouseup', function(e) {
  if (fillDragging) { endFillDrag(); return; }
  const drag = ovDrag || cellDrag;
  if (drag && (e.button !== 0 || !validScheduleDrag(drag))) {
    cancelScheduleDrag();
    return;
  }

  // 总览拖拽移动释放：直接单块移动，不再弹窗
  if (ovDrag && ovDragStarted) {
    const targetEl = e.target.closest?.('#overviewTable .ov-cell') &&
      window.ScheduleSpans.cellAt(document.getElementById('overviewTable'),e.clientX,e.clientY);
    if (targetEl) {
      const targetCell = targetEl.closest('#overviewTable [data-pid]');
      if (targetCell) {
        const tPid = targetCell.dataset.pid;
        const dropDate = targetCell.dataset.date;
        if (tPid && dropDate && (tPid !== ovDrag.personId || dropDate !== ovDrag.grabbedDate)) {
          // The pointer may be over Thursday on a Tuesday–Thursday block.
          // Apply the pointer's displacement to the start, not its absolute date.
          const offset = (Date.parse(dropDate) - Date.parse(ovDrag.grabbedDate)) / 86400000;
          const tDate = window.ScheduleDomain.addDays(ovDrag.dateStr, offset);
          moveBlock(ovDrag.groupId, ovDrag.personId, ovDrag.dateStr, ovDrag.idx, tPid, tDate, ovDrag.snapshot);
        }
      }
    }
    cleanupOvDrag();
    renderAll();
    mouseDownCell = null;
    return;
  }

  // 拖拽移动释放（小组表）：源移除被拖块，目标追加该块（即使同组也作为独立块，不覆盖）
  if (cellDrag && dragStarted) {
    if (!requireScheduleWeekEdit()) {
      cleanupDrag();
      mouseDownCell = null;
      renderEditTable();
      return;
    }
    const sourceSnapshot = { r: cellDrag.r, c: cellDrag.c, personId: cellDrag.personId, dateStr: cellDrag.dateStr };
    const targetEl = findCellAtPoint(e.clientX, e.clientY);
    let selectedAfterDrop = sourceSnapshot;
    if (targetEl && targetEl !== cellDrag.sourceEl) {
      if (getTimeOff(cellDrag.personId, cellDrag.dateStr)) {
        toast('原单元格已请假，排班仍安全保留');
        cleanupDrag();
        mouseDownCell = null;
        renderEditTable();
        return;
      }
      const tPid = targetEl.dataset.pid;
      const tDate = targetEl.dataset.date;
      if (getTimeOff(tPid, tDate)) {
        toast('目标人员当天已请假，不能移入排班');
        cleanupDrag();
        mouseDownCell = null;
        renderEditTable();
        return;
      }
      moveBlock(cellDrag.gid, cellDrag.personId, cellDrag.dateStr, cellDrag.idx, tPid, tDate, cellDrag.snapshot);
      selectedAfterDrop = {
        r: parseInt(targetEl.dataset.r), c: parseInt(targetEl.dataset.c),
        personId: tPid, dateStr: tDate,
      };
    }
    cleanupDrag();
    mouseDownCell = null;
    selExtra = new Set();
    selectCell(selectedAfterDrop.r, selectedAfterDrop.c);
    renderEditTable();
    return;
  }

  // 总览鼠标按住但没有拖拽（仅选中），只清变量不渲染，避免冲掉 dblclick
  if (ovDrag && !ovDragStarted) {
    ovDrag = null;
    ovDragStarted = false;
  }

  if (cellDrag) {
    cleanupDrag();
  }
  mouseDownCell = null;
});

function cleanupDrag() {
  cellDrag = null;
  dragStarted = false;
  document.querySelectorAll('#editTable [data-r].drag-target').forEach(el => {
    el.classList.remove('drag-target');
    el.style.background = '';
    el.style.border = '';
  });
  document.querySelectorAll('#editTable [data-r]').forEach(el => {
    el.style.opacity = '';
    el.style.border = '';
    el.style.cursor = '';
  });
}

// 仅更新选区 CSS，不重建整个 DOM
function updateSelectionVisual() {
  const allCells = document.querySelectorAll('#editTable [data-r]');
  allCells.forEach(el => {
    const r = parseInt(el.dataset.r);
    const c = parseInt(el.dataset.c);
    const selClass = isSelected(r, c);
    const activeClass = activeCell && activeCell.r === r && activeCell.c === c;

    el.classList.toggle('selected', selClass);
    el.classList.toggle('active-cell', activeClass);
  });
  updateFillHandle();
}

// click 事件：区分单击/双击
document.addEventListener('click', function(e) {
  if (editing) return;
  // 汇总表的选区由 mousedown 维护，这里不要清空
  if (activeGroupId === '__overview__') return;

  const cellEl = e.target.closest('#editTable [data-r]');
  if (!cellEl) {
    if (!e.target.closest('#editTable') && !e.target.closest('#fillHandle') && !e.target.closest('.fill-handle')) {
      clearSelection();
      renderEditTable();
    }
    return;
  }

  const r = parseInt(cellEl.dataset.r);
  const c = parseInt(cellEl.dataset.c);

  // Shift+点击扩展选区（不受 mouseMoved 限制）
  if (e.shiftKey && activeCell) {
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    mouseMoved = false;
    selExtra = new Set();
    selectRange(r, c);
    activeCell = { r, c };
    syncPresenceActiveCell();
    renderEditTable();
    return;
  }

  // Ctrl+点击：追加/取消选中（不受 mouseMoved 限制）
  if (e.ctrlKey || e.metaKey) {
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    mouseMoved = false;
    const key = `${r},${c}`;
    if (selExtra.has(key)) {
      selExtra.delete(key);
    } else {
      selExtra.add(key);
    }
    activeCell = { r, c };
    if (!sel) selectCell(r, c);
    else syncPresenceActiveCell();
    renderEditTable();
    return;
  }

  // 普通点击：拖拽过则不触发
  if (mouseMoved) { mouseMoved = false; return; }

  // 用 timer 延迟渲染，给 dblclick 留时间（overview 不需要单击延迟渲染）
  if (clickTimer) { clearTimeout(clickTimer); }
  if (activeGroupId === '__overview__') return;
  clickTimer = setTimeout(() => {
    clickTimer = null;
    renderEditTable();
  }, 180);
});

// 双击：使用 lastClickCell（mousedown 时保存）的信息，不依赖可能已被销毁的 DOM
document.addEventListener('dblclick', function(e) {
  if (e.target.closest('.modal-overlay, [role="dialog"], input, textarea, select, [contenteditable]')) return;
  if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }

  if (!lastClickCell) return;
  if (!requireScheduleWeekEdit()) return;
  const { personId, dateStr, r, c } = lastClickCell;
  if (getTimeOff(personId, dateStr)) {
    toast('该人员当天已请假，请先右键取消请假');
    return;
  }

  // 总览表双击编辑
  if (activeGroupId === '__overview__') {
    ovDrag = null; ovDragStarted = false;
    // 双击具体小组块 → 仅编辑该块
    const blk = e.target.closest('.ov-block');
    if (blk && blk.dataset.gid) {
      ovEntryEdit(blk, blk.dataset.pid, blk.dataset.date, blk.dataset.gid, parseInt(blk.dataset.idx) || 0);
      return;
    }
    const ovCell = e.target.closest('#overviewTable [data-pid]');
    if (!ovCell) return;
    const pid = ovCell.dataset.pid;
    const ds = ovCell.dataset.date;
    if (!pid || !ds) return;
    ovPickGroupForNew(pid, ds, ovCell); // 空单元格 → 先选小组再新增（保证归属正确）
    return;
  }

  // 小组表双击编辑
  selectCell(r, c);
  renderEditTable();
  const cellEl = document.querySelector(`#editTable [data-pid="${personId}"][data-date="${dateStr}"]`);
  if (cellEl) {
    // 双击具体块 → 编辑该块；否则编辑首个块（有内容时）或新增块
    const blk = e.target.closest('.et-block');
    let idx = -1;
    if (blk) idx = parseInt(blk.dataset.idx);
    else {
      const entries = getCellEntries(personId, dateStr);
      idx = entries.length ? 0 : -1;
    }
    startEditDOM(cellEl, personId, dateStr, idx);
  }
});

// ========================= 编辑 =========================
function startEditDOM(cellEl, personId, dateStr, idx) {
  if (!requireScheduleWeekEdit()) return;
  if (idx < 0 && getTimeOff(personId, dateStr)) {
    toast('该人员当天已请假，请先右键取消请假');
    return;
  }
  if (openStructuredEntryEditor({ personId, dateStr, groupId: activeGroupId, idx, overview: false })) return;
  if (editing) commitEdit();

  editing = { personId, dateStr, idx, el: cellEl, snapshot: getCellEntries(personId, dateStr) };
  if (typeof presenceStartEditing === 'function') {
    presenceStartEditing({ mode: 'group', personId, dateStr, groupId: activeGroupId, taskIndex: idx });
  }
  renderEditTable();

  const ta = document.getElementById('editInput');
  if (!ta) return;

  const entries = getCellEntries(personId, dateStr);
  const oldVal = (idx >= 0 && entries[idx]) ? entries[idx].note : '';
  ta.value = oldVal;
  ta.focus();
  // 光标移到末尾
  ta.selectionStart = ta.value.length;
  autoResizeTextarea(ta);
  ta.addEventListener('input', () => autoResizeTextarea(ta));

  ta.addEventListener('blur', () => {
    setTimeout(() => { if (editing) commitEdit(); }, 100);
  });

  ta.addEventListener('keydown', function(e) {
    // Ctrl+Enter 提交
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commitEdit();
      moveActiveCell(1, 0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commitEdit();
      moveActiveCell(0, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  });
}

function commitEdit() {
  if (!editing) return;
  if (!requireScheduleWeekEdit()) { cancelEdit(); return; }

  const { personId, dateStr, idx } = editing;
  if (getTimeOff(personId, dateStr)) {
    editing = null;
    presenceStopEditing();
    renderEditTable();
    toast('该人员当天已请假，本次排班未保存');
    return;
  }
  const ta = document.getElementById('editInput');
  const newVal = ta ? ta.value.trim() : '';

  const entries = getCellEntries(personId, dateStr);
  if (!ta || (idx >= 0 && unchangedBlockIndex(entries, editing.snapshot, idx) < 0)) {
    cancelEdit();
    toast('原排班已更新，请重新打开核对');
    return;
  }
  const oldVal = (idx >= 0 && entries[idx]) ? entries[idx].note : '';

  let next;
  if (idx < 0) {
    if (!newVal) { editing = null; presenceStopEditing(); renderEditTable(); return; }
    next = entries.concat([{ note: newVal }]);
  } else {
    if (oldVal === newVal) { editing = null; presenceStopEditing(); renderEditTable(); return; }
    next = entries.slice();
    if (newVal) next[idx] = { note: newVal };
    else next.splice(idx, 1);
  }
  setCellEntries(personId, dateStr, next);
  if(pushUndo([{ personId, dateStr, oldVal: entries, newVal: next }]))saveData();

  editing = null;
  presenceStopEditing();
  renderEditTable();
}

function cancelEdit() {
  editing = null;
  presenceStopEditing();
  renderEditTable();
}

function moveActiveCell(dr, dc) {
  if (!activeCell) {
    if (sel) activeCell = { r: sel.r1, c: sel.c1 };
    else { activeCell = { r: 0, c: 0 }; }
  }

  const total = allPeople().length;
  if (total === 0) return;
  activeCell.r = Math.max(0, Math.min(total - 1, activeCell.r + dr));
  activeCell.c = Math.max(0, Math.min(6, activeCell.c + dc));
  sel = { r1: activeCell.r, c1: activeCell.c, r2: activeCell.r, c2: activeCell.c };
  selAnchor = { r: activeCell.r, c: activeCell.c };
  syncPresenceActiveCell();

  setTimeout(() => {
    renderEditTable();
    // 如果在编辑模式下，重新进入编辑
    if (editing) {
      const dates = weekDates(currentWeek);
      const people = weekPeople();
      const personId = people[activeCell.r].id;
      const dateStr = fmtFull(dates[activeCell.c]);
      const cellEl = document.querySelector(`#editTable [data-pid="${personId}"][data-date="${dateStr}"]`);
      if (cellEl) startEditDOM(cellEl, personId, dateStr, getCellEntries(personId, dateStr).length ? 0 : -1);
    }
  }, 30);
}

// ========================= 键盘快捷键 =========================
document.addEventListener('keydown', function(e) {
  // Form controls and dialogs own their keyboard events, including IME composition.
  if (document.getElementById('identityModal') || document.getElementById('identityChanged')) return;
  if (e.isComposing || e.keyCode === 229 || e.target.closest('input, textarea, select, [contenteditable], .modal-overlay, [role="dialog"]')) return;
  // 编辑模式下大部分快捷键交给input处理
  if (editing) return;
  // 总览 textarea 编辑中
  if (document.activeElement && document.activeElement.closest('#overviewTable textarea')) return;

  // 弹窗模式下不处理
  if (document.getElementById('manageModal').style.display === 'flex') return;

  const isCtrl = e.ctrlKey || e.metaKey;

  // Ctrl+C
  if (isCtrl && e.key === 'c') {
    e.preventDefault();
    copySelection();
    return;
  }

  // Ctrl+V
  if (isCtrl && e.key === 'v') {
    e.preventDefault();
    pasteToSelection();
    return;
  }

  // Ctrl+D (fill down)
  if (isCtrl && e.key === 'd') {
    e.preventDefault();
    fillDown();
    return;
  }

  // Ctrl+Z
  if (isCtrl && e.key === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
    return;
  }

  // Ctrl+Y (or Ctrl+Shift+Z)
  if ((isCtrl && e.key === 'y') || (isCtrl && e.key === 'z' && e.shiftKey)) {
    e.preventDefault();
    redo();
    return;
  }

  // Delete / Backspace
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if(activeGroupId==='__overview__'&&selectedScheduleBlock){e.preventDefault();deleteSelectedScheduleBlock();return;}
    if (!sel) return;
    e.preventDefault();
    if (!requireScheduleWeekEdit()) return;
    if (activeGroupId === '__overview__') {
      // 汇总表：清除选中格中「所有小组」的全部块
      const cells = getOverviewSelectedCells();
      const changes = [];
      let blockedByTimeOff = 0;
      cells.forEach(({ person, dateStr }) => {
        if (getTimeOff(person.id, dateStr)) { blockedByTimeOff += 1; return; }
        weekGroups().forEach(g => {
          const oldEntries = getEntries(g.id, person.id, dateStr);
          if (oldEntries.length) {
            setEntries(g.id, person.id, dateStr, []);
            changes.push({ personId: person.id, dateStr, groupId: g.id, oldVal: oldEntries, newVal: [] });
          }
        });
      });
      if (changes.length > 0 && pushUndo(changes)) { saveData(); renderAll(); }
      if (blockedByTimeOff) toast('请假格不会清除隐藏的原排班，请先右键取消请假');
      return;
    }
    // 小组表：清除选中格内容（整格 entries）
    const cells = getSelectedCells();
    const changes = [];
    let blockedByTimeOff = 0;
    cells.forEach(({ person, dateStr }) => {
      if (getTimeOff(person.id, dateStr)) { blockedByTimeOff += 1; return; }
      const oldEntries = getCellEntries(person.id, dateStr);
      if (oldEntries.length) {
        setCellEntries(person.id, dateStr, []);
        changes.push({ personId: person.id, dateStr, oldVal: oldEntries, newVal: [] });
      }
    });
    if (changes.length > 0 && pushUndo(changes)) {
      saveData();
      renderEditTable();
    }
    if (blockedByTimeOff) toast('请假格不会清除隐藏的原排班，请先右键取消请假');
    return;
  }

  // 方向键移动选区
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) {
    e.preventDefault();
    if (!activeCell) {
      activeCell = sel ? { r: sel.r1, c: sel.c1 } : { r: 0, c: 0 };
    }
    const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    moveActiveCell(dr, dc);
    return;
  }

  // Tab 跳格（总览和小组都支持）
  if (e.key === 'Tab') {
    e.preventDefault();
    if (!activeCell) activeCell = sel ? { r: sel.r1, c: sel.c1 } : { r: 0, c: 0 };
    moveActiveCell(0, e.shiftKey ? -1 : 1);
    return;
  }

  // Enter 进入编辑
  if (e.key === 'Enter' && !isCtrl) {
    e.preventDefault();
    if (!activeCell && sel) activeCell = { r: sel.r1, c: sel.c1 };
    if (!activeCell) activeCell = { r: 0, c: 0 };
    const people = weekPeople();
    if (people.length === 0) return;
    const dates = weekDates(currentWeek);
    const pid = people[activeCell.r].id;
    const ds = fmtFull(dates[activeCell.c]);
    const cellEl = document.querySelector(`#editTable [data-pid="${pid}"][data-date="${ds}"]`);
    if (cellEl) startEditDOM(cellEl, pid, ds, getCellEntries(pid, ds).length ? 0 : -1);
    return;
  }

  // F2 进入编辑
  if (e.key === 'F2') {
    e.preventDefault();
    if (!activeCell && sel) activeCell = { r: sel.r1, c: sel.c1 };
    if (!activeCell) activeCell = { r: 0, c: 0 };
    const people = weekPeople();
    if (people.length === 0) return;
    const dates = weekDates(currentWeek);
    const pid = people[activeCell.r].id;
    const ds = fmtFull(dates[activeCell.c]);
    const cellEl = document.querySelector(`#editTable [data-pid="${pid}"][data-date="${ds}"]`);
    if (cellEl) startEditDOM(cellEl, pid, ds, getCellEntries(pid, ds).length ? 0 : -1);
    return;
  }

  // Tab 移动选区
  if (e.key === 'Tab') {
    e.preventDefault();
    if (!activeCell) {
      activeCell = sel ? { r: sel.r1, c: sel.c1 } : { r: 0, c: 0 };
    }
    moveActiveCell(0, e.shiftKey ? -1 : 1);
    return;
  }

  // Ctrl+A 全选
  if (isCtrl && e.key === 'a') {
    e.preventDefault();
    const total = allPeople().length;
    if (total === 0) return;
    sel = { r1: 0, c1: 0, r2: total - 1, c2: 6 };
    selAnchor = { r: 0, c: 0 };
    activeCell = { r: 0, c: 0 };
    syncPresenceActiveCell();
    renderEditTable();
    return;
  }
});

// ========================= 总览 =========================
// 返回某 (人,日期) 的所有小组块（无 conflict 概念，每个块 = 一个小组的排期）
// 返回数组：[{ groupId, groupName, note }, ...]，空数组表示无排班
function getScheduleInfo(personId, dateStr, includeSpans=true) {
  const ws = wsKey();
  const sched = data.schedules[ws] || {};
  const key = skey(personId, dateStr);
  const blocks = [];
  weekGroups().forEach(g => {
    const es = getEntries(g.id, personId, dateStr);
    es.forEach((e, idx) => {
      blocks.push({ groupId: g.id, groupName: g.name, note: entryPlainText(e), entry: e, idx });
    });
  });
  if(includeSpans) for(const task of window.ScheduleDomain.tasks(data).values()) if(task.entry.schemaVersion===2&&task.personId===personId&&task.start<dateStr&&task.end>=dateStr)blocks.push({groupId:task.group,groupName:'',note:entryPlainText(task.entry),entry:task.entry,idx:task.index,anchorDate:task.date});
  return blocks;
}

// 小组表中，当前单元格在其它小组是否已有排期（原“冲突”概念）
function getCrossGroupBlocks(personId, dateStr) {
  const blocks = [];
  weekGroups().forEach(g => {
    if (g.id === activeGroupId) return;
    const es = getEntries(g.id, personId, dateStr);
    es.forEach(e => blocks.push({ groupName: g.name, note: e.note }));
  });
  return blocks;
}

function renderOverview() {
  prepareVisibleProjectColors();
  const ws = wsKey();
  const sched = data.schedules[ws] || {};
  const dates = weekDates(currentWeek);

  let total = 0;
  weekGroups().forEach(g => { if (sched[g.id]) total += Object.keys(sched[g.id]).length; });

  document.getElementById('statsRow').innerHTML = `
    <div class="stat"><div class="stat-val">${total}</div><div class="stat-label">总排班数</div></div>
    <div class="stat"><div class="stat-val">${allPeople().length}</div><div class="stat-label">总人数</div></div>
    <div class="stat"><div class="stat-val">${weekGroups().length}</div><div class="stat-label">小组</div></div>
    <div class="stat"><div class="stat-val">${Object.keys(sched).length}</div><div class="stat-label">有排班小组</div></div>
  `;

  // 历史周隐藏统计栏
  const scheduleMonday = scheduleWeekKey();
  document.getElementById('statsRow').style.display = (ws < scheduleMonday) ? 'none' : '';

  const colorsRow = weekGroups().map((g,i) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-size:11px;">
      <span style="width:8px;height:8px;border-radius:50%;background:${COLORS[i%COLORS.length]}"></span>${esc(g.name)}
    </span>`
  ).join('');
  document.getElementById('overviewColors').innerHTML = colorsRow;

  let html = '<thead><tr><th>姓名</th>';
  dates.forEach((d,i) => html += calendarHeaderHTML(d, i));
  html += '</tr></thead><tbody>';

  // 总览提示（先清理旧的再插入）
  const oldHint = document.getElementById('ovHint');
  if (oldHint) oldHint.remove();
  const scheduleWeek = scheduleWeekKey();
  const isScheduleWeek = wsKey() === scheduleWeek;
  document.getElementById('overviewPanel').insertAdjacentHTML('afterbegin',
    `<div class="hint-bar" id="ovHint" style="margin-bottom:12px;">
      双击已有块可编辑 · 右键可新增排班、请假或查看历史 · 拖动排班块可移动
      <span class="hint-spacer"></span>
    </div>`);

  const ovPeople = weekPeople();
  if (ovPeople.length === 0) {
    html += '<tr><td colspan="8" style="padding:40px;color:var(--text2);text-align:center;">暂无人员</td></tr>';
  } else {
    let lastCat = null;
    ovPeople.forEach((p, r) => {
      if (p._cat !== lastCat) {
        const label = p._cat === 'internal' ? '内部人员' : '外协人员';
        html += `<tr class="section-row"><td colspan="8" style="padding:8px 16px;background:#f3f4f6;font-size:12px;font-weight:600;color:var(--text2);text-align:left;border-bottom:2px solid var(--border);">${label}</td></tr>`;
        lastCat = p._cat;
      }
      html += `<tr class="${p._cat === 'external' ? 'row-external' : ''}"><td>${personNameHTML(p)}${canRemoveSchedulePerson(p)?`<span class="row-del" onclick="event.stopPropagation();removePersonFromWeek('${p.id}')" title="从本周移除">×</span>`:''}</td>`;
      dates.forEach((d, c) => {
        const ds = fmtFull(d);
        const blocks = getScheduleInfo(p.id, ds, false);
        const timeOff = getTimeOff(p.id, ds);
        if (timeOff) {
          html += `<td><div class="cell ov-cell timeoff-cell" data-r="${r}" data-c="${c}" data-pid="${p.id}" data-date="${ds}">${timeOffCellHTML(p.id, ds)}</div></td>`;
        } else if (blocks.length === 0) {
          // 空单元格：双击可在第一个小组新增（仅作便捷入口，主入口仍在各小组表）
          const defaultGid = weekGroups().length > 0 ? weekGroups()[0].id : '';
          html += `<td><div class="cell cell-empty ov-cell" data-r="${r}" data-c="${c}" data-pid="${p.id}" data-date="${ds}" data-gid="${defaultGid}">-</div></td>`;
        } else {
          html += `<td><div class="cell ov-cell" data-r="${r}" data-c="${c}" data-pid="${p.id}" data-date="${ds}">`;
          blocks.forEach(b => {
            const style = entryProjectStyle(b.entry,b.note,b.groupId);
            const noteAttr = esc(b.note).replace(/"/g, '&quot;');
            html += `<div class="ov-block${isStructuredEntry(b.entry) ? ' structured-entry' : ''}" style="${style}"
              data-order-id="${b.entry?.orderId||''}" data-gid="${b.groupId}" data-idx="${b.idx}" data-pid="${p.id}" data-date="${ds}" data-note="${noteAttr}"
              title="双击编辑 · 拖动移到其他格">${isStructuredEntry(b.entry) ? structuredEntryHtml(b.entry) : esc(b.note).replace(/\n/g, '<br>')}</div>`;
          });
          html += `</div></td>`;
        }
      });
      html += '</tr>';
    });
  }
  // 底部添加人员按钮
  html += `<tr class="add-row" onclick="quickAddPerson('internal')">
    <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;">
      <span class="add-hint">+ 添加内部人员</span>
    </td>
  </tr>`;
  html += `<tr class="add-row" onclick="quickAddPerson('external')">
    <td colspan="8" style="padding:4px;text-align:center;color:var(--text2);cursor:pointer;border:none;background:#fefce8;">
      <span class="add-hint">+ 添加外协人员</span>
    </td>
  </tr>`;
  html += '</tbody>';
  document.getElementById('overviewTable').innerHTML = html;
  window.ScheduleSpans.render(document.getElementById('overviewTable'),{state:data,week:ws,resize:resizeScheduleTask});
  window.SchedulePointView?.setupHelp(data,ws);
  if (selectedScheduleBlock && !selectedScheduleBlock.invalidated) {
    const s = selectedScheduleBlock;
    const entries = getEntries(s.group, s.personId, s.date);
    const index = unchangedBlockIndex(entries, JSON.parse(s.snapshot), s.index);
    const block = index >= 0 && [...document.querySelectorAll('#overviewTable .ov-block')].find(el =>
      el.dataset.gid === s.group && el.dataset.pid === s.personId && el.dataset.date === s.date && Number(el.dataset.idx) === index);
    if (block) {
      s.index = index;
      s.snapshot = JSON.stringify(entries);
      block.classList.add('task-selected');
    } else s.invalidated = true;
  }
}

function resizeScheduleTask(task,side,value){
  if(!requireScheduleWeekEdit())return;
  try {
    const domain=window.ScheduleDomain,current=getEntries(task.group,task.personId,task.date),next=JSON.parse(JSON.stringify(current));
    const index=unchangedBlockIndex(current,[normalizeOneEntry(task.entry)],0);
    if(index<0)throw Error('排班已更新，请刷新后重试');
    const entry=next[index];
    entry[side==='start'?'startDate':'endDate']=value;
    domain.range(entry,task.date);
    const proposed=JSON.parse(JSON.stringify(data)),oldWeek=domain.weekFor(task.date),newWeek=domain.weekFor(entry.startDate);
    const oldKey=skey(task.personId,task.date),newKey=skey(task.personId,entry.startDate);
    const oldRemaining=current.filter((_,i)=>i!==index),destination=entry.startDate===task.date?next:getEntries(task.group,task.personId,entry.startDate).concat([entry]);
    if(entry.startDate!==task.date){proposed.schedules[oldWeek][task.group][oldKey]=oldRemaining;proposed.schedules[newWeek]||={};proposed.schedules[newWeek][task.group]||={};}
    proposed.schedules[newWeek][task.group][newKey]=destination;
    domain.validateTransition(data,proposed);
    const changes=[];
    if(entry.startDate!==task.date){const oldTarget=getEntries(task.group,task.personId,entry.startDate);setEntries(task.group,task.personId,task.date,oldRemaining);changes.push({personId:task.personId,dateStr:task.date,groupId:task.group,oldVal:current,newVal:oldRemaining});setEntries(task.group,task.personId,entry.startDate,destination);changes.push({personId:task.personId,dateStr:entry.startDate,groupId:task.group,oldVal:oldTarget,newVal:destination});}
    else {setEntries(task.group,task.personId,task.date,next);changes.push({personId:task.personId,dateStr:task.date,groupId:task.group,oldVal:current,newVal:next});}
    if(pushUndo(changes)!==false)saveData();
    renderAll();
  }catch(error){toast(error.message);renderOverview();}
}

// 总览表编辑入口 —— 编辑某一小组的具体块（idx）；idx<0 表示新增块
function ovEntryEdit(cellEl, personId, dateStr, groupId, idx, focusDate) {
  if (!requireScheduleWeekEdit()) return;
  if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
  const entries = getEntries(groupId, personId, dateStr);
  const oldVal = (idx >= 0 && entries[idx]) ? entries[idx].note : '';
  const isNew = !(idx >= 0 && entries[idx]);
  if (isNew && getTimeOff(personId, dateStr)) {
    toast('该人员当天已请假，请先右键取消请假');
    return;
  }
  if (openStructuredEntryEditor({ personId, dateStr, groupId, idx, overview: true, focusDate })) return;

  const editorHost = isNew ? document.createElement('div') : cellEl;
  if (isNew) {
    if (cellEl.classList.contains('cell-empty')) {
      cellEl.textContent = '';
      cellEl.classList.remove('cell-empty');
    }
    editorHost.className = 'ov-block ov-new-block';
    editorHost.dataset.gid = groupId;
    editorHost.dataset.idx = '-1';
    editorHost.dataset.pid = personId;
    editorHost.dataset.date = dateStr;
    cellEl.appendChild(editorHost);
  }
  const session = editing = { mode:'overview', personId, dateStr, groupId, idx, isNew, el:editorHost, oldVal };
  if (typeof presenceClearCell === 'function') presenceClearCell();
  editorHost.classList.add('editing');
  editorHost.innerHTML = `<textarea style="width:100%;min-height:56px;border:none;background:transparent;text-align:center;font-size:13px;font-weight:500;font-family:inherit;outline:none;color:var(--text);resize:none;overflow:hidden;word-break:break-word;white-space:pre-wrap;" placeholder="输入新的排班"></textarea>`;
  const ta = editorHost.querySelector('textarea');
  ta.value = oldVal;
  ta.focus();
  ta.selectionStart = ta.value.length;
  autoResizeTextarea(ta);
  ta.addEventListener('input', () => autoResizeTextarea(ta));

  function commit() {
    if (editing !== session) return;
    const cur = editing;
    if (getTimeOff(cur.personId, cur.dateStr)) {
      editing = null;
      presenceStopEditing();
      requestAnimationFrame(() => renderOverview());
      toast('该人员当天已请假，本次排班未保存');
      return;
    }
    const newVal = ta.value.trim();
    const curEntries = getEntries(cur.groupId, cur.personId, cur.dateStr);
    if (!cur.isNew && unchangedBlockIndex(curEntries, entries, cur.idx) < 0) {
      editing = null;
      presenceStopEditing();
      requestAnimationFrame(() => renderOverview());
      toast('原排班已更新，请重新打开核对');
      return;
    }
    let next;
    if (cur.isNew) {
      if (!newVal) { editing = null; presenceStopEditing(); requestAnimationFrame(() => renderOverview()); return; }
      next = curEntries.concat([{ note: newVal }]);
    } else {
      if (cur.oldVal === newVal) { editing = null; presenceStopEditing(); requestAnimationFrame(() => renderOverview()); return; }
      next = curEntries.slice();
      if (newVal) next[cur.idx] = { note: newVal };
      else next.splice(cur.idx, 1);
    }
    setEntries(cur.groupId, cur.personId, cur.dateStr, next);
    if(pushUndo([{ personId: cur.personId, dateStr: cur.dateStr, groupId: cur.groupId, oldVal: curEntries, newVal: next }]))saveData();
    editing = null;
    presenceStopEditing();
    requestAnimationFrame(() => renderOverview());
  }

  ta.addEventListener('blur', () => {
    setTimeout(() => { if (editing) commit(); }, 100);
  });
  ta.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); editing = null; presenceStopEditing(); requestAnimationFrame(() => renderOverview()); }
  });
}

// ========================= 总览拖拽移动 =========================
let ovDrag = null;
let ovDragStarted = false;

// 直接在 cell data 上查源数据（不用 getCell，因为 overview 下 activeGroupId 不是具体组）
function getGroupCell(groupId, personId, dateStr) {
  return getEntries(groupId, personId, dateStr);
}

function setGroupCell(groupId, personId, dateStr, val) {
  if (Array.isArray(val)) { setEntries(groupId, personId, dateStr, val); return; }
  setEntries(groupId, personId, dateStr, val ? [{ note: val }] : []);
}

function cleanupOvDrag() {
  if (ovDrag && ovDrag.sourceEl) {
    ovDrag.sourceEl.style.opacity = '';
    ovDrag.sourceEl.style.border = '';
    ovDrag.sourceEl.style.cursor = '';
  }
  document.querySelectorAll('#overviewTable .drag-target').forEach(el => {
    el.classList.remove('drag-target'); el.style.background = ''; el.style.border = '';
  });
  ovDrag = null;
  ovDragStarted = false;
}

// ========================= 总览单块拖动 =========================
// 拖动一个小组块到别处：源位置移除该块，目标位置叠加该块（空/非空都直接加，不再弹窗、无交换/加入概念）
// 即使目标已存在同一小组的块，也作为「另一个独立块」追加，不会覆盖。
function moveBlock(groupId, srcPid, srcDate, srcIdx, tPid, tDate, snapshot) {
  const srcWeek = window.ScheduleDomain.weekFor(srcDate), targetWeek = window.ScheduleDomain.weekFor(tDate);
  if (!requireScheduleWeekEdit(srcWeek) || !requireScheduleWeekEdit(targetWeek)) return;
  if (getTimeOff(srcPid, srcDate, srcWeek)) { toast('原单元格已请假，排班仍安全保留'); return; }
  if (getTimeOff(tPid, tDate, targetWeek)) { toast('目标人员当天已请假，不能移入排班'); return; }
  if (srcPid === tPid && srcDate === tDate) return; // 同一格不处理
  const srcEntries = getEntries(groupId, srcPid, srcDate);
  if (snapshot) srcIdx = unchangedBlockIndex(srcEntries, snapshot, srcIdx);
  if (srcIdx < 0 || srcIdx >= srcEntries.length) { toast('原排班已更新，请重新拖动'); return; }
  let moved = srcEntries[srcIdx];
  if (!moved || !moved.note) return;
  if (isStructuredEntry(moved) && moved.schemaVersion === 2) {
    const target = (data.weekPeople?.[targetWeek] ?? buildPeopleFromTemplate())
      .find(person => person.id === tPid);
    if (!target) { toast('接手老师已不在本周名单，请重新选择'); return; }
    const external = target._cat === 'external' || (data.externalPeople || []).some(person => person.id === tPid);
    moved = { ...moved, external };
  }
  const tgtEntries = getEntries(groupId, tPid, tDate);

  const changes = [];
  // 目标：追加新块
  const newTgt = tgtEntries.concat([moved]);
  setEntries(groupId, tPid, tDate, newTgt);
  changes.push({ personId: tPid, dateStr: tDate, groupId, oldVal: tgtEntries, newVal: newTgt });
  // 源：移除被拖走的块
  const newSrc = srcEntries.filter((_, i) => i !== srcIdx);
  setEntries(groupId, srcPid, srcDate, newSrc);
  changes.push({ personId: srcPid, dateStr: srcDate, groupId, oldVal: srcEntries, newVal: newSrc });

  if (pushUndo(changes, { type:'move', via:'拖动', groupId, content: (moved && moved.note) || '', fromPerson: srcPid, fromDate: srcDate, toPerson: tPid, toDate: tDate })) saveData();
}

// 总览空白格：先选小组再录入，保证归属正确（避免默认落到第一个组）
let ovPickCell = null;
function ovPickGroupForNew(pid, ds, cellEl) {
  // Group IDs are a legacy storage detail, never a user selection for new orders.
  const storageGroup = weekGroups()[0];
  if (!storageGroup) { toast('缺少排班存储配置，请联系管理员'); return; }
  ovEntryEdit(cellEl, pid, ds, storageGroup.id, -1);
  return;
  closeOvGroupPick();
  const groups = weekGroups();
  if (!groups.length) { ovEntryEdit(cellEl, pid, ds, '', -1); return; }
  ovPickCell = cellEl;
  const rect = cellEl.getBoundingClientRect();
  const pick = document.createElement('div');
  pick.id = 'ovGroupPick';
  pick.style.cssText = 'position:absolute;z-index:800;background:var(--bg);border:1.5px solid var(--border);border-radius:12px;padding:8px;box-shadow:0 10px 30px rgba(0,0,0,.2);min-width:170px;';
  pick.innerHTML = `<div style="font-size:12px;color:var(--text2);margin:2px 4px 8px;">选择要加入的小组</div>` +
    groups.map((g, i) => `<button class="btn" style="display:block;width:100%;margin:3px 0;text-align:left;color:${(g.color || COLORS[i % COLORS.length])};font-weight:600;" onclick="ovGroupPickChoose('${pid}','${ds}','${g.id}')">${esc(g.name)}</button>`).join('');
  pick.style.left = (window.scrollX + rect.left) + 'px';
  pick.style.top = (window.scrollY + rect.bottom + 4) + 'px';
  document.body.appendChild(pick);
  setTimeout(() => document.addEventListener('mousedown', ovGroupPickOutside, { once: true }), 0);
}
function ovGroupPickChoose(pid, ds, gid) {
  const cell = ovPickCell;
  closeOvGroupPick();
  if (cell) ovEntryEdit(cell, pid, ds, gid, -1);
}
function ovGroupPickOutside(e) {
  if (!e.target.closest('#ovGroupPick')) closeOvGroupPick();
}
function closeOvGroupPick() {
  const p = document.getElementById('ovGroupPick');
  if (p) p.remove();
  ovPickCell = null;
}
