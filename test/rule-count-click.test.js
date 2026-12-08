const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const editor = require('../public/js/structured-schedule');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
test('every production rule option includes content, grade, score and unchanged selection id', () => {
  for (const rule of editor.RULES) {
    const html = editor.ruleOptionHtml(rule, rule.id);
    assert.ok(html.includes('value="' + rule.id + '" selected'));
    assert.ok(html.includes('class="rule-option-score">　' + rule.grade + ' · ' + rule.score + ' 分'));
    assert.ok(html.includes('rule-option-content'));
  }
});
test('only schema2 task-count prefixes get red labels; names, project/contact and legacy remain unwrapped', () => {
  const entry = {schemaVersion:2,projectName:'剪1项目',contact:{name:'拍2同事'},items:[{productionType:'剪辑',videoName:'改1视频'},{productionType:'拍摄',shootingQuantity:2,difficulty:'全天拍摄'}]};
  const html = editor.compactCardHtml(entry);
  assert.ok(html.includes('<span class="structured-card-count">剪1</span>-《改1视频》'));
  assert.ok(html.includes('<span class="structured-card-count">拍2</span>-'));
  assert.equal((html.match(/class="structured-card-count"/g)||[]).length,2);
  assert.doesNotMatch(editor.compactCardHtml({...entry,schemaVersion:1}), /structured-card-count/);
});
test('cross-day event resolves the physical date cell while retaining source fallback for synthetic clicks', () => {
  const source=read('public/js/schedule-core.js');
  const anchor={date:'Monday'},physical={date:'Wednesday'},target={closest:selector=>selector.includes('timeline-block')?{}:anchor};
  const context={document:{getElementById:()=>({})},window:{ScheduleSpans:{cellAt:(_table,x,y)=>x===300&&y===100?physical:null}}};
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function overviewCellForEvent('),source.indexOf('function selectScheduleBlock(')),context);
  assert.equal(context.overviewCellForEvent({target,clientX:300,clientY:100}),physical);
  assert.equal(context.overviewCellForEvent({target,clientX:0,clientY:0}),anchor);
  assert.match(source,/const ovCell = overviewCellForEvent\(e\)/);
  assert.match(read('public/js/identity-history.js'),/overviewCellForEvent\(event\)/);
});
