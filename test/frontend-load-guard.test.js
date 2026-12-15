const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'public/js', file), 'utf8');
const OUTBOX = 'schedule_outbox_v1';
const state = {
  _revision: 25, internalPeople: [{ id: 'teacher' }], externalPeople: [],
  groups: [{ id: 'real', name: '制作' }], weekGroups: { w: [{ id: 'real' }] },
  schedules: { w: { real: { cell: [{ note: '线上排班' }] } } },
};
const ok = body => ({ ok: true, json: async () => structuredClone(body) });
function harness(responses, draft, activate = true) {
  const store = new Map(), calls = [], timers = [], events = {}, messages = [];
  if (draft) store.set(OUTBOX, JSON.stringify(draft));
  const noop = () => {};
  const context = vm.createContext({
    window: { location: { origin: 'https://test.invalid' }, addEventListener: (k, f) => events[k] = f },
    document: { getElementById: () => null, addEventListener: (k, f) => events[k] = f },
    navigator: { onLine: true }, toast: msg => messages.push(msg),
    currentUser: {id:'tester', name:'老师'}, ensureScheduleIdentity: () => true,
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: k => store.delete(k),
    },
    fetch: async (url, opts) => {
      calls.push({ url, ...opts });
      const response = responses.shift();
      if (!response) throw Error('offline');
      return response;
    },
    confirm: () => { throw Error('unsafe overwrite prompt'); },
    setInterval: cb => timers.push(cb), clearInterval: noop,
    setTimeout: cb => timers.push(cb), clearTimeout: noop,
  });
  const run = code => vm.runInContext(code, context);
  run(read('state-sync.js'));
  if (activate) run('resumeIdentityOutbox()');
  return { context, run, store, calls, timers, events, messages };
}

test('first read fails closed, retry loads once before render, identity and presence', async () => {
  const { context, run, store, calls, timers } = harness([null, ok(state)], null, false);
  const steps = [], button = {};
  Object.assign(context, {
    initDingTalkLogin: async () => true, getMonday: d => d, schedulePreviewNow: () => new Date(),
    weekGroups: () => state.groups,
    renderAll: () => steps.push('render'), initIdentity: async () => steps.push('identity'),
    initPresence: () => steps.push('presence'), currentUser: null,
    initCellTooltip() {}, initPersonRadarTooltip() {}, updateUndoHint() {}, updateWeekUI() {},
  });
  context.document.body = { appendChild() {} };
  context.document.createElement = () => ({
    style: {}, setAttribute() {}, querySelector: () => button,
    showModal: () => steps.push('retry'), close() {}, remove() {},
  });
  const boot = run(read('bootstrap.js'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(steps, ['retry']);
  assert.equal(run('saveStatusKind'), 'offline');
  assert.equal(run('lastServerData'), null);
  run('saveData();requestSync()');
  assert.equal(calls.length, 1);
  assert.equal(store.size, 0);
  assert.equal(timers.length, 0);
  button.onclick();
  await boot;
  assert.deepEqual(steps, ['retry', 'render', 'identity', 'presence']);
  assert.equal(run('data.schedules.w.real.cell[0].note'), '线上排班');
  assert.equal(calls.length, 2);
  assert.equal(timers.length, 1);
});

test('failed and malformed reads never alter a genuine unsaved draft; retry restores it', async () => {
  const draft = { version: 1, baseState: state, draftState: structuredClone(state), historyEntries: [{ id: 'h', actorId: 'tester' }] };
  draft.draftState.schedules.w.real.cell[0].note = '未提交';
  const { run, calls, store, events } = harness([{ ok: false }, ok({}), ok(state)], draft);
  for (let i = 0; i < 2; ++i) {
    assert.equal(await run('loadData()'), false);
    events.online();
    events.beforeunload({});
    assert.equal(store.get(OUTBOX), JSON.stringify(draft));
  }
  assert.equal(await run('loadData()'), true);
  assert.equal(run('data.schedules.w.real.cell[0].note'), '未提交');
  assert.equal(run('pendingHistoryEntries[0].id'), 'h');
  assert.equal(run('syncRequested'), true);
  assert.equal(calls.length, 3);
});

test('old placeholder-root outbox is isolated before it can replace populated server groups', async () => {
  const groups = [1, 2, 3, 4].map(i => ({ id: 'g' + i }));
  const draft = {
    version: 1, actorId: 'tester', baseRevision: 0, baseState: { groups, schedules: {} },
    draftState: { groups, weekGroups: { w: groups }, weekGroupLocked: { w: true }, schedules: {} },
  };
  const { run, calls, store } = harness([ok(state)], draft);
  assert.equal(await run('loadData()'), true);
  assert.equal(run('data.weekGroups.w[0].id'), 'real');
  assert.equal(run('hasPendingSync()'), false);
  assert.equal(store.has(OUTBOX), false);
  assert.ok([...store.values()].includes(JSON.stringify(draft)));
  assert.equal(calls.length, 1);
});

for (const mixed of [false, true]) {
  test('stale g1–g4 four-week navigation draft cannot override repaired groups' + (mixed ? ' even with edits' : ''), async () => {
    const groups = [1, 2, 3, 4].map(i => ({ id: 'g' + i }));
    const baseState = { ...structuredClone(state), groups, weekGroups: {}, weekGroupLocked: {} };
    const draftState = structuredClone(baseState);
    for (const week of ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21']) {
      draftState.weekGroups[week] = groups;
      draftState.weekGroupLocked[week] = true;
    }
    if (mixed) draftState.schedules.w.real.cell[0].note = '本机新单';
    const draft = { version: 1, actorId: 'tester', baseRevision: 4449, baseState, draftState, historyEntries: mixed ? [{ id: 'h' }] : [] };
    const { run, calls, store } = harness([ok(state)], draft);
    assert.equal(await run('loadData()'), true);
    assert.equal(run('data.groups[0].id'), 'real');
    assert.equal(run('data.schedules.w.real.cell[0].note'), '线上排班');
    assert.equal(run('saveStatusKind'), mixed ? 'conflict' : 'saved');
    assert.equal(run('hasPendingSync()'), false);
    assert.equal(store.has(OUTBOX), false);
    assert.ok([...store.values()].includes(JSON.stringify(draft)));
    assert.equal(calls.length, 1);
  });
}

test('group rejection without server state cannot force, loop, or lose draft/history on reload', async () => {
  const reject = { status: 409, ok: false, json: async () => ({ error: 'schedule_group_conflict' }) };
  const { run, store, calls, timers, events } = harness([ok(state), reject, ok(state)]);
  await run('loadData()');
  await run("data.schedules.w.real.cell[0].note='新单'; pendingHistoryEntries.push({id:'h'}); syncRequested=true; drainSyncQueue()");
  assert.equal(run('saveStatusKind'), 'conflict');
  assert.equal(run('syncRejected'), true);
  events.online();
  run('requestSync()');
  assert.equal(timers.length, 1);
  const saved = JSON.parse(store.get(run('outboxStorageKey()')));
  assert.equal(saved.draftState.schedules.w.real.cell[0].note, '新单');
  assert.equal(saved.historyEntries[0].id, 'h');
  assert.equal(await run('loadData()'), true);
  assert.equal(run('hasPendingSync()'), false);
  assert.ok([...store.values()].includes(JSON.stringify(saved)));
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
});
