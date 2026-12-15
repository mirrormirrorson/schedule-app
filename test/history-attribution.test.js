const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const os = require('node:os');

delete process.env.DATABASE_URL;
delete process.env.DINGTALK_LOGIN_BINDINGS_FILE;
process.env.DB_PATH = path.join(os.tmpdir(), 'history-test-' + process.pid, 'empty.json');
process.env.DINGTALK_LOGIN_REDIRECT_URI = 'http://localhost:3477/auth/dingtalk/callback';
process.env.DINGTALK_NOTIFY_ENABLED = 'false';
process.env.DINGTALK_GROUP_NOTIFY_ENABLED = 'false';

async function setup(t, oauth = false) {
  process.env.DINGTALK_LOGIN_REQUIRED = String(oauth);
  delete require.cache[require.resolve('../server')];
  const { app, store } = require('../server');
  store.persist = async () => {};
  const a = await store.identify('甲老师'), b = await store.identify('乙老师');
  if (oauth) {
    const { DingTalkAuth } = require('../lib/dingtalk-auth');
    t.mock.method(DingTalkAuth.prototype, 'session', () => ({ localId: a.id }));
  }
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = async (endpoint, body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', origin: 'http://localhost:3477' },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...await response.json() };
  };
  return { a, b, store, post };
}

test('wrong account, name or id rejects the whole patch; the original owner can retry once', async t => {
  const { a, b, store, post } = await setup(t);
  const draft = {
    mutationId: 'offline-original-identity', actor: a,
    changes: [{path: ['resolutions', 'slot'], before: {exists: false}, after: {exists: true, value: 'saved'}}],
    historyEntries: [{id: 'new', user: a.name, actorId: a.id}, {id: 'legacy', user: a.name}],
  };
  const before = await store.getState();
  for (const actor of [null, b, {id: b.id, name: a.name}]) {
    assert.equal((await post('state/patch', {...draft, actor})).status, 403);
  }
  for (const mismatch of [{user: b.name}, {actorId: b.id}]) {
    const wrong = structuredClone(draft);
    Object.assign(wrong.historyEntries[1], mismatch);
    assert.equal((await post('state/patch', wrong)).status, 403);
  }
  assert.deepEqual(await store.getState(), before);
  assert.equal(store.history.length, 0);
  assert.equal((await post('state/patch', draft)).status, 200);
  assert.equal((await post('state/patch', draft)).duplicate, true);
  assert.equal(store.history.length, 2);
  assert.ok(store.history.every(entry => entry.user === a.name && entry.actorId === a.id));
});

test('append requires a matching account; undo rejects mixed ownership and accepts legacy rows', async t => {
  const { a, b, store, post } = await setup(t);
  const entry = { opId: 'op-a', user: a.name };
  assert.equal((await post('history/append', entry)).status, 403);
  assert.equal((await post('history/append', {actor: a, ...entry, actorId: b.id})).status, 403);
  assert.equal((await post('history/append', {actor: b, historyEntries: [entry]})).status, 403);
  assert.equal((await post('history/append', {actor: a, ...entry})).count, 1);
  assert.equal(store.history[0].actorId, a.id);
  assert.equal(store.history[0].actor, undefined);
  await store.appendHistory([{id: 'legacy', opId: 'op-b', user: b.name}]);
  for (const request of [{opIds: ['op-a']}, {actor: b, opIds: ['op-b', 'op-a']}]) {
    assert.equal((await post('history/remove', request)).status, 403);
  }
  assert.equal(store.history.length, 2);
  assert.equal((await post('history/remove', {actor: b, opIds: ['op-b']})).removed.length, 1);
  assert.equal((await post('history/remove', {actor: a, opIds: ['op-a']})).removed.length, 1);
  assert.equal(store.history.length, 0);
});

test('OAuth cannot re-sign a draft carrying a different user or actor', async t => {
  const { a, b, store, post } = await setup(t, true);
  const draft = { mutationId: 'oauth-draft', historyEntries: [{user: a.name}] };
  assert.equal((await post('state/patch', {...draft, actor: b})).status, 403);
  assert.equal((await post('state/patch', {...draft, historyEntries: [{user: b.name}]})).status, 403);
  assert.equal((await post('history/append', [{user: b.name}])).status, 403);
  assert.equal((await post('state/patch', draft)).status, 200);
  assert.equal(store.history.length, 1);
  assert.equal(store.history[0].actorId, a.id);
});

test('Postgres undo checks ownership in the delete statement; denial does not change the cache', async () => {
  const { PostgresStore } = require('../server');
  const owner = { id: 'account-a', name: '甲老师' };
  const row = { id: 'h', opId: 'operation-a', actorId: owner.id, user: owner.name };
  let calls = 0;
  const pg = new PostgresStore('postgresql://localhost/test', {}, {pool: {
    async query(sql, values) {
      assert.deepEqual(values, [[row.opId], owner.name, owner.id]);
      assert.match(sql, /data->>'user' IS DISTINCT FROM \$2/);
      assert.match(sql, /data->>'actorId'/);
      assert.match(sql, /DELETE FROM history_entries[^;]+NOT EXISTS \(SELECT 1 FROM denied\)/);
      return {rows: [++calls === 1 ? {denied: true} : {denied: false, data: row}]};
    },
  }});
  pg.historyCache = [row];
  await assert.rejects(pg.removeHistory([row.opId], owner), {status: 403});
  assert.deepEqual(pg.historyCache, [row]);
  assert.deepEqual(await pg.removeHistory([row.opId], owner), [row]);
  assert.deepEqual(pg.historyCache, []);
  assert.equal(calls, 2);
});
