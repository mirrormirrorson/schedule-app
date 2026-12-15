const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('legacy notes use original condition colours or group colours, never new project assignment',()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../public/js/schedule-core.js'),'utf8');
 const code=source.slice(source.indexOf('function entryProjectStyle('),source.indexOf('function prepareVisibleProjectColors('));
 const context={activeGroupId:'a',data:{conditionRules:[{text:'蓝花火',color:'#ff0088'},{text:'蓝花',color:'#00ff00'}]},isStructuredEntry:entry=>entry.schemaVersion===2,weekGroups:()=>[{id:'a',color:'#112233'},{id:'b',color:'#445566'}],COLORS:['#777777'],hexToRgba:(hex,alpha)=>`${hex}:${alpha}`,window:{ScheduleStructuredEditor:{projectColor:()=> '#dee9e8',projectNameFor:()=> 'project'}}};vm.createContext(context);vm.runInContext(code,context);
 assert.equal(context.entryProjectStyle({note:'蓝花火-剪1'},'蓝花火-剪1','b'),'color:#222;background:#ff0088:0.3;font-weight:600;');
 assert.equal(context.entryProjectStyle({note:'其他'},'其他','b'),'color:#445566;background:#445566:0.12;border-left:3px solid #445566;');
 assert.equal(context.entryProjectStyle({schemaVersion:2},'蓝花火','b'),'color:#222;background:#dee9e8;font-weight:600;');
 assert.match(source,/entryProjectStyle\(b.entry,b.note,b.groupId\)/);
});
