'use strict';

const {randomUUID} = require('node:crypto');
const domain = require('../public/js/schedule-domain');
const scoring = require('../public/js/schedule-points');

const {isDeepStrictEqual} = require('node:util');
const protectedRoots = new Set(['orderFirstSavedAt', 'compensations', 'orderPlacement']);

function reject(message) {
  throw Object.assign(new Error(message), {scheduleValidation:true});
}

function put(after, applied, root, key, value) {
  if (typeof key !== 'string' || !key || key.length > 200 ||
      ['__proto__', 'prototype', 'constructor'].includes(key)) {
    reject('排班标识无效，请刷新后重试');
  }
  const map = after[root] ||= {};
  if (value == null) delete map[key];
  else map[key] = value;
  applied.push({path:[root,key], after:value == null ? {exists:false} : {exists:true,value}});
}

// Track only work changed by this save. For imported orders the previous
// creation time is the best available evidence; an undo must not restart it.
function updateClocks(before, after, previous, current, applied, now) {
  for (const [id, task] of current) {
    if (task.entry.schemaVersion !== 2 || previous.has(id) || Object.hasOwn(before.orderFirstSavedAt || {}, id)) continue;
    put(after, applied, 'orderFirstSavedAt', id, now.toISOString());
  }
  for (const [id, task] of previous) {
    if (task.entry.schemaVersion !== 2 || current.has(id) || Object.hasOwn(before.orderFirstSavedAt || {}, id)) continue;
    const first = Date.parse(task.entry.createdAt);
    // Unknown legacy dates must never create a new grace period on restore.
    put(after, applied, 'orderFirstSavedAt', id, new Date(Number.isFinite(first) ? first : 0).toISOString());
  }
}

function rowFor(entries, task, release, actor, mutationId) {
  const row = entries.find(e => Array.isArray(e.orderIds) && e.orderIds.includes(release.orderId))
    || entries.find(e => e.voidedInitial?.orderId === release.orderId)
    || entries.find(e => !e.orderIds && (e.fromPersonId || e.personId) === task.personId && (e.fromDate || e.date) === task.date);
  if (row) return row;
  const generated = {
    id:'h_' + randomUUID(), ts:release.createdAt, opId:mutationId, user:actor?.name || '未记录',
    actorId:actor?.id || null, action:release.action, person:task.personName, personId:task.personId,
    date:task.date, groupId:task.group, week:task.week, orderIds:[release.orderId],
    content:task.entry.note || task.entry.projectName || '',
  };
  entries.push(generated);
  return generated;
}

function footprint(task) {
  if (!task) return null;
  return JSON.stringify([task.personId, task.start, task.end, task.external, task.entry.projectId,
    task.entry.items.map(i => [i.id, i.videoId, scoring.itemPoints(i)]).sort()]);
}

const reviewed = receipt => receipt && (receipt.reviewedPoints != null || receipt.reviewedAt);
const placementOf = (state, id) => state.orderPlacement?.[id] || null;
const receiptOf = (state, id) => state.compensations?.[id] || null;

function setPlacement(before, after, applied, id, value) {
  if (!isDeepStrictEqual(placementOf(before, id), value)) put(after, applied, 'orderPlacement', id, value);
}

// An undo reverses the actual server change, not a new move made at today's
// time. Only the original actor, exact endpoints and unmodified slips qualify.
function restore(row, id, context) {
  const {history, previous, current, before, after, applied, now} = context;
  const via = row.detail?.via || row.via;
  const originalId = row.detail?.originalOpId || row.originalOpId;
  const undo = via === '撤销';
  if (!originalId || (!undo && via !== '重做')) return false;
  const from = undo ? 'after' : 'before', to = undo ? 'before' : 'after';
  const old = previous.get(id), next = current.get(id);
  const original = history.find(entry => entry.opId === originalId && entry.user === row.user &&
    entry.actorId === row.actorId && entry.placementChanges?.some(change => change.orderId === id));
  if (!original) return false;
  const proof = original.placementChanges.find(change => change.orderId === id);
  if (proof[from].location !== footprint(old) || proof[to].location !== footprint(next) ||
      !isDeepStrictEqual(placementOf(before, id), proof[from].placement)) {
    reject('该单位置或计时已变化，请刷新后重新核对');
  }
  let difference = 0;
  for (const effect of proof.receipts) {
    const live = receiptOf(before, effect.id);
    if (reviewed(live)) reject('补偿已核分，请联系管理员复核后再调整');
    if (!isDeepStrictEqual(live, effect[from])) reject('补偿已变化，请刷新后重新核对');
    difference += (effect[to]?.points || 0) - (live?.points || 0);
    put(after, applied, 'compensations', effect.id, effect[to]);
  }
  setPlacement(before, after, applied, id, proof[to].placement);
  const release = original.releases?.find(r => r.orderId === id);
  if (release) {
    const reason = via + '原操作，' + (difference ? '补偿合计' + (difference > 0 ? '增加 ' : '减少 ') +
      Math.abs(difference) + ' 分' : '补偿合计不变');
    (row.releases ||= []).push({...release, reversed:undo, replay:via, eligible:false, points:0,
      reason, withdrawals:[], merged:null, opId:row.opId, createdAt:now.toISOString()});
  }
  return true;
}

function reconcile(before, after, {applied, historyEntries = [], history = [], actor, mutationId, now = new Date(), replacement = false}) {
  if (!applied.some(change => change.path[0] === 'schedules')) return historyEntries;
  const previous = domain.tasks(before), current = domain.tasks(after);
  const plans = scoring.plan(before, after, now, previous, current);
  if (replacement && plans.some(p => p.release)) reject('请刷新页面后通过排班单取消或移动，避免遗漏补偿记录');
  for (const key of protectedRoots) {
    if (before[key] && before[key] === after[key]) after[key] = {...before[key]};
  }
  updateClocks(before, after, previous, current, applied, now);
  const restored = new Set();
  for (const row of historyEntries) {
    if (!Array.isArray(row.orderIds)) continue;
    for (const id of row.orderIds) {
      if (!restored.has(id) && restore(row, id, {history, previous, current, before, after, applied, now})) restored.add(id);
    }
  }
  for (const plan of plans) {
    const {id, placement, release, receipt, changes, locked} = plan;
    if (restored.has(id)) continue;
    if (locked) reject('补偿已核分，请联系管理员复核后再调整');
    const task = previous.get(id);
    const row = rowFor(historyEntries, task, release || {orderId:id, action:'move', createdAt:now.toISOString()}, actor, mutationId);
    const stamp = {actor:actor?.name || row.user || '未记录', actorId:actor?.id || row.actorId || null,
      opId:row.opId || mutationId};
    setPlacement(before, after, applied, id, placement);
    if (receipt) {
      const key = receipt.id || 'comp_' + randomUUID();
      changes.set(key, {...receipt, id:key, reviewedPoints:null, ...stamp});
      release.id = key;
    }
    const receipts = [];
    for (const [key, value] of changes) {
      receipts.push({id:key, before:receiptOf(before, key), after:value});
      put(after, applied, 'compensations', key, value);
    }
    // Keep the inverse for this one block, not a copy of the schedule.
    (row.placementChanges ||= []).push({orderId:id, receipts,
      before:{location:footprint(task), placement:placementOf(before, id)},
      after:{location:footprint(current.get(id)), placement}});
    if (release) {
      (row.releases ||= []).push({...release, ...stamp, items:task.entry.items.map(item => ({
        id:item.id, videoId:item.videoId, videoName:item.videoName, score:scoring.itemPoints(item),
        ruleId:item.ruleId, grade:item.grade, expectedHours:item.expectedHours, shootingQuantity:item.shootingQuantity,
      }))});
    }
  }
  return historyEntries;
}

function protectReplacement(before, after, now) {
  for (const key of protectedRoots) {
    if (before[key] === undefined) delete after[key];
    else after[key] = {...before[key]};
  }
  reconcile(before, after, {applied:[{path:['schedules']}], now, replacement:true});
}

module.exports = {protectedRoots, reconcile, protectReplacement};
