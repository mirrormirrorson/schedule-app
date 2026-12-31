const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createFrontendContext(confirmResult = true, activate = true) {
  const values = new Map();
  const windowEvents = new Map();
  const documentEvents = new Map();
  const context = vm.createContext({
    console,
    JSON,
    Date,
    Math,
    Map,
    Set,
    Promise,
    setTimeout,
    clearTimeout,
    navigator: { onLine: true },
    currentUser: {id:'tester', name:'老师'},
    ensureScheduleIdentity: () => true,
    confirm: () => confirmResult,
    localStorage: {
      get length() { return values.size; },
      key: index => [...values.keys()][index] ?? null,
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
    },
    document: {
      getElementById: () => null,
      addEventListener: (name, handler) => documentEvents.set(name, handler),
    },
    window: {
      location: { origin: 'http://127.0.0.1:3456' },
      crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000000' },
      addEventListener: (name, handler) => windowEvents.set(name, handler),
    },
  });
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'state-sync.js'),
    'utf8',
  );
  vm.runInContext(source, context, { filename: 'state-sync.js' });
  if (activate) vm.runInContext('resumeIdentityOutbox()', context);
  return { context, values, windowEvents, documentEvents };
}

function evaluate(context, source) {
  return vm.runInContext(source, context);
}

function identityPage(shared, tab, name, id, navigation = 'navigate') {
  const page = createFrontendContext(true, false);
  const {context} = page;
  if (shared) context.localStorage = shared.context.localStorage;
  const calls = [], timers = [];
  Object.assign(context, {
    currentUser: {id, name, directoryPerson:{userId:'dir-' + id}},
    stillSelected: true, ensureScheduleIdentity: () => context.stillSelected,
    sessionStorage: {getItem:key => tab.get(key), setItem:(key,value) => tab.set(key,value)},
    renderAll() {}, toast() {}, setInterval() {}, clearInterval() {},
    setTimeout(fn) { timers.push(fn); return 1; },
    fetch: async (_, request) => {
      if (!request?.body) return {ok:true,json:async()=>context.server};
      calls.push(JSON.parse(request.body));
      throw Error('offline');
    },
    server: {_revision:1, groups:[], internalPeople:[], schedules:{w:{g:{}}}},
  });
  context.window.performance = {getEntriesByType:() => [{type:navigation}]};
  context.window.crypto.randomUUID = () => require('node:crypto').randomUUID();
  const run = code => evaluate(context, code);
  run('restoreOutboxAgainstServer(server,null)');
  return {...page, run, calls, timers};
}

test('a clean or dirty sibling tab cannot clear or replay another tab’s unconfirmed mutation; reload can', async () => {
  const session = new Map(), a = identityPage(null,session,'甲','a');
  a.context.ScheduleRolloutConfig = {pointScaleStart:'2026-12-14'};
  await a.run("resumeIdentityOutbox(); data.schedules.w.g.p=[{orderId:'mine'}]; syncRequested=true; drainSyncQueue()");
  const key = a.run('outboxStorageKey()'), backup = a.values.get(key);
  assert.ok(backup);
  assert.equal(JSON.parse(backup).retryBatch.pointScaleStart, '2026-12-14');
  const b = identityPage(a,new Map(session),'甲','a');
  b.run('resumeIdentityOutbox()');
  assert.notEqual(b.run('outboxStorageKey()'), key);
  assert.equal(b.run('hasPendingSync()'),false);
  b.context.document.hidden = true;
  b.documentEvents.get('visibilitychange')();
  b.windowEvents.get('beforeunload')({});
  assert.equal(a.values.get(key), backup);
  await b.run("data.schedules.w.g.p=[{orderId:'other'}]; syncRequested=true; drainSyncQueue()");
  assert.equal(a.values.get(key), backup);
  assert.notEqual(b.calls[0].mutationId, a.calls[0].mutationId);
  const next = identityPage(a,session,'甲','a','reload');
  await next.run('loadData()');
  assert.equal(next.run('data.schedules.w.g.p'),undefined);
  assert.equal(next.calls.length,0);
  next.run('resumeIdentityOutbox()');
  assert.deepEqual(next.calls, a.calls);
});

test('pre-upgrade tabs cannot replay an unconfirmed schedule move on the new point scale', async () => {
  const session = new Map(), a = identityPage(null,session,'甲','a');
  await a.run("resumeIdentityOutbox(); data.schedules.w.g.p=[{orderId:'mine'}]; syncRequested=true; drainSyncQueue()");
  const key = a.run('outboxStorageKey()'), saved = a.values.get(key);
  const b = identityPage(a,session,'甲','a','reload');
  b.context.ScheduleRolloutConfig = {pointScaleStart:'2026-12-14'};
  b.run('resumeIdentityOutbox()');
  assert.equal(b.calls.length,0);
  assert.equal(a.values.get(key+'_points_upgrade_'+JSON.parse(saved).savedAt),saved);
  assert.equal(a.values.has(key),false);
});

test('a different identity cannot replay a prior actor’s draft or consume a late reply', async () => {
  const session = new Map(), a = identityPage(null,session,'甲','a');
  a.context.fetch = async () => {
    a.context.stillSelected = false;
    return {ok:true,status:200,json:async()=>({state:{...a.context.server,_revision:99}})};
  };
  await a.run("resumeIdentityOutbox(); data.schedules.w.g.p=[{orderId:'mine'}]; syncRequested=true; drainSyncQueue()");
  assert.equal(a.run('serverRevision'), 1);
  const key = a.run('outboxStorageKey()'), backup = a.values.get(key);
  assert.equal(JSON.parse(backup).retryBatch.actor.id, 'a');
  const b = identityPage(a,session,'乙','b','reload');
  b.run('resumeIdentityOutbox(); requestSync()');
  assert.equal(b.run('hasPendingSync()'),false);
  assert.equal(b.calls.length,0);
  assert.equal(a.values.get(key),backup);
});

test('only the owner can explicitly reclaim a closed tab; declining, a cached page and sibling tabs keep the original', async () => {
  const a = identityPage(null,new Map(),'甲','a');
  await a.run("resumeIdentityOutbox(); data.schedules.w.g.p=[{orderId:'mine'}]; syncRequested=true; drainSyncQueue()");
  const key = a.run('outboxStorageKey()'), backup = a.values.get(key);
  a.windowEvents.get('pagehide')({persisted:true});
  assert.equal(a.values.has(key + ':closed'),false);
  a.windowEvents.get('pagehide')({persisted:false});
  for (const [id, name, yes] of [['b','乙',true], ['a','甲',false], ['a','甲',true]]) {
    const next = identityPage(a,new Map(),name,id);
    let prompts = 0;
    next.context.confirm=()=>{prompts++;return yes;};
    next.run('resumeIdentityOutbox()');
    assert.equal(prompts, id==='a'?1:0);
    if (id === 'a' && yes) {
      assert.deepEqual(next.calls,a.calls);
      assert.equal(a.values.has(key),false);
      assert.equal(a.values.has(key+':closed'),false);
      assert.ok(a.values.has(next.run('outboxStorageKey()')));
    } else {
      assert.equal(next.calls.length,0);
      assert.equal(a.values.get(key),backup);
    }
  }
});

test('legacy named draft waits for verified identity and explicit confirmation; other or unknown actors stay untouched', () => {
  for (const kind of ['unknown','other','decline','match']) {
    const page = identityPage(null,new Map(),'甲','a');
    const draft = {version:1,baseState:page.context.server,draftState:structuredClone(page.context.server),
      historyEntries:kind==='unknown'?[]:[{id:'legacy',user:kind==='other'?'乙':'甲'}]};
    draft.draftState.schedules.w.g.p=[{orderId:'legacy'}];
    const original = JSON.stringify(draft);
    page.values.set('schedule_outbox_v1',original);
    let prompted=0;
    page.context.confirm=()=>{prompted++;return kind==='match';};
    page.run('requestSync(); resumeIdentityOutbox()');
    assert.equal(prompted, ['match','decline'].includes(kind)?1:0);
    if (kind==='match') {
      assert.equal(page.calls[0].actor.id,'a');
      assert.equal(page.values.has('schedule_outbox_v1'),false);
      assert.ok(page.values.has(page.run('outboxStorageKey()')));
    } else {
      assert.equal(page.calls.length,0);
      assert.equal(page.values.get('schedule_outbox_v1'),original);
    }
  }
});

test('a permission denial cannot replace the selected identity or directory contact', async () => {
  const p = identityPage(null,new Map(),'甲','a');
  const user = p.context.currentUser;
  p.context.fetch=async()=>({ok:false,status:403,json:async()=>({
    error:'future schedule permission denied', deniedWeeks:['w'], state:p.context.server,
    user:{id:'a', name:'stale', permissions:{canScoreRadar:false}},
  })});
  await p.run("resumeIdentityOutbox(); data.schedules.w.g.p=[{orderId:'denied'}];syncRequested=true;drainSyncQueue()");
  assert.equal(p.context.currentUser,user);
  assert.equal(user.name,'甲');
  assert.equal(user.directoryPerson.userId,'dir-a');
  assert.equal(user.permissions.canScoreRadar,false);
});

function syncPage() {
  const page = createFrontendContext(false);
  let seq = 0;
  page.context.window.crypto.randomUUID = () => 'stable-test-' + (++seq);
  Object.assign(page.context, {
    renderAll() {}, toast() {}, setTimeout() { return 1; }, clearInterval() {},
    setInterval(fn) { page.poll = fn; return 1; },
  });
  page.run = source => evaluate(page.context, source);
  page.run(`
    function fixture(rev, a, extra = {}) {
      return {_revision: rev, internalPeople: [], groups: [], schedules: {w: {g: {
        'p_2026-12-15': [{orderId:'A', note:a}], ...extra
      }}}};
    }
    restoreOutboxAgainstServer(fixture(1, 'old'), null);
  `);
  return page;
}

test('409 keeps unrelated later edits and history, and retries only the non-conflicting batch', async () => {
  const {run,context} = syncPage();
  const posts = [];
  context.fetch = async (_, {body}) => {
    posts.push(JSON.parse(body));
    if (posts.length === 1) {
      run(`data.schedules.w.g['b_2026-12-15']=[{orderId:'B'}];
        pendingHistoryEntries.push({id:'hb',personId:'b',date:'2026-12-15'});syncRequested=true;`);
      return {ok:false,status:409,json:async()=>({state:run("fixture(2,'colleague')")})};
    }
    return {ok:true,status:200,json:async()=>({state:run("fixture(3,'colleague',{'b_2026-12-15':[{orderId:'B'}]})")})};
  };
  await run(`data.schedules.w.g['p_2026-12-15'][0].note='mine';
    pendingHistoryEntries=[{id:'ha',personId:'p',date:'2026-12-15'}];syncRequested=true;drainSyncQueue()`);
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].historyEntries.map(h=>h.id), ['hb']);
  assert.deepEqual(posts[1].changes.map(p=>p.path.at(-1)), ['b_2026-12-15']);
  assert.equal(run("data.schedules.w.g['p_2026-12-15'][0].note"), 'colleague');
  assert.equal(run('hasPendingSync()'),false);
});

test('per-order rebase handles simultaneous additions, moves, and edits within one cell', () => {
  const {run} = syncPage();
  const results = run(`(() => {
    const server=fixture(2,'theirs'), base=fixture(1,'old'), draft=fixture(1,'mine');
    server.schedules.w.g['p_2026-12-15'].push({orderId:'B'});
    draft.schedules.w.g['p_2026-12-15'].push({orderId:'C'});
    const chosen = rebaseDraft(server,base,draft,true);
    draft.schedules.w.g['q_2026-12-15']=[draft.schedules.w.g['p_2026-12-15'].shift()];
    const accepted = rebaseDraft(server,base,draft);
    return JSON.stringify([chosen.merged.schedules.w.g,accepted.merged.schedules.w.g,accepted.conflicts.length]);
  })()`);
  const [mine,theirs,count] = JSON.parse(results);
  assert.equal(count,1);
  assert.deepEqual(mine['p_2026-12-15'].map(x=>x.orderId),['A','B','C']);
  assert.equal(mine['p_2026-12-15'][0].note,'mine');
  assert.equal(theirs['p_2026-12-15'][0].note,'theirs');
  assert.equal(theirs['q_2026-12-15'],undefined);
});

test('unsaved changes are persisted with their server baseline', () => {
  const { context, values } = createFrontendContext();
  evaluate(context, `
    lastServerData = { schedules: { w1: { g1: {} } } };
    data = { schedules: { w1: { g1: { p1_2026_08_03: [{ note: '草稿' }] } } } };
    pendingHistoryEntries = [{ id: 'h1', action: 'modify' }];
    writePersistentOutbox();
  `);
  const outbox = JSON.parse(values.get(evaluate(context, 'outboxStorageKey()')));
  assert.equal(outbox.version, 1);
  assert.equal(outbox.draftState.schedules.w1.g1.p1_2026_08_03[0].note, '草稿');
  assert.deepEqual(outbox.historyEntries.map(entry => entry.id), ['h1']);
});

test('reopening merges an unsaved draft with unrelated server changes', () => {
  const { context } = createFrontendContext();
  const result = evaluate(context, `
    (() => {
      const outbox = {
        version: 1,
        baseState: {
          groups: [{ id: 'g1', name: '一组' }],
          schedules: { w1: { g1: {} } }
        },
        draftState: {
          groups: [{ id: 'g1', name: '一组' }],
          schedules: { w1: { g1: { p1_2026_08_03: [{ note: '本机草稿' }] } } }
        },
        historyEntries: []
      };
      restoreOutboxAgainstServer({
        _revision: 9,
        _updated: Date.now(),
        groups: [{ id: 'g1', name: '同事更新的小组名' }],
        schedules: { w1: { g1: {} } }
      }, outbox);
      return {
        groupName: data.groups[0].name,
        note: data.schedules.w1.g1.p1_2026_08_03[0].note,
        requested: syncRequested
      };
    })()
  `);
  assert.equal(result.groupName, '同事更新的小组名');
  assert.equal(result.note, '本机草稿');
  assert.equal(result.requested, true);
});

test('declining a restored conflict adopts the server and clears the outbox', () => {
  const { context, values } = createFrontendContext(false);
  const key = evaluate(context,'outboxStorageKey()');
  values.set(key, '{"version":1}');
  const result = evaluate(context, `
    (() => {
      const outbox = {
        version: 1,
        baseState: { groups: [{ id: 'g1', name: '原名称' }] },
        draftState: { groups: [{ id: 'g1', name: '我的名称' }] },
        historyEntries: [{ id: 'h1' }]
      };
      restoreOutboxAgainstServer({
        _revision: 10,
        _updated: Date.now(),
        groups: [{ id: 'g1', name: '同事名称' }]
      }, outbox);
      return { name: data.groups[0].name, history: pendingHistoryEntries.length };
    })()
  `);
  assert.equal(result.name, '同事名称');
  assert.equal(result.history, 0);
  assert.equal(values.has(key), false);
});

test('beforeunload warns only while work is pending', () => {
  const { context, windowEvents } = createFrontendContext();
  const handler = windowEvents.get('beforeunload');
  assert.equal(typeof handler, 'function');

  const cleanEvent = { preventDefault() { this.prevented = true; } };
  handler(cleanEvent);
  assert.equal(cleanEvent.prevented, undefined);

  evaluate(context, `
    lastServerData = { schedules: {} };
    data = { schedules: { w1: {} } };
    writePersistentOutbox();
  `);
  const dirtyEvent = { preventDefault() { this.prevented = true; } };
  handler(dirtyEvent);
  assert.equal(dirtyEvent.prevented, true);
  assert.equal(dirtyEvent.returnValue, '');
});

test('lost acknowledgement is retried verbatim across reload, later edits use another ID', async () => {
  const first = syncPage(), requests = [];
  first.context.fetch = async (_,req) => { requests.push(req.body); throw Error('response lost'); };
  await first.run(`data.schedules.w.g['p_2026-12-15'][0].note='first';
    pendingHistoryEntries=[{id:'ha'}]; syncRequested=true; drainSyncQueue()`);
  first.run(`data.schedules.w.g['p_2026-12-15'][0].note='later';
    pendingHistoryEntries.push({id:'hb'}); writePersistentOutbox()`);
  const next = syncPage();
  next.context.window.crypto.randomUUID = () => 'after-reload';
  next.values.set(next.run('outboxStorageKey()'), first.values.get(first.run('outboxStorageKey()')));
  next.context.fetch = async (_, req) => {
    requests.push(req.body);
    const json = async () => ({state: next.run(requests.length === 2 ? "fixture(2,'first')" : "fixture(3,'later')")});
    return {ok:true,status:200,json};
  };
  await next.run("restoreOutboxAgainstServer(fixture(2,'first'),readPersistentOutbox());drainSyncQueue()");
  assert.equal(requests.length,3);
  assert.equal(requests[0],requests[1]);
  assert.notEqual(JSON.parse(requests[2]).mutationId,JSON.parse(requests[1]).mutationId);
  assert.deepEqual(JSON.parse(requests[2]).historyEntries,[{id:'hb'}]);
  assert.equal(next.run('hasPendingSync()'),false);
});

test('delayed polling response cannot replace a newer save or a just-started edit', async () => {
  for (const saved of [true,false]) {
    const page=syncPage(), {run,context}=page;
    context.fetch=async url=>({ok:true,json:async()=>{
      if(url.endsWith('/api/ping')) return {_revision:2};
      assert.ok(url.endsWith('/api/state?since=1'));
      run(saved ? "restoreOutboxAgainstServer(fixture(3,'newer'),null)" : "data.schedules.w.g['p_2026-12-15'][0].note='newer'");
      return run("fixture(2,'stale')");
    }});
    run('startPolling()');
    await page.poll();
    assert.equal(run("data.schedules.w.g['p_2026-12-15'][0].note"),'newer');
    assert.equal(run('serverRevision'),saved?3:1);
  }
});

test('incremental sync updates one cell and preserves siblings; invalid chain falls back to full', async () => {
  const page=syncPage(), {run,context}=page;
  const results=[{_revision:2},{from:1,_revision:2,delta:[
    {path:['schedules','w','g','q'],after:{exists:true,value:[{orderId:'B'}]}}
  ]},{_revision:3},{from:1,_revision:3,delta:[]},run("fixture(3,'fallback')")];
  context.fetch=async()=>({ok:true,json:async()=>results.shift()});
  run('startPolling()');
  await page.poll();
  assert.equal(run("data.schedules.w.g['p_2026-12-15'][0].note"),'old');
  assert.equal(run("data.schedules.w.g.q[0].orderId"),'B');
  await page.poll();
  assert.equal(run("data.schedules.w.g['p_2026-12-15'][0].note"),'fallback');
  assert.equal(results.length,0);
});
