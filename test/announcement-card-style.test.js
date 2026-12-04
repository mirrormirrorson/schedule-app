const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('structured card fill is opaque and more vivid while legacy timeline fill stays unchanged',()=>{
 const source=read('public/js/schedule-spans.js'),start=source.indexOf("    if(/^#[0-9a-f]{6}$/i.test(accent))"),code=source.slice(start,source.indexOf('\n',start));
 function fill(structured){let value;vm.runInNewContext(code,{accent:'#3773b7',item:{block:{classList:{contains:()=>structured},style:{setProperty:(key,color,priority)=>{assert.equal(priority,'important');value=color;}}}}});return value;}
 assert.equal(fill(false),'#e1eaf4');assert.equal(fill(true),'#bfd2e8');
 const css=read('public/css/production-form.css');for(const selector of ['.schedule-table .structured-entry.timeline-block','.schedule-table .structured-entry']){const rule=css.slice(css.indexOf(selector));assert.match(rule.slice(0,rule.indexOf('}')),/text-align:center/);}
});
test('expanded announcement keeps rollout dates, naming and performance guidance, and constant readable speed',()=>{
 const source=read('public/js/rollout-ui.js');for(const text of ['12月7日14:00','12月14日','12月13日','小组表退休','视频名称很重要','问题反馈','人工复核'])assert.ok(source.includes(text),text);
 assert.match(source,/getBoundingClientRect\(\)\.width\/45/);assert.match(source,/aria-hidden/);
});
