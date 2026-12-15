const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('browsing old and upcoming weeks creates no draft; first real order stores just its week', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/js/schedule-core.js'), 'utf8');
  const data = {
    internalPeople: [{id:'p', name:'老师'}], externalPeople: [],
    groups: [{id:'real'}], weekGroups: {'2026-12-07': [{id:'old'}]},
    schedules: {'2026-12-07': {old: {'p_2026-12-07': [{note:'旧排班'}]}}}
  };
  const original = structuredClone(data);
  const ctx = vm.createContext({
    data, window: { ScheduleDomain: require('../public/js/schedule-domain') },
    wsKey: () => ctx.week, scheduleWeekKey: () => '2026-12-21',
    skey: (p,d) => p+'_'+d
  });
  vm.runInContext(src.slice(src.indexOf('function allPeople()'),src.indexOf('function entryPlainText(')),ctx);
  for (const week of ['2026-11-30','2026-12-07','2026-12-14','2026-12-21']) {
    ctx.week = week;
    assert.equal(ctx.weekPeople()[0].id,'p');
    assert.equal(ctx.weekGroups()[0].id,week==='2026-12-07'?'old':'real');
  }
  assert.deepEqual(data,original);
  ctx.setEntries('real','p','2026-12-22',[{note:'新排班'}]);
  assert.deepEqual(Object.keys(data.weekPeople),['2026-12-21']);
  assert.equal(data.weekGroups['2026-12-21'][0].id,'real');
  assert.equal(data.weekGroupLocked['2026-12-21'],true);
  assert.equal(ctx.getEntries('real','p','2026-12-22')[0].note,'新排班');
  assert.deepEqual(data.schedules['2026-12-07'],original.schedules['2026-12-07']);
});
