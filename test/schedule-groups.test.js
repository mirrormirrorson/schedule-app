const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ScheduleGroupConflict, validateScheduleGroups } = require('../lib/schedule-groups');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'schedule-groups-'));
process.env.DB_PATH = path.join(dir, 'db.json');
delete process.env.DATABASE_URL;
delete process.env.SCHEDULE_V2_START_DATE;
const { app, store, PostgresStore } = require('../server');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const week = '2026-07-20';
const second = '2026-07-27';
const groups = [{ id: 'g12345', name: '真实组' }];
const fallback = ['g1', 'g2', 'g3', 'g4'].map(id => ({ id }));
const cells = { ['p_' + week]: [{ note: '单号与内容不能出现在错误里' }] };
const seed = {
  groups,
  weekGroups: { [week]: groups },
  weekGroupLocked: { [week]: true },
  schedules: { [week]: { g12345: cells, __overview__: cells } },
};
const reset = { groups: fallback, weekGroups: { [week]: fallback }, weekGroupLocked: {} };
const changes = Object.entries(reset).map(([key, value]) => ({
  path: [key], before: { exists: true, value: seed[key] }, after: { exists: true, value },
}));

test('patch and replace reject offline group reset atomically without leaking schedule data', async t => {
  await store.init();
  const initial = await store.getState();
  await store.replaceState({
    ...initial, ...seed, schedules: { [week]: { g12345: cells } },
  }, initial._revision);
  const state = await store.getState();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const [route, body] of [
    ['/api/state/patch', { mutationId: 'stale-defaults', changes }],
    ['/api/state', { ...state, ...reset }],
  ]) {
    const res = await fetch(origin + route, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { ok: false, error: 'schedule_group_conflict' });
    assert.deepEqual(await store.getState(), state);
  }
});

test('visibility is governed by week override, falling back to the template', () => {
  const other = [{ id: 'g67890' }];
  const conflict = overrides => assert.throws(
    () => validateScheduleGroups(seed, { ...seed, ...overrides }), ScheduleGroupConflict);
  conflict({ weekGroups: { [week]: other } });
  conflict({ weekGroups: { [week]: [] } });
  conflict({ groups: other, weekGroups: {} });
  conflict({ groups: fallback });
  // Existing weekly snapshots survive legitimate template removal and renaming.
  validateScheduleGroups(seed, { ...seed, groups: [] });
  validateScheduleGroups(seed, { ...seed, groups: [{ id: 'g12345', name: '新名字' }] });
  validateScheduleGroups(seed, { ...seed, weekGroups: {}, schedules: { [week]: { g12345: {} } } });
  validateScheduleGroups(seed, { ...seed, groups: [], weekGroups: {}, schedules: {} });
});

test('stale tabs cannot write to a retired group or revive fallback IDs in a new week', () => {
  const schedules = { ...seed.schedules, [second]: { g1: { ['p_' + second]: [{ note: '新单' }] } } };
  for (const weekGroups of [seed.weekGroups, { ...seed.weekGroups, [second]: fallback }]) {
    assert.throws(() => validateScheduleGroups(seed, { ...seed, weekGroups, schedules }), ScheduleGroupConflict);
  }
  validateScheduleGroups(seed, { ...seed, schedules: { ...seed.schedules, [second]: { g12345: cells } } });
  validateScheduleGroups({ groups: [] }, { groups: fallback, schedules: { [week]: { g1: cells } } });
  validateScheduleGroups({ ...seed, ...reset }, seed);
});

test('Postgres rejects the reset under lock, before writes, with no extra reads', async () => {
  const sql = [];
  const client = {
    async query(text) {
      sql.push(text);
      if (text.includes('FROM app_state')) return { rows: [{ revision: 3 }] };
      return { rowCount: 0 };
    },
    release() {},
  };
  const pg = new PostgresStore('postgresql://localhost/test', {}, { pool: { connect: async () => client } });
  pg.setStateCache({ ...seed, _revision: 3, _updated: Date.now() });
  await assert.rejects(pg.applyPatch({ mutationId: 'stale-form', changes, historyEntries: [] }), ScheduleGroupConflict);
  assert.equal(sql.length, 4);
  assert.match(sql[1], /FOR UPDATE/);
  assert.match(sql[2], /FROM mutations/);
  assert.equal(sql.at(-1), 'ROLLBACK');
  assert.equal((await pg.getState())._revision, 3);
});
