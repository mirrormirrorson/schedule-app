const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/js/schedule-core.js'), 'utf8');
const clipboard = require('../public/js/grid-clipboard');

test('selected block copies only that order, including span and item details, without copying its sibling', () => {
  const entries = [{ note: 'first', orderId: 'first' }, { note: 'second', orderId: 'second', startDate: '2026-12-14', endDate: '2026-12-16', items: [{ videoName: 'v' }] }];
  const context = { selectedScheduleBlock: { group: 'g', personId: 'p', date: '2026-12-14', index: 1, snapshot: JSON.stringify(entries) }, getEntries: () => entries, entryPlainText: e => e.note, writeClipboardGrid() {}, toast() {} };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function copySelectedScheduleBlock()'), source.indexOf('function copySelection()')), context);
  assert.equal(context.copySelectedScheduleBlock(), true);
  assert.equal(context.clipData.kind, 'schedule-block');
  assert.equal(context.clipData.blockData[0][0].length, 1);
  assert.equal(context.clipData.blockData[0][0][0].orderId, 'second');
  assert.equal(context.clipData.blockData[0][0][0].endDate, '2026-12-16');
  context.clipData.blockData[0][0][0].items[0].videoName = 'changed';
  assert.equal(entries[1].items[0].videoName, 'v');
  context.selectedScheduleBlock.snapshot = '[]';
  context.clipData = null;
  assert.equal(context.copySelectedScheduleBlock(), true);
  assert.equal(context.clipData, null);
  context.selectedScheduleBlock = null;
  assert.equal(context.copySelectedScheduleBlock(), false);
});

test('single-block clipboard marker survives both system clipboard and permission-denied fallback', async () => {
  const clip = { kind: 'schedule-block', rows: 1, cols: 1, data: [['one']], blockData: [[[{ note: 'one' }]]] };
  const context = { clipData: clip, navigator: { clipboard: { readText: async () => 'one' } }, ScheduleGridClipboard: clipboard };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('async function readClipboardGrid()'), source.indexOf('function copySelectedScheduleBlock()')), context);
  assert.equal((await context.readClipboardGrid()).kind, 'schedule-block');
  context.navigator.clipboard.readText = async () => { throw Error('denied'); };
  assert.equal((await context.readClipboardGrid()).kind, 'schedule-block');
});

test('pasting one block stages an append, keeps target siblings, and always runs copy review', async () => {
  for (const overview of [true, false]) {
    const old = [{ note: 'target', orderId: 'existing' }];
    let reviewed;
    const context = { requireScheduleWeekEdit: () => true, activeGroupId: overview ? '__overview__' : 'g', readClipboardGrid: async () => ({ kind: 'schedule-block', rows: 1, cols: 1, data: [['target']], blockData: [[[{ note: 'target' }]]] }),
      getOverviewSelectedCells: () => [{ r: 0, c: 0, person: { id: 'p' }, dateStr: '2026-12-15', gid: 'g' }], getSelectedCells: () => [{ r: 0, c: 0, person: { id: 'p' }, dateStr: '2026-12-15' }], weekDates: () => [], currentWeek: null, weekPeople: () => [], ScheduleGridClipboard: clipboard,
      getTimeOff: () => false, getEntries: () => old, getCellEntries: () => old, cloneEntriesForCopy: entries => entries.map(e => ({ ...e, orderId: 'new' })), setEntries() {}, setCellEntries() {}, reviewStructuredCopies: changes => { reviewed = changes; }, renderAll() {}, highlightOverviewSelection() {}, renderEditTable() {}, toast() {} };
    vm.createContext(context);
    vm.runInContext(source.slice(source.indexOf('async function pasteToSelection()'), source.indexOf('// ========================= 填充 =========================')), context);
    await context.pasteToSelection();
    assert.equal(reviewed[0].newVal.length, 2);
    assert.equal(reviewed[0].newVal[0].orderId, 'existing');
    assert.equal(reviewed[0].newVal[1].orderId, 'new');
    assert.equal(old.length, 1);
  }
});

test('header remains above selected/resizing cards; only new count labels are red', () => {
  const css = fs.readFileSync(path.join(__dirname, '../public/css/production-form.css'), 'utf8');
  assert.match(css, /\.schedule-table thead th \{ z-index:50;/);
  assert.match(css, /\.schedule-table thead th:first-child \{ z-index:51;/);
  assert.match(css, /\.schedule-export \.structured-card-count \{ color:#c62828;/);
  assert.doesNotMatch(css, /\.schedule-table \.ov-block \*/);
  assert.match(source, /function copySelection\(\) \{\s*if \(copySelectedScheduleBlock\(\)\) return;/);
});
