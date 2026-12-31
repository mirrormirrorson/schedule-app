// ========================= 数据（本地+远程同步） =========================
const STORAGE_KEY = 'schedule_v4';
const OUTBOX_KEY = 'schedule_outbox_v1';
const CONFLICT_BACKUP_KEY = 'schedule_conflict_backup_v1';
let outboxActor = null;
let outboxTab = '';
const API_BASE = window.location.origin;
const COLORS = ['#4f46e5','#f59e0b','#10b981','#ef4444','#8b5cf6','#ec4899','#06b6d4','#f97316','#14b8a6','#a855f7','#eab308','#0ea5e9','#d946ef','#22c55e','#f43f5e','#6366f1'];
const DAY_NAMES = ['周一','周二','周三','周四','周五','周六','周日'];

let data = defaultData();
let serverUpdated = 0;
let serverRevision = 0;
let lastServerData = null;
let syncInFlight = false;
let syncRequested = false;
let syncRejected = false;
let groupSyncBlocked = false;
let syncRetryTimer = null;
let pendingHistoryEntries = [];
let inFlightHistoryEntries = [];
// Keep the exact submitted operation until its outcome is known. Further edits
// form a separate batch, even if the tab is reloaded before the acknowledgement.
let retryBatch = null;
let pollingTimer = null;
let saveStatusKind = 'loading';
let currentWeek = null; // 由 bootstrap.js 在全部功能脚本加载后初始化
let activeGroupId = null;
let weekActiveGroup = {}; // 记每周围活跃小组，切回来时恢复

// 选区
let sel = null;        // { r1, c1, r2, c2 }  主选区
let selAnchor = null;
let selDragging = false;
let activeCell = null;
let selExtra = new Set();  // Ctrl+点击追加的单元格 "r,c"

// 编辑
let editing = null;    // { personId, dateStr, el }

// 内部剪贴板
let clipData = null;   // { rows, cols, data, blockData, mask }；mask 保留 Ctrl 非连续选区

// 撤销/重做
let undoStack = [];
let redoStack = [];
const MAX_UNDO = 100;

// 填充柄
let fillDragging = false;
let fillStart = null;
let fillEnd = null;

function defaultData() {
  return {
    internalPeople: [],
    externalPeople: [],
    groups: [],
    conditionRules: [],
    schedules: {},
    timeOff: {},
  };
}

function setSaveStatus(kind, text) {
  saveStatusKind = kind;
  const el = document.getElementById('saveStatus');
  if (!el) return;
  const labels = {
    loading: '正在读取',
    saving: '正在保存',
    saved: '排班已保存',
    unsaved: '未保存',
    offline: '未保存（已存本机）',
    conflict: '存在冲突',
  };
  el.className = `save-status ${kind}`;
  el.querySelector('.save-status-text').textContent = text || labels[kind] || '保存状态';
  el.title = kind === 'saved'
    ? '修改已经写入服务器数据库'
    : '请保持页面打开，等待保存完成';
  if(kind==='saved'&&typeof refreshFeishuSyncStatus==='function')refreshFeishuSyncStatus();
}

// The account ID is not the DingTalk directory ID. A tab keeps its namespace
// on reload, and cannot clear a sibling's pending mutation on hide/unload.
function outboxStorageKey(prefix = OUTBOX_KEY) {
  return outboxActor ? prefix + ':' + encodeURIComponent(outboxActor.id) + ':' + outboxTab : null;
}

function canSendSync() {
  return window.ScheduleVirtualTutorial || Boolean(outboxActor && currentUser?.id === outboxActor.id
    && ensureScheduleIdentity() && (!retryBatch || retryBatch.actor?.id === outboxActor.id));
}

function readPersistentOutbox(key = outboxStorageKey()) {
  if (!key || !outboxActor) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(key));
    if (!raw || raw.version !== 1 || !raw.draftState || !raw.baseState) return null;
    if (raw.actorId && raw.actorId !== outboxActor.id) return null;
    if (raw.retryBatch && raw.retryBatch.actor?.id !== outboxActor.id) return null;
    const history = [...(raw.historyEntries || []), ...(raw.retryBatch?.historyEntries || [])];
    if (history.some(h => (h.actorId && h.actorId !== outboxActor.id) || (h.user && h.user !== outboxActor.name))) return null;
    if (key === OUTBOX_KEY && !raw.actorId && !raw.retryBatch) {
      // Pre-upgrade drafts had no account ID. Never guess from the last
      // selected login. Only a consistent history can identify a claimant.
      if (!history.length || !history.every(h => h.actorId || h.user)) return null;
      if (history.some(h => !h.actorId) &&
          !confirm('发现旧版以“' + outboxActor.name + '”保存的未提交草稿。确认是你本人填写并恢复吗？取消会保留原草稿。')) return null;
    }
    return raw;
  } catch (error) {
    return null;
  }
}

// Called only after identity-history has verified a directory selection or
// session. The initial anonymous state read cannot claim or replay a draft.
function resumeIdentityOutbox() {
  if (!currentUser?.id || !ensureScheduleIdentity() || window.ScheduleVirtualTutorial) return;
  if (outboxActor?.id === currentUser.id) return;
  if (outboxActor && hasPendingSync()) return;
  if (!outboxTab) {
    try {
      const tabKey = OUTBOX_KEY + ':tab';
      // A newly opened/duplicated tab may receive a copy of sessionStorage.
      const fresh = window.performance?.getEntriesByType('navigation')[0]?.type !== 'reload';
      outboxTab = (!fresh && sessionStorage.getItem(tabKey)) || newMutationId();
      sessionStorage.setItem(tabKey, outboxTab);
    } catch (_) { outboxTab = newMutationId(); }
  }
  outboxActor = { id: currentUser.id, name: currentUser.name };
  if (!lastServerData) return;
  if (restoreOwnedOutbox({...lastServerData, _revision:serverRevision, _updated:serverUpdated}, true)) {
    saveLocal();
    renderAll();
  }
  normalizePlaceholders();
  if (syncRequested && !syncRejected) requestSync();
}

// Only a page that is actually leaving (not hidden or cached for Back) can
// release its draft. Never offer another live tab's work as a recovery.
function closedDraftKey() {
  const prefix = OUTBOX_KEY + ':' + encodeURIComponent(outboxActor.id) + ':';
  let newest = 0, selected = null;
  for (let i = 0; i < localStorage.length; i++) {
    const mark = localStorage.key(i);
    if (!mark?.startsWith(prefix) || !mark.endsWith(':closed')) continue;
    const stamp = Number(localStorage.getItem(mark));
    if (stamp > newest) { selected = mark.slice(0, -7); newest = stamp; }
  }
  return selected;
}

function restoreOwnedOutbox(state, entering = false) {
  if (!canSendSync() || !outboxActor) return false;
  const own = readPersistentOutbox();
  if (own) {
    localStorage.removeItem(outboxStorageKey() + ':closed');
    restoreOutboxAgainstServer(state, own);
    return true;
  }
  if (!entering) return false;
  const detached = closedDraftKey();
  const source = detached || OUTBOX_KEY;
  const draft = readPersistentOutbox(source);
  if (!draft) return false;
  if (detached && (!confirm('上次关闭排班页时还有你未保存的修改。现在恢复吗？取消会保留草稿。')
      || !localStorage.getItem(source + ':closed'))) return false;
  // Another page may have claimed the draft while the prompt was open.
  if (!canSendSync() || localStorage.getItem(source) !== JSON.stringify(draft)) return false;
  localStorage.setItem(outboxStorageKey(), JSON.stringify({...draft, actorId: outboxActor.id}));
  localStorage.removeItem(source);
  if (detached) localStorage.removeItem(source + ':closed');
  restoreOutboxAgainstServer(state, draft);
  return true;
}

function writePersistentOutbox() {
  if (!lastServerData || !outboxActor) return;
  const draftState = editableSnapshot(data);
  const changes = buildPatches(lastServerData, draftState);
  const historyMap = new Map();
  [...pendingHistoryEntries, ...inFlightHistoryEntries].forEach(entry => {
    historyMap.set(entry.id || JSON.stringify(entry), cloneValue(entry));
  });
  const durableHistory = [...historyMap.values()];
  if (!changes.length && !durableHistory.length && !retryBatch) {
    clearPersistentOutbox();
    return;
  }
  localStorage.setItem(outboxStorageKey(), JSON.stringify({
    version: 1,
    pointScaleStart: globalThis.ScheduleRolloutConfig?.pointScaleStart,
    actorId: outboxActor.id,
    groupConflict: groupSyncBlocked,
    savedAt: new Date().toISOString(),
    baseRevision: serverRevision,
    baseState: editableSnapshot(lastServerData),
    draftState,
    retryBatch,
    historyEntries: durableHistory,
  }));
}

function clearPersistentOutbox() {
  if (outboxActor) {
    localStorage.removeItem(outboxStorageKey());
    localStorage.removeItem(outboxStorageKey() + ':closed');
  }
}

function hasPendingSync() {
  if (retryBatch || syncInFlight || syncRequested || pendingHistoryEntries.length || inFlightHistoryEntries.length) return true;
  if (lastServerData && buildPatches(lastServerData, data).length) return true;
  return Boolean(readPersistentOutbox());
}

// The outbox sends a net diff. Two moves of one order in that diff would
// hide the intermediate placement from the server, even with both audit rows.
function hasUnconfirmedOrderChange(changes) {
  if (syncRejected || window.ScheduleVirtualTutorial) return false;
  const pending = new Set();
  for (const row of [...inFlightHistoryEntries, ...pendingHistoryEntries]) {
    if (Array.isArray(row.orderIds)) for (const id of row.orderIds) pending.add(id);
  }
  if (!pending.size) return false;
  const byId = rows => new Map((Array.isArray(rows) ? rows : [])
    .filter(row => row?.orderId && pending.has(row.orderId)).map(row => [row.orderId, row]));
  return changes.some(({oldVal, newVal}) => {
    const before = byId(oldVal), after = byId(newVal);
    return before.size !== after.size || [...before].some(([id, entry]) => !valueEqual(entry, after.get(id)));
  });
}

function sanitizeServerPayload(raw) {
  const clean = cloneValue(raw || {});
  const revision = Number(clean._revision || 0);
  const updated = Number(clean._updated || 0);
  delete clean.history;
  delete clean.users;
  delete clean._updated;
  delete clean._revision;
  return { state: editableSnapshot(clean), revision, updated };
}

function readSnapshotAtPath(root, path) {
  let current = root;
  for (const key of path) {
    if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, key)) {
      return { exists: false };
    }
    current = current[key];
  }
  return { exists: true, value: cloneValue(current) };
}

function snapshotEqual(left, right) {
  return left.exists === right.exists && (!left.exists || valueEqual(left.value, right.value));
}

// Match a structured block across all its possible cells, so the source and
// destination of a move are resolved together. Legacy cells have no stable IDs.
function scheduleIndex(state) {
  const index = new Map();
  for (const [week, groups] of Object.entries(state.schedules || {})) {
    for (const [group, cells] of Object.entries(groups || {})) {
      for (const [cell, entries] of Object.entries(cells || {})) {
        const path = ['schedules', week, group, cell];
        if (!Array.isArray(entries) || entries.some(entry => !entry?.orderId)) {
          index.set('cell:' + JSON.stringify(path), { path, entries });
          continue;
        }
        for (const entry of entries) {
          const key = 'order:' + entry.orderId;
          if (index.has(key)) throw new Error('排班编号重复，请核对后重试');
          index.set(key, { path, entry });
        }
      }
    }
  }
  return index;
}

function mergeSchedules(merged, base, draft, conflicts, force) {
  const before = scheduleIndex(base), local = scheduleIndex(draft), remote = scheduleIndex(merged);
  const legacyCells = new Set();
  for (const index of [before, local, remote]) {
    for (const key of index.keys()) if (key.startsWith('cell:')) legacyCells.add(key.slice(5));
  }
  // A legacy or mixed cell is indivisible. Do not interpret changing its
  // representation as a separate deletion and insertion.
  if (legacyCells.size) {
    for (const [index, state] of [[before,base],[local,draft],[remote,merged]]) {
      for (const [key, item] of index) {
        if (key.startsWith('order:') && legacyCells.has(JSON.stringify(item.path))) index.delete(key);
      }
      for (const encoded of legacyCells) {
        const path = JSON.parse(encoded), cell = readSnapshotAtPath(state, path);
        if (cell.exists) index.set('cell:' + encoded, { path, entries: cell.value });
      }
    }
  }
  for (const key of new Set([...before.keys(), ...local.keys()])) {
    const old = before.get(key), mine = local.get(key), theirs = remote.get(key);
    if (valueEqual(old, mine) || valueEqual(theirs, mine)) continue;
    if (!valueEqual(old, theirs)) {
      conflicts.push({ path: (mine || old).path, previousPath: old?.path, orderId: (mine || old).entry?.orderId });
      if (!force) continue;
    }
    if (key.startsWith('cell:')) {
      applyPatchToData(merged, { path: (mine || old).path, after: makeSnapshot(!!mine, mine?.entries) });
      continue;
    }
    if (theirs) {
      const entries = readSnapshotAtPath(merged, theirs.path).value;
      const pos = entries.findIndex(item => item.orderId === theirs.entry.orderId);
      if (mine && valueEqual(mine.path, theirs.path)) {
        entries[pos] = mine.entry;
        applyPatchToData(merged, { path: theirs.path, after: makeSnapshot(true, entries) });
        continue;
      }
      entries.splice(pos, 1);
      applyPatchToData(merged, { path: theirs.path, after: makeSnapshot(!!entries.length, entries) });
    }
    if (mine) {
      const entries = readSnapshotAtPath(merged, mine.path).value || [];
      applyPatchToData(merged, { path: mine.path, after: makeSnapshot(true, [...entries, mine.entry]) });
    }
  }
}

function rebaseDraft(serverState, baseState, draftState, force = false) {
  const intended = buildPatches(baseState, draftState);
  const merged = cloneValue(serverState);
  const conflicts = [];
  if (intended.some(patch => patch.path[0] === 'schedules')) {
    mergeSchedules(merged, baseState, draftState, conflicts, force);
  }
  intended.forEach(patch => {
    if (patch.path[0] === 'schedules') return;
    const current = readSnapshotAtPath(merged, patch.path);
    if (snapshotEqual(current, patch.after)) return;
    if (!snapshotEqual(current, patch.before)) {
      conflicts.push({ path: patch.path, server: current, yours: patch.after });
      if (!force) return;
    }
    applyPatchToData(merged, patch);
  });
  return { intended, merged, conflicts };
}

function storeConflictBackup(state, conflicts) {
  try {
    if (!outboxActor) return;
    localStorage.setItem(outboxStorageKey(CONFLICT_BACKUP_KEY), JSON.stringify({
      savedAt: new Date().toISOString(),
      state: editableSnapshot(state),
      conflicts: conflicts || [],
    }));
  } catch (error) {}
}

// A previous build could create a draft with the four placeholder groups
// before its first successful read. Such a draft can replace the entire
// weekGroups map. Keep it intact for recovery, never offer to force it online.
function hasObsoleteGroupDraft(server, outbox) {
  if (outbox.groupConflict) return true;
  const placeholder = groups => Array.isArray(groups)
    && groups.map(group => group.id).join(',') === 'g1,g2,g3,g4';
  if (!server.groups?.length || placeholder(server.groups)) return false;
  const draft = outbox.draftState;
  if (placeholder(draft.groups)) return true;
  return Object.entries(draft.weekGroups || {}).some(([week, groups]) =>
    placeholder(groups) && !placeholder(server.weekGroups?.[week]));
}

function restoreOutboxAgainstServer(serverPayload, outbox) {
  const normalized = sanitizeServerPayload(serverPayload);
  let recoveredEdits = false;
  // A pre-upgrade draft may release a slot without the new confirmation.
  // Archive it, preserving its actor and baseline; never silently replay it.
  const cutoff = globalThis.ScheduleRolloutConfig?.pointScaleStart;
  const oldPoints = outbox && cutoff && cutoff !== outbox.pointScaleStart &&
    (outbox.retryBatch?.changes?.some(c => c.path?.[0] === 'schedules') ||
      !valueEqual(outbox.baseState?.schedules, outbox.draftState?.schedules));
  if (outbox && (oldPoints || hasObsoleteGroupDraft(normalized.state, outbox))) {
    // Copy first (including history and baseline). If storage is full, do not
    // clear or replace the only copy of a genuine edit.
    const recoveryKey = outboxStorageKey() + (oldPoints ? '_points_upgrade_' : '_group_conflict_') + (outbox.savedAt || Date.now());
    localStorage.setItem(recoveryKey, JSON.stringify(outbox));
    recoveredEdits = oldPoints || outbox.historyEntries?.length || buildPatches(outbox.baseState, outbox.draftState)
      .some(change => !['groups', 'weekGroups', 'weekGroupLocked'].includes(change.path[0]));
    clearPersistentOutbox();
    outbox = null;
    groupSyncBlocked = false;
    syncRejected = false;
    syncRequested = false;
    if (typeof toast === 'function') toast(recoveredEdits
      ? '已读取线上排班。冲突草稿已单独保留在本机，未提交，请联系管理员核对。'
      : '已恢复线上排班，旧分组已备份。');
  }
  serverRevision = normalized.revision;
  serverUpdated = normalized.updated;
  lastServerData = cloneValue(normalized.state);

  if (!outbox) {
    data = cloneValue(normalized.state);
    pendingHistoryEntries = [];
    if (recoveredEdits) setSaveStatus('conflict', '旧草稿已另存，未提交');
    else setSaveStatus('saved');
    return;
  }

  pendingHistoryEntries = Array.isArray(outbox.historyEntries)
    ? cloneValue(outbox.historyEntries)
    : [];
  if (outbox.retryBatch?.mutationId && Array.isArray(outbox.retryBatch.changes)
      && Array.isArray(outbox.retryBatch.historyEntries)) {
    retryBatch = outbox.retryBatch;
    inFlightHistoryEntries = retryBatch.historyEntries;
    const sent = new Set(inFlightHistoryEntries.map(h => h.id));
    pendingHistoryEntries = pendingHistoryEntries.filter(h => !sent.has(h.id));
    // The saved payload is replayed verbatim, not re-created against today's data.
    lastServerData = editableSnapshot(outbox.baseState);
    data = editableSnapshot(outbox.draftState);
    syncRequested = true;
    setSaveStatus('unsaved', '正在确认上次保存结果');
    return;
  }
  resolveDraft(normalized.state, outbox.baseState, outbox.draftState, pendingHistoryEntries);
}

function historyConflicts(entry, conflicts) {
  const cells = [[entry.personId, entry.date], [entry.fromPersonId,entry.fromDate], [entry.toPersonId,entry.toDate]]
    .filter(([person,date]) => person && date).map(([person,date]) => person + '_' + date);
  return conflicts.some(conflict => {
    if (conflict.orderId && entry.orderIds?.length) return entry.orderIds.includes(conflict.orderId);
    if (['schedules', 'timeOff'].includes(conflict.path[0])) {
      return [conflict.path, conflict.previousPath].some(path => path &&
        (path.length < 3 ? path[1] === entry.week : cells.includes(path.at(-1)) && (path[0] === 'timeOff' || !entry.groupId || path[2] === entry.groupId)));
    }
    return !cells.length;
  });
}

function resolveDraft(serverState, base, draft, history) {
  let { merged, conflicts } = rebaseDraft(serverState, base, draft);
  if (conflicts.length) {
    storeConflictBackup(draft, conflicts);
    const cells = conflicts.slice(0, 4).map(({path}) => {
      const key = path.at(-1);
      const person = [...(serverState.internalPeople || []), ...(serverState.externalPeople || [])]
        .find(p => key.startsWith(p.id + '_'));
      return person ? person.name + ' · ' + key.slice(-10) : key;
    });
    const mine = confirm('有 ' + conflicts.length + ' 处内容与同事的修改冲突：' + cells.join('、')
      + '\n\n只处理冲突项，其余修改会继续保存。\n确定：保留我的修改；取消：采用同事版本。');
    if (mine) merged = rebaseDraft(serverState, base, draft, true).merged;
    else history = history.filter(entry => !historyConflicts(entry, conflicts));
  }
  data = merged;
  pendingHistoryEntries = history;
  syncRequested = history.length > 0 || buildPatches(serverState, data).length > 0;
  writePersistentOutbox();
  setSaveStatus(syncRequested ? 'unsaved' : 'saved', syncRequested ? '正在保存其余修改' : '已采用服务器版本');
}

async function loadData() {
  const startedAt = serverRevision;
  setSaveStatus('loading');
  // Never use a cached or initial empty table as the server baseline. Read
  // the outbox only after the request, so a failed read cannot rewrite it.
  try {
    const res = await fetch(`${API_BASE}/api/state`, { cache: 'no-store' });
    const state = res.ok && await res.json();
    if (!isScheduleResponse(state)) {
      throw new Error('state load failed');
    }
    if (state._revision < serverRevision || syncInFlight || (startedAt !== serverRevision && state._revision === serverRevision)) {
      setSaveStatus(hasPendingSync() ? 'saving' : 'saved');
      return true;
    }
    if (outboxActor && !canSendSync()) return false;
    if (!restoreOwnedOutbox(state, !lastServerData)) restoreOutboxAgainstServer(state, null);
  } catch(e) {
    setSaveStatus('offline', '排班读取失败，请重试');
    return false;
  }
  saveLocal();

  // 修复历史上被 \u2424 占位符污染的数据
  if (canSendSync()) normalizePlaceholders();
  startPolling();
  if (syncRequested) setTimeout(requestSync, 0);
  return true;
}

function normalizePlaceholders() {
  let changed = false;
  const rep = s => {
    if (typeof s === 'string' && s.includes('\u2424')) {
      changed = true;
      return s.replace(/\u2424/g, '\n');
    }
    return s;
  };
  if (data.schedules) {
    Object.values(data.schedules).forEach(ws => {
      Object.values(ws).forEach(group => {
        Object.values(group).forEach(entries => {
          if (Array.isArray(entries)) {
            entries.forEach(e => {
              if (e && e.note !== undefined) e.note = rep(e.note);
            });
          }
        });
      });
    });
  }
  if (changed) saveData();
}

function saveData() {
  if (!lastServerData || !canSendSync()) return;
  saveLocal();
  setSaveStatus(navigator.onLine ? 'saving' : 'offline');
  writePersistentOutbox();
  requestSync();
}

function saveLocal() {
  // The cache is optional; a full cache must not turn a valid read into a failed one.
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (_) {}
}

const EDITABLE_ROOTS = [
  'internalPeople', 'externalPeople', 'groups', 'conditionRules',
  'personRadarFields', 'personRadarScores',
  'weekPeople', 'weekPeopleLocked', 'weekGroups', 'weekGroupLocked',
  'groupColors', 'schedules', 'timeOff', 'resolutions'
];

// Persist the server's ledger alongside the board, but never send it as an edit.
const POINT_LEDGER_ROOTS = ['compensations', 'orderFirstSavedAt', 'orderPlacement'];

function cloneValue(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function editableSnapshot(source) {
  const result = {};
  [...EDITABLE_ROOTS, ...POINT_LEDGER_ROOTS].forEach(key => {
    if (source && source[key] !== undefined) result[key] = cloneValue(source[key]);
  });
  return result;
}

function valueEqual(left, right) {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((value, index) => valueEqual(value, right[index]));
  }
  if (typeof left === 'object') {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every(key => Object.prototype.hasOwnProperty.call(right, key) && valueEqual(left[key], right[key]));
  }
  return false;
}

function makeSnapshot(exists, value) {
  return exists ? { exists: true, value: cloneValue(value) } : { exists: false };
}

// 对象递归到叶子，数组（包括单元格 entries）按一个原子值处理。
function buildPatches(beforeRoot, afterRoot) {
  const patches = [];
  function walk(beforeExists, before, afterExists, after, path) {
    if (beforeExists && afterExists && valueEqual(before, after)) return;
    const bothPlainObjects = beforeExists && afterExists
      && before && after
      && typeof before === 'object' && typeof after === 'object'
      && !Array.isArray(before) && !Array.isArray(after);
    if (bothPlainObjects) {
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      keys.forEach(key => {
        walk(
          Object.prototype.hasOwnProperty.call(before, key), before[key],
          Object.prototype.hasOwnProperty.call(after, key), after[key],
          path.concat(key)
        );
      });
      return;
    }
    patches.push({
      path,
      before: makeSnapshot(beforeExists, before),
      after: makeSnapshot(afterExists, after)
    });
  }
  const before = editableSnapshot(beforeRoot || {});
  const after = editableSnapshot(afterRoot || {});
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  keys.forEach(key => {
    if (!EDITABLE_ROOTS.includes(key)) return;
    walk(
      Object.prototype.hasOwnProperty.call(before, key), before[key],
      Object.prototype.hasOwnProperty.call(after, key), after[key],
      [key]
    );
  });
  return patches;
}

function applyPatchToData(target, patch) {
  let current = target;
  for (let index = 0; index < patch.path.length - 1; index++) {
    const key = patch.path[index];
    if (!current[key] || typeof current[key] !== 'object' || Array.isArray(current[key])) current[key] = {};
    current = current[key];
  }
  const leaf = patch.path[patch.path.length - 1];
  if (patch.after.exists) current[leaf] = cloneValue(patch.after.value);
  else delete current[leaf];
}

function newMutationId() {
  if (window.crypto && window.crypto.randomUUID) return `m_${window.crypto.randomUUID()}`;
  return `m_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function requestSync() {
  if (!lastServerData || !canSendSync()) return;
  if (groupSyncBlocked) {
    writePersistentOutbox();
    setSaveStatus('conflict', '分组冲突，草稿已保留，请刷新');
    return;
  }
  syncRejected = false;
  syncRequested = true;
  writePersistentOutbox();
  setSaveStatus(navigator.onLine ? 'saving' : 'offline');
  if (syncRetryTimer) {
    clearTimeout(syncRetryTimer);
    syncRetryTimer = null;
  }
  drainSyncQueue();
}

function handleSyncConflict(payload, sentHistory) {
  const server = sanitizeServerPayload(payload.state);
  const base = lastServerData;
  serverRevision = server.revision;
  serverUpdated = server.updated;
  lastServerData = server.state;
  resolveDraft(server.state, base, data, sentHistory.concat(pendingHistoryEntries));
  saveLocal();
  if (!editing) renderAll();
}

function handleDeniedWeeks(payload, sentHistory) {
  const denied = new Set(payload.deniedWeeks.map(String));
  const base = lastServerData;
  const draft = editableSnapshot(data);
  // A cross-week move is one operation. Rolling back just its destination
  // would turn a rejected move into a deletion from the open week.
  const original = scheduleIndex(base), local = scheduleIndex(draft);
  const moved = new Set();
  for (const [key, before] of original) {
    const after = local.get(key);
    if (!before.entry || !after || denied.has(before.path[1]) === denied.has(after.path[1])) continue;
    const id = before.entry.orderId;
    moved.add(id);
    if (denied.has(after.path[1])) {
      const entries = readSnapshotAtPath(draft, before.path).value || [];
      applyPatchToData(draft, { path: before.path, after: makeSnapshot(true, [...entries, before.entry]) });
    } else {
      const entries = readSnapshotAtPath(draft, after.path).value.filter(entry => entry.orderId !== id);
      applyPatchToData(draft, { path: after.path, after: makeSnapshot(!!entries.length, entries) });
    }
  }
  // Undo the denied edits and their automatic week snapshots against the
  // *old* baseline, then replay only our remaining work over the new state.
  for (const root of ['schedules', 'timeOff', 'weekPeople', 'weekPeopleLocked', 'weekGroups', 'weekGroupLocked']) {
    for (const week of denied) {
      const path = [root, week];
      const prior = readSnapshotAtPath(base, path);
      if (prior.exists || draft[root]?.[week] !== undefined) applyPatchToData(draft, { path, after: prior });
    }
    if (!base[root] && draft[root] && !Object.keys(draft[root]).length) delete draft[root];
  }
  const history = sentHistory.concat(pendingHistoryEntries).filter(entry =>
    !denied.has(entry.week) && !entry.orderIds?.some(id => moved.has(id)));
  const server = sanitizeServerPayload(payload.state);
  serverRevision = server.revision;
  serverUpdated = server.updated;
  lastServerData = server.state;
  inFlightHistoryEntries = [];
  resolveDraft(server.state, base, draft, history);
}

async function drainSyncQueue() {
  if (syncInFlight || !lastServerData || syncRejected || !canSendSync()) return;
  syncInFlight = true;
  setSaveStatus('saving');
  try {
    while (syncRequested && canSendSync()) {
      syncRequested = false;
      if (!retryBatch) {
        const changes = buildPatches(lastServerData, data);
        if (!changes.length && !pendingHistoryEntries.length) {
          clearPersistentOutbox();
          setSaveStatus('saved');
          continue;
        }
        retryBatch = {
          pointScaleStart: globalThis.ScheduleRolloutConfig?.pointScaleStart,
          mutationId: newMutationId(), changes, historyEntries: pendingHistoryEntries.splice(0),
          actor: typeof currentUser !== 'undefined' && currentUser
            ? { id: currentUser.id, name: currentUser.name } : null
        };
      }
      const sentData = editableSnapshot(lastServerData);
      for (const patch of retryBatch.changes) applyPatchToData(sentData, patch);
      const sentHistory = retryBatch.historyEntries;
      inFlightHistoryEntries = sentHistory;
      writePersistentOutbox();
      const res = await fetch(`${API_BASE}/api/state/patch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retryBatch)
      });
      const payload = await res.json().catch(() => null) || {};
      if (!canSendSync()) return; // keep the original batch under its original identity
      // 5xx, timeouts and a truncated response may follow a successful commit.
      const failed = !res.ok || !isScheduleResponse(payload.state);
      if (failed && (res.status >= 500 || res.ok || [408,429].includes(res.status))) {
        const error = new Error('保存结果未确认');
        error.httpStatus = res.status;
        throw error;
      }
      if (payload.state && (!isScheduleResponse(payload.state) || payload.state._revision < serverRevision)) {
        throw new Error('保存回执不完整或版本过旧');
      }
      retryBatch = null;
      if (res.status === 409) {
        inFlightHistoryEntries = [];
        if (payload.error === 'schedule_group_conflict' || !payload.state) {
          pendingHistoryEntries = sentHistory.concat(pendingHistoryEntries);
          syncRejected = true;
          syncRequested = false;
          groupSyncBlocked = true;
          writePersistentOutbox();
          setSaveStatus('conflict', '分组冲突，草稿已保留，请刷新');
          toast('排班分组已变更。已暂停提交并保留本机草稿，请刷新读取线上排班，联系管理员核对草稿。');
          return;
        }
        await handleSyncConflict(payload, sentHistory);
        continue;
      }
      if (res.status === 403 && payload.error === 'future schedule permission denied'
          && payload.state && Array.isArray(payload.deniedWeeks) && payload.deniedWeeks.length) {
        handleDeniedWeeks(payload, sentHistory);
        updateDeniedPermissions(payload.user);
        saveLocal();
        if (!editing) renderAll();
        toast('还未进入排班时间，请于周一下午 2:00 后再填写');
        if (!syncRequested) setSaveStatus('saved', '未到时间的修改已撤回');
        continue;
      }
      if (res.status === 403 && payload.error === 'radar permission denied') {
        inFlightHistoryEntries = [];
        pendingHistoryEntries = sentHistory.concat(pendingHistoryEntries);
        const deniedRoots = new Set(Array.isArray(payload.deniedRoots) ? payload.deniedRoots : []);
        deniedRoots.forEach(root => {
          if (!lastServerData || !Object.prototype.hasOwnProperty.call(lastServerData, root)) delete data[root];
          else data[root] = cloneValue(lastServerData[root]);
        });
        updateDeniedPermissions(payload.user);
        saveLocal();
        if (!editing) renderAll();
        if (typeof renderManageTab === 'function') renderManageTab();
        toast('权限已变更，未授权的雷达修改没有保存');
        syncRequested = pendingHistoryEntries.length > 0
          || (lastServerData && buildPatches(lastServerData, data).length > 0);
        if (!syncRequested) {
          clearPersistentOutbox();
          setSaveStatus('saved', '未授权修改已撤回');
        } else {
          writePersistentOutbox();
        }
        continue;
      }
      if (!res.ok || !payload.state) {
        pendingHistoryEntries = sentHistory.concat(pendingHistoryEntries);
        inFlightHistoryEntries = [];
        const error=new Error(payload.error || '保存请求未通过');error.httpStatus=res.status;error.rejected=res.status>=400&&res.status<500;throw error;
      }
      inFlightHistoryEntries = [];

      const latestLocal = editableSnapshot(data);
      const unsentChanges = buildPatches(sentData, latestLocal);
      const serverState = editableSnapshot(payload.state);
      const remoteChanges = buildPatches(sentData, serverState);
      const ledgerChanged = !valueEqual(data.compensations, serverState.compensations);
      lastServerData = cloneValue(serverState);
      if (unsentChanges.length && remoteChanges.length) {
        resolveDraft(serverState, sentData, latestLocal, pendingHistoryEntries);
      } else {
        data = unsentChanges.length ? latestLocal : cloneValue(serverState);
      }
      for (const key of POINT_LEDGER_ROOTS) {
        if (serverState[key] === undefined) delete data[key];
        else data[key] = cloneValue(serverState[key]);
      }
      serverRevision = Number(payload.state._revision || serverRevision);
      serverUpdated = Number(payload.state._updated || Date.now());
      saveLocal();

      if ((remoteChanges.length || ledgerChanged) && !editing) renderAll();
      if (buildPatches(serverState, data).length || pendingHistoryEntries.length) {
        syncRequested = true;
        writePersistentOutbox();
      } else {
        clearPersistentOutbox();
        setSaveStatus('saved');
      }
    }
  } catch (error) {
    if(error.rejected){syncRejected=true;syncRequested=false;writePersistentOutbox();setSaveStatus('unsaved','保存未通过（已保留本机）');toast('保存未通过：'+error.message+'。已停止自动重试，修改仍在本机。');return;}
    toast(error.httpStatus?'保存服务异常（'+error.httpStatus+'），修改已保存在本机，正在重试':'网络异常，修改已保存在本机，正在重试');
    writePersistentOutbox();
    setSaveStatus('offline');
    syncRequested = true;
    syncRetryTimer = setTimeout(() => {
      syncRetryTimer = null;
      drainSyncQueue();
    }, 3000);
  } finally {
    syncInFlight = false;
    if (!retryBatch && !syncRejected && !syncRequested && !pendingHistoryEntries.length
      && lastServerData && !buildPatches(lastServerData, data).length) {
      clearPersistentOutbox();
      setSaveStatus('saved');
    }
    if (!syncRejected && syncRequested && !syncRetryTimer && canSendSync()) drainSyncQueue();
  }
}

function updateDeniedPermissions(user) {
  if (typeof currentUser === 'undefined' || !currentUser) return;
  const verified = user?.id === currentUser.id ? user : null;
  currentUser.isPermissionAdmin = Boolean(verified?.isPermissionAdmin);
  currentUser.permissions = verified?.permissions || { canScoreRadar: false, canManageRadarFields: false };
  if (typeof renderGreeting === 'function') renderGreeting();
}

function isScheduleResponse(state) {
  return !!state && Array.isArray(state.groups) && Array.isArray(state.internalPeople)
    && !!state.schedules && typeof state.schedules === 'object' && !Array.isArray(state.schedules)
    && Number.isSafeInteger(state._revision) && state._revision >= 0;
}

function expandScheduleUpdate(reply, baseline) {
  if (!Array.isArray(reply?.delta)) return reply;
  if (reply.from !== baseline || !(reply._revision > baseline)) return null;
  const next = editableSnapshot(lastServerData);
  for (const patch of reply.delta) {
    if (!Array.isArray(patch?.path) || ![...EDITABLE_ROOTS, ...POINT_LEDGER_ROOTS].includes(patch.path[0])
        || patch.path.some(key => typeof key !== 'string' || !key || ['__proto__','prototype','constructor'].includes(key))
        || typeof patch.after?.exists !== 'boolean' || (patch.after.exists && !Object.hasOwn(patch.after, 'value'))) return null;
    applyPatchToData(next, patch);
  }
  return {...next, _revision: reply._revision, _updated: reply._updated};
}

function startPolling() {
  if (pollingTimer) clearInterval(pollingTimer);
  let pingInFlight=false;
  pollingTimer = setInterval(async () => {
    if(document.hidden||pingInFlight)return;
    pingInFlight=true;
    try {
      const res = await fetch(`${API_BASE}/api/ping`);
      if (res.ok) {
        const { _updated, _revision } = await res.json();
        if (saveStatusKind === 'offline' && !hasPendingSync()) setSaveStatus('saved');
        if (_revision > serverRevision && !hasPendingSync()) {
          const baseline = serverRevision;
          const response = await fetch(`${API_BASE}/api/state?since=${baseline}`, {cache:'no-store'});
          const update = response.ok && await response.json();
          if (!update || baseline !== serverRevision || hasPendingSync()) return;
          let fresh = expandScheduleUpdate(update, baseline);
          if (!isScheduleResponse(fresh) && Array.isArray(update.delta)) {
            const full = await fetch(`${API_BASE}/api/state`, {cache:'no-store'});
            fresh = full.ok && await full.json();
          }
          if (isScheduleResponse(fresh) && fresh._revision >= _revision && baseline === serverRevision && !hasPendingSync()) {
            restoreOutboxAgainstServer(fresh, null);
            saveLocal();
            renderAll();
            if (syncRequested) requestSync();
          }
        }
      }
    } catch(e) {
      if (hasPendingSync()) setSaveStatus('offline');
    } finally {pingInFlight=false;}
  }, 3000);
}

window.addEventListener('online', () => {
  if (lastServerData && hasPendingSync()&&!syncRejected) {
    setSaveStatus('saving');
    requestSync();
  }
});

window.addEventListener('offline', () => {
  if (lastServerData && hasPendingSync()) setSaveStatus('offline');
});

window.addEventListener('beforeunload', event => {
  if (!lastServerData || !hasPendingSync()) return;
  writePersistentOutbox();
  event.preventDefault();
  event.returnValue = '';
});

window.addEventListener('pagehide', event => {
  if (event.persisted || !outboxActor) return;
  const key = outboxStorageKey();
  if (localStorage.getItem(key)) localStorage.setItem(key + ':closed', String(Date.now()));
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && hasPendingSync()) writePersistentOutbox();
});
