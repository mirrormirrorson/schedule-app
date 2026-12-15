const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('screen, cross-week continuation and image export share one opaque project style',()=>{
 const editor=require('../public/js/structured-schedule');
 const source=read('public/js/schedule-core.js');
 const context={window:{ScheduleStructuredEditor:editor},activeGroupId:'g',isStructuredEntry:()=>true};
 vm.runInNewContext(source.slice(source.indexOf('function entryProjectStyle('),source.indexOf('function prepareVisibleProjectColors(')),context);
 const entry={projectName:'睡莲'},style=context.entryProjectStyle(entry);
 assert.ok(style.includes('background:'+editor.projectColor(entry.projectName)+';'));
 assert.doesNotMatch(style,/border-left|rgba/);
 const spans=read('public/js/schedule-spans.js');
 assert.match(spans,/window\.entryProjectStyle\(task\.entry/);
 assert.doesNotMatch(spans,/style\.setProperty\('background'/);
 assert.match(read('public/js/view-export.js'),/prepareVisibleProjectColors\(\);[\s\S]*entryProjectStyle\(b\.entry/);
 const css=read('public/css/production-form.css');for(const selector of ['.schedule-table .structured-entry.timeline-block','.schedule-table .structured-entry']){const rule=css.slice(css.indexOf(selector));assert.match(rule.slice(0,rule.indexOf('}')),/text-align:center/);}
});
test('flat cards have distinct opaque fills and readable labels including overflow projects',()=>{
 const editor=require('../public/js/structured-schedule');
 const names=Array.from({length:200},(_,i)=>'项目'+i);
 editor.configureProjectColors(names);
 const colors=names.map(editor.projectColor);
 const rgb=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16));
 const luminance=hex=>rgb(hex).map(c=>c/255).reduce((sum,c,i)=>sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4),0);
 assert.equal(new Set(colors).size,names.length);
 for(const fill of colors){
   assert.match(fill,/^#[a-f0-9]{6}$/);
   for(const fg of ['#222222','#91152a'])assert.ok((luminance(fill)+.05)/(luminance(fg)+.05)>=4.5,fg+' on '+fill);
 }
 editor.configureProjectColors([]);
});
test('classic colors follow the project rules; duplicate contracts stay distinct without renaming orders',()=>{
 const editor=require('../public/js/structured-schedule');
 const fixtures=[['小红书用增','#ef4444','#fac7c7'],['淘工厂','#701a75','#d4bad5'],
   ['搜狗','#f97316','#fdd5b9'],['小度住手','#fda4af','#fee4e7'],
   ['淘金币','#eab308','#f9e8b4'],['淘严选','#881337','#dbb8c3']];
 const names=fixtures.map(([n])=>'运营-'+n.replace('小红书用增','小红书站外用增')+'-26.12-26.12');
 const prior=names[0].replaceAll('26.12','26.11');
 const rules=fixtures.map(([text,color])=>({text,color}));
 editor.configureProjectColors([prior,...names],rules);
 assert.deepEqual(names.map(editor.projectColor),fixtures.map(item=>item[2]));
 assert.notEqual(editor.projectColor(prior),editor.projectColor(names[0]));
 const entry={schemaVersion:2,projectName:names[0],items:[{videoName:'淘金币',productionType:'剪辑'}]};
 const markup=editor.compactCardHtml(entry);
 assert.ok(markup.includes('小红书用增·12月')&&markup.includes('title="'+names[0]+'"')&&markup.includes('《淘金币》'));
 assert.ok(editor.summary(entry).startsWith(names[0]+'\n'));
 editor.configureProjectColors([]);
});
test('expanded announcement keeps rollout dates, naming and performance guidance, and constant readable speed',()=>{
 const source=read('public/js/rollout-ui.js');for(const text of ['12月7日14:00','12月14日','12月13日','小组表退休','视频名称很重要','问题反馈','人工复核'])assert.ok(source.includes(text),text);
 assert.match(source,/getBoundingClientRect\(\)\.width\/45/);assert.match(source,/aria-hidden/);
});
