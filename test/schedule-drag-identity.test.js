const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const domain = require('../public/js/schedule-domain');
const form = require('../public/js/structured-schedule');

const get = name => fs.readFileSync(path.join(__dirname, '../public/js/' + name + '.js'), 'utf8');
const week = '2026-12-14', tue = '2026-12-15', thu = '2026-12-17';
const teacher = { id:'p', name:'执行人', _cat:'internal' };
const user = { id:'owner', name:'甲', directoryPerson:{userId:'d1'} };
const other = { id:'other', name:'乙', directoryPerson:{userId:'d2'} };
const noop = () => {};
const style = () => ({style:{}, classList:{add:noop, remove:noop}});

function page() {
  const listeners = new Map(), elements = new Map();
  const listen = (type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn]);
  const fire = (type, event = {}) => (listeners.get(type) || []).forEach(fn => fn(event));
  const store = new Map([['schedule_directory_user_v2','d1']]);
  const cells = Array.from({length:7}, (_,i) => ({
    ...style(), dataset:{r:'0', c:String(i), pid:'p', date:domain.addDays(week,i)},
    closest() { return this; },
    getBoundingClientRect: () => ({left:i*100,right:i*100+100,top:0,bottom:100}),
  }));
  const block = {
    ...style(), isConnected:true, dataset:{idx:'0',gid:'g',pid:'p',date:tue,orderId:'A'},
    closest(selector) {
      if (selector.includes('.ov-cell')) return cells[1];
      if (selector.includes('.ov-block') || selector.includes('.timeline-block')) return this;
      return null;
    },
  };
  elements.set('overviewTable', {querySelectorAll:()=>cells});
  elements.set('manageModal', style());
  const entry = form.normalizeEntry({
    orderId:'A', schemaVersion:2, projectName:'项目', projectId:'project', taskType:'拍摄',
    contact:{name:'对接人',userId:'contact'}, startDate:tue, endDate:thu,
    items:[{id:'item',productionType:'拍摄',ruleId:'rule-24',shootingQuantity:1}],
  });
  const groups = [{id:'g',name:'制作'}];
  let serial = 0;
  const messages = [], requests = [];
  const ctx = vm.createContext({
    window: {
      addEventListener:listen, ScheduleDomain:{...domain,pastRemovals:()=>[]},
      ScheduleStructuredEditor:{...form,openEditor:options=>{ctx.editor=options;}},
      ScheduleSpans:require('../public/js/schedule-spans'),
    },
    document:{
      hidden:false, addEventListener:listen, querySelectorAll:()=>[],
      getElementById:id=>elements.get(id) || null,
      createElement:()=>({...style(),querySelector:()=>({}),showModal:noop}),
      body:{appendChild:el=>elements.set(el.id,el)},
    },
    localStorage:{ getItem:key=>store.get(key) ?? null, setItem:(key,value)=>store.set(key,value) },
    currentWeek:new Date(week+'T00:00:00'), activeGroupId:'__overview__', editing:null,
    data:{
      groups, internalPeople:[teacher], externalPeople:[], weekPeople:{[week]:[teacher]},
      weekGroups:{[week]:groups}, weekGroupLocked:{[week]:true},
      schedules:{[week]:{g:{['p_'+tue]:[entry]}}}, timeOff:{},
    },
    undoStack:[], redoStack:[], MAX_UNDO:100, pendingHistoryEntries:[],
    clipData:null, selExtra:new Set(), sel:null, activeCell:null, fillDragging:false,
    cloneValue:structuredClone, newMutationId:()=>String(++serial),
    user,other, schedulePreviewNow:()=>new Date(week+'T00:00:00'),
    saveData:noop, requestSync:noop, hasPendingSync:()=>false,
    fetch:async url=>{requests.push(url);throw Error('unexpected request');},
    API_BASE:'', searchDingTalkContacts:noop,
  });
  const run = code => vm.runInContext(code,ctx);
  run(get('schedule-core'));
  run(get('identity-history'));
  Object.assign(ctx,{
    renderAll:noop, renderOverview:noop, updateUndoHint:noop, clearSelection:noop,
    highlightOverviewSelection:noop, toast:m=>messages.push(m),
  });
  run('currentUser=user');
  const mouse = (type,x,buttons=1,button=0) => fire(type,{
    target:block,clientX:x,clientY:50,button,buttons,
  });
  const drop = x => { mouse('mousemove',x); mouse('mouseup',x,0); };
  const read = day=>ctx.getEntries('g','p',day)[0];
  return {ctx,fire,run,store,messages,elements,block,requests,mouse,drop,read};
}

test('right click, lost mouseup, interrupted gestures and original-day jitter cannot move a multi-day order', () => {
  for (const stop of ['right','release','blur','hidden','cancel','escape','rerender','jitter','second-click']) {
    const p = page();
    p.mouse('mousedown',350,stop==='right'?2:1,stop==='right'?2:0);
    p.mouse('mousemove',330);
    if (stop === 'release') p.mouse('mousemove',320,0);
    if (stop === 'blur') p.fire('blur');
    if (stop === 'hidden') { p.ctx.document.hidden=true; p.fire('visibilitychange'); p.ctx.document.hidden=false; }
    if (stop === 'cancel') p.fire('pointercancel');
    if (stop === 'escape') p.fire('keydown',{key:'Escape',target:p.block});
    if (stop === 'rerender') p.block.isConnected=false;
    if (stop === 'second-click') p.mouse('mousedown',250);
    p.drop(stop==='jitter'?330:250);
    assert.equal(p.read(tue)?.orderId,'A',stop);
    assert.equal(p.ctx.pendingHistoryEntries.length,0,stop);
  }
});

test('drag from the middle or end uses relative days, with distinct move, undo, redo audit records', async () => {
  const p = page();
  p.mouse('mousedown',350); // Thursday of a Tuesday–Thursday block.
  p.drop(250); // Wednesday => move the entire order back by one day.
  assert.equal(p.read(week)?.endDate,'2026-12-16');
  await p.ctx.undo();
  assert.equal(p.read(tue)?.endDate,thu);
  await p.ctx.redo();
  assert.equal(p.read(week)?.endDate,'2026-12-16');
  const history=p.ctx.pendingHistoryEntries;
  assert.deepEqual(history.map(h=>[h.user,h.actorId,h.detail.via,h.fromDate,h.toDate]),[
    ['甲','owner','拖动',tue,week], ['甲','owner','撤销',week,tue], ['甲','owner','重做',tue,week],
  ]);
  assert.equal(new Set(history.map(h=>h.opId)).size,3);
  assert.equal(history[1].detail.originalOpId,history[0].opId);
  assert.deepEqual(p.requests,[]);
});

test('a pending cross-tab identity change blocks a drag and an open form before the storage event', () => {
  const p=page();
  p.ctx.openStructuredEntryEditor({groupId:'g',personId:'p',dateStr:tue,idx:0,overview:true});
  p.mouse('mousedown',350);
  p.store.set('schedule_directory_user_v2','d2');
  p.drop(250);
  assert.equal(p.read(tue)?.orderId,'A');
  assert.throws(()=>p.ctx.editor.validateSave(p.read(tue)),/姓名已变更/);
  p.fire('storage',{key:'schedule_directory_user_v2'});
  assert.ok(p.elements.has('identityChanged'));
  assert.equal(p.run('currentUser.id'),'owner');
  assert.equal(p.run('ensureScheduleIdentity()'),false);
  assert.equal(p.ctx.pendingHistoryEntries.length,0);
});

test('switching accounts clears drag, clipboard and undo/redo, and unsaved edits block the switch', async () => {
  const p=page();
  p.mouse('mousedown',350);
  p.drop(250);
  assert.equal(p.ctx.undoStack.length,1);
  p.ctx.hasPendingSync=()=>true;
  p.ctx.showIdentityModal();
  assert.match(p.messages.at(-1),/保存成功后再切换/);
  p.ctx.hasPendingSync=()=>false;
  p.ctx.clipData={kind:'schedule-block'};
  p.store.set('schedule_directory_user_v2','d2');
  await p.ctx.activateScheduleUser(other);
  assert.equal(p.ctx.undoStack.length,0);
  assert.equal(p.ctx.clipData,null);
  await p.ctx.undo();
  assert.equal(p.read(week)?.orderId,'A');
});

test('identity recovery runs only after the selected directory user has been resolved', async () => {
  const p = page(), resumed = [];
  p.run('currentUser=null');
  p.ctx.resumeIdentityOutbox = () => resumed.push(p.run('currentUser.id'));
  p.ctx.fetch = async (url, req) => {
    assert.equal(url, '/api/user/select');
    assert.deepEqual(JSON.parse(req.body), {userId:'d1'});
    assert.deepEqual(resumed, []);
    return {ok:true, json:async()=>({user})};
  };
  await p.ctx.initIdentity();
  assert.deepEqual(resumed, ['owner']);
  p.store.set('schedule_directory_user_v2','d2');
  await p.ctx.activateScheduleUser(other);
  assert.deepEqual(resumed, ['owner','other']);
});

test('a click or double-click on the Thursday part of a block selects Thursday but edits the original Tuesday order', () => {
  const p = page();
  p.mouse('mousedown',350);
  p.mouse('mouseup',350,0);
  assert.equal(p.ctx.activeCell.c,3);
  p.mouse('dblclick',350,0);
  assert.equal(p.ctx.editor.entry.orderId,'A');
  assert.equal(p.ctx.editor.date,tue);
  assert.equal(p.ctx.pendingHistoryEntries.length,0);
});

test('old moves are labelled as unknown, and account selection is not presented as verified identity', () => {
  const p = page();
  for (const key of ['historyList','historySummary','historyGroupFilter','historyWeekFilter','historySearch']) {
    p.elements.set(key,{value:''});
  }
  p.ctx.esc = text=>String(text);
  p.run(`
    allHistory=[
      {action:'move', week:'2026-12-14', user:'甲'},
      {action:'move', week:'2026-12-14', user:'乙',detail:{via:'重做'}}
    ];
    renderHistoryList();
  `);
  assert.match(p.elements.get('historySummary').textContent,/当时网页所选身份/);
  const html=p.elements.get('historyList').innerHTML;
  assert.match(html,/移动 · 来源未记录/);
  assert.match(html,/移动 · 重做/);
  assert.doesNotMatch(html,/移动 · 拖动/);
});
