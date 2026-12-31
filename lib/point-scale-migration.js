'use strict';

const domain = require('../public/js/schedule-domain');
const points = require('../public/js/schedule-points');
const rules = new Map(require('../public/js/score-rules').map(rule => [rule.id, rule]));

// Reprice the live schedule, not audit snapshots. Copy only the paths that
// change so a dry run cannot affect the store or a subsequent commit.
function migratePointScale(state, cutoff = '2026-12-14') {
  if (domain.date(cutoff) !== cutoff) throw Error('无效调分起始日期');
  const tasks = [...domain.tasks(state).values()]
    .filter(({entry, start}) => entry.schemaVersion === 2 && start >= cutoff);
  const summary = {orders:tasks.length, changedOrders:0, edit:0, shoot:0, revision:0,
    manual:0, catalog:0, unchanged:0, retired:0};
  const issues = [];
  const next = {...state};

  function replace(task, entry) {
    const {week, group, personId, date, index} = task;
    if (next.schedules === state.schedules) next.schedules = {...state.schedules};
    const key = personId + '_' + date;
    let from = state.schedules, to = next.schedules;
    for (const name of [week, group, key]) {
      if (to[name] === from[name]) to[name] = Array.isArray(from[name]) ? [...from[name]] : {...from[name]};
      from = from[name];
      to = to[name];
    }
    to[index] = entry;
    summary.changedOrders++;
  }

  // Process initial edits first: a revision can precede its initial order in
  // storage, but must still refer to the same active SKU after migration.
  tasks.sort((a,b) => Number(a.entry.taskType === '修改') - Number(b.entry.taskType === '修改'));
  for (const task of tasks) {
    const {entry} = task;
    const items = entry.items.map(item => {
      const skip = reason => {
        issues.push({orderId:entry.orderId, itemId:item.id, reason});
        return item;
      };
      const type = entry.taskType;
      const asset = item.videoId && next.videoCatalog?.[item.videoId];
      if (item.manualScore || item.reviewedPoints != null ||
          (type === '剪辑' && (asset?.manualScore || asset?.reviewedPoints != null))) {
        summary.manual++;
        return item;
      }
      if (item.productionType !== type) return skip('明细与排班类型不一致');
      if (type === '修改') {
        const hours = Number(item.expectedHours);
        if (!Number.isFinite(hours) || hours <= 0) return skip('缺少有效预计工时');
        const score = points.itemPoints(item);
        const ruleId = asset && rules.get(item.ruleId)?.retired && asset.ruleId === item.ruleId+'-v2'
          ? asset.ruleId : item.ruleId;
        if (item.score === score && item.ruleId === ruleId) { summary.unchanged++; return item; }
        summary.revision++;
        return {...item, score, ruleId};
      }
      if (type !== '剪辑' && type !== '拍摄') return skip('未识别的排班类型');
      // Original D/E SKUs are retired snapshots (3/1.5), not today's D/E.
      // Resolve by product ID rather than grade or multiplying the saved score.
      const old = rules.get(item.ruleId);
      const rule = old?.retired ? rules.get(old.id+'-v2') : old;
      if (!rule || rule.retired || (type === '拍摄') !== (rule.productType === '拍摄') ||
          (item.productType && item.productType !== rule.productType)) return skip('无对应现行 SKU');
      if (type === '剪辑' && asset) {
        if ((asset.initialOrderId && asset.initialOrderId !== entry.orderId) ||
            (asset.initialItemId && asset.initialItemId !== item.id)) return skip('视频目录初稿归属不一致');
        if (asset.initialPoints !== rule.score || asset.initialGrade !== rule.grade || asset.ruleId !== rule.id) {
          if (next.videoCatalog === state.videoCatalog) next.videoCatalog = {...state.videoCatalog};
          next.videoCatalog[item.videoId] = {...asset, initialPoints:rule.score, initialGrade:rule.grade, ruleId:rule.id};
          summary.catalog++;
        }
      }
      if (item.score === rule.score && item.grade === rule.grade && item.ruleId === rule.id) {
        summary.unchanged++;
        return item;
      }
      if (old.retired) summary.retired++;
      if (type === '剪辑') summary.edit++;
      else summary.shoot++;
      return {...item, ruleId:rule.id, grade:rule.grade, score:rule.score};
    });
    if (items.some((item,i) => item !== entry.items[i])) replace(task, {...entry, items});
  }
  const changed = summary.changedOrders > 0 || summary.catalog > 0;
  return {state:changed ? next : state, changed, summary, issues};
}

module.exports = {migratePointScale};
