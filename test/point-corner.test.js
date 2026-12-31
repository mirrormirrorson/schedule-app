const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const domain = require('../public/js/schedule-domain');
const calc = require('../public/js/schedule-points');
const calendar = require('../public/js/work-calendar');
const source = fs.readFileSync(require.resolve('../public/js/point-view'), 'utf8');
const prompt = '空余';

function render(orders = [], {leave = -1, week = '2026-12-28'} = {}) {
  const window = {
    ScheduleDomain: domain, WorkCalendar: calendar,
    SchedulePoints: {...calc, applies: day => day >= '2026-12-28'},
    ScheduleRolloutConfig: {pointScaleStart: '2026-12-28'}
  };
  const document = {createElement: () => ({setAttribute(name, value) { this[name] = value; }})};
  vm.runInNewContext(source, {window, document});
  const cells = Array.from({length: 7}, (_, i) => ({
    dataset: {pid: 'p', date: domain.addDays(week, i)}, corners: [],
    classList: {contains: name => name === 'timeoff-cell' && leave === i},
    prepend(el) { this.corners.push(el); }
  }));
  const items = orders.map(([start, end, item]) => {
    const entry = {schemaVersion: 2, startDate: cells[start].dataset.date, endDate: cells[end].dataset.date, items: [item]};
    return {start, end, block: {querySelector() {}, append() {}},
      task: {start: entry.startDate, date: entry.startDate, end: entry.endDate, entry}};
  });
  const decorate = window.SchedulePointView.prepare(cells, items, {}, week);
  decorate?.();
  return cells.flatMap(cell => cell.corners);
}

test('no corner on an empty day, leave or rest day, even under a continued block', () => {
  assert.equal(render([]).length, 0);
  const corners = render([[1, 5, {score: 25}]], {leave: 2});
  assert.equal(corners.length, 2);
  for(const corner of corners) assert.equal(corner.innerHTML.replace(/<[^>]+>/g,''), '5/15'+prompt);
  assert.equal(render([[0, 0, {score: 5}]], {week: '2026-12-21'}).length, 0);
  assert.match(render([[6, 6, {score: 5}]], {week: '2027-01-25'})[0].className, /free/);
});

test('one daily ratio per date counts split orders, revisions, full and extra loads', () => {
  const corners = render([
    [0, 1, {score: 10}], [1, 1, {score: 10}],
    [2, 2, {productionType: '修改', expectedHours: .5}],
    [3, 3, {score: 10}], [3, 3, {score: 7.5}]
  ]);
  assert.equal(corners.length, 4);
  assert.deepEqual(corners.slice(0, 4).map(c => c.innerHTML.replace(/<[^>]+>/g, '')),
    ['5/15' + prompt, '15/15', '1/15' + prompt, '17.5/15']);
  assert.match(corners[1].className, /full/);
  assert.match(corners[3].className, /over/);
});

test('the confirmation states the actual slip total, including merged and withdrawn amounts', () => {
  const window = {ScheduleDomain:domain, SchedulePoints:calc, ScheduleRolloutConfig:{pointScaleStart:'2026-12-28'}};
  vm.runInNewContext(source,{window});
  const body={}, title={}, submit={};
  const nodes={'.support-body':body,h3:title,'[data-confirm]':submit,'[role="dialog"]':{setAttribute(){}}};
  const render=rows=>window.SchedulePointView.confirm({querySelector:key=>nodes[key]},rows);
  const order={eligible:true,action:'delete',originalPoints:10,releasePoints:5,points:3,
    taskType:'剪辑',personName:'小林',projectName:'<项目>',dates:['2026-12-28']};
  render([order]);
  assert.match(body.innerHTML,/原档期将留下补偿单.*<strong>3 分/);
  assert.match(body.innerHTML,/<strong>3 分<\/strong><div class="point-math">原单 10 分，计补 5 × 2\/3 ≈ 3 分（四舍五入）/);
  assert.doesNotMatch(body.innerHTML,/<项目>/);
  assert.equal(submit.textContent,'该排班已释放，确认删除');
  render([{...order,action:'move',points:4,merged:{total:7,was:3,base:10},withdrawals:[{personName:'小林',points:2,dates:['2026-12-30']}]}]);
  assert.match(body.innerHTML,/10 × 2\/3 ≈ 7 分/);
  assert.match(body.innerHTML,/原档期补偿共.*<strong>7 分/);
  assert.match(body.innerHTML,/原补 3 分，本次新增 4 分/);
  assert.match(body.innerHTML,/撤回原档期补偿.*<strong>2 分/);
  render([order,{...order,points:7,releasePoints:10}]);
  assert.match(body.innerHTML,/原档期将留下补偿单.*<strong>10 分/);
});

test('release slips are narrow in-cell controls, not draggable tasks or daily loads',()=>{
  const week='2026-12-28';
  const window={ScheduleDomain:domain,SchedulePoints:calc,WorkCalendar:calendar,ScheduleRolloutConfig:{pointScaleStart:week}};
  const element=()=>({children:[],appendChild(el){this.children.push(el);},append(el){this.children.push(el);},
    setAttribute(){},addEventListener(){},classList:{contains(){return false;}}});
  vm.runInNewContext(source,{window,document:{createElement:element}});
  const cells=Array.from({length:7},(_,i)=>({...element(),dataset:{pid:'p',date:domain.addDays(week,i)}}));
  const slip={personId:'p',date:week,points:7,projectName:'项目'};
  window.SchedulePointView.prepare(cells,[],{compensations:[slip,{...slip,reviewedPoints:0},{...slip,reversed:true}]},week)();
  const [stack]=cells[0].children;
  assert.equal(stack.className,'point-comp-list');
  assert.deepEqual(stack.children.map(child=>child.textContent),['原档期释放，补7分','原档期释放，补0分']);
  assert.equal(cells.flatMap(cell=>cell.children).length,1);
});
