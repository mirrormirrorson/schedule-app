const test = require('node:test');
const assert = require('node:assert/strict');
const {
  releaseCandidatesFromTransition, GroupNotificationDispatcher,
} = require('../lib/group-schedule-notifier');

const monday = '2026-12-14', tuesday = '2026-12-15', wednesday = '2026-12-16';
const now = new Date('2026-12-14T03:00:00Z');
const who = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }];
function sample(person = 'a', start = monday, end = wednesday) {
  const schedules = {};
  if (person) {
    const week = start < monday ? '2026-12-07' : monday;
    schedules[week] = { g: { [person + '_' + start]: [{
      kind: 'structured-v1', orderId: 'one', schemaVersion: 2, startDate: start, endDate: end,
    }] } };
  }
  return { internalPeople: who, schedules, timeOff: {} };
}
const diff = (a, b, time = now) => releaseCandidatesFromTransition(a, b, '操作老师', time)
  .map(item => [item.trigger, item.personId, item.date]);

test('shrinking, moving and handing off spans use actual dates, not only their anchors', () => {
  const before = sample();
  assert.deepEqual(diff(before, sample('a', monday, monday)), [
    ['release', 'a', tuesday], ['release', 'a', wednesday],
  ]);
  assert.deepEqual(diff(before, sample('a', tuesday, '2026-12-17')), [
    ['release', 'a', monday], ['fill', 'a', '2026-12-17'],
  ]);
  assert.deepEqual(diff(before, sample('b')), [monday, tuesday, wednesday].flatMap(day =>
    [['release', 'a', day], ['fill', 'b', day]]));
  assert.deepEqual(diff(before, sample()), []);
});

test('deletion across weeks ignores the past, overlaps, leave, and clearing leave alone', () => {
  const old = sample('a', '2026-12-13', '2026-12-21');
  const next = sample(null);
  next.schedules[monday] = { other: { ['a_' + wednesday]: [{ note: '另一个安排' }] } };
  next.timeOff[monday] = { ['a_' + tuesday]: true };
  const actual = diff(old, next, new Date('2026-12-14T16:15:00Z'));
  assert.deepEqual(actual, ['17', '18', '19', '20'].map(d => ['release', 'a', '2026-12-' + d]));
  const clearLeave = { ...next, timeOff: {} };
  assert.deepEqual(diff(next, clearLeave), []);
  assert.deepEqual(diff(clearLeave, next), [['fill', 'a', tuesday]]);
});

test('an empty weekly roster or legacy replacement keeps removed spans from notifying', () => {
  const before = sample(), after = sample(null);
  after.weekPeople = { [monday]: [] };
  assert.deepEqual(diff(before, after), []);
  after.weekPeople[monday] = who;
  after.schedules[monday] = { g: {
    ['a_' + monday]: '占用',
    ['a_' + tuesday]: { note: '占用' },
    ['a_' + wednesday]: '  ',
  } };
  assert.deepEqual(diff(before, after), [['release', 'a', wednesday]]);
});

test('file and PG patch paths evaluate watches inside the write, after conflict checks', async () => {
  delete process.env.DATABASE_URL;
  process.env.DB_PATH = require('node:path').join(require('node:os').tmpdir(), 'empty-release-' + process.pid, 'test.json');
  const { FileStore, PostgresStore } = require('../server');
  const seed = { ...sample(null), _revision: 8, groups: [{ id: 'g' }] };
  const week = '2026-07-06', cell = 'a_' + week, note = [{ note: '已占用' }];
  seed.schedules[week] = { g: { [cell]: note } };
  const file = new FileStore(seed);
  file.persist = async () => {};
  const client = {
    async query(sql) {
      if (sql.includes('FROM app_state')) return { rows: [{ revision: 8 }] };
      if (sql.includes('UPDATE app_state')) return { rows: [{ revision: 9, updated_at: new Date() }] };
      if (sql.includes('FROM mutations')) return { rowCount: 0 };
      return { rowCount: 1 };
    }, release() {},
  };
  const pg = new PostgresStore('postgresql://localhost/test', {}, { pool: { connect: async () => client } });
  pg.setStateCache(seed);
  for (const store of [file, pg]) {
    let calls = 0;
    const request = {
      mutationId: 'release-test', historyEntries: [],
      changes: [{ path: ['schedules', week, 'g', cell], before: { exists: true, value: note }, after: { exists: false } }],
      releaseCandidates(before, after) {
        calls++;
        return releaseCandidatesFromTransition(before, after, '操作老师', new Date(week + 'T02:00:00Z'));
      },
    };
    const stale = structuredClone(request.changes);
    stale[0].before = { exists: false };
    const conflict = await store.applyPatch({ ...request, changes: stale });
    assert.equal(conflict.conflicts.length, 1);
    assert.equal(calls, 0);
    const result = await store.applyPatch(request);
    assert.equal(calls, 1);
    assert.equal(result.groupNotificationWake, true);
  }
});

test('before delivery a refill via a continuation or leave prevents a stale release', async () => {
  const toSend = releaseCandidatesFromTransition(sample(), sample(null), '操作老师', now);
  const state = sample('a', monday, tuesday);
  state.timeOff[monday] = { ['a_' + wednesday]: true };
  const outcomes = [];
  const dispatcher = new GroupNotificationDispatcher({
    store: {
      getState: async () => state, nextGroupNotificationAt: async () => null,
      claimDueGroupNotifications: async () => toSend.map(payload => ({ kind: 'released-slot', payload, id: payload.date })),
      finishGroupNotification: async (id, result) => outcomes.push(result.status),
    },
    client: { configured: true, sendGroupMarkdown: async () => assert.fail('should not send') },
    enabled: true, conversationId: 'test', currentWeek: () => monday, today: () => monday,
  });
  await dispatcher.flush();
  assert.deepEqual(outcomes, ['skipped', 'skipped', 'skipped']);
});
