'use strict';
const {summarizeEfficiency, TABLES} = require('./feishu-efficiency');
const {reconcileCatalog} = require('./video-catalog');
const {frozenMonth} = require('./ledger-policy');
const {titleKey, fullName, shanghaiToday} = require('../public/js/schedule-domain');

const DATE = '绩效归属日期';
const FIELDS = ['汇总ID', DATE, '执行人', '需求大类', '视频名称', '积分',
  '拍摄或剪辑时间', '预计完成时间', '视频条数', '第几次修改'];
const problem = (status, message) => Object.assign(new Error(message), {status});
function text(value) {
  if (Array.isArray(value)) return value.map(text).join('');
  if (value && typeof value === 'object') return text(value.text ?? value.name ?? value.value);
  return String(value ?? '');
}
function number(value) {
  const raw = text(value).trim();
  if (!raw) return null;
  if (!Number.isFinite(Number(raw))) throw problem(502, '飞书绩效数值格式异常，请核对字段后重试');
  return Number(raw);
}
function date(value) {
  const raw = text(value).trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}(?: |$)/.test(raw)) return raw.slice(0, 10);
  const ms = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(ms)) throw problem(502, '飞书绩效日期格式异常，请核对字段后重试');
  return shanghaiToday(ms);
}

async function readMonth(api, month) {
  const [year, m] = month.split('-').map(Number);
  // Date filters only support strict comparisons. Use the previous day and
  // next month in Beijing time; additionally check the returned dates locally.
  const boundary = (operator, day) => ({field_name: DATE, operator, value: ['ExactDate', String(day)]});
  const body = {field_names: FIELDS, automatic_fields: false, filter: {conjunction: 'and', conditions: [
    boundary('isGreater', Date.UTC(year, m - 1, 0, -8)),
    boundary('isLess', Date.UTC(year, m, 1, -8))
  ]}};
  const rows = [], tokens = new Set(), records = new Set();
  const incomplete = () => problem(502, '飞书绩效分页不完整或重复，请稍后重新核对');
  let token, total;
  do {
    const query = new URLSearchParams({page_size: '500'});
    if (token) query.set('page_token', token);
    const page = await api.call(TABLES.performance, 'records/search?' + query, {method: 'POST', body});
    if (page?.total === 0 && page.has_more === false && page.items == null && !token) return [];
    if (!Array.isArray(page?.items) || typeof page.has_more !== 'boolean') throw incomplete();
    if (Number.isInteger(page.total)) {
      if (total !== undefined && total !== page.total) throw incomplete();
      total = page.total;
    }
    for (const item of page.items) {
      const {record_id: record, fields} = item || {};
      if (!record || records.has(record) || !fields || typeof fields !== 'object' || Array.isArray(fields)) throw incomplete();
      records.add(record);
      const accountingDate = date(fields[DATE]);
      if (!accountingDate) throw incomplete();
      if (accountingDate.slice(0, 7) !== month) continue;
      const id=text(fields['汇总ID']).trim(),videoName=text(fields['视频名称']).trim();
      const compensation=id.startsWith('compensation:') && videoName.startsWith('【档期补偿】');
      rows.push({
        id, accountingDate,
        teacher: fullName(text(fields['执行人'])), type: text(fields['需求大类']).trim() || (compensation?'补偿':''),
        videoName, points: number(fields['积分']),
        start: date(fields['拍摄或剪辑时间']), end: date(fields['预计完成时间']),
        quantity: number(fields['视频条数']), revisionNumber: number(fields['第几次修改'])
      });
    }
    if (!page.has_more) break;
    token = page.page_token;
    if (typeof token !== 'string' || !token.trim() || tokens.has(token) || !page.items.length || tokens.size >= 200) throw incomplete();
    tokens.add(token);
  } while (token);
  if (total !== undefined && records.size !== total) throw incomplete();
  return rows;
}

function differences(local, remote) {
  const diff = [];
  const compare = (name, a, b) => {
    if (a !== b) diff.push(name + '：排班 ' + (text(a) || '空') + ' / 飞书 ' + (text(b) || '空'));
  };
  compare('执行人', local.teacher, remote.teacher);
  compare('类型', local.type, remote.type);
  if (titleKey(local.videoName) !== titleKey(remote.videoName)) compare('视频名称', local.videoName, remote.videoName);
  compare('归属日期', local.accountingDate, remote.accountingDate);
  compare('开始', local.start, remote.start);
  compare('结束', local.end, remote.end);
  compare('条数', local.quantity, remote.quantity);
  if (local.type === '修改') compare('修改序号', local.revisionNumber, remote.revisionNumber);
  return diff.join('；');
}

async function auditPerformance({snapshot, sync, month, now = new Date()}) {
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) throw problem(400, '请选择有效的核对月份');
  if (typeof sync?.api?.call !== 'function') throw problem(503, '当前未配置飞书绩效读取服务');
  if (!snapshot?.schedules || !Array.isArray(snapshot.internalPeople)) throw problem(503, '排班数据尚未就绪，请稍后重试');

  // Never call observe()/flush(): audit must not change the queue, revision
  // numbers, local catalog or frozen ledger. Derive expected rows afresh.
  const state = sync.state || {};
  const people = [...(state.knownInternalPeople || []), ...snapshot.internalPeople];
  const source = {...snapshot, internalPeople: [...new Map(people.map(p => [p.id, p])).values()]};
  const catalog = reconcileCatalog(snapshot.videoCatalog || state.videos || {}, source);
  const rows = Object.values(summarizeEfficiency(source, catalog)).filter(row => row.modelVersion >= 3);
  const frozen = frozenMonth(month, now);
  const changes = new Map();
  for (const [id, affected] of Object.entries(state.frozenChanges || {})) {
    if (affected === month && frozen) changes.set(id, state.ledgerRows?.[id]);
  }
  const expected = new Map();
  for (const row of rows) {
    const old = state.ledgerRows?.[row.key];
    if (old && old.month !== row.month && frozenMonth(old.month, now)) {
      if (old.month === month) changes.set(row.key, old);
      // Re-dating a closed revision must not create a second award this month.
      if (row.type === '修改') continue;
    }
    if (row.month === month) expected.set(row.key, row);
  }
  const remote = await readMonth(sync.api, month);
  const counts = {missing: 0, extra: 0, duplicate: 0, pending: 0, pointsMismatch: 0,
    detailsMismatch: 0, shootingOverCap: 0, frozenChange: 0};
  const issues = [], grouped = new Map();
  function report(kind, id, local, actual, detail) {
    const row = local || actual || {};
    counts[kind]++;
    issues.push({kind, id, teacher: row.teacher || '', type: row.type || '', videoName: row.videoName || '',
      date: row.start || row.accountingDate || '', expectedPoints: local?.points ?? null, actualPoints: actual?.points ?? null, detail});
  }
  for (const actual of remote) {
    if (!grouped.has(actual.id)) grouped.set(actual.id, []);
    grouped.get(actual.id).push(actual);
  }
  for (const [id, local] of expected) {
    if (!grouped.has(id)) report('missing', id, local, null, '排班有记录，飞书未查到对应明细');
  }
  for (const [id, matches] of grouped) {
    const local = expected.get(id);
    if (id && matches.length > 1) report('duplicate', id, local, matches[0], '同一汇总 ID 有 ' + matches.length + ' 条飞书记录');
    for (const actual of matches) {
      if (!local) {
        report('extra', id, null, actual, id ? '飞书有记录，本月排班无对应明细' : '飞书记录缺少汇总 ID');
        continue;
      }
      const detail = differences(local, actual);
      if (detail) report('detailsMismatch', id, local, actual, detail);
      if (actual.points === null) report('pending', id, local, actual, local.type === '修改' && local.points == null ? '修改单待人工评分' : '飞书积分为空，待核对');
      else if (local.points != null && local.points !== actual.points)
        report('pointsMismatch', id, local, actual, '与排班基础分不同，可能已人工复核，请确认');
    }
  }
  const days = new Map();
  function addShoot(row, sourceKey) {
    if (row.type !== '拍摄' || !row.start || !row.teacher) return;
    const key = row.teacher + ':' + row.start;
    if (!days.has(key)) days.set(key, {expected: 0, actual: 0, row,
      cap:process.env.POINT_SCALE_START && row.start>=process.env.POINT_SCALE_START ? 15 : 9});
    const day = days.get(key);
    day[sourceKey] += row.points ?? 0;
    if (row.month === month || sourceKey === 'actual') day.inMonth = true;
  }
  // A single shooting day may contain orders placed in different months.
  for (const row of rows) addShoot(row, 'expected');
  for (const row of remote) addShoot(row, 'actual');
  for (const [id, day] of days) {
    if (!day.inMonth || Math.max(day.expected, day.actual) <= day.cap) continue;
    report('shootingOverCap', id, {...day.row, points: day.expected}, {points: day.actual},
      '同日拍摄超过 ' + day.cap + ' 分，排班合计 ' + day.expected + ' 分（含跨月下单），本月飞书已填 ' + day.actual + ' 分，请人工核对');
  }
  for (const [id, old] of changes)
    report('frozenChange', id, expected.get(id) || old, grouped.get(id)?.[0], '封账后排班有变动，需人工确认，不回写已封账记录');
  return {month, revision: snapshot._revision ?? null, frozen, checkedAt: new Date(now).toISOString(),
    expectedCount: expected.size, actualCount: remote.length, counts, issues};
}
module.exports = {auditPerformance};
