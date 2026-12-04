const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {validateManagementTransition:validate}=require('../lib/management-policy');
const editor=require('../public/js/structured-schedule'),{summarizeEfficiency}=require('../lib/feishu-efficiency'),{collectOrders}=require('../lib/feishu-local-sync');
test('management UI hides radar and internal deletion but keeps external removal for regular users',()=>{
 const vm=require('node:vm');let admin=false;
 const context={localStorage:{getItem:()=>null},document:{getElementById:()=>({addEventListener(){}})},data:{internalPeople:[{id:'i',name:'内部'}],externalPeople:[{id:'e',name:'外协'}]},isPermissionAdmin:()=>admin,getRadarFields:()=>[],getPersonRadarScores:()=>({}),normalizeRadarScore:Number,esc:String};
 context.document.documentElement={style:{setProperty(){}},setAttribute(){}};
 vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../public/js/management'),'utf8'),context);
 const inside=context.managePersonHTML(context.data.internalPeople[0],'red'),outside=context.managePersonHTML(context.data.externalPeople[0],'red');
 assert.doesNotMatch(inside,/editPersonRadar\(|removePerson\(|renamePerson\(/);assert.match(outside,/removePerson\('e'\)/);
 admin=true;assert.match(context.managePersonHTML(context.data.internalPeople[0],'red'),/editPersonRadar\(/);
});
const seed=()=>({internalPeople:[{id:'i',name:'内部'}],externalPeople:[{id:'e',name:'外协'}],weekPeople:{'2026-11-30':[{id:'i',name:'内部',_cat:'internal'},{id:'e',name:'外协',_cat:'external'},{id:'t',name:'临时内部',_cat:'internal'}]},personRadarFields:[{id:'r',name:'评分'}],personRadarScores:{i:{r:8},e:{r:7}}});
test('unchanged historical aliases do not block ordinary schedule edits; new unauthorized aliases still fail',()=>{
 const before=seed();before.weekPeople['2026-11-30'][0].name='历史旧称';const after=structuredClone(before);after.schedules={week:{g:{cell:[{note:'正常排班修改'}]}}};assert.doesNotThrow(()=>validate(before,after,null));
 const changed=structuredClone(after);changed.weekPeople['2026-11-30'][0].name='擅自改名';assert.throws(()=>validate(before,changed,{name:'普通人员'}),/管理员/);
 const invented=structuredClone(after);invented.weekPeople['2026-12-07']=[{id:'i',name:'伪造新周姓名',_cat:'internal'}];assert.throws(()=>validate(before,invented,null),/管理员/);
});
test('regular users may add both categories and delete external, but not edit radar or remove/rename any internal',()=>{
 const before=seed(),regular={name:'普通人员'};
 const add=seed();add.internalPeople.push({id:'new',name:'新增'});add.externalPeople.push({id:'ext',name:'新增外协'});assert.doesNotThrow(()=>validate(before,add,regular));
 const remove=seed();remove.externalPeople=[];remove.weekPeople['2026-11-30']=remove.weekPeople['2026-11-30'].filter(p=>p.id!=='e');delete remove.personRadarScores.e;assert.doesNotThrow(()=>validate(before,remove,regular));
 for(const mutate of [s=>s.internalPeople=[],s=>s.internalPeople[0].name='改名',s=>s.personRadarScores.i.r=1,s=>s.personRadarFields=[],s=>s.weekPeople={},s=>s.weekPeople['2026-11-30'][0]._cat='external']){const after=seed();mutate(after);assert.throws(()=>validate(before,after,regular),/管理员/);}
 const after=seed();after.internalPeople=[];for(const name of ['张雅镜','林俊凯','简慧仪'])assert.doesNotThrow(()=>validate(before,after,{name}));
 assert.throws(()=>validate(before,after,{name:'普通人员',isPermissionAdmin:true}),/管理员/);
});
test('only permanent internal personnel export; temporary internal and disguised external do not',()=>{
 const state=seed(),item={id:'v',productionType:'剪辑',videoId:'video',videoName:'名称',ruleId:'rule-4',grade:'D',score:3};
 const entry=id=>({kind:'structured-v1',schemaVersion:2,taskType:'剪辑',orderId:id,createdAt:'2026-11-30T01:00:00Z',projectName:'项目',items:[item]});
 state.schedules={'2026-11-30':{g:{i_2026:[ ]}}};state.schedules['2026-11-30'].g={'i_2026-11-30':[entry('internal')],'e_2026-11-30':[entry('external')],'t_2026-11-30':[entry('temp')]};
 assert.deepEqual(Object.keys(collectOrders(state)),['internal']);assert.equal(Object.keys(summarizeEfficiency(state)).length,1);
 const external=editor.normalizeEntry({...entry('new-external'),external:true,contact:{userId:'c',name:'对接人'}});assert.equal(external.items[0].ruleId,'rule-4');assert.equal(external.items[0].score,3);assert.match(external.note,/项目/);assert.match(external.note,/对接人/);
});
test('half-hour buttons allow manually entered tenths and candidate actions use an app dialog',()=>{
 assert.equal(editor.adjustRevisionHours(0,.5),.5);assert.equal(editor.adjustRevisionHours(.5,.5),1);assert.equal(editor.adjustRevisionHours(.1,.5),.6);assert.equal(editor.adjustRevisionHours(1,-.5),.5);
 const source=fs.readFileSync(require.resolve('../public/js/structured-schedule'),'utf8');assert.match(source,/该视频已在该排期中存在/);assert.doesNotMatch(source,/同一张排班单内视频名称不能重复/);assert.match(source,/video-candidate-row/);assert.match(source,/videoCatalogDialog/);assert.doesNotMatch(source,/prompt\(/);assert.doesNotMatch(source,/video-catalog-actions/);assert.match(source,/step="any"/);
});
