'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {FeishuEfficiencySync, TABLES, summarizeEfficiency, performanceFields} = require('../lib/feishu-efficiency');
const {FeishuApi} = require('../lib/feishu-api');
const {auditPerformance} = require('../lib/performance-audit');

const now = new Date('2026-12-20T02:00:00Z');
const month = '2026-12';
function order(type, orderId, start = '2026-12-17', score = 6) {
  return {
    kind: 'structured-v1', schemaVersion: 2, taskType: type, orderId,
    createdAt: '2026-12-14T02:00:00Z', startDate: start, endDate: start,
    projectId: 'recP', projectName: '项目', contact: {name: '对接人'},
    items: [{id: orderId + 'i', productionType: type, productType: type, score, grade: 'C',
      ...(type === '拍摄' ? {ruleId: 'rule-24', shootingQuantity: 3} :
        {ruleId: 'rule-6', videoId: 'v', videoName: '片子', expectedHours: 1})}]
  };
}
function source(...entries) {
  return {
    _revision: 23, internalPeople: [{id: 'p', name: '小一（甲）'}],
    videoCatalog: {v: {id: 'v', name: '片子', projectId: 'recP', projectName: '项目'}},
    schedules: {'2026-12-14': {g: {'p_2026-12-17': entries}}}
  };
}
function memorySync() {
  const sync = new FeishuEfficiencySync({
    now: () => now, persistence: {initialState: {observed: {}, mappings: {}, jobs: {}, projects: []}, save() {}},
    runner() { throw Error('no CLI in tests'); }
  });
  sync.schedule = () => {};
  return sync;
}
function fakeApi() {
  const api = new FeishuApi({appId: 'mock', appSecret: 'mock', request: () => assert.fail('no network')});
  api.encode = async (table, fields) => ({...fields});
  return api;
}

for (const type of ['拍摄', '剪辑', '修改']) test(type + '：普通改期及修改对接人不向已映射记录写积分，旧修改清空标记无效', async () => {
  const snapshot = source(order(type, 'first'));
  const sync = memorySync(), writes = [];
  sync.state.videos = snapshot.videoCatalog;
  sync.write = async (table, fields, id) => {
    if (table === TABLES.performance) writes.push(fields);
    return id || 'new';
  };
  const row = Object.values(summarizeEfficiency(snapshot))[0];
  await sync.deliver(row.key, {entry: row});
  assert.equal(writes[0]['积分'], type === '修改' ? undefined : 6);
  sync.state.mappings[row.key].initializeRevisionScoreBlank = true;
  await sync.deliver(row.key, {entry: {...row, end: '2026-12-19', contact: '乙'}});
  assert.equal(writes[1]['对接人'], '乙');
  assert.equal(writes[1]['预计完成时间'], '2026-12-19 00:00:00');
  assert.equal(Object.hasOwn(writes[1], '积分'), false);
});

test('生产与本地写入边界：人工零分、非零分不覆盖；仅真实空白允许补基础分', async () => {
  for (const points of [0, '0', 4.5, null, '', undefined]) {
    const fields = {'汇总ID': 'test', '需求大类': '剪辑', '积分': 6};
    const expected = points == null || points === '' ? 6 : undefined;
    const api = fakeApi();
    api.find = async () => 'recovered';
    api.call = async (table, path, options = {}) => {
      assert.equal(table, TABLES.performance);
      assert.equal(path, 'records/recovered');
      if (!options.method) return {record: {fields: {'积分': points}}};
      assert.equal(options.method, 'PUT');
      assert.equal(options.body.fields['积分'], expected);
      return {record: {record_id: 'recovered'}};
    };
    assert.equal(await api.write(TABLES.performance, fields), 'recovered');
    const sync = memorySync();
    sync.call = async (command, table, args) => {
      if (command === '+record-get') return {data: [[points]]};
      assert.equal(command, '+record-upsert');
      assert.equal(JSON.parse(args.at(-1))['积分'], expected);
      return {};
    };
    await sync.write(TABLES.performance, fields, 'existing');
    assert.equal(fields['积分'], 6);
  }
});

test('已有记录核验异常不写入，旧映射失效先按汇总 ID 找回；确实缺失才用原分重建', async () => {
  const api = fakeApi(), fields = {'汇总ID': 'stable', '需求大类': '剪辑'};
  api.call = async (table, path, options) => {
    assert.equal(options, undefined);
    return {};
  };
  await assert.rejects(api.write(TABLES.performance, {...fields, '积分': 6}, 'existing'), /verify/);
  for (const recovered of [true, false]) {
    api.find = async (table, key, value) => {
      assert.equal(key, '汇总ID'); assert.equal(value, 'stable');
      return recovered ? 'recovered' : undefined;
    };
    api.call = async (table, path, {method, body}) => {
      if (path === 'records/gone') throw Object.assign(Error('missing'), {code: 1254043});
      assert.equal(method, recovered ? 'PUT' : 'POST');
      assert.equal(body.fields['积分'], recovered ? undefined : 6);
      return {record: {record_id: 'ok'}};
    };
    assert.equal(await api.write(TABLES.performance, fields, 'gone', {createPoints: 6}), 'ok');
  }
});

test('同老师刚取消的剪辑记录不当作修改单复用：修改不继承首剪分数', async () => {
  const sync = memorySync(), remote = new Map();
  let sequence = 0;
  sync.write = async (table, fields, id) => {
    if (table === TABLES.videos) return 'video';
    id ||= 'r' + (++sequence);
    remote.set(id, {...remote.get(id), ...fields});
    return id;
  };
  sync.remove = async (table, id) => remote.delete(id);
  async function flush(snapshot) {
    sync.observe(snapshot);
    for (const job of Object.values(sync.state.jobs)) job.due = 0;
    await sync.flush();
  }
  await flush(source(order('剪辑', 'first')));
  assert.equal(remote.get('r1')['积分'], 6);
  const resumed = memorySync();
  resumed.state = structuredClone(sync.state);
  resumed.observe(source(order('剪辑', 'first')));
  assert.deepEqual(resumed.state.jobs, {});
  assert.deepEqual(resumed.state.mappings, sync.state.mappings);
  await flush(source(order('修改', 'revision')));
  assert.equal(remote.size, 1);
  assert.equal(remote.has('r1'), false);
  assert.equal(remote.get('r2')['需求大类'], '修改');
  assert.equal(Object.hasOwn(remote.get('r2'), '积分'), false);
});

function ledger(snapshot) {
  return Object.values(summarizeEfficiency(snapshot)).map((row, index) => {
    const fields = performanceFields(row.key, row, []);
    for (const name of ['绩效归属日期', '拍摄或剪辑时间', '预计完成时间']) {
      fields[name] = Date.parse(fields[name].replace(' ', 'T') + '+08:00');
    }
    fields['执行人'] = [fields['执行人']];
    fields['汇总ID'] = [{text: row.key}];
    return {record_id: 'rec' + index, fields};
  });
}
function mockSync(...pages) {
  return {state: {}, api: {async call(table, suffix, options) {
    assert.equal(table, TABLES.performance);
    assert.match(suffix, /^records\/search\?/);
    assert.equal(options.method, 'POST');
    assert.equal(options.body.field_names.length, 10);
    assert.ok(!options.body.field_names.includes('操作明细'));
    assert.ok(!options.body.field_names.includes('备注'));
    const [start, end] = options.body.filter.conditions;
    assert.equal(start.operator, 'isGreater'); assert.equal(end.operator, 'isLess');
    assert.deepEqual(start.value, ['ExactDate', String(Date.parse('2026-11-30T00:00:00+08:00'))]);
    assert.deepEqual(end.value, ['ExactDate', String(Date.parse('2027-01-01T00:00:00+08:00'))]);
    const query = new URLSearchParams(suffix.split('?')[1]);
    const page = pages.shift();
    assert.equal(query.get('page_token'), page.expectedToken ?? null);
    return page;
  }}};
}
test('按归属月从排班重算：跨天剪辑只算一次，修改逐次，外协排除，空白和 0 分不同，核对不反写', async () => {
  const edit = order('剪辑', 'edit');
  edit.endDate = '2026-12-19';
  edit.createdAt = '2026-11-30T16:00:00Z';
  const snapshot = source(edit, order('修改', 'r1'), order('修改', 'r2'), order('修改', 'jan', '2027-01-01'),
    {...order('拍摄', 'vendor'), external: true});
  const [first, r1, r2, jan] = ledger(snapshot).sort((a, b) => a.fields['绩效归属日期'] - b.fields['绩效归属日期']);
  first.fields['积分'] = 0;
  r1.fields['积分'] = '0';
  const sync = mockSync({items: [first, r1], total: 4, has_more: true, page_token: 'token+1'},
    {items: [r2, jan], total: 4, has_more: false, expectedToken: 'token+1'});
  sync.state.ledgerRows = {stale: {type: '拍摄', month}};
  const before = structuredClone([snapshot, sync.state]);
  const result = await auditPerformance({snapshot, sync, now, month});
  assert.deepEqual([snapshot, sync.state], before);
  assert.equal(result.expectedCount, 3); assert.equal(result.actualCount, 3);
  assert.equal(result.revision, 23); assert.equal(result.frozen, false);
  assert.deepEqual(result.counts, {missing: 0, extra: 0, duplicate: 0, pending: 1, pointsMismatch: 1,
    detailsMismatch: 0, shootingOverCap: 0, frozenChange: 0});
  assert.equal(result.issues.find(i => i.kind === 'pointsMismatch').actualPoints, 0);
  assert.equal(result.issues.find(i => i.kind === 'pending').actualPoints, null);
});
test('汇总 ID 的缺、多、重复、字段差异及封账提醒分开报告；同日拍摄超 9 分仅提示', async () => {
  const snapshot = source(order('拍摄', 'shoot1'), order('拍摄', 'shoot2'), order('剪辑', 'absent'));
  const [a, b, absent] = ledger(snapshot);
  const extra = {record_id: 'extra', fields: {...absent.fields, '汇总ID': 'unmatched'}};
  const duplicate = {record_id: 'duplicate', fields: {...a.fields}};
  b.fields['执行人'] = ['乙'];
  const sync = mockSync({items: [a, b, duplicate, extra], has_more: false});
  sync.state.frozenChanges = {[absent.fields['汇总ID'][0].text]: month, older: '2026-11'};
  const report = await auditPerformance({snapshot, sync, month, now: new Date('2027-01-10T16:00:00Z')});
  assert.equal(report.frozen, true);
  assert.deepEqual(report.counts, {missing: 1, extra: 1, duplicate: 1, pending: 0, pointsMismatch: 0,
    detailsMismatch: 1, shootingOverCap: 1, frozenChange: 1});
  assert.equal(report.issues.find(i => i.kind === 'shootingOverCap').expectedPoints, 12);
});
test('分页中断、重复游标或重复物理记录、总数变化、未配置均不出具误导性结果', async () => {
  const snapshot = source(order('剪辑', 't'));
  const [record] = ledger(snapshot);
  const first = {items: [record], has_more: true, page_token: 'cursor'};
  for (const pages of [
    [{items: [record], has_more: true}], [{items: [], has_more: true, page_token: 'x'}],
    [{items: [], total: 5, has_more: false}], [{}],
    [first, {...first, expectedToken: 'cursor', items: [{...record, record_id: 'new'}]}],
    [first, {expectedToken: 'cursor', items: [record], has_more: false}]
  ]) await assert.rejects(auditPerformance({snapshot, sync: mockSync(...pages), now, month}), {status: 502});
  await assert.rejects(auditPerformance({snapshot, sync: null, now, month}), {status: 503});
  await assert.rejects(auditPerformance({snapshot, sync: mockSync(), now, month: '2026-13'}), {status: 400});
  const empty = await auditPerformance({snapshot, sync: mockSync({total: 0, has_more: false}), now, month});
  assert.equal(empty.actualCount, 0);
  assert.equal(empty.counts.missing, 1);
});
