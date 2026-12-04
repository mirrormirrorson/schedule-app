const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FeishuLocalSync, collectOrders, TEST_TABLES } = require('../lib/feishu-local-sync');
const entry = { kind: 'structured-v1', orderId: 'test-order', projectName: '测试', contact: { name: '测试人', department: '测试部' }, items: [{ id: 'video-1', productionType: '剪辑', videoName: '视频', productType: '剪辑', difficulty: '一级', grade: 'C', score: 2 }] };
const snapshot = value => ({ internalPeople: [{ id: 'p', name: '老师' }], schedules: { '2026-11-23': { g: { 'p_2026-11-24': value } } } });
test('local Feishu refuses Postgres and non-test writes', async () => {
  assert.throws(() => new FeishuLocalSync({ databaseUrl: 'postgres://x' }), /refuses/);
  const sync = new FeishuLocalSync({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-safe-')), runner: async () => ({}) });
  await assert.rejects(sync.write('tblLWwzeyED9aFEY', {}), /allowlisted/);
  await assert.rejects(sync.remove('tbllEfvPrablSLkM', 'rec-x'), /allowlisted/);
  sync.close();
});
test('edits debounce, survive restart and idle schedules no jobs; deletions remove children first', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-outbox-'));
  const calls = [];
  let id = 0;
  const runner = async args => { calls.push(args); if (args.includes('+record-list')) return { record_id_list: [] }; return { record: { id: 'rec-' + (++id) } }; };
  let sync = new FeishuLocalSync({ directory, runner, debounceMs: 60000 });
  sync.observe(snapshot([entry])); sync.observe(snapshot([{ ...entry, projectName: '改名' }]));
  assert.equal(sync.status().pending, 1); assert.equal(calls.length, 0); sync.close();
  sync = new FeishuLocalSync({ directory, runner });
  sync.state.jobs['test-order'].due = 0; await sync.flush();
  assert.equal(sync.status().pending, 0); assert.equal(Object.keys(sync.state.mappings['test-order'].items).length, 1);
  sync.observe(snapshot([{ ...entry, projectName: '改名' }])); assert.equal(sync.status().pending, 0);
  sync.observe(snapshot([])); sync.state.jobs['test-order'].due = 0; await sync.flush();
  const deletes = calls.filter(args => args.includes('+record-delete'));
  assert.equal(deletes[0][deletes[0].indexOf('--table-id') + 1], TEST_TABLES.items);
  assert.equal(deletes[1][deletes[1].indexOf('--table-id') + 1], TEST_TABLES.orders);
  assert.equal(sync.status().pending, 0); sync.close();
});
test('only structured orders are exported and duplicate IDs fail closed', () => {
  assert.deepEqual(collectOrders(snapshot([{ note: 'legacy' }])), {});
  assert.throws(() => collectOrders(snapshot([entry, entry])), /Duplicate/);
});

test('external personnel never enter the Feishu export and shooting daily base is capped at nine', () => {
  const externalState = snapshot([{ ...entry, external: true }]);
  assert.deepEqual(collectOrders(externalState), {});
  const shooting = { ...entry, items: [{ ...entry.items[0], ruleId: 'rule-24', score: 6 }] };
  const state = snapshot([shooting, { ...shooting, orderId: 'other', items: [{ ...shooting.items[0], id: 'v2' }] }]);
  const orders = collectOrders(state);
  assert.equal(Object.values(orders).reduce((n,o) => n + o.items[0].score, 0), 9);
  assert.equal(state.schedules['2026-11-23'].g['p_2026-11-24'][0].items[0].score, 6, 'source never mutated');
});

test('failed deliveries remain durable and only retry after backoff', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-retry-'));
  let calls = 0;
  const sync = new FeishuLocalSync({ directory, runner: async () => { calls++; throw new Error('offline'); } });
  sync.observe(snapshot([entry])); sync.state.jobs['test-order'].due = 0;
  await sync.flush();
  assert.equal(sync.status().pending, 1);
  assert.ok(sync.state.jobs['test-order'].due > Date.now());
  const before = calls; await sync.flush(); assert.equal(calls, before);
  sync.close();
  const reopened = new FeishuLocalSync({ directory });
  assert.equal(reopened.state.jobs['test-order'].attempts, 1); reopened.close();
});

test('project catalogue reads all pages and fresh cached reads make no calls', async () => {
  let calls = 0;
  const sync = new FeishuLocalSync({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'feishu-project-')), runner: async args => {
    calls++; const offset = args[args.indexOf('--offset') + 1];
    return { rev: 1, record_id_list: ['r' + offset], data: [['项目' + offset]], has_more: offset === '0' };
  } });
  const projects = await sync.refreshProjects();
  assert.equal(projects.length, 2); assert.equal(calls, 2);
  sync.projects(); sync.projects(); assert.equal(calls, 2); sync.close();
});
