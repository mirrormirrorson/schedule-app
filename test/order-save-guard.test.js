const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const domain = require('../public/js/schedule-domain');
const form = require('../public/js/structured-schedule');

const week = '2026-12-14', next = '2026-12-15';
const shot = id => form.normalizeEntry({
  orderId: id, schemaVersion: 2, projectName: '项目', projectId: 'project',
  taskType: '拍摄', contact: { userId: 'contact', name: '编导' },
  startDate: week, endDate: week,
  items: [{ id: 'item' + id, productionType: '拍摄', ruleId: 'rule-24', shootingQuantity: 1 }],
});
function page() {
  const noop = () => {};
  const ctx = vm.createContext({
    week, next, shot, noop, messages: [], saves: 0,
    window: { location: { origin: 'https://test.invalid' }, addEventListener: noop,
      ScheduleDomain: { ...domain, pastRemovals: () => [] }, ScheduleStructuredEditor: form },
    document: { addEventListener: noop, querySelectorAll: () => [] },
    currentUser: { id: 'author' }, isPermissionAdmin: () => true, logChanges: noop,
  });
  const run = code => vm.runInContext(code, ctx);
  for (const file of ['state-sync', 'schedule-core']) {
    run(fs.readFileSync(path.join(__dirname, '../public/js/' + file + '.js'), 'utf8'));
  }
  run(`
    currentWeek = new Date(week + 'T00:00:00');
    activeGroupId = '__overview__';
    data.internalPeople = [{ id: 'p', name: '老师' }];
    data.groups = [{id:'group', name:'制作'}];
    saveData = () => saves++;
    toast = msg => messages.push(msg);
    renderAll = renderOverview = clearSelection = updateUndoHint = noop;
    setEntries('group', 'p', week, [shot('a'), shot('b')]);
    const ids = day => getEntries('group', 'p', day).map(row => row.orderId).join(',');
    const move = index => moveBlock('group', 'p', week, index, 'p', next);
  `);
  return run;
}

test('a slow save blocks only the affected order, including a second move and undo/redo', () => {
  const run = page();
  run("inFlightHistoryEntries = [{ orderIds:['a'] }]; move(0)");
  assert.match(run('messages.at(-1)'), /还在保存/);
  assert.equal(run('ids(week)'), 'a,b');
  assert.equal(run('ids(next)'), '');
  assert.equal(run('saves + undoStack.length'), 0);
  run('move(1)');
  assert.equal(run('ids(week)'), 'a');
  assert.equal(run('ids(next)'), 'b');
  run("pendingHistoryEntries = [{ orderIds:['b'] }]; replayHistory(true)");
  assert.equal(run('undoStack.length'), 1);
  assert.equal(run('redoStack.length'), 0);
  assert.equal(run('saves'), 1);
  run('pendingHistoryEntries = []; replayHistory(true)');
  assert.equal(run('ids(week)'), 'a,b');
  run("inFlightHistoryEntries = [{ orderIds:['b'] }]; replayHistory(false)");
  assert.equal(run('redoStack.length'), 1);
  assert.equal(run('saves'), 2);
  run('inFlightHistoryEntries = []; replayHistory(false)');
  assert.equal(run('ids(next)'), 'b');
  assert.equal(run('saves'), 3);
});

test('returning to a compensated position requires confirmation even without a new claim', () => {
  const run = page();
  run(`
    let accept;
    window.SchedulePoints = { preview: () => [{ eligible: false, withdrawals: ['old'] }] };
    showPastDeletionConfirmation = (_, confirm) => { accept = confirm; };
    move(0);
  `);
  assert.equal(run('ids(week)'), 'a,b');
  assert.equal(run('saves'), 0);
  run('accept()');
  assert.equal(run('ids(next)'), 'a');
  assert.equal(run('saves'), 1);
});

test('server placement clocks survive snapshots without generating client writes', () => {
  const run = page();
  run('data.orderPlacement = { a: { since: 123 } }');
  assert.equal(run('editableSnapshot(data).orderPlacement.a.since'), 123);
  assert.equal(run('buildPatches({}, {orderPlacement: data.orderPlacement}).length'), 0);
});

test('a changed quote asks again; cancelling it keeps the block, history and save queue intact', () => {
  const run = page();
  run(`
    let accept, price=3, tick=0, quotes=[];
    window.SchedulePoints={preview:()=>[{action:'move',orderId:'a',eligible:true,points:price,createdAt:++tick}]};
    showPastDeletionConfirmation=(_,confirm,rows)=>{accept=confirm;quotes.push(rows[0].points);};
    move(0);
  `);
  assert.equal(run("quotes.join(',')"),'3');
  assert.equal(run('saves+undoStack.length'),0);
  assert.equal(run('ids(week)'),'a,b');
  run('price=7;accept()');
  assert.equal(run("quotes.join(',')"),'3,7');
  assert.equal(run('saves+undoStack.length'),0);
  run('accept()');
  assert.equal(run('saves'),1);
  assert.equal(run('ids(next)'),'a');
  assert.equal(run("quotes.join(',')"),'3,7');
});

test('redo confirms the original release instead of charging for the intermediate position', () => {
  const run=page();
  run(`
    let accept, quote, price=7;
    window.SchedulePoints={preview:()=>[{action:'move',orderId:'a',personName:'老师',dates:[week],eligible:true,points:price}]};
    showPastDeletionConfirmation=(_,confirm,rows)=>{accept=confirm;quote=rows[0];};
    move(0);accept();price=13;replayHistory(true);
  `);
  assert.equal(run('quote.withdrawals[0].points'),7);
  assert.equal(run('saves'),1);
  run('accept();replayHistory(false)');
  assert.equal(run('quote.points'),7);
  assert.equal(run('quote.replay'),'重做');
  assert.equal(run('saves'),2);
  run('accept()');
  assert.equal(run('saves'),3);
});
