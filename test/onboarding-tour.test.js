const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {validContact,validProject,validVideos}=require('../public/js/onboarding-tour');
test('restored guide waits for native click handlers and has no prescribed date or scoring rule',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../public/js/onboarding-tour.js'),'utf8');
 const advance=source.slice(source.indexOf('function advance()'),source.indexOf('function checkValidity()'));
 assert.match(advance,/setTimeout/);assert.doesNotMatch(advance,/queueMicrotask/);
 assert.doesNotMatch(source,/plan\.date|plan\.ruleId|fixedPlan|rightProject|rightContact/);assert.match(source,/!!item.ruleId/);assert.match(source,/data-tour-back/);
});
test('live guide requires a selected contact ID, not just a typed name; project depends on it',()=>{
 const draft={contact:{name:'只输入了名字'},projectId:'rec1',projectName:'真实项目'};
 assert.equal(validContact(draft),false);assert.equal(validProject(draft),false);
 draft.contact.userId='staff1';assert.equal(validContact(draft),true);assert.equal(validProject(draft),true);
 draft.contact.userId='';assert.equal(validProject(draft),false);
 draft.contact.userId='staff1';draft.projectId='';draft.projectSource='temporary';assert.equal(validProject(draft),true);
 draft.projectName=' ';assert.equal(validProject(draft),false);
});
test('video steps require chosen or created identities, except shooting which has no names',()=>{
 assert.equal(validVideos({items:[{productionType:'剪辑',videoName:'只输入名字'}]}),false);
 assert.equal(validVideos({items:[{productionType:'剪辑',videoName:'已有视频',videoId:'v1'}]}),true);
 const item={productionType:'拍摄',shootingQuantity:5};assert.equal(validVideos({items:[item]}),true);
 assert.equal(validVideos({items:[item,{productionType:'修改',videoName:'未点新增'}]}),false);
});
test('guide uses live page, leaves controls usable, supports back/pause and only reminds targeted cleanup',()=>{
 const root=path.join(__dirname,'../public/js'),tour=fs.readFileSync(path.join(root,'onboarding-tour.js'),'utf8'),css=fs.readFileSync(path.join(__dirname,'../public/css/onboarding-tour.css'),'utf8');
 assert.doesNotMatch(tour,/createElement\('iframe'\)|srcdoc|SchedulePractice|onboarding-sandbox|演练项目|练习反馈/);
 assert.doesNotMatch(tour,/fetch\s*=|sendBeacon\s*=|\.removeTask\(|deleteEntries/);
 assert.match(tour,/getDraft/);assert.match(tour,/index=at\('contact'\);show\(\)/);assert.match(tour,/data-tour-back/);assert.doesNotMatch(tour,/data-tour-pause/);assert.match(css,/tour-live-mask\{pointer-events:none!important/);
 assert.match(tour,/baseline\.has/);assert.match(tour,/本次新增且仍在表内/);assert.match(tour,/保存会同步制作老师的绩效/);assert.match(tour,/仅用于学习新增的排班/);assert.match(tour,/Ctrl\+Z/);assert.match(tour,/查看修改记录/);
});
