const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ProjectRefresh } = require('../lib/project-refresh');

function setup(t, projects) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-15T05:00Z') });
  const log = [];
  const sync = {
    state: { projects: [{ id: 'old' }], projectUpdated: Date.now() - 7 * 3600000 },
    api: { projects },
    persist() { log.push('save'); },
    async durable() { log.push('durable'); },
    onProjectsRefreshed() { log.push('updated'); },
  };
  const manager = new ProjectRefresh(sync, { logger: { warn: (...args) => log.push(args.join(' ')) } });
  t.after(() => manager.close());
  return { sync, manager, log };
}

test('background timeout preserves projects, backs off and ignores late stale results', async t => {
  let slowSignal, resolveSlow, calls = 0;
  const { manager, log } = setup(t, signal => {
    if (++calls > 1) return [{ id: 'new' }];
    slowSignal = signal;
    return new Promise(resolve => { resolveSlow = resolve; });
  });
  assert.deepEqual(manager.cached(), [{ id: 'old' }]);
  const attempt = manager.refresh();
  assert.equal(manager.refresh(), attempt);
  assert.equal(manager.status().running, true);
  t.mock.timers.tick(45000);
  await assert.rejects(attempt, /项目更新失败/);
  assert.equal(slowSignal.aborted, true);
  assert.deepEqual(manager.cached(), [{ id: 'old' }]);
  assert.match(manager.status().error, /已缓存/);
  assert.equal(Date.parse(manager.status().retryAt) - Date.now(), 60000);
  t.mock.timers.tick(59999);
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await manager.pending;
  assert.equal(calls, 2);
  resolveSlow([{ id: 'late' }]);
  await Promise.resolve();
  assert.deepEqual(manager.cached(), [{ id: 'new' }]);
  assert.deepEqual(manager.status(), { running: false, error: null, retryAt: null });
  assert.deepEqual(log.slice(1), ['save', 'durable', 'updated']);
});

test('empty responses, errors and repeated reads keep the old snapshot and respect retry limits', async t => {
  let calls = 0;
  const { manager, log, sync } = setup(t, async () => {
    if (++calls === 1) return [];
    throw new Error('private upstream diagnostic');
  });
  sync.state.projectUpdated = Date.now();
  manager.cached();
  assert.equal(calls, 0);
  t.mock.timers.tick(6 * 3600000);
  manager.cached();
  for (const minutes of [1, 5, 15, 60, 60]) {
    await assert.rejects(manager.pending, /项目更新失败/);
    assert.equal(Date.parse(manager.status().retryAt) - Date.now(), minutes * 60000);
    assert.deepEqual(manager.cached(), [{ id: 'old' }]);
    assert.equal(manager.status().running, false);
    if (calls === 5) manager.close();
    t.mock.timers.tick(minutes * 60000);
  }
  assert.equal(calls, 5);
  assert.equal(log.length, 5);
  assert.doesNotMatch(JSON.stringify([log, manager.status()]), /private/);
});

// Run the actual startup function with no network, DB, or HTTP listener.
const src = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
const startup = src.slice(src.indexOf('async function start()'), src.indexOf('async function shutdown('));
function runStartup(sync, store, listen) {
  const stub = { start() {} };
  return vm.runInNewContext(startup + ';start()', {
    process: { env: { FEISHU_SYNC_ENABLED: 'true' } }, DATABASE_URL: true, PORT: 0,
    require: () => ({ FeishuProductionSync: { create: async () => sync } }),
    store, app: { listen }, notificationDispatcher: stub, groupNotificationDispatcher: stub,
    dailyVacancyScheduler: stub,
  });
}

test('startup listens during a stalled catalogue read, but never on database or durable queue failure', async t => {
  const { manager } = setup(t, () => new Promise(() => {}));
  const sync = { observe() {}, durable() {}, projects: () => manager.cached(), schedule() {} };
  const store = { init() {}, getState: () => ({}) };
  let listened = 0;
  const listen = () => listened++;
  await runStartup(sync, store, listen);
  assert.equal(manager.status().running, true);
  assert.equal(listened, 1);
  await assert.rejects(runStartup(sync, { init() { throw Error('DB unavailable'); } }, listen), /DB unavailable/);
  await assert.rejects(runStartup({ ...sync, durable() { throw Error('queue failed'); } }, store, listen), /queue failed/);
  assert.equal(listened, 1);
});
