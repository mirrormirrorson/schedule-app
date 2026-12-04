const {isDeepStrictEqual:equal}=require('node:util');
const ADMINS=new Set(['张雅镜','林俊凯','简慧仪']);
function validateManagementTransition(before,after,actor){
 if(actor&&ADMINS.has(actor.name))return;
 const fail=()=>{const e=Error('只有管理员可以修改雷达、修改人员信息或删除内部人员');e.status=403;throw e;};
 if(!equal(before.personRadarFields||[],after.personRadarFields||[]))fail();
 const oldInternal=before.internalPeople||[],nextInternal=after.internalPeople||[];
 for(const person of oldInternal)if(!equal(person,nextInternal.find(p=>p.id===person.id)))fail();
 const nextExternal=after.externalPeople||[],removedExternal=new Set();
 const externalIds=new Set((before.externalPeople||[]).map(p=>p.id));
 if(nextInternal.some(p=>externalIds.has(p.id)))fail();
 for(const p of before.externalPeople||[]){const next=nextExternal.find(n=>n.id===p.id);if(!next)removedExternal.add(p.id);else if(!equal(p,next))fail();}
 const internalIds=new Set([...oldInternal,...nextInternal].map(p=>p.id));
 for(const [week,people]of Object.entries(before.weekPeople||{}))for(const p of people){
  const next=(after.weekPeople?.[week]||[]).find(n=>n.id===p.id);
  if(internalIds.has(p.id)||(!externalIds.has(p.id)&&p._cat!=='external')){if(!equal(p,next))fail();}
  else if(!next)removedExternal.add(p.id);else if(!equal(p,next))fail();
 }
 for(const [week,people]of Object.entries(after.weekPeople||{}))for(const p of people){const prior=(before.weekPeople?.[week]||[]).find(old=>old.id===p.id);if(equal(prior,p))continue;const known=nextInternal.find(n=>n.id===p.id);if(known&&(p.name!==known.name||p._cat==='external'))fail();}
 const previous=before.personRadarScores||{},next=after.personRadarScores||{};
 for(const id of new Set([...Object.keys(previous),...Object.keys(next)]))if(!equal(previous[id],next[id])&&!(removedExternal.has(id)&&next[id]===undefined))fail();
}
module.exports={validateManagementTransition};
