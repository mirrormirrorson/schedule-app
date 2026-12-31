// ========================= 启动 =========================
// ========================= 3.0: 用户身份 & 审计历史 =========================
let currentUser = null;
const USER_KEY = 'schedule_directory_user_v2';
let identityStale = false;

function userName() { return (currentUser && currentUser.name) || '匿名'; }

// The directory selection is shared by tabs, but an open form, undo stack and
// offline batch belong to the user who started them. Never silently adopt a
// different tab's selection or save an old form under the new user's name.
function ensureScheduleIdentity(notify = false) {
  if (window.ScheduleVirtualTutorial) return true;
  if (!currentUser?.id || !currentUser.name) {
    if (notify && typeof toast === 'function') toast('请先确认自己的姓名再操作');
    return false;
  }
  if (dingTalkLoginRequired) return true;
  const selected = currentUser.directoryPerson?.userId;
  if (!identityStale && selected && localStorage.getItem(USER_KEY) === String(selected)) return true;
  identityStale = true;
  if (notify && !document.getElementById('identityChanged')) {
    if (typeof cancelScheduleDrag === 'function') cancelScheduleDrag();
    const dialog = document.createElement('dialog');
    dialog.id = 'identityChanged';
    dialog.className = 'modal';
    dialog.style.margin = 'auto';
    dialog.innerHTML = '<h3>排班身份已变更</h3><p class="modal-section">其他标签页切换了姓名，本页已暂停编辑。请刷新后核对右上角姓名再操作。</p><button class="btn btn-p">刷新并核对姓名</button>';
    dialog.oncancel = event => event.preventDefault();
    dialog.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(dialog);
    dialog.showModal();
  }
  return false;
}

function checkTabIdentity() {
  if (currentUser) ensureScheduleIdentity(true);
}
window.addEventListener('storage', event => {
  if (event.key === USER_KEY || event.key === null) checkTabIdentity();
});
window.addEventListener('pageshow', checkTabIdentity);
window.addEventListener('focus', checkTabIdentity);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkTabIdentity(); });

async function activateScheduleUser(user) {
  if (currentUser && (currentUser.id !== user.id || currentUser.directoryPerson?.userId !== user.directoryPerson?.userId)) {
    cancelScheduleDrag();
    undoStack = [];
    redoStack = [];
    clipData = null;
    clearSelection();
    updateUndoHint();
  }
  currentUser = user;
  renderGreeting();
  if (typeof resumeIdentityOutbox === 'function') await resumeIdentityOutbox();
}

function appendHistory(entries) {
  if (!entries || !entries.length) return;
  if (!ensureScheduleIdentity(true)) return;
  pendingHistoryEntries.push(...entries.map(entry => {
    const item = cloneValue(entry);
    item.user = currentUser.name;
    item.actorId = currentUser.id;
    if (!item.id) item.id = `h_${newMutationId()}`;
    return item;
  }));
  requestSync();
}

function resolvePersonName(pid) {
  if (!pid) return '';
  let p = (data.internalPeople || []).find(x => x.id === pid) || (data.externalPeople || []).find(x => x.id === pid);
  if (!p && data.weekPeople) {
    for (const arr of Object.values(data.weekPeople)) {
      const f = arr.find(x => x.id === pid);
      if (f) { p = f; break; }
    }
  }
  return p ? p.name : (pid || '');
}

function resolveGroupName(gid) {
  if (!gid || gid === '__overview__') return '总览';
  const g = (data.groups || []).find(x => x.id === gid) || (weekGroups().find(x => x.id === gid));
  return g ? g.name : '未知组';
}

function summarizeEntries(entries) {
  if (!entries || !entries.length) return '';
  return entries.map(e => {
    if (!e) return '';
    if (e.note != null) return e.note;
    if (e.blockData) return '[多块]';
    return '';
  }).filter(Boolean).join(' / ');
}

function entryNotes(entries) {
  return (entries || []).map(entry => String((entry && entry.note) || ''));
}

function weekdayName(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return '';
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
}

function logChanges(changes, opId, opMeta) {
  if (!changes || !changes.length) return;
  const week = wsKey();
  let entries;
  if (opMeta && opMeta.type === 'move') {
    // 拖拽 = 一次移动，合并为单条记录
    const fromLabel = `${resolvePersonName(opMeta.fromPerson)}·${weekdayName(opMeta.fromDate)}`;
    const toLabel = `${resolvePersonName(opMeta.toPerson)}·${weekdayName(opMeta.toDate)}`;
    entries = [{
      user: userName(),
      ts: new Date().toISOString(),
      week,
      group: resolveGroupName(opMeta.groupId),
      person: '', date: '', weekday: '',
      action: 'move',
      content: opMeta.content || '',
      detail: { via: opMeta.via, ...(opMeta.originalOpId ? { originalOpId: opMeta.originalOpId } : {}) },
      fromLabel, toLabel,
      groupId: opMeta.groupId || '',
      fromPersonId: opMeta.fromPerson || '',
      fromDate: opMeta.fromDate || '',
      toPersonId: opMeta.toPerson || '',
      toDate: opMeta.toDate || '',
      opId
    }];
  } else {
    entries = changes.map(ch => {
      const oldV = ch.oldVal || [], newV = ch.newVal || [];
      const had = oldV.length > 0, has = newV.length > 0;
      let action = 'modify';
      let content = summarizeEntries(newV);
      let detail = { old: summarizeEntries(oldV), new: summarizeEntries(newV) };
      if (!had && has) action = 'add';
      else if (had && !has) action = 'delete';
      else {
        const oldNotes = entryNotes(oldV);
        const newNotes = entryNotes(newV);
        const appendedOne = newNotes.length === oldNotes.length + 1
          && oldNotes.every((note, index) => note === newNotes[index]);
        const firstDifference = oldNotes.findIndex((note, index) => note !== newNotes[index]);
        const removedIndex = firstDifference < 0 ? oldNotes.length - 1 : firstDifference;
        const removedOne = oldNotes.length === newNotes.length + 1
          && newNotes.every((note, index) => note === oldNotes[index < removedIndex ? index : index + 1]);
        if (appendedOne) {
          action = 'add';
          content = newNotes.at(-1);
          detail = { old: '', new: content };
        } else if (removedOne) {
          action = 'delete';
          content = oldNotes[removedIndex];
          detail = { old: content, new: '' };
        }
      }
      const gid = ch.groupId || activeGroupId;
      const dateStr = ch.dateStr || '';
      return {
        user: userName(),
        ts: new Date().toISOString(),
        week,
        group: resolveGroupName(gid),
        groupId: gid,
        person: resolvePersonName(ch.personId),
        personId: ch.personId,
        date: dateStr,
        weekday: weekdayName(dateStr),
        action,
        content: action === 'delete' && had && !has ? summarizeEntries(oldV) : content,
        detail: action === 'delete' && had && !has ? { old: summarizeEntries(oldV), new: '' } : detail,
        opId
      };
    });
  }
  entries = entries.flatMap((entry, i) => {
    const touched = entry.action === 'move' ? changes : [changes[i]];
    const ids = new Set();
    const map = list => new Map((Array.isArray(list) ? list : []).filter(row => row?.orderId).map(row => [row.orderId, row]));
    for (const change of touched) {
      const before = map(change.oldVal), after = map(change.newVal);
      for (const id of [...before.keys(), ...after.keys()]) {
        if (JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id))) ids.add(id);
      }
    }
    // If just one of several deleted/edited orders conflicts, the remaining
    // orders must still have their own history and notification candidates.
    if (ids.size > 1 && touched.length === 1) {
      const before = map(touched[0].oldVal), after = map(touched[0].newVal);
      return [...ids].map(id => {
        const action = !before.has(id) ? 'add' : !after.has(id) ? 'delete' : 'modify';
        const detail = {old:before.get(id)?.note || '', new:after.get(id)?.note || ''};
        return {...entry, action, detail, content:action === 'delete' ? detail.old : detail.new, orderIds:[id]};
      });
    }
    if (ids.size) entry.orderIds = [...ids];
    return [entry];
  });
  if (opMeta?.originalOpId) for (const entry of entries) {
    entry.detail = {...entry.detail, via:opMeta.via, originalOpId:opMeta.originalOpId};
  }
  appendHistory(entries);
}

function logPersonAction(action, personName, scope = 'template', meta = {}) {
  const isWeekScope = scope === 'week';
  appendHistory([{
    user: userName(), ts: new Date().toISOString(), week: wsKey(),
    group: isWeekScope ? '本周人员名单' : '常用人员模板',
    personScope: isWeekScope ? 'week' : 'template',
    personCategory: meta.category || '',
    person: personName, action, content: personName,
    detail: meta.detail || null,
    date: '', weekday: ''
  }]);
}

// ---- 用户身份 ----
let dingTalkLoginRequired = false;
async function initDingTalkLogin() {
  const response = await fetch(`${API_BASE}/api/auth/session`, { cache: 'no-store' });
  if (!response.ok) throw new Error('无法检查登录状态，请刷新重试');
  const session = await response.json();
  dingTalkLoginRequired = Boolean(session.required);
  if (!dingTalkLoginRequired) return true;
  currentUser = session.user || null;
  if (currentUser) { renderGreeting(); return true; }
  const overlay = document.createElement('div');
  overlay.id = 'identityModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#f4f7fb;display:grid;place-items:center';
  const reason = new URLSearchParams(location.search).get('loginError');
  overlay.innerHTML = `<div class="id-card" style="max-width:420px;background:white;padding:36px;border-radius:18px;box-shadow:0 16px 50px #17243b12"><div class="id-title">视频排班</div><p class="id-sub">请使用企业钉钉账号登录，排班操作将记录真实身份。</p><p style="color:#b45309">${reason === 'binding' ? '账号尚未完成绑定复核，请联系管理员。' : reason ? '授权未完成，请重试；若持续失败，请检查应用权限和回调地址。' : session.configured ? '' : '钉钉登录配置待完成，请联系管理员。'}</p><a class="btn btn-p" href="/auth/dingtalk/start">使用钉钉授权登录</a></div>`;
  document.body.appendChild(overlay);
  return false;
}
async function identifyUser(name) {
  const res = await fetch(`${API_BASE}/api/user/select`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: name })
  });
  if (!res.ok) throw new Error('identify failed');
  const r = await res.json();
  return r.user;
}

function renderGreeting() {
  const el = document.getElementById('userGreeting');
  if (el) el.textContent = (currentUser ? currentUser.name : '') + '，您好';
  if (typeof presenceIdentityChanged === 'function') presenceIdentityChanged();
  if (typeof updatePermissionTabVisibility === 'function') updatePermissionTabVisibility();
}

// 点击问候栏弹出用户菜单（切换用户）
function openUserMenu() {
  if (dingTalkLoginRequired) {
    if (confirm('退出当前钉钉登录？本地未提交的草稿会保留。')) fetch('/api/auth/logout', { method: 'POST' }).then(() => location.reload());
    return;
  }
  if (document.getElementById('userMenu')) { closeUserMenu(); return; }
  const g = document.getElementById('userGreeting');
  const rect = g.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.id = 'userMenu';
  menu.style.cssText = 'position:fixed;z-index:720;background:var(--card);border:1.5px solid var(--border);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.18);padding:6px;min-width:160px;';
  menu.style.top = (rect.bottom + 8) + 'px';
  menu.style.left = Math.max(8, rect.right - 168) + 'px';
  menu.innerHTML = `
    <div style="font-size:12px;color:var(--text2);padding:6px 10px 8px;">当前：${esc(currentUser ? currentUser.name : '未登录')}</div>
    <button class="btn btn-p" style="width:100%;font-size:13px;justify-content:flex-start;" onclick="closeUserMenu();showIdentityModal()">🔄 切换用户</button>`;
  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener('click', outsideCloseUserMenu), 0);
}
function outsideCloseUserMenu(e) {
  const m = document.getElementById('userMenu');
  if (m && !m.contains(e.target) && e.target.id !== 'userGreeting') closeUserMenu();
}
function closeUserMenu() {
  const m = document.getElementById('userMenu');
  if (m) m.remove();
  document.removeEventListener('click', outsideCloseUserMenu);
}

function showIdentityModal(forced = false) {
  if (dingTalkLoginRequired) { location.href = '/auth/dingtalk/start'; return; }
  if (document.getElementById('identityModal')) return;
  if (currentUser && (!ensureScheduleIdentity(true) || hasPendingSync())) {
    toast('请等待当前排班保存成功后再切换姓名');
    return;
  }
  const overlay = document.createElement('div');
  overlay.id = 'identityModal';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:700;' + (forced ? 'cursor:default;' : '');
  overlay.innerHTML = `
    <div class="id-card">
      <div class="id-title">👋 欢迎使用视频排班</div>
      <div class="id-sub">搜索并选择你在运营一部通讯录中的姓名。新排班单默认以你作为对接人，可自行更换。此操作不是钉钉授权登录。</div>
      <input id="identityNameInput" placeholder="输入姓名搜索，点击结果选择" autocomplete="off" />
      <div id="identitySearchResults" role="listbox" aria-label="通讯录姓名"></div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;">
        <button class="btn btn-p" id="identityConfirm" disabled>使用所选姓名</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const inp = overlay.querySelector('#identityNameInput');
  let chosen=null,sequence=0,timer=null,submitting=false;
  const results=overlay.querySelector('#identitySearchResults'),confirmButton=overlay.querySelector('#identityConfirm');
  inp.addEventListener('input',()=>{
    chosen=null;confirmButton.disabled=true;clearTimeout(timer);const ticket=++sequence,query=inp.value.trim();
    results.replaceChildren();if(!query)return;
    timer=setTimeout(async()=>{
      try{
        const response=await fetch('/api/identity/search?'+new URLSearchParams({q:query})),payload=await response.json();
        if(ticket!==sequence||!overlay.isConnected)return;
        if(!response.ok)throw Error(payload.error||'查询失败');
        results.innerHTML=payload.people.length?'':'<p>未找到匹配姓名，请检查输入</p>';
        for(const person of payload.people){const button=document.createElement('button');button.type='button';button.className='identity-person-option';button.setAttribute('role','option');
          const name=document.createElement('strong'),dept=document.createElement('small');name.textContent=person.name;dept.textContent=person.departmentPath||person.department||'';button.append(name,dept);
          button.onclick=()=>{chosen=person;inp.value=person.name;results.replaceChildren();confirmButton.disabled=false;inp.focus();};results.appendChild(button);}
      }catch(error){if(ticket===sequence)results.textContent=error.message;}
    },300);
  });
  inp.focus();
  const doConfirm = async () => {
    if (submitting) return;
    if (!chosen || inp.value.trim()!==chosen.name) { inp.style.borderColor = '#ef4444'; return; }
    const selection = chosen;
    const previous = localStorage.getItem(USER_KEY);
    submitting = confirmButton.disabled = inp.disabled = true;
    try {
      const u = await identifyUser(selection.userId);
      if (!overlay.isConnected) return;
      if (localStorage.getItem(USER_KEY) !== previous || identityStale) {
        alert('其他标签页已切换姓名，请刷新后核对');
        return;
      }
      if (currentUser && hasPendingSync()) { toast('请等待当前排班保存成功后再切换姓名'); return; }
      if (!u?.id || u.directoryPerson?.userId !== selection.userId || u.name !== selection.name) {
        throw Error('姓名信息不一致');
      }
      localStorage.setItem(USER_KEY, selection.userId);
      await activateScheduleUser(u);
      overlay.remove();
      if(typeof initNewUserGuide==='function')initNewUserGuide();
    } catch (e) { alert('提交失败，请重试'); }
    finally { submitting = confirmButton.disabled = inp.disabled = false; }
  };
  overlay.querySelector('#identityConfirm').addEventListener('click', doConfirm);
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); doConfirm(); }
    if (e.key === 'Escape') { e.preventDefault(); if (!forced) overlay.remove(); }
  });
  // 强制模式下禁止点击遮罩关闭（避免匿名账户，无法追溯谁改过排班）
  if (!forced) {
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) overlay.remove(); });
  }
}

async function initIdentity() {
  if (dingTalkLoginRequired) { await activateScheduleUser(currentUser); return; }
  const saved = localStorage.getItem(USER_KEY);
  if (saved) {
    try {
      const u = await identifyUser(saved);
      if (u?.id && u.directoryPerson?.userId === saved && saved === localStorage.getItem(USER_KEY)) {
        await activateScheduleUser(u);
        return;
      }
    } catch (e) {}
  }
  showIdentityModal(true);
}

// ---- 修改记录抽屉 ----
const ACTION_LABEL = { add: '新增', modify: '修改', delete: '删除', move: '移动', leaveSet: '设置请假', leaveClear: '取消请假', addPerson: '新增人员', renamePerson: '改名', removePerson: '删除人员', removeFromWeek: '移除本周' };
const PERSON_ACTIONS = new Set(['addPerson', 'renamePerson', 'removePerson', 'removeFromWeek']);
let historyOpenContext = null;
let historyCellContext = null;

function isPersonHistory(entry) {
  return PERSON_ACTIONS.has(entry && entry.action);
}

function personHistoryScope(entry) {
  if (!isPersonHistory(entry)) return '';
  if (entry.personScope === 'week'
    || entry.group === '本周'
    || entry.group === '本周人员名单'
    || entry.action === 'removeFromWeek') return 'week';
  return 'template';
}

function historyAreaKey(entry) {
  const scope = personHistoryScope(entry);
  if (scope === 'week') return '__people_week__';
  if (scope === 'template') return '__people_template__';
  return (entry && entry.group) || '';
}

function historyAreaLabel(entry) {
  if (entry && (entry.action === 'leaveSet' || entry.action === 'leaveClear')) return '请假';
  const scope = personHistoryScope(entry);
  if (scope === 'week') return '本周人员名单';
  if (scope === 'template') return '常用人员模板';
  return (entry && entry.group) || '未分组';
}

function historyDisplayText(value, entry) {
  const text = String(value || '');
  return entry && (entry.action === 'leaveSet' || entry.action === 'leaveClear')
    ? text.replace(/休假/g, '请假')
    : text;
}

function personCategoryLabel(entry) {
  if (entry.personCategory === 'internal') return '内部人员';
  if (entry.personCategory === 'external') return '外协人员';
  return '';
}

function updateHistoryCellFilterUI() {
  const banner = document.getElementById('historyCellFilter');
  const groupFilter = document.getElementById('historyGroupFilter');
  const weekFilter = document.getElementById('historyWeekFilter');
  if (!banner || !groupFilter || !weekFilter) return;
  const active = Boolean(historyCellContext);
  groupFilter.disabled = active;
  weekFilter.disabled = active;
  if (!active) {
    banner.style.display = 'none';
    banner.innerHTML = '';
    return;
  }
  const context = historyCellContext;
  const area = context.overview ? '总览（全部小组）' : context.group;
  banner.style.display = 'flex';
  banner.innerHTML = `<span><strong>当前单元格内容</strong> · ${esc(context.person)} · ${esc(context.date)} ${esc(context.weekday)} · ${esc(area)}</span>
    <button type="button" onclick="clearCellHistoryFilter()">退出单元格筛选</button>`;
}

function clearCellHistoryFilter() {
  historyCellContext = null;
  updateHistoryCellFilterUI();
  renderHistoryList();
}

function showHistoryDrawer() {
  buildHistoryGroupFilter();
  document.getElementById('historyOverlay').classList.add('open');
  document.getElementById('historyDrawer').classList.add('open');
  loadAllHistory(true);
  if (historyRefreshTimer) clearInterval(historyRefreshTimer);
  historyRefreshTimer = setInterval(() => {
    if (!document.hidden && document.getElementById('historyDrawer').classList.contains('open')) loadAllHistory();
  }, 60000);
}

function openHistoryDrawer() {
  const currentGroup = activeGroupId && activeGroupId !== '__overview__'
    ? resolveGroupName(activeGroupId)
    : '';
  historyCellContext = null;
  updateHistoryCellFilterUI();
  historyOpenContext = { week: wsKey(), group: currentGroup };
  showHistoryDrawer();
}

function openCellHistoryDrawer(context) {
  historyCellContext = context;
  // 单元格上下文已经精确限定周、组、人员和日期；不再套用普通抽屉的小组筛选，
  // 否则“休假”这类跨组事件会被当前小组过滤掉。
  historyOpenContext = null;
  const search = document.getElementById('historySearch');
  const groupFilter = document.getElementById('historyGroupFilter');
  const weekFilter = document.getElementById('historyWeekFilter');
  if (search) search.value = '';
  // 单元格自身已经包含精确周/组/人员/日期，先清掉旧的手动筛选，避免叠加后误判为无记录。
  if (groupFilter) groupFilter.value = '';
  if (weekFilter) weekFilter.value = '';
  updateHistoryCellFilterUI();
  showHistoryDrawer();
}

function closeHistoryDrawer() {
  if (historyRefreshTimer) { clearInterval(historyRefreshTimer); historyRefreshTimer = null; }
  document.getElementById('historyOverlay').classList.remove('open');
  document.getElementById('historyDrawer').classList.remove('open');
}

// 周标注：本周 / 排班周（=当前编辑周）始终标注，未来周仅在有数据时出现在筛选里
function weekLabelOf(wk) {
  if (!wk) return '—';
  const thisWeekKey = fmtFull(getMonday(new Date()));
  const scheduleWeek = scheduleWeekKey();
  const start = new Date(wk + 'T00:00:00');
  const end = new Date(start.getTime() + 6 * 86400000);
  const range = `${fmtDate(start)}~${fmtDate(end)}`;
  if (wk === thisWeekKey && wk === scheduleWeek) return '本周/排班周 ' + range;
  if (wk === thisWeekKey) return '本周 ' + range;
  if (wk === scheduleWeek) return '排班周 ' + range;
  return range;
}

let allHistory = [];
let historyRefreshTimer = null;
let historyResponseTag = '';
let historyRequestInFlight = false;

function buildHistoryGroupFilter() {
  const sel = document.getElementById('historyGroupFilter');
  if (!sel) return;
  const selected = sel.value;
  const options = new Map();
  (data.groups || []).forEach(group => options.set(group.name, group.name));
  (weekGroups() || []).forEach(group => options.set(group.name, group.name));
  (allHistory || []).forEach(entry => {
    const key = historyAreaKey(entry);
    if (key && key !== '总览') options.set(key, historyAreaLabel(entry));
  });
  sel.innerHTML = '<option value="">全部小组与人员来源</option>'
    + [...options].map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
  if ([...sel.options].some(option => option.value === selected)) sel.value = selected;
}

function applyHistoryOpenContext() {
  if (!historyOpenContext) return;
  const groupFilter = document.getElementById('historyGroupFilter');
  const weekFilter = document.getElementById('historyWeekFilter');
  groupFilter.value = [...groupFilter.options].some(option => option.value === historyOpenContext.group)
    ? historyOpenContext.group
    : '';
  weekFilter.value = [...weekFilter.options].some(option => option.value === historyOpenContext.week)
    ? historyOpenContext.week
    : '';
  historyOpenContext = null;
  updateHistoryCellFilterUI();
}

async function loadAllHistory(applyOpenContext = false) {
  const list = document.getElementById('historyList');
  const summary = document.getElementById('historySummary');
  if (!list) return;
  if (historyRequestInFlight) return;
  historyRequestInFlight = true;
  const prevScroll = list.scrollTop;
  if (!list.innerHTML.includes('hd-item')) list.innerHTML = '<div class="hd-empty">加载中…</div>';
  try {
    const headers = historyResponseTag ? { 'If-None-Match': historyResponseTag } : {};
    const res = await fetch(`${API_BASE}/api/history?limit=8000`, { headers });
    if (res.status === 304) {
      buildHistoryGroupFilter();
      buildWeekFilter();
      if (applyOpenContext && historyOpenContext) {
        applyHistoryOpenContext();
      }
      renderHistoryList();
      list.scrollTop = prevScroll;
      return;
    }
    if (!res.ok) throw new Error('fail');
    historyResponseTag = res.headers.get('ETag') || '';
    const r = await res.json();
    allHistory = r.history || [];
    buildHistoryGroupFilter();
    buildWeekFilter();
    if (applyOpenContext && historyOpenContext) {
      applyHistoryOpenContext();
    }
    renderHistoryList();
    list.scrollTop = prevScroll;
  } catch (e) {
    if (summary) summary.textContent = '读取失败，请检查网络后重试';
    if (!list.innerHTML.includes('hd-item')) list.innerHTML = '<div class="hd-empty">加载失败</div>';
  } finally {
    historyRequestInFlight = false;
  }
}

function buildWeekFilter() {
  const sel = document.getElementById('historyWeekFilter');
  if (!sel) return;
  const selected = sel.value;
  const thisWeekKey = fmtFull(getMonday(new Date()));
  const scheduleWeek = scheduleWeekKey();
  const weeks = new Set();
  weeks.add(thisWeekKey);
  weeks.add(scheduleWeek);
  (allHistory || []).forEach(h => { if (h.week) weeks.add(h.week); });
  const opts = ['<option value="">全部周</option>'];
  [...weeks].sort().forEach(wk => {
    opts.push(`<option value="${wk}">${weekLabelOf(wk)}</option>`);
  });
  sel.innerHTML = opts.join('');
  if ([...sel.options].some(option => option.value === selected)) sel.value = selected;
}

function historyEntryTouchesCell(entry, context) {
  if (!entry || !context || isPersonHistory(entry)) return false;
  if (entry.releases?.some(r => r.withdrawals?.some(w => w.personId === context.personId &&
      w.dates?.includes(context.date) && (context.overview || w.groupId === context.groupId)))) return true;
  if (entry.releases?.some(r => r.personId === context.personId && r.dates?.includes(context.date)
      && (context.overview || r.groupId === context.groupId))) return true;
  if ((entry.week || '') !== context.week) return false;
  if (entry.action === 'leaveSet' || entry.action === 'leaveClear') {
    const samePerson = entry.personId ? entry.personId === context.personId : entry.person === context.person;
    return samePerson && (entry.date || '') === context.date;
  }
  if (!context.overview) {
    const sameGroup = entry.groupId && context.groupId
      ? entry.groupId === context.groupId
      : historyAreaKey(entry) === context.group;
    if (!sameGroup) return false;
  }
  if (entry.action === 'move') {
    const exactSource = entry.fromPersonId === context.personId && entry.fromDate === context.date;
    const exactTarget = entry.toPersonId === context.personId && entry.toDate === context.date;
    if (exactSource || exactTarget) return true;
    const legacyLabel = `${context.person}·${context.weekday}`;
    return entry.fromLabel === legacyLabel || entry.toLabel === legacyLabel;
  }
  const samePerson = entry.personId ? entry.personId === context.personId : entry.person === context.person;
  return samePerson && (entry.date || '') === context.date;
}

function normalizeHistoryText(value) {
  return String(value || '').replace(/\r\n?/g, '\n').trim();
}

function historyEntryMatchesGroup(entry, location) {
  if (entry.groupId && location.groupId) return entry.groupId === location.groupId;
  return historyAreaKey(entry) === location.group;
}

function historyEntryMatchesLocation(entry, location) {
  if (!historyEntryMatchesGroup(entry, location)) return false;
  const samePerson = entry.personId && location.personId
    ? entry.personId === location.personId
    : entry.person === location.person;
  return samePerson && (entry.date || '') === location.date;
}

function moveLabelLocation(label, week) {
  const text = String(label || '');
  const splitAt = text.lastIndexOf('·');
  if (splitAt < 0) return null;
  const person = text.slice(0, splitAt);
  const weekday = text.slice(splitAt + 1);
  const dayIndex = ['周一','周二','周三','周四','周五','周六','周日'].indexOf(weekday);
  if (dayIndex < 0) return null;
  const date = new Date(week + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return null;
  date.setDate(date.getDate() + dayIndex);
  return { person, weekday, date: fmtFull(date) };
}

function moveTargetsLocation(entry, location) {
  if (!historyEntryMatchesGroup(entry, location)) return false;
  if (entry.toPersonId && entry.toDate && location.personId) {
    return entry.toPersonId === location.personId && entry.toDate === location.date;
  }
  return entry.toLabel === `${location.person}·${location.weekday}`;
}

function moveSourceLocation(entry, currentLocation) {
  const legacy = moveLabelLocation(entry.fromLabel, entry.week);
  return {
    groupId: entry.groupId || currentLocation.groupId,
    group: entry.group || currentLocation.group,
    personId: entry.fromPersonId || '',
    person: legacy ? legacy.person : '',
    date: entry.fromDate || (legacy ? legacy.date : ''),
    weekday: legacy ? legacy.weekday : weekdayName(entry.fromDate || ''),
  };
}

function historyEntriesForCell(entries, context) {
  const source = Array.isArray(entries) ? entries : [];
  const blocks = Array.isArray(context && context.blocks) ? context.blocks : [];
  if (!blocks.length) return source.filter(entry => historyEntryTouchesCell(entry, context));
  const matched = new Set();
  source
    .filter(entry => historyEntryTouchesCell(entry, context))
    .forEach(entry => matched.add(entry.id || entry));
  blocks.forEach(block => {
    let note = normalizeHistoryText(block.note);
    let location = {
      groupId: block.groupId || context.groupId || '',
      group: block.group || context.group || '',
      personId: context.personId,
      person: context.person,
      date: context.date,
      weekday: context.weekday,
    };
    let before = Number.POSITIVE_INFINITY;
    for (let depth = 0; depth < 200 && note; depth += 1) {
      const candidate = source
        .filter(entry => (entry.week || '') === context.week)
        .filter(entry => {
          const time = Date.parse(entry.ts || '');
          if (!Number.isNaN(time) && time >= before) return false;
          if (entry.action === 'move') {
            return moveTargetsLocation(entry, location)
              && normalizeHistoryText(entry.content) === note;
          }
          if (!historyEntryMatchesLocation(entry, location)) return false;
          const newValue = entry.detail && entry.detail.new !== undefined
            ? normalizeHistoryText(entry.detail.new)
            : normalizeHistoryText(entry.content);
          return newValue === note;
        })
        .sort((left, right) => Date.parse(right.ts || '') - Date.parse(left.ts || ''))[0];
      if (!candidate) break;
      matched.add(candidate.id || candidate);
      const time = Date.parse(candidate.ts || '');
      before = Number.isNaN(time) ? before - 1 : time;
      if (candidate.action === 'move') {
        location = moveSourceLocation(candidate, location);
      } else if (candidate.action === 'modify') {
        note = normalizeHistoryText(candidate.detail && candidate.detail.old);
      } else if (candidate.action === 'add') {
        break;
      } else {
        break;
      }
    }
  });
  return source.filter(entry => matched.has(entry.id || entry));
}

let cellContextState = null;

function closeCellContextMenu() {
  const menu = document.getElementById('cellContextMenu');
  if (menu) menu.classList.remove('open');
  cellContextState = null;
}

function runCellContextAdd() {
  const context = cellContextState;
  closeCellContextMenu();
  if (context) beginNewScheduleFromContext(context);
}

function runCellContextTimeOff() {
  const context = cellContextState;
  closeCellContextMenu();
  if (context) toggleTimeOffFromContext(context);
}

function runCellContextHistory() {
  const context = cellContextState;
  closeCellContextMenu();
  if (context) openCellHistoryDrawer(context);
}

function openCellContextMenu(event, context) {
  const menu = document.getElementById('cellContextMenu');
  if (!menu) return;
  const tooltip = document.getElementById('cellTooltip');
  if (tooltip) tooltip.style.display = 'none';
  cellContextState = context;
  const leaveButton = document.getElementById('cellContextTimeOff');
  if (leaveButton) leaveButton.innerHTML = getTimeOff(context.personId, context.date, context.week) ? '<span>↩</span>取消请假' : '<span>☁</span>请假';
  menu.classList.add('open');
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
}

document.addEventListener('contextmenu', event => {
  if (event.target.closest('textarea, input, select')) return;
  const cell = event.target.closest('#overviewTable') ? overviewCellForEvent(event) : event.target.closest('#editTable .cell');
  if (!cell) return;
  const person = weekPeople().find(item => item.id === cell.dataset.pid);
  const date = cell.dataset.date || '';
  if (!person || !date) return;
  event.preventDefault();
  const overview = Boolean(cell.closest('#overviewTable'));
  const clickedBlock = overview ? event.target.closest('.ov-block') : null;
  const blocks = overview
    ? getScheduleInfo(person.id, date).map(block => ({ groupId: block.groupId, group: block.groupName, note: block.note }))
    : getEntries(activeGroupId, person.id, date).map(entry => ({ groupId: activeGroupId, group: resolveGroupName(activeGroupId), note: entry.note }));
  openCellContextMenu(event, {
    week: wsKey(),
    group: overview ? '' : resolveGroupName(activeGroupId),
    overview,
    personId: person.id,
    person: person.name,
    date,
    weekday: weekdayName(date),
    blocks,
    groupId: overview && clickedBlock ? clickedBlock.dataset.gid : (overview ? '' : activeGroupId),
  });
});

document.addEventListener('mousedown', event => {
  if (!event.target.closest('#cellContextMenu')) closeCellContextMenu();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeCellContextMenu(); });
window.addEventListener('resize', closeCellContextMenu);
window.addEventListener('scroll', closeCellContextMenu, true);

function renderHistoryList() {
  const list = document.getElementById('historyList');
  const summary = document.getElementById('historySummary');
  if (!list) return;
  const g = document.getElementById('historyGroupFilter').value;
  const wk = document.getElementById('historyWeekFilter').value;
  const q = document.getElementById('historySearch').value.trim().toLowerCase();
  let h = allHistory || [];
  if (historyCellContext) h = historyEntriesForCell(h, historyCellContext);
  if (g) h = h.filter(x => historyAreaKey(x) === g);
  if (wk) h = h.filter(x => (x.week || '') === wk);
  if (q) h = h.filter(x => (
    (x.user || '') + (x.person || '') + historyDisplayText(x.content, x) + (x.week || '')
    + historyAreaLabel(x) + personCategoryLabel(x) + (x.orderIds||[]).join(' ') + (x.date||'')
    + (ACTION_LABEL[x.action]||'') + (x.releases?.length ? '释放 '+(x.releases.some(r=>r.eligible)?'补偿 ':'免补 ')+JSON.stringify(x.releases) : '')
  ).toLowerCase().includes(q));
  h = h.slice().sort((a, b) => new Date(b.ts) - new Date(a.ts));
  if (summary) {
    const groupSelect = document.getElementById('historyGroupFilter');
    const groupLabel = g && groupSelect.selectedIndex >= 0
      ? groupSelect.options[groupSelect.selectedIndex].textContent
      : '全部小组与人员来源';
    const weekSelect = document.getElementById('historyWeekFilter');
    const weekLabel = wk && weekSelect.selectedIndex >= 0
      ? weekSelect.options[weekSelect.selectedIndex].textContent
      : '全部周';
    summary.textContent = historyCellContext
      ? `该单元格共 ${h.length} 条修改记录（全部 ${allHistory.length} 条）`
      : `${weekLabel} · ${groupLabel} · 显示 ${h.length} 条（全部 ${allHistory.length} 条）`;
    if (!dingTalkLoginRequired) summary.textContent += ' · 操作人取自当时网页所选身份';
  }
  if (!h.length) {
    list.innerHTML = historyCellContext
      ? '<div class="hd-empty">该单元格暂无修改记录</div>'
      : '<div class="hd-empty">没有符合筛选条件的修改记录</div>';
    return;
  }

  let lastDate = '';
  const html = [];
  h.forEach(e => {
    const t = new Date(e.ts);
    const dateLabel = isNaN(t)
      ? '时间未知'
      : `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日 星期${'日一二三四五六'[t.getDay()]}`;
    const time = isNaN(t)
      ? String(e.ts || '')
      : `${t.getFullYear()}/${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')} `
        + t.toLocaleTimeString('zh-CN', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false });
    if (dateLabel !== lastDate) {
      html.push(`<div class="hd-date-separator"><span>${esc(dateLabel)}</span></div>`);
      lastDate = dateLabel;
    }

    const via = e.action === 'move' && (e.detail?.via || '来源未记录');
    const label = via ? '移动 · ' + via : (e.detail?.originalOpId ? e.detail.via+' · ' : '')+(ACTION_LABEL[e.action] || e.action || '操作');
    const cls = ACTION_LABEL[e.action] ? e.action : 'modify';
    const personAction = isPersonHistory(e);
    const personScope = personHistoryScope(e);
    const areaLabel = historyAreaLabel(e);
    const categoryLabel = personCategoryLabel(e);
    const placement = [
      e.person || '',
      e.weekday || '',
    ].filter(Boolean).map(value => esc(value)).join(' · ') || '—';
    let contentHtml = '';
    let positionHtml = '';
    if (e.action === 'move') {
      contentHtml = `<div class="hd-content-box">${esc(historyDisplayText(e.content, e) || '未填写内容')}</div>`;
      positionHtml = `<div class="hd-route" aria-label="从原位置移动到新位置">
        <div class="hd-route-point old" aria-label="原位置"><strong>${esc(e.fromLabel || '—')}</strong></div>
        <span class="hd-route-arrow" aria-hidden="true">→</span>
        <div class="hd-route-point new" aria-label="新位置"><strong>${esc(e.toLabel || '—')}</strong></div>
      </div>`;
    } else if (e.action === 'modify') {
      const old = historyDisplayText((e.detail && e.detail.old) || '', e);
      const nw = historyDisplayText((e.detail && e.detail.new) || '', e);
      contentHtml = `<div class="hd-route">
        <div class="hd-route-point old"><span>修改前</span><strong>${esc(old || '（空）')}</strong></div>
        <span class="hd-route-arrow" aria-hidden="true">→</span>
        <div class="hd-route-point new"><span>修改后</span><strong>${esc(nw || '（空）')}</strong></div>
      </div>`;
      positionHtml = `<div class="hd-place-box">${placement}</div>`;
    } else if (e.action === 'delete') {
      contentHtml = `<div class="hd-content-box old">${esc(historyDisplayText(e.content, e) || '（空内容）')}</div>`;
      positionHtml = `<div class="hd-place-box">${placement}</div>`;
    } else {
      contentHtml = `<div class="hd-content-box">${esc(historyDisplayText(e.content, e) || '未填写补充内容')}</div>`;
      positionHtml = `<div class="hd-place-box">${placement}</div>`;
    }

    let personDetailHtml = '';
    if (personAction) {
      if (e.action === 'renamePerson') {
        const oldName = (e.detail && e.detail.old) || String(e.content || '').split('→')[0].trim();
        const newName = (e.detail && e.detail.new) || String(e.content || '').split('→').slice(1).join('→').trim();
        personDetailHtml = `<div class="hd-detail-row hd-person-row">
          <span class="hd-detail-label">人员变更</span>
          <div class="hd-value"><div class="hd-route">
            <div class="hd-route-point old"><strong>${esc(oldName || '—')}</strong></div>
            <span class="hd-route-arrow" aria-hidden="true">→</span>
            <div class="hd-route-point new"><strong>${esc(newName || '—')}</strong></div>
          </div></div>
        </div>`;
      } else {
        personDetailHtml = `<div class="hd-detail-row hd-person-row">
          <span class="hd-detail-label">人员</span>
          <div class="hd-value"><div class="hd-content-box">${esc(e.content || e.person || '—')}</div></div>
        </div>`;
      }
    }

    const contextHtml = personAction
      ? `${personScope === 'week' ? `<strong>${esc(weekLabelOf(e.week))}</strong><i aria-hidden="true">·</i>` : ''}
         <strong class="hd-source-label">${esc(areaLabel)}</strong>
         ${categoryLabel ? `<i aria-hidden="true">·</i><span>${esc(categoryLabel)}</span>` : ''}`
      : `<strong>${esc(weekLabelOf(e.week))}</strong>
         <i aria-hidden="true">·</i>
         <strong>${esc(areaLabel || '未分组')}</strong>`;

    html.push(`<article class="hd-item${personAction ? ' hd-item-person' : ''}">
      <div class="hd-item-head">
        <span class="hd-user">${esc(e.user || '匿名')}</span>
        <div class="hd-context">
          ${contextHtml}
        </div>
        <div class="hd-action-meta">
          <span class="hd-tag ${cls}">${esc(label)}</span>
          <time class="hd-time">${esc(time)}</time>
        </div>
      </div>
      ${personAction ? personDetailHtml : `<div class="hd-detail-row">
          <span class="hd-detail-label">内容</span>
          <div class="hd-value">${contentHtml}${window.SchedulePointView?.history(e.releases)||''}</div>
        </div>
        <div class="hd-detail-row">
          <span class="hd-detail-label">位置</span>
          <div class="hd-value">${positionHtml}</div>
        </div>`}
    </article>`);
  });
  list.innerHTML = html.join('');
}
