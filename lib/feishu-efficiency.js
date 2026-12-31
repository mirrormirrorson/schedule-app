const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FeishuLocalSync, collectOrders } = require('./feishu-local-sync');
const domain = require('../public/js/schedule-domain');
const rules = require('../public/js/score-rules');
const {choice}=require('./performance-choice-fields');
const {frozenMonth,revisionPoints,revisionRequest,shouldUpdateRevision,canUpdateRevision,
  pointBackfillStart,backfillProof}=require('./ledger-policy');
const TABLES = { videos: 'tblxxdcxPB4obKGf', performance: 'tblRt8Qozyr4nOQB' };
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const projectKey = entry => entry.projectId || 'temporary:' + String(entry.projectName || '').trim();
const bookTitle = value => {let name=String(value||'').trim();while(/^《.*》$/su.test(name))name=name.slice(1,-1).trim();return name?'《'+name+'》':'';};
function performanceFields(id,row,videoRecords){
  const names=row.videoNames||String(row.videoName||'').split('\n');
  const fields={'汇总ID':id,'执行人':domain.fullName(row.teacher),'视频':videoRecords,'视频名称':names.map(bookTitle).filter(Boolean).join('\n'),'对接人':row.contact,'制作次数':Math.max(0,Math.trunc(Number(row.count)||0)),'积分':row.points,'修改次数':Math.max(0,Math.trunc(Number(row.revisions)||0)),'预计修改时长':row.estimatedRevisionHours,'等级':choice('等级',row.grades),'操作明细':JSON.stringify(row.actions),'最后同步时间':new Date().toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'})};
  if(row.projectId?.startsWith('rec'))fields['所属项目']=[{id:row.projectId}];
  if(row.schemaVersion===2)Object.assign(fields,{'拍摄或剪辑时间':row.start+' 00:00:00','预计完成时间':row.end+' 00:00:00','下单时间':new Date(row.createdAt).toLocaleString('sv-SE',{timeZone:'Asia/Shanghai'}),'需求大类':row.type,'视频条数':Math.max(0,Math.trunc(Number(row.quantity)||0)),'预计工时':row.hours,'制作内容':choice('制作内容',rules.find(rule=>rule.id===row.ruleId)?.content),'难度分级':choice('难度分级',rules.find(rule=>rule.id===row.ruleId)?.difficulty)});
  if(row.modelVersion>=3){
    fields['绩效归属日期']=row.accountingDate+' 00:00:00';
    if(row.manualPoints || (row.type==='修改' && (row.points==null ||
      row.points!==revisionPoints(row.start,row.estimatedRevisionHours))))delete fields['积分'];
  }
  if(row.modelVersion>=4)fields['第几次修改']=row.type==='修改'?row.revisionNumber:null;
  if(row.type==='补偿')fields['视频名称']=row.videoName;
  return fields;
}

function summarizeEfficiency(snapshot,videoLedger={}) {
  const rows = {}, initial = new Set();
  const orders = Object.values(collectOrders(snapshot)).sort((a,b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.date.localeCompare(b.date) || a.orderId.localeCompare(b.orderId));
  for (const order of orders.filter(order=>order.schemaVersion!==2)) for (const item of order.items) {
    const shooting = item.productionType === '拍摄' && item.shootingVideos?.length;
    const videos = shooting ? item.shootingVideos : [item];
    if (videos.some(video=>!video.videoId)) continue; // Do not guess video identities.
    if (item.productionType !== '修改' && !item.ruleId && !item.manualScore) continue;
    const month = order.date.slice(0,7);
    const key = hash([month, order.personId, shooting ? 'shooting:'+order.orderId+':'+item.id : item.videoId]);
    const row = rows[key] ||= { key, month, teacher: order.teacher, videoId: item.videoId, videoName: item.videoName, projectId: order.projectId || '', projectName: order.projectName, contact: order.contact?.name || '', department: order.contact?.department || '', count: 0, points: 0, revisions: 0, estimatedRevisionHours: 0, actualRevisionHours: 0, estimates: [], grades: [], remarks: [], evidence: [], actions: [] };
    if(shooting) {row.videoIds=videos.map(video=>video.videoId);row.videoName=videos.map(video=>video.videoName).join('\n');}
    if (item.productionType === '修改') {
      row.revisions++;
      row.estimatedRevisionHours += Number(item.expectedHours || 0);
      row.actualRevisionHours += Number(item.actualHours || 0);
    } else {
      row.count++;
      // One first draft per video. Shooting is a distinct process and follows daily cap upstream.
      if (item.productionType === '拍摄' || !initial.has(item.videoId)) {
        row.points += Number(item.score || 0);
        if (item.productionType !== '拍摄') initial.add(item.videoId);
      }
      if (item.grade) row.grades.push(item.grade);
      if (item.expectedTime) row.estimates.push(item.expectedTime);
    }
    if (item.remark) row.remarks.push(item.remark);
    row.evidence.push(...(item.evidence || []));
    row.actions.push({ date: order.date, type: item.productionType, name: item.videoName, expectedHours: item.expectedHours || 0, actualHours: item.actualHours || 0, remark: item.remark || '' });
  }
  for (const row of Object.values(rows)) {
    row.points = Math.round(row.points * 100) / 100;
    row.evidence = [...new Map(row.evidence.map(file => [file.id, file])).values()];
  }
  const byId=new Map(orders.map(order=>[order.orderId,order]));
  const details=domain.rowData(snapshot,rules).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
  const firstDrafts=new Map();
  const draftOwners=new Map();
  const revisionFallback=new Map();
  for(const detail of details)if(detail.type==='剪辑'&&!firstDrafts.has(detail.videoIds[0]))firstDrafts.set(detail.videoIds[0],detail);
  for(const detail of details)if(detail.type==='剪辑'){const set=draftOwners.get(detail.videoIds[0])||new Set();set.add(byId.get(detail.taskId)?.personId);draftOwners.set(detail.videoIds[0],set);}
  for(const detail of details) {
    const order=byId.get(detail.taskId);
    if(!order)continue;
    const item=order.items.find(item=>detail.id===order.orderId+':'+item.id)||order.items[0];
    const shooting=detail.type==='拍摄',revision=detail.type==='修改',first=firstDrafts.get(detail.videoIds[0]),asset=videoLedger[detail.videoIds[0]],origin=!shooting&&!revision?asset?.performanceOrigins?.[order.personId]:null;
    const legacyKey='video:'+hash([order.personId,detail.videoIds[0]]);
    const monthlyLegacyKey=revision?'revision:'+hash([detail.start.slice(0,7),order.personId,detail.videoIds[0]]):null;
    const key=shooting?detail.id:revision?'revision-entry:'+hash([detail.id,detail.videoIds[0]]):legacyKey;
    let revisionNumber=null;if(revision){const next=(revisionFallback.get(detail.videoIds[0])||0)+1;revisionFallback.set(detail.videoIds[0],next);revisionNumber=asset?.revisionNumbers?.[detail.id]||next;}
    const createdAt=origin?.createdAt||detail.createdAt;
    const accountingDate=revision?detail.start:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(createdAt));
    const row=rows[key] ||= {...detail,key,legacyKey,monthlyLegacyKey,revisionNumber,personId:order.personId,videoId:detail.videoIds[0],videoName:detail.videoNames.join('\n'),count:0,points:revision?null:0,estimatedRevisionHours:0,actualRevisionHours:0,revisions:0,estimates:[],grades:[],remarks:[],evidence:[],actions:[],sourceIds:[],schemaVersion:2,modelVersion:4,month:accountingDate.slice(0,7),accountingDate,createdAt,hours:0};
    if(asset?.metadataRevision){row.videoMetadataRevision=asset.metadataRevision;row.preserveReviewedPoints=true;}
    row.start=row.start<detail.start?row.start:detail.start;row.end=row.end>detail.end?row.end:detail.end;
    row.sourceIds.push(detail.id);
    if(item.manualScore || item.reviewedPoints!=null ||
        (!revision&&!shooting&&(asset?.manualScore || asset?.reviewedPoints!=null)))row.manualPoints=true;
    if(revision){
      row.revisions++;
      row.estimatedRevisionHours+=Number(detail.hours||0);
      if(!row.manualPoints)row.points=revisionPoints(detail.start,row.estimatedRevisionHours);
      if(accountingDate<row.accountingDate)row.accountingDate=accountingDate;
    }
    else {
      if(!row.count){row.count=1;row.type=detail.type;row.ruleId=detail.ruleId;row.grade=detail.grade;row.grades=detail.grade?[detail.grade]:[];row.hours=detail.hours;}
      if(shooting)row.points=Number(detail.points||0);
      else {
        // If the original teacher no longer owns an initial order, its points follow
        // the first current owner. Never award every owner of a historic duplicate.
        const originalOwner=asset?.initialPersonId;
        const creditedOwner=originalOwner&&draftOwners.get(detail.videoIds[0])?.has(originalOwner)?originalOwner:byId.get(first?.taskId)?.personId;
        if(creditedOwner===order.personId){
          row.points=Number(asset?.initialPoints??detail.points??0);
          if(originalOwner&&originalOwner!==order.personId)row.transferred=true;
        }
      }
    }
    if(!row.count)row.hours=row.estimatedRevisionHours;
    row.actions.push({taskId:detail.taskId,detailId:detail.id,date:detail.start,endDate:detail.end,type:detail.type,name:detail.videoNames.join('、'),expectedHours:detail.hours});
  }
  // A release lives independently from the order (which may have been
  // deleted). Use its stable ID, zero video count, and the original slot.
  for(const receipt of Object.values(snapshot.compensations||{})){
    if(!receipt?.id || !revisionPoints(receipt.date,1) ||
       !(snapshot.internalPeople||[]).some(person=>person.id===receipt.personId) ||
       snapshot.externalPeople?.some(person=>person.id===receipt.personId))continue;
    const {id,orderId,personName,personId,date,dates,createdAt,contact,projectId,projectName,
      taskType,originalPoints,eligiblePoints,points,action}=receipt;
    const key='compensation:'+id;
    const videoName='【档期补偿】'+(receipt.videoNames||[]).map(bookTitle).filter(Boolean).join('、');
    rows[key]={key,schemaVersion:2,modelVersion:4,personId,teacher:domain.fullName(personName),
      type:'补偿',start:date,end:dates?.at(-1)||date,month:date.slice(0,7),accountingDate:date,
      projectId,projectName,createdAt,contact:contact||'',videoName,videoIds:[],
      count:0,quantity:0,hours:0,revisions:0,estimatedRevisionHours:0,grades:[],
      points:receipt.reviewedPoints??(receipt.reviewRequired?null:points),
      sourceIds:[key],actions:[{type:'补偿',orderId,taskType,projectName,action,dates,originalPoints,eligiblePoints,points}]};
  }
  return rows;
}

const emptyBackfill=()=>({planned:0,updated:0,protected:0,unchanged:0,unverified:0});
const pendingBackfill=s=>s.planned-s.updated-s.protected-s.unchanged-s.unverified;
function planBackfill(state,stats,id,row){
  const previous=state.ledgerRows[id];
  stats.planned++;
  if(previous?.points===row.points){stats.unchanged++;return;}
  const proof=backfillProof(previous,row,state.mappings[id]);
  if(!proof){stats.unverified++;return;}
  state.jobs['points:'+id]={kind:'points',id,proof,due:Date.now(),attempts:0};
  if(row.type==='剪辑'&&row.videoId){
    const record=state.videoMappings[row.videoId];
    stats.videos.planned++;
    if(!record){stats.videos.unverified++;return;}
    state.jobs['points:asset:'+row.videoId]={kind:'points',id,videoId:row.videoId,
      proof:{...proof,record},due:Date.now(),attempts:0};
  }
}

class FeishuEfficiencySync extends FeishuLocalSync {
  constructor(options) {
    super(options);
    this.state.videos ||= {};
    this.state.videoMappings ||= {};
    this.state.files ||= {};
    this.now=options.now||(()=>new Date());
    this.state.ledgerRows||={};this.state.knownInternalPeople||=[];
  }
  registerVideo({ name, projectId = '', projectName = '', creatorId = '' }) {
    name = String(name || '').trim().normalize('NFC');
    if (!name || name.length > 120) throw new Error('视频名称需为1至120字');
    const key = projectId || 'temporary:' + String(projectName).trim();
    if (!projectId && !String(projectName).trim()) throw new Error('请先选择项目');
    const existing = Object.values(this.state.videos).find(video => !video.deletedAt && this.sameProject(video,projectId,projectName) && domain.titleKey(video.name) === domain.titleKey(name));
    if (existing) return existing;
    const id = 'video_' + crypto.randomUUID();
    const video = { id, name, projectId, projectName, projectKey: key, creatorId, createdAt: new Date().toISOString() };
    this.state.videos[id] = video; this.persist(); return video;
  }
  searchVideos({ query = '', projectId = '', projectName = '' }) {
    return Object.values(this.state.videos).filter(video => !video.deletedAt && this.sameProject(video,projectId,projectName) && video.name.includes(String(query).trim())).sort((a,b) => b.createdAt.localeCompare(a.createdAt)).slice(0,30);
  }
  manageVideo(id, {actor, name, remove=false, snapshot}) {
    const video=this.state.videos[id];if(!video||video.deletedAt)throw Error('视频不存在或已删除');
    if(!actor?.id||(!actor.isPermissionAdmin&&video.creatorId!==actor.id))throw Error('只能管理自己新增的视频；早期无创建人记录请联系管理员');
    const referenced=[...domain.tasks(snapshot).values()].some(task=>(task.entry.items||[]).some(item=>(item.productionType==='拍摄'?(item.shootingVideos||[]):[item]).some(v=>v.videoId===id)));
    if(referenced)throw Error('视频已被排班引用，不能直接修改或删除；请先调整或删除相关排班');
    if(remove)video.deletedAt=new Date().toISOString();
    else {name=String(name||'').trim().normalize('NFC');if(!name||name.length>120)throw Error('视频名称需为1至120字');if(Object.values(this.state.videos).some(v=>v.id!==id&&!v.deletedAt&&this.sameProject(v,video.projectId,video.projectName)&&domain.titleKey(v.name)===domain.titleKey(name)))throw Error('该项目内已有同名视频');video.name=name;}
    const key='asset:'+id;this.state.jobs[key]={kind:'asset',videoId:id,remove,due:Date.now(),attempts:0};this.persist();this.schedule();return video;
  }
  sameProject(video, projectId, projectName) {
    const resolved=this.resolveProject(video.projectId,video.projectName);if(resolved&&resolved.id===projectId)return true;
    if(projectId && video.projectId===projectId) return true;
    const known=this.state.projects.find(project=>project.id===projectId);
    const normalize=name=>String(name||'').trim().normalize('NFC');
    const name=normalize(known?.name || projectName);
    return Boolean(name && name===normalize(video.projectName));
  }
  resolveProject(id,name){
    if(id&&id.startsWith('rec'))return this.state.projects.find(p=>p.id===id)||{id,name};
    const key=String(name||'').trim().normalize('NFC'),manual=this.state.projectAliases?.[key];
    if(manual)return this.state.projects.find(p=>p.id===manual)||null;
    const matches=this.state.projects.filter(p=>String(p.name).trim().normalize('NFC')===key);return matches.length===1?matches[0]:null;
  }
  projectMatches(){const result={};for(const name of new Set([...Object.values(this.state.videos).map(v=>v.projectName),...Object.keys(this.state.projectAliases||{})])){const match=this.resolveProject('',name);if(match)result[String(name).trim().normalize('NFC')]={id:match.id,name:match.name};}return result;}
  matchProject(name,id){name=String(name||'').trim().normalize('NFC');const project=this.state.projects.find(p=>p.id===id);if(!name||!project)throw Error('请选择有效的正式项目');this.state.projectAliases||={};this.state.projectAliases[name]=id;this.persist();return this.projectMatches();}
  async refreshProjects(){const projects=await super.refreshProjects();await this.onProjectsRefreshed?.();return projects;}
  saveEvidence(buffer, originalName) {
    if (!buffer?.length || buffer.length > 10 * 1024 * 1024) throw new Error('凭证文件不能为空或超过10MB');
    const name = path.basename(String(originalName || '凭证')).slice(0,150);
    const ext = path.extname(name).toLowerCase();
    if (!['.png','.jpg','.jpeg','.webp','.pdf','.mp4'].includes(ext)) throw new Error('支持图片、PDF和MP4凭证');
    const id = crypto.randomUUID();
    const relative = path.join('evidence', id + ext);
    fs.mkdirSync(path.join(this.directory, 'evidence'), { recursive: true });
    fs.writeFileSync(path.join(this.directory, relative), buffer);
    const file = { id, name, size: buffer.length, relative };
    this.state.files[id] = file; this.persist(); return { id, name, size: buffer.length };
  }
  observe(snapshot) {
    this.state.videos=require('./video-catalog').reconcileCatalog(snapshot.videoCatalog||this.state.videos,snapshot);
    this.state.ledgerRows||={};
    const people=new Map((this.state.knownInternalPeople||[]).map(p=>[p.id,p]));for(const p of snapshot.internalPeople||[])people.set(p.id,p);
    this.state.knownInternalPeople=[...people.values()];
    snapshot={...snapshot,internalPeople:[...people.values()]};
    if(Object.keys(this.state.mappings).some(key=>key.startsWith('revision:')&&!frozenMonth(this.state.ledgerRows[key]?.month||this.state.mappings[key]?.month,this.now())))throw Error('旧月度修改汇总需先审计迁移，已暂停同步以保护人工分数');
    const revisionDetails=domain.rowData(snapshot,rules).filter(d=>d.type==='修改').sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
    for(const detail of revisionDetails){const asset=this.state.videos[detail.videoIds[0]];if(!asset)continue;asset.revisionNumbers||={};asset.nextRevisionNumber=Math.max(Number(asset.nextRevisionNumber)||0,...Object.values(asset.revisionNumbers).map(Number),0);if(!asset.revisionNumbers[detail.id])asset.revisionNumbers[detail.id]=++asset.nextRevisionNumber;}
    const activeOrders=Object.values(collectOrders(snapshot)).sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))||a.orderId.localeCompare(b.orderId));
    for(const order of activeOrders)for(const item of order.items){const video=this.state.videos[item.videoId];if(!video||item.productionType!=='剪辑')continue;video.performanceOrigins||={};video.performanceOrigins[order.personId]||={createdAt:order.createdAt};video.initialPersonId||=order.personId;}
    const rows = summarizeEfficiency(snapshot,this.state.videos);
    for(const row of Object.values(rows)){const project=this.resolveProject(row.projectId,row.projectName);if(project){row.projectId=project.id;row.projectName=project.name;}}
    this.state.frozenChanges||={};
    const frozenSources=new Set(Object.values(this.state.ledgerRows).filter(row=>frozenMonth(row.month,this.now())).flatMap(row=>row.sourceIds||[]));
    for(const [id,row]of Object.entries(rows))if(!frozenMonth(row.month,this.now())&&row.type==='修改'){
      const actions=row.actions.filter(a=>!frozenSources.has(a.detailId));
      if(!actions.length){delete rows[id];continue;}
      if(actions.length!==row.actions.length){row.actions=actions;row.sourceIds=actions.map(a=>a.detailId);row.revisions=actions.length;row.estimatedRevisionHours=actions.reduce((n,a)=>n+Number(a.expectedHours||0),0);row.hours=row.estimatedRevisionHours;row.start=actions.map(a=>a.date).sort()[0];row.end=actions.map(a=>a.endDate).sort().at(-1);row.accountingDate=row.start;}
    }
    // Re-key an existing row in place so manual remarks/time/evidence survive the model upgrade.
    for(const [id,row]of Object.entries(rows))if(!this.state.mappings[id]){
      // A cancelled first edit and its new revision share a legacy video key.
      // Reusing that edit's record would carry its final score into the revision.
      const reusable=key=>this.state.mappings[key]?.record&&!(row.type==='修改'&&this.state.ledgerRows[key]?.type==='剪辑');
      const source=(row.sourceIds||[]).find(reusable)||
        (row.type==='修改'&&!rows[row.legacyKey]&&reusable(row.legacyKey)?row.legacyKey:null);
      if(source){this.state.mappings[id]=this.state.mappings[source];delete this.state.mappings[source];delete this.state.observed[source];delete this.state.jobs[source];}
    }
    const originals = new Set();
    const orders = Object.values(collectOrders(snapshot)).sort((a,b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.orderId.localeCompare(b.orderId));
    for (const order of orders) for (const item of order.items) {
      const video = this.state.videos[item.videoId];
      // A revision can introduce a video before its first initial-edit order. Keep its
      // descriptive rule as reference only; never mint an initial score/order here.
      if(video&&item.productionType==='修改'&&item.ruleId&&!video.initialOrderId&&!video.ruleId){video.ruleId=item.ruleId;video.productType=item.productType||'';}
      if (video && item.productionType === '剪辑' && !originals.has(video.id)) {
        video.initialGrade = item.grade || ''; video.initialPoints = Number(item.score || 0);
        video.ruleId = item.ruleId || ''; video.productType = item.productType || '';
        video.initialOrderId = order.orderId; video.initialItemId = item.id;
        originals.add(video.id);
      }
    }
    const start=this.api && pointBackfillStart();
    const backfill=start && this.state.pointBackfill?.start!==start ?
      {start,...emptyBackfill(),videos:emptyBackfill()} : null;
    for (const id of new Set([...Object.keys(this.state.observed), ...Object.keys(this.state.mappings), ...Object.keys(rows)])) {
      const fingerprint = rows[id] ? hash(rows[id]) : null;
      // Changing only the policy must not enqueue a backfill of already
      // delivered manual rows, including pre-booked orders after the cutoff.
      if(rows[id]?.type==='修改' && rows[id].points!=null && this.state.mappings[id]?.record &&
        !this.state.mappings[id].autoRevision && this.state.observed[id]===hash({...rows[id],points:null})){
        this.state.observed[id]=fingerprint;
      }
      const month=rows[id]?.month||this.state.ledgerRows[id]?.month||this.state.mappings[id]?.month;
      if(frozenMonth(month,this.now())){if((this.state.observed[id]||null)!==fingerprint)this.state.frozenChanges[id]=month;else delete this.state.frozenChanges[id];delete this.state.jobs[id];continue;}
      delete this.state.frozenChanges[id];
      if(backfill && rows[id]?.schemaVersion===2 && rows[id].start>=start &&
          ['剪辑','拍摄','修改'].includes(rows[id].type) && this.state.mappings[id]?.record){
        planBackfill(this.state,backfill,id,rows[id]);
        // Do not re-submit names, attachments or other fields for a score
        // conversion. Independent pending edits still follow normal delivery.
        if(!this.state.jobs[id])this.state.observed[id]=fingerprint;
      }
      if(rows[id])this.state.ledgerRows[id]=rows[id];
      if ((this.state.observed[id] || null) === fingerprint) continue;
      this.state.jobs[id] = { entry: rows[id] || null, due: Date.now() + this.debounceMs, attempts: 0 };
      if (fingerprint) this.state.observed[id] = fingerprint; else delete this.state.observed[id];
    }
    // Store the marker and jobs together in the existing durable outbox.
    if(backfill)this.state.pointBackfill=backfill;
    this.persist(); this.schedule();
  }
  async write(table, fields, recordId, options={}) {
    if (!Object.values(TABLES).includes(table)) throw new Error('Not an allowlisted efficiency test table');
    const key = table === TABLES.videos ? '视频ID' : '汇总ID';
    const find = async () => this.call('+record-list', table, ['--format','json','--limit','2','--filter-json',JSON.stringify({logic:'and',conditions:[[key,'==',fields[key]]]})]);
    if (!recordId) { const found = await find(); if (found.record_id_list.length > 1) throw new Error('Duplicate video/performance key'); recordId = found.record_id_list[0]; }
    const revision=table===TABLES.performance&&fields['需求大类']==='修改';
    const auto=revision&&revisionRequest(fields,options.revision);
    if(revision){
      fields={...fields};delete fields['积分'];
      if(auto && (!recordId||shouldUpdateRevision(auto,recordId)))fields['积分']=auto.points;
    }
    if(table===TABLES.performance&&Object.hasOwn(fields,'积分')&&String(fields['积分']??'').trim()===''){
      fields={...fields};delete fields['积分'];
    }
    if(table===TABLES.performance&&recordId&&Object.hasOwn(fields,'积分')){
      const remote=await this.call('+record-get',table,['--record-id',recordId,'--field-id','积分','--format','json']);
      if(!Array.isArray(remote.data)||!Array.isArray(remote.data[0])||!remote.data[0].length)throw Error('Cannot verify existing performance points');
      const value=remote.data[0][0];
      if(revision ? !canUpdateRevision(auto.previous,recordId,value) : String(value??'').trim()!==''){
        fields={...fields};delete fields['积分'];
      }
    }
    const result = await this.call('+record-upsert', table, [...(recordId ? ['--record-id',recordId] : []),'--json',JSON.stringify(fields)]);
    if (!recordId) recordId = result.record?.id || result.record?.record_id || (await find()).record_id_list[0];
    if (!recordId) throw new Error('Missing record after efficiency write');
    if(auto&&Object.hasOwn(fields,'积分'))auto.written=true;
    return recordId;
  }
  async remove(table, recordId) {
    if (!Object.values(TABLES).includes(table)) throw new Error('Not an allowlisted efficiency test table');
    if (recordId) await this.call('+record-delete', table, ['--record-id',recordId,'--yes']);
  }
  backfillRequest(job){
    const {id,proof,videoId}=job;
    const summary=this.state.pointBackfill;
    const isCurrent=()=>{
      const row=this.state.ledgerRows[id];
      return !this.closed && summary.start===pointBackfillStart() && !frozenMonth(proof.month,this.now()) &&
        row?.points===proof.points && !row.manualPoints && row.personId===proof.personId &&
        row.start===proof.start && row.type===proof.type && row.month===proof.month &&
        JSON.stringify(row.sourceIds)===JSON.stringify(proof.sourceIds) &&
        this.state.jobs[id]?.entry!==null &&
        (videoId ? row.videoId===videoId && this.state.videoMappings[videoId]===proof.record :
          this.state.mappings[id]?.record===proof.record);
    };
    return {key:videoId||id,proof,isCurrent};
  }
  async deliverBackfill(jobId,job){
    const summary=this.state.pointBackfill, video=Boolean(job.videoId);
    const stats=video?summary.videos:summary;
    const group=[[jobId,job]];
    if(!this.singleRowBackfill && this.api.backfillBatch){
      for(const [key,other] of Object.entries(this.state.jobs)){
        if(key!==jobId && other.kind==='points' && Boolean(other.videoId)===video && other.due<=Date.now())
          group.push([key,other]);
        if(group.length===25)break;
      }
    }
    const requests=group.map(([,entry])=>this.backfillRequest(entry));
    const pending=pendingBackfill(summary)+pendingBackfill(summary.videos);
    if(group.length>1 || pending%25===0)await this.durable();
    let outcomes;
    if(group.length>1){
      try {
        outcomes=await this.api.backfillBatch(requests,video);
        if(!Array.isArray(outcomes)||outcomes.length!==group.length ||
            !group.every((_,i)=>['updated','protected','unchanged','unverified'].includes(outcomes[i])))
          throw Error('Incomplete point conversion receipts');
      } catch {
        // A batch may have committed before its response was lost. The
        // single-record path always re-reads the score, never blindly retries.
        this.singleRowBackfill=true;
        outcomes=null;
      }
    }
    if(!outcomes){
      const {key,proof,isCurrent}=requests[0];
      outcomes=[isCurrent()?await this.api.backfillPoints(key,proof,video,isCurrent):'unverified'];
    }
    outcomes.forEach((outcome,i)=>{
      const [key,entry]=group[i], {id,proof}=entry;
      if(outcome==='updated' && proof.type==='修改' && requests[i].isCurrent())
        this.state.mappings[id].autoRevision={record:proof.record,points:proof.points};
      stats[outcome]++;
      if(i>0 && this.state.jobs[key]===entry)delete this.state.jobs[key];
    });
  }
  async deliver(id, job) {
    if(job.kind==='points')return this.deliverBackfill(id,job);
    if(job.kind==='asset'){
      const video=this.state.videos[job.videoId];if(!video)return;
      if(job.remove){await this.remove(TABLES.videos,this.state.videoMappings[video.id]);delete this.state.videoMappings[video.id];}
      else if(this.state.videoMappings[video.id])await this.write(TABLES.videos,{'视频ID':video.id,'视频名称':video.name},this.state.videoMappings[video.id]);
      this.persist();return;
    }
    const mapping = this.state.mappings[id] ||= { uploaded: {} };
    const row = job.entry;
    const month=row?.month||mapping.month||this.state.ledgerRows[id]?.month;
    if(frozenMonth(month,this.now())){this.state.frozenChanges||={};this.state.frozenChanges[id]=month;this.persist();return;}
    if (!row) { await this.remove(TABLES.performance, mapping.record); delete this.state.mappings[id];delete this.state.ledgerRows[id]; this.persist(); return; }
    const videoRecords=[];
    for(const videoId of [...new Set(row.videoIds || [row.videoId])]) {
      const video = this.state.videos[videoId];
      if (!video) throw new Error('Video identity missing from local catalogue');
      if (!this.sameProject(video,row.projectId,row.projectName)) throw new Error('Video/project identity mismatch');
      const record=await this.write(TABLES.videos, { '视频ID': video.id, '视频名称': video.name, '项目名称': video.projectName, '项目ID': video.projectId, '初稿等级': video.initialGrade || '', '初稿基础分': video.initialPoints || 0 }, this.state.videoMappings[video.id]);
      this.state.videoMappings[video.id] = record; videoRecords.push({id:record});this.persist();
    }
    const fields=performanceFields(id,row,videoRecords);
    if(frozenMonth(row.month,this.now())){this.state.frozenChanges||={};this.state.frozenChanges[id]=row.month;this.persist();return;}
    // Ordinary edits never submit a score. Revision changes require proof
    // from the adapter, not merely a computed value in the outbox.
    if(row.manualPoints||row.points==null)delete fields['积分'];
    const createPoints=fields['积分'];
    const metadataChanged=row.preserveReviewedPoints&&mapping.videoMetadataRevision!==row.videoMetadataRevision;
    const revision=row.type==='修改'&&Number.isFinite(createPoints)
      ? {points:createPoints, previous:mapping.autoRevision} : null;
    const compensation=row.type==='补偿'&&Number.isFinite(createPoints)
      ? {points:createPoints, previous:mapping.autoCompensation} : null;
    if(mapping.record && (row.type==='修改'||row.type==='补偿'
      ? !shouldUpdateRevision(revision||compensation,mapping.record)
      : !row.transferred&&!metadataChanged))delete fields['积分'];
    mapping.record = await this.write(TABLES.performance, fields, mapping.record,{createPoints,revision,compensation});
    if(compensation?.written)mapping.autoCompensation={record:mapping.record,points:createPoints};
    else if(compensation?.previous?.record!==mapping.record || compensation?.previous?.points!==createPoints)delete mapping.autoCompensation;
    if(revision?.written)mapping.autoRevision={record:mapping.record,points:createPoints};
    else if(revision?.previous?.record!==mapping.record || revision?.previous?.points!==createPoints)delete mapping.autoRevision;
    if(row.videoMetadataRevision)mapping.videoMetadataRevision=row.videoMetadataRevision;
    delete mapping.initializeRevisionScoreBlank;
    mapping.month=row.month;mapping.personId=row.personId;this.state.ledgerRows[id]=row;
    this.persist();
    // Manual adjustments and evidence belong to the performance table, not the scheduler.
    if(row.schemaVersion===2)return;
    const remoteFiles = row.evidence.length || Object.keys(mapping.uploaded).length ? await this.call('+record-get', TABLES.performance, ['--record-id', mapping.record, '--field-id', '修改凭证', '--format', 'json']) : null;
    const attachments = remoteFiles?.data?.[0]?.[0] || [];
    for (const [fileId, uploaded] of Object.entries(mapping.uploaded)) {
      if (row.evidence.some(file => file.id === fileId)) continue;
      const known = this.state.files[fileId];
      const remote = attachments.find(file => (file.name || file.file_name) === path.basename(known?.relative || ''));
      const token = remote && (remote.file_token || remote.token || remote.id);
      if (token) await this.call('+record-remove-attachment', TABLES.performance, ['--record-id', mapping.record, '--field-id', '修改凭证', '--file-token', token, '--yes']);
      delete mapping.uploaded[fileId]; this.persist();
    }
    for (const attachment of row.evidence) {
      if (mapping.uploaded[attachment.id]) continue;
      const file = this.state.files[attachment.id];
      if (!file) throw new Error('Local evidence file missing');
      if (attachments.some(remote => (remote.name || remote.file_name) === path.basename(file.relative))) { mapping.uploaded[attachment.id] = true; this.persist(); continue; }
      await this.call('+record-upload-attachment', TABLES.performance, ['--record-id', mapping.record, '--field-id', '修改凭证', '--file', file.relative]);
      mapping.uploaded[attachment.id] = true; this.persist();
    }
  }
  status() {
    const status=super.status(), summary=this.state.pointBackfill;
    if(Object.values(this.state.jobs).some(j=>j.attempts>0))status.error='Feishu delivery failed; queued for retry';
    if(summary)status.pointBackfill={...summary,mode:this.singleRowBackfill?'single':'batch',pending:pendingBackfill(summary),
      videos:{...summary.videos,pending:pendingBackfill(summary.videos)}};
    return { ...status, model: 'production-ledger-individual-revisions', videoCount: Object.keys(this.state.videos).length,
      frozenChanges:Object.values(this.state.frozenChanges||{}),running:Boolean(this.running) };
  }
}
module.exports = { FeishuEfficiencySync, summarizeEfficiency, TABLES, performanceFields, bookTitle };
