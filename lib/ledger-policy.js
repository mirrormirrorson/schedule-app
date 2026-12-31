function frozenMonth(month,now=new Date()){
 if(!/^\d{4}-\d{2}$/.test(month||''))return false;
 const [y,m]=month.split('-').map(Number);
 // 10日结束后，即次月11日北京时间00:00封账。
 return new Date(now).getTime()>=Date.UTC(y,m,10,16);
}
// The preview UI can run without a cutoff. External ledgers must explicitly
// opt in, otherwise an upgrade would silently score earlier manual revisions.
function revisionPoints(start, hours) {
 const cutoff = process.env.POINT_SCALE_START;
 if (!cutoff || !start || start < cutoff || !Number.isFinite(hours) || hours <= 0) return null;
 for (const date of [cutoff,start]) {
   if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
   const parsed = new Date(date);
   if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) return null;
 }
 const points = require('../public/js/schedule-points').itemPoints({productionType:'修改',expectedHours:hours});
 return Number.isFinite(points) && points > 0 ? points : null;
}

function revisionRequest(fields, request) {
 if (!request || !Number.isFinite(request.points)) return null;
 const start = String(fields['拍摄或剪辑时间'] || '').slice(0,10);
 return revisionPoints(start, fields['预计修改时长']) === request.points ? request : null;
}
function shouldUpdateRevision(request, record) {
 return Boolean(record && request?.previous?.record===record && request.previous.points!==request.points);
}

// A recovered ID is not proof that this app put a score there. Compare only
// against the confirmed write for this exact record; blank and 0 are protected.
function canUpdateRevision(previous, record, remote) {
 return Boolean(record && record === previous?.record && previous.points > 0 &&
   (typeof remote === 'number' || typeof remote === 'string') && Number(remote) === previous.points);
}

// This one-off conversion is independent of scoring new orders. Require both
// flags: simply enabling automatic revision scores must never touch old rows.
function pointBackfillStart() {
 const start = process.env.POINT_SCALE_BACKFILL;
 return start === '2026-12-14' && start === process.env.POINT_SCALE_START ? start : null;
}

// A mapping alone isn't sufficient. Require the original delivered row to
// describe exactly this teacher, original order(s) and SKU or revision.
function backfillProof(previous, row, mapping) {
 if (!mapping?.record || !previous || previous.manualPoints || row.manualPoints ||
     !Number.isFinite(row.points) || row.points <= 0 ||
     previous.schemaVersion !== 2 || !row.sourceIds?.length ||
     !['key','type','personId','teacher','start','month','projectId','videoId']
       .every(k => previous[k] === row[k]) ||
     mapping.personId !== row.personId || mapping.month !== row.month ||
     JSON.stringify(previous.sourceIds) !== JSON.stringify(row.sourceIds)) return null;
 if (row.type === '修改') {
   if (previous.points !== null || mapping.autoRevision ||
       previous.estimatedRevisionHours !== row.estimatedRevisionHours ||
       revisionPoints(row.start, row.estimatedRevisionHours) !== row.points) return null;
 } else {
   if (!['拍摄','剪辑'].includes(row.type) || !(previous.points > 0) ||
       Math.round(previous.points * 500 / 3) !== Math.round(row.points * 100) ||
       !previous.ruleId || !(previous.ruleId === row.ruleId ||
         previous.ruleId === 'rule-5' && row.ruleId === 'rule-5-v2')) return null;
 }
 return {record:mapping.record, previous:previous.points, points:row.points,
   grade:row.grade, previousGrade:previous.grade, type:row.type, teacher:row.teacher,
   personId:row.personId, start:row.start, month:row.month, sourceIds:row.sourceIds};
}

const label = value => Array.isArray(value) ? value.map(label).join('') :
 typeof value === 'object' && value ? String(value.text ?? value.name ?? '') : String(value ?? '');

// Only a matching positive old system value may be converted. Legacy
// revisions were delivered blank, so *any* existing numeric value is manual.
function backfillPatch(fields, key, proof, video) {
 if (!fields || label(fields[video?'视频ID':'汇总ID']) !== key ||
     (!video && (label(fields['执行人']) !== proof.teacher || label(fields['需求大类']) !== proof.type)))
   return {result:'unverified'};
 const score = video ? '初稿基础分' : '积分', grade = video ? '初稿等级' : '等级';
 const current = fields[score];
 const numeric = typeof current === 'number' || (typeof current === 'string' && current.trim() !== '');
 if (numeric && Number(current) === proof.points) return {result:'unchanged'};
 if (proof.type === '修改' ? (current != null && current !== '') :
     (!numeric || !canUpdateRevision({record:proof.record,points:proof.previous},proof.record,current)))
   return {result:'protected'};
 const patch = {[score]:proof.points};
 if (proof.grade && proof.previousGrade && proof.grade !== proof.previousGrade &&
     label(fields[grade]) === proof.previousGrade) patch[grade] = proof.grade;
 return {result:'updated', patch};
}

module.exports={frozenMonth,revisionPoints,revisionRequest,shouldUpdateRevision,canUpdateRevision,
 pointBackfillStart,backfillProof,backfillPatch};
