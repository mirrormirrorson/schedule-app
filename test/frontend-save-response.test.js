const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/js/state-sync.js'), 'utf8');
const week = '2026-12-14', future = '2026-12-28';
const fixture = () => ({
  _revision: 1, groups: [{id:'g'}], internalPeople: [], timeOff: {},
  schedules: { [week]: {g: {p: [{orderId:'A', note:'old'}]}} },
});
const response = (status, state, extra = {}) => ({
  ok: status === 200, status, json: async () => ({state, ...extra}),
});
const denied = state => response(403, state, {
  error: 'future schedule permission denied', deniedWeeks: [future],
});

function page() {
  const store = new Map(), posts = [], replies = [], timers = [];
  const noop = () => {};
  let seq = 0;
  const ctx = vm.createContext({
    window: {location: {origin: 'https://test.invalid'}, crypto: { randomUUID: () => 'save-' + (++seq) }, addEventListener: noop},
    document: {getElementById: () => null, addEventListener: noop},
    localStorage: {
      setItem: (k,v) => store.set(k,v), getItem: k => store.get(k) ?? null, removeItem: k => store.delete(k),
    },
    setTimeout: fn => timers.push(fn), clearTimeout: noop,
    toast: noop, renderAll: noop, navigator: {onLine:true},
    currentUser: {id:'tester', name:'老师'}, ensureScheduleIdentity: () => true,
    fetch: async (_, req) => {
      posts.push(JSON.parse(req.body));
      return replies.shift()();
    },
    week, future, original: fixture(),
  });
  const run = code => vm.runInContext(code, ctx);
  run(source);
  run('resumeIdentityOutbox(); restoreOutboxAgainstServer(original, null); syncRequested = true');
  return { run, posts, replies, timers };
}

test('403 rolls back a denied week without undoing a new server order or creating empty week snapshots', async () => {
  const {run, posts, replies} = page();
  const remote = fixture();
  remote._revision = 2;
  remote.schedules[week].g.q = [{orderId:'B'}];
  replies.push(() => denied(remote));
  await run(`
    data.schedules[future] = {g: {p: [{orderId:'C'}]}};
    data.weekPeople = {[future]: []};
    data.weekGroups = {[future]: data.groups};
    data.weekGroupLocked = {[future]: true};
    pendingHistoryEntries = [{id:'c', week:future}];
    drainSyncQueue()
  `);
  assert.equal(posts.length, 1);
  assert.equal(run('data.schedules[week].g.q[0].orderId'), 'B');
  assert.equal(run('serverRevision'), 2);
  assert.equal(run('hasPendingSync()'), false);
});

test('403 rebases earlier and in-flight edits and history exactly once; a rejected move cannot become a deletion', async () => {
  const {run, posts, replies} = page();
  const remote = fixture();
  remote._revision = 2;
  remote.schedules[week].g.p[0].note = 'colleague';
  replies.push(() => {
    run(`
      data.schedules[week].g.y = [{orderId:'Y'}];
      data.timeOff[future] = {p:true};
      pendingHistoryEntries.push({id:'y',week}, {id:'denied-later',week:future});
      syncRequested = true;
    `);
    return denied(remote);
  }, () => response(200, {...run('data'), _revision:3}));
  await run(`
    data.schedules[future] = {g:{p:data.schedules[week].g.p}};
    delete data.schedules[week].g.p;
    data.schedules[week].g.x = [{orderId:'X'}];
    pendingHistoryEntries = [{id:'move',week,orderIds:['A']}, {id:'x',week}];
    drainSyncQueue()
  `);
  assert.equal(posts.length, 2);
  assert.notEqual(posts[0].mutationId, posts[1].mutationId);
  assert.deepEqual(posts[1].changes.map(p => p.path), [['schedules',week,'g','x'], ['schedules',week,'g','y']]);
  assert.deepEqual(posts[1].historyEntries.map(h => h.id), ['x','y']);
  assert.equal(run('data.schedules[week].g.p[0].note'), 'colleague');
  assert.equal(run('hasPendingSync()'), false);
});

test('partial save acknowledgements keep the baseline and outbox; only the original operation is retried', async () => {
  for (const status of [200, 409, 403]) {
    const {run, posts, replies, timers} = page();
    replies.push(() => response(status, {_revision:2}, {error:'future schedule permission denied', deniedWeeks:[future]}),
      () => response(200, {...run('data'), _revision:2}));
    await run(`
      data.schedules[week].g.p[0].note = 'mine';
      pendingHistoryEntries = [{id:'a',week}];
      drainSyncQueue()
    `);
    assert.equal(posts.length, 1);
    assert.equal(run('serverRevision'), 1);
    assert.equal(run('saveStatusKind'), 'offline');
    assert.equal(run('readPersistentOutbox().draftState.schedules[week].g.p[0].note'), 'mine');
    assert.equal(run('readPersistentOutbox().historyEntries.length'), 1);
    assert.equal(timers.length, 1);
    timers[0]();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(posts, [posts[0], posts[0]]);
    assert.equal(run('hasPendingSync()'), false);
  }
});
