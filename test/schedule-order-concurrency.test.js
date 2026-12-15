const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const domain = require('../public/js/schedule-domain');
const form = require('../public/js/structured-schedule');
const { summarizeEfficiency } = require('../lib/feishu-efficiency');

const source = fs.readFileSync(path.join(__dirname, '../public/js/schedule-core.js'), 'utf8');
const week = '2026-12-14', day = '2026-12-17', tomorrow = '2026-12-18';
const noop = () => {};
function shot(id, external = false, quantity = 1) {
  return form.normalizeEntry({
    orderId: id, schemaVersion: 2, projectName: '项目' + id, projectId: 'project' + id,
    taskType: '拍摄', contact: { userId: 'contact', name: '编导' },
    startDate: day, endDate: day, external,
    items: [{ id: 'item' + id, productionType: '拍摄', ruleId: 'rule-24', shootingQuantity: quantity }],
  });
}

// Simulate another browser's committed update by replacing the live cell after
// a form, drag or history action captured an earlier snapshot.
function page(initial = []) {
  const cells = { ['p_' + day]: initial };
  const people = [
    { id: 'p', name: '甲', _cat: 'internal' }, { id: 'q', name: '乙', _cat: 'internal' },
    { id: 'e', name: '丙', _cat: 'external' },
  ];
  const groups = [{ id: 'group', name: '制作' }];
  const data = {
    groups, internalPeople: people.slice(0, 2), externalPeople: people.slice(2),
    weekPeople: { [week]: people }, weekGroups: { [week]: groups },
    weekGroupLocked: { [week]: true }, schedules: { [week]: { group: cells } }, timeOff: {},
  };
  const messages = [];
  const ctx = vm.createContext({
    data, currentWeek: new Date(week + 'T00:00:00'), activeGroupId: '__overview__', currentUser: null,
    window: {
      ScheduleDomain: { ...domain, pastRemovals: () => [] },
      ScheduleStructuredEditor: { ...form, openEditor: options => { ctx.editor = options; } },
    },
    document: { addEventListener: noop, querySelectorAll: () => [] },
    schedulePreviewNow: () => new Date('2026-12-15T04:00:00Z'),
    undoStack: [], redoStack: [], MAX_UNDO: 100, editing: null,
    saveData: () => { ctx.saves++; }, saves: 0, logChanges: noop, searchDingTalkContacts: noop,
    API_BASE: '', fetch: async () => ({ json: async () => ({ removed: [] }) }),
  });
  vm.runInContext(source, ctx);
  Object.assign(ctx, {
    toast: message => messages.push(message), messages, clearSelection: noop,
    renderAll: noop, renderOverview: noop, updateUndoHint: noop,
    open: idx => ctx.openStructuredEntryEditor({ groupId: 'group', personId: 'p', dateStr: day, idx, overview: true }),
    set: (entries, person = 'p', date = day) => { ctx.data.schedules[week].group[person + '_' + date] = entries; },
    read: (person = 'p', date = day) => ctx.getEntries('group', person, date),
    ids: (person, date) => Array.from(ctx.read(person, date), entry => entry.orderId),
  });
  return ctx;
}

test('edit follows its order through a sibling removal but cannot resurrect or overwrite a replaced order', () => {
  const a = shot('a'), b = shot('b'), c = shot('c');
  const p = page([b, a]);
  p.open(1);
  p.set([a, c]);
  const change = structuredClone(a);
  change.items[0].shootingQuantity = 3;
  p.editor.validateSave(change);
  p.editor.onSave(change);
  assert.deepEqual(p.ids(), ['a', 'c']);
  assert.equal(p.read()[0].items[0].shootingQuantity, 3);
  p.open(0);
  p.set([c]);
  assert.throws(() => p.editor.validateSave(change), /原排班已被/);
  p.editor.onSave(change);
  assert.deepEqual(p.ids(), ['c']);
  assert.equal(p.saves, 1);
});

test('editing or dragging a changed order with the same ID is refused', () => {
  const p = page([shot('a')]);
  p.open(0);
  const snapshot = p.read();
  p.set([shot('a', false, 4)]);
  assert.throws(() => p.editor.validateSave(snapshot[0]), /原排班已被/);
  p.moveBlock('group', 'p', day, 0, 'q', day, snapshot);
  assert.equal(p.read()[0].items[0].shootingQuantity, 4);
  assert.deepEqual(p.ids('q'), []);
  assert.equal(p.saves, 0);
});

function catalogEditor() {
  const original = form.normalizeEntry({
    ...shot('edit'), taskType:'剪辑',
    items: ['one','two'].map(id => ({id,productionType:'剪辑',productType:'剪辑',
      videoName:id, videoId:'video_'+id, ruleId:'rule-1', nameConfirmed:true})),
  });
  const p = page([original]);
  p.open(0);
  const draft = structuredClone(original);
  draft.items[0].videoName = '改名后';
  const result = form.normalizeEntry({...draft, updatedAt:'2026-12-15T06:00:00.000Z'});
  async function returnVideoUpdate() {
    const latest = form.normalizeEntry(result);
    p.set([latest]);
    // The catalog dialog updates options.entry, but the outer draft still
    // contains values from when the editor was opened.
    p.editor.entry = structuredClone(latest);
    p.loadData = async () => true;
    await p.editor.onVideoUpdated(p.data);
  }
  return {p, draft, result, returnVideoUpdate};
}

test('a catalog acknowledgement never blesses a concurrent contact, effort, or sibling-video change', async () => {
  for (const field of ['contact','remark','sibling']) {
    const {p, draft, result, returnVideoUpdate} = catalogEditor();
    if (field === 'contact') result.contact = {userId:'new', name:'同事新选对接人'};
    if (field === 'remark') result.items[0].remark = '同事新增备注';
    if (field === 'sibling') result.items[1].videoName = '同事更正的另一条视频';
    await returnVideoUpdate();
    const before = p.read();
    assert.throws(() => p.editor.validateSave(draft), /重新打开核对/, field);
    p.editor.onSave(draft);
    assert.deepEqual(p.read(), before);
    assert.equal(p.saves, 0);
  }
});

test('a catalog-only change still allows a local contact edit, but not a later remote update', async () => {
  for (const later of [false,true]) {
    const {p, draft, returnVideoUpdate} = catalogEditor();
    draft.contact = {userId:'local',name:'本次选择'};
    await returnVideoUpdate();
    if (later) {
      const remote = p.read()[0];
      remote.contact = {userId:'new',name:'同事后改'};
      p.set([remote]);
      assert.throws(() => p.editor.validateSave(draft), /原排班已被修改/);
      assert.equal(p.saves, 0);
    } else {
      p.editor.validateSave(draft);
      p.editor.onSave(draft);
      assert.equal(p.read()[0].contact.name, '本次选择');
      assert.equal(p.read()[0].items[0].videoName, '改名后');
      assert.equal(p.saves, 1);
    }
  }
});

test('delete follows the selected ID; later updates survive undo and redo', async () => {
  const a = shot('a'), b = shot('b'), c = shot('c');
  const p = page([b, a]);
  p.selectScheduleBlock({ dataset: { gid: 'group', pid: 'p', date: day, idx: '1', orderId: 'a' }, classList: { add: noop } });
  p.set([a, c]);
  p.deleteSelectedScheduleBlock();
  assert.deepEqual(p.ids(), ['c']);
  p.set([c, b]);
  await p.undo();
  assert.deepEqual(p.ids(), ['a', 'c', 'b']);
  p.set([a, shot('c', false, 8), b]);
  await p.redo();
  assert.deepEqual(p.ids(), ['c', 'b']);
  assert.equal(p.read()[0].items[0].shootingQuantity, 8);
});

test('undo of an addition removes only that order; redo preserves a concurrent addition', async () => {
  const p = page();
  p.open(-1);
  p.editor.onSave(shot('a'));
  p.set([...p.read(), shot('b')]);
  await p.undo();
  assert.deepEqual(p.ids(), ['b']);
  p.set([...p.read(), shot('c')]);
  await p.redo();
  assert.deepEqual(p.ids(), ['a', 'b', 'c']);
});

test('a delayed deletion confirmation does not remove a modified target or a new sibling', () => {
  for (const targetChanged of [false, true]) {
    const a = shot('a'), b = shot('b');
    const p = page([a]);
    let confirm;
    p.window.ScheduleDomain.pastRemovals = () => [{ id: 'a' }];
    p.showPastDeletionConfirmation = (_, accept) => { confirm = accept; };
    p.selectScheduleBlock({ dataset: { gid: 'group', pid: 'p', date: day, idx: '0', orderId: 'a' }, classList: { add: noop } });
    p.deleteSelectedScheduleBlock();
    assert.equal(p.saves, 0);
    p.set([b, targetChanged ? shot('a', false, 8) : a]);
    confirm();
    assert.deepEqual(p.ids(), targetChanged ? ['b', 'a'] : ['b']);
    assert.equal(p.saves, targetChanged ? 0 : 1);
  }
});

test('a sibling edit survives an independent edit, undo and redo', async () => {
  const a = shot('a'), b = shot('b');
  const p = page([a, b]);
  p.open(0);
  const edited = structuredClone(a);
  edited.items[0].shootingQuantity = 2;
  p.editor.onSave(edited);
  p.set([shot('b', false, 7), edited]);
  await p.undo();
  assert.deepEqual(p.ids(), ['b', 'a']);
  assert.equal(p.read()[0].items[0].shootingQuantity, 7);
  assert.equal(p.read()[1].items[0].shootingQuantity, 1);
  await p.redo();
  assert.equal(p.read()[0].items[0].shootingQuantity, 7);
  assert.equal(p.read()[1].items[0].shootingQuantity, 2);
});

test('a changed target blocks the whole inverse move and leaves both stacks intact', async () => {
  const p = page([shot('a')]);
  p.moveBlock('group', 'p', day, 0, 'q', tomorrow);
  const changed = p.read('q', tomorrow)[0];
  changed.items[0].shootingQuantity = 5;
  p.set([changed], 'q', tomorrow);
  await p.undo();
  assert.deepEqual(p.ids(), []);
  assert.equal(p.read('q', tomorrow)[0].items[0].shootingQuantity, 5);
  assert.equal(p.undoStack.length, 1);
  assert.equal(p.redoStack.length, 0);
  assert.equal(p.saves, 1);
});

test('a changed target blocks redo; legacy text requires an unchanged cell', async () => {
  const p = page([shot('a')]);
  p.moveBlock('group', 'p', day, 0, 'q', tomorrow);
  await p.undo();
  p.set([shot('a', false, 8)]);
  await p.redo();
  assert.deepEqual(p.ids('q', tomorrow), []);
  assert.equal(p.read()[0].items[0].shootingQuantity, 8);
  assert.equal(p.redoStack.length, 1);
  assert.equal(p.mergeOrderChanges([{ note: '旧' }], [], [{ note: '旧' }, { note: '新' }]), null);
});

test('external ↔ internal drag follows destination eligibility, including undo/redo and date normalization', async () => {
  const p = page();
  p.set([shot('a', true)], 'e');
  const rows = () => Object.values(summarizeEfficiency(p.data));
  assert.equal(rows().length, 0);
  p.moveBlock('group', 'e', day, 0, 'p', tomorrow);
  assert.equal(rows().length, 1);
  assert.equal(p.read('p', tomorrow)[0].external, false);
  assert.equal(p.read('p', tomorrow)[0].startDate, tomorrow);
  await p.undo();
  assert.equal(p.read('e')[0].external, true);
  assert.equal(rows().length, 0);
  await p.redo();
  assert.equal(rows().length, 1);
  p.moveBlock('group', 'p', tomorrow, 0, 'e', tomorrow);
  assert.equal(p.read('e', tomorrow)[0].external, true);
  assert.equal(rows().length, 0);
});
