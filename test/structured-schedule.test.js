const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const structured = require('../public/js/structured-schedule.js');

test('difficulty mapping uses the approved local demo values', () => {
  assert.deepEqual(structured.scoreForDifficulty('无难度'), { grade: 'D', score: 1 });
  assert.deepEqual(structured.scoreForDifficulty('一级'), { grade: 'C', score: 2 });
  assert.deepEqual(structured.scoreForDifficulty('二级'), { grade: 'B', score: 3.5 });
  assert.deepEqual(structured.scoreForDifficulty('三级'), { grade: 'A', score: 5 });
});

test('quantity is derived from item rows and is not duplicated as stored state', () => {
  const entry = structured.normalizeEntry({
    projectName: '蓝花火',
    items: [
      { productionType: '剪辑', videoName: '口播一', difficulty: '一级' },
      { productionType: '修改', videoName: '口播二', difficulty: '二级' },
    ],
  });
  assert.equal(entry.items.length, 2);
  assert.equal(Object.hasOwn(entry, 'quantity'), false);
  assert.equal(entry.note, '蓝花火\n剪1-《口播一》\n改1-《口播二》\n对接人：未选择');
});

test('card shows project-type count, every video name and contact on separate lines', () => {
  const css = readFileSync(join(__dirname, '..', 'public', 'css', 'enhancements.css'), 'utf8');
  assert.match(css, /\.et-block\.structured-entry, \.ov-block\.structured-entry\s*\{[^}]*flex-direction:\s*column/);
  const entry = structured.normalizeEntry({ projectName: '蓝花火', contact: { name: '测试对接人' },
    items: ['1', '2', '3'].map(videoName => ({ productionType: '修改', videoName })) });
  assert.equal(structured.summary(entry), '蓝花火\n改3-《1》、《2》、《3》\n对接人：测试对接人');
  const html = structured.compactCardHtml(entry);
  assert.match(html, /structured-card-title">蓝花火/);
  assert.match(html, /structured-card-work">改3-《1》、《2》、《3》/);
  assert.match(html, /structured-card-contact">对接人：测试对接人/);
  assert.doesNotMatch(html, /…/);
});

test('copy creates fresh order and item ids and marks names for one-time confirmation', () => {
  const original = structured.normalizeEntry({
    projectName: '豆包电商',
    items: [{ videoName: '视频一', difficulty: '一级' }],
  });
  const copy = structured.cloneForCopy(original);
  assert.notEqual(copy.orderId, original.orderId);
  assert.notEqual(copy.items[0].id, original.items[0].id);
  assert.equal(copy.copiedFromOrderId, original.orderId);
  assert.equal(copy.items[0].videoName, '视频一');
  assert.equal(copy.items[0].nameConfirmed, false);
  assert.equal(copy.items[0].videoId, '');
});

test('mixed card separates project and work types, avoids nested brackets, and uses stable project colors',()=>{
 const source={projectName:'蓝花火',contact:{name:'对接甲'},items:[{productionType:'剪辑',videoName:'《剪辑一》'},{productionType:'拍摄',shootingVideos:[{videoName:'视频一'},{videoName:'视频二'}]},{productionType:'修改',videoName:'修改一'}]};
 const entry=structured.normalizeEntry(source);
 assert.equal(structured.summary(entry),'蓝花火\n拍2-无难度\n剪1-《剪辑一》\n改1-《修改一》\n对接人：对接甲');
 assert.equal((structured.compactCardHtml(entry).match(/structured-card-work/g)||[]).length,3);
 assert.equal(structured.projectColor(' 蓝花火 '),structured.projectColor('蓝花火'));
 assert.notEqual(structured.projectColor('蓝花火'),structured.projectColor('淘金币'));
 assert.match(structured.projectColor('蓝花火'),/^#[0-9a-f]{6}$/);
 assert.equal(structured.projectNameFor(entry),'蓝花火');assert.equal(structured.projectNameFor(null,'蓝花火-剪2\n对接人'),'蓝花火');
 const css=readFileSync(join(__dirname,'..','public','css','production-form.css'),'utf8');
 assert.match(css,/flex:1 0 auto; min-height:max-content/);assert.match(css,/\.schedule-table \.cell \{ height:auto/);
 assert.match(css,/select::picker\(select\)/);assert.match(css,/\.work-revision/);
});

test('shooting uses the simple confirmed model without an extra shooting-situation field', () => {
  const entry = structured.normalizeEntry({
    projectName: '拍摄项目',
    items: [{ productionType: '拍摄', productType: '拍摄', difficulty: '二级', videoName: '素材拍摄' }],
  });
  assert.equal(entry.items[0].productType, '拍摄');
  assert.equal(Object.hasOwn(entry.items[0], 'shootingSituation'), false);
  assert.deepEqual(structured.scoreForDifficulty(entry.items[0].difficulty), { grade: 'B', score: 3.5 });
});

test('contact must be selected from DingTalk instead of accepting arbitrary text', () => {
  const source = readFileSync(join(__dirname, '..', 'public', 'js', 'structured-schedule.js'), 'utf8');
  assert.match(source, /请从钉钉通讯录搜索结果中选择对接人/);
  assert.match(source, /正在搜索“守夜人”钉钉通讯录/);
  assert.doesNotMatch(source, /list="structuredContactOptions"/);
});

test('difficulty guide exposes only requested columns and link-only case references', () => {
  assert.ok(structured.DIFFICULTY_REFERENCE.length >= 20);
  assert.ok(structured.DIFFICULTY_REFERENCE.every(row => row.length === 6));
  assert.ok(structured.DIFFICULTY_REFERENCE.every(row => !row[5] || /^https:\/\//.test(row[5])));
});

test('latest catalogue has seven grade bands and scores differ within the same difficulty', () => {
  const rules = structured.RULES;
  assert.deepEqual([...new Set(rules.filter(rule=>!rule.retired).map(rule => rule.grade))].sort(), ['A','B','C','D','E','F','S']);
  assert.equal(rules.find(rule => rule.id === 'rule-2').score, 1.5);
  assert.equal(rules.find(rule => rule.id === 'rule-6').score, 10);
  assert.equal(rules.find(rule => rule.id === 'rule-7').score, 15);
  assert.equal(rules.find(rule => rule.id === 'rule-10').score, 20);
  assert.equal(rules.find(rule => rule.id === 'rule-11').score, 30);
  const entry = structured.normalizeEntry({ items: [{ ruleId: 'rule-11', score: 1 }] });
  assert.equal(entry.items[0].score, 30);
  const external = structured.normalizeEntry({ external: true, items: [{ videoName: '外协', ruleId: 'rule-11' }] });
  assert.equal(Object.hasOwn(external.items[0], 'score'), false);
});

test('project search ranks recent then department then bottom-first and caps rendered candidates', () => {
  const projects = Array.from({ length: 4000 }, (_,i) => ({ id: String(i), name: '项目' + i, departments: i < 2 ? ['本部'] : [], sourceIndex: i }));
  const start = performance.now();
  const matches = structured.projectCandidates(projects, '项目', '本部', ['3']);
  assert.equal(matches.length, 4000); assert.equal(matches[0].id, '3'); assert.equal(matches[1].id, '1'); assert.equal(matches[2].id, '0');
  assert.ok(performance.now() - start < 1000);
  assert.equal(structured.projectCandidates(projects, '不存在', '', []).length, 0);
  const source = readFileSync(join(__dirname, '..', 'public', 'js', 'structured-schedule.js'), 'utf8');
  assert.doesNotMatch(source, /projectOptions/);
});

test('only five newest department projects are pinned; others remain globally newest first', () => {
 const projects=Array.from({length:12},(_,i)=>({id:String(i),name:'项目'+i,sourceIndex:i,departments:i%2===0?['本部']:['其他']}));
 assert.deepEqual(structured.projectCandidates(projects,'','本部').map(p=>p.id),['10','8','6','4','2','11','9','7','5','3','1','0']);
 assert.equal(structured.projectCandidates(projects,'项目11','本部')[0].id,'11');
 const source=readFileSync(join(__dirname,'..','public','js','structured-schedule.js'),'utf8');
 assert.doesNotMatch(source,/const notes =|管理员调整分数/);
 assert.match(source,/autocomplete="off">\$\{external/);
 assert.match(source,/shooting \? '' : `<label>产品类型/);
 const item=structured.normalizeEntry({items:[{ruleId:'rule-7',manualScore:true,score:100,grade:'S'}]}).items[0];
 assert.equal(item.manualScore,false);assert.equal(item.score,15);assert.equal(item.grade,'B');
});

test('shooting batch preserves several video identities while counting its rule once',()=>{
 const entry=structured.normalizeEntry({projectName:'项目',items:[{productionType:'拍摄',ruleId:'rule-24',shootingVideos:Array.from({length:5},(_,i)=>({videoName:'视频'+i,videoId:'v'+i}))}]});
 assert.equal(entry.items.length,1);assert.equal(entry.items[0].shootingQuantity,5);assert.deepEqual(entry.items[0].shootingVideos,[]);
 assert.match(structured.summary(entry),/项目\n拍5-半天拍摄/);assert.doesNotMatch(structured.summary(entry),/视频4/);
 assert.equal(entry.items[0].productType,'拍摄');
 const copy=structured.cloneForCopy(entry);assert.ok(copy.items[0].shootingVideos.every((video,i)=>video.videoId===entry.items[0].shootingVideos[i].videoId));assert.notEqual(copy.items[0].id,entry.items[0].id);
 const source=readFileSync(join(__dirname,'..','public','js','structured-schedule.js'),'utf8');
 const click=source.slice(source.indexOf('function handleClick'),source.indexOf('function bindDom'));
 assert.match(click,/action === 'moreProjects'/);
 assert.match(click,/event.stopImmediatePropagation\(\)/);
});

test('new items start type-only and shooting uses a compact top row and horizontal names',()=>{
 assert.equal(structured.normalizeEntry({}).items[0].productionType,'');
 assert.equal(structured.normalizeEntry({items:[{productionType:'剪辑',videoName:'已有'}]}).items[0].productionType,'剪辑');
 const source=readFileSync(join(__dirname,'..','public','js','structured-schedule.js'),'utf8');
 assert.match(source,/if\(!item.productionType\) return/);assert.match(source,/shooting-top-row/);
 assert.match(source,/editorState.entry.items.push\(newItem\(\{productionType:editorState.entry.taskType\|\|''\}\)\)/);
 const css=readFileSync(join(__dirname,'..','public','css','production-form.css'),'utf8');
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/\.shooting-top-row \.video-row-meta \{ display:contents;/);
 assert.match(css,/width:44px; min-width:0; flex:0 0 44px/);
});

test('project source row order wins over name and project period', () => {
  const projects = [
    { id: 'old', name: '项目-30.01', sourceIndex: 0 },
    { id: 'new', name: '项目-20.01', sourceIndex: 200 },
  ];
  assert.deepEqual(structured.projectCandidates(projects, '', '', []).map(p => p.id), ['new','old']);
});

test('same named project appears once regardless of recent or department aliases; placeholders are not choices',()=>{
 const projects=[{id:'old',name:'同一个项目',departments:['本部'],sourceIndex:1},{id:'new',name:'同一个项目',departments:['本部'],sourceIndex:9},{id:'other',name:'别的项目',departments:['本部'],sourceIndex:10}];
 const list=structured.projectCandidates(projects,'','本部',['old']);
 assert.equal(list.length,2);assert.equal(list[0].name,'同一个项目');assert.deepEqual(list[0].aliasIds,['old','new']);
 const source=readFileSync(join(__dirname,'..','public','js','structured-schedule.js'),'utf8');
 assert.doesNotMatch(source,/<option value="">/);
 const click=source.slice(source.indexOf('function handleClick'),source.indexOf('function bindDom'));
 assert.match(click,/action==='refreshProjects'/);
 assert.match(source,/manuallyRefreshed/);
 assert.match(source,/placeholderOption\('请选择产品类型',!item.productType\)/);
 assert.match(source,/disabled hidden\$\{selected \? ' selected'/);
 assert.match(source,/projectIdentity!==JSON.stringify/);
});

test('form keyboard and double clicks are isolated from spreadsheet shortcuts', () => {
  const core = readFileSync(join(__dirname, '..', 'public', 'js', 'schedule-core.js'), 'utf8');
  assert.match(core, /if \(e\.isComposing \|\| e\.keyCode === 229/);
  assert.match(core, /document\.addEventListener\('dblclick', function\(e\) \{\s*if \(e\.target\.closest\('\.modal-overlay/);
  const form = readFileSync(join(__dirname, '..', 'public', 'js', 'structured-schedule.js'), 'utf8');
  assert.match(form, /'keydown', 'keyup', 'mousedown', 'mouseup', 'dblclick'/);
  const html = readFileSync(join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /id="structuredScheduleModal" style="display:none">/);
});

test('revision keeps identity and time but clears inherited rating; UI uses explicit two-row structure',()=>{
 const entry=structured.normalizeEntry({items:[{productionType:'修改',videoId:'v1',videoName:'同一视频',ruleId:'rule-11',score:18,expectedHours:.5,actualHours:1}]});
 assert.equal(entry.items[0].score,1);assert.equal(entry.items[0].videoId,'v1');assert.equal(entry.items[0].expectedHours,.5);assert.equal(entry.items[0].ruleId,'rule-11');assert.equal(entry.items[0].referenceOnly,true);
 const source=readFileSync(join(__dirname,'..','public','js','structured-schedule.js'),'utf8');
 assert.match(source,/production-top-row/);assert.match(source,/production-video-names/);assert.match(source,/video-row-meta/);assert.match(source,/!item.productType \? ' disabled'/);
 const css=readFileSync(join(__dirname,'..','public','css','production-form.css'),'utf8');
 assert.match(css,/\.guide-motion/);assert.match(css,/\.guide-ai/);assert.match(css,/\.guide-shooting/);
});
