function projectRefreshSummary(before,after){
 const signature=project=>JSON.stringify([String(project.name||'').trim(),[...new Set(project.departments||[])].sort()]);
 const old=new Map(before.map(project=>[project.id,signature(project)])),next=new Map(after.map(project=>[project.id,signature(project)]));
 return {total:new Set(after.map(project=>String(project.name||'').trim().normalize('NFC'))).size,added:[...next.keys()].filter(id=>!old.has(id)).length,changed:[...next].filter(([id,value])=>old.has(id)&&old.get(id)!==value).length,removed:[...old.keys()].filter(id=>!next.has(id)).length};
}
module.exports={projectRefreshSummary};
