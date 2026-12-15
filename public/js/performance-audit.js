'use strict';

const auditKinds = {
  missing: '飞书缺少', extra: '飞书多出', duplicate: '重复记录',
  pending: '待评分', pointsMismatch: '分数不同', detailsMismatch: '信息不同',
  shootingOverCap: '同日拍摄超 9 分', frozenChange: '封账后有变动',
};
const auditEl = id => document.getElementById('audit' + id);
let auditReport = null;
let auditRequest = null;

function clearPerformanceAudit() {
  auditRequest?.abort();
  auditRequest = auditReport = null;
  auditEl('Run').disabled = false;
  auditEl('Results').hidden = true;
  auditEl('Status').textContent = '选择月份后点击「一键核对」，查看排班与飞书的差异。';
  auditEl('Time').textContent = auditEl('Search').value = '';
  auditEl('Rows').replaceChildren();
  auditEl('Kind').replaceChildren();
}

function initPerformanceAudit() {
  const form = auditEl('Form');
  if (form.onsubmit) return;
  const month = auditEl('Month');
  month.value = ScheduleDomain.shanghaiToday().slice(0,7);
  form.onsubmit = runPerformanceAudit;
  month.onchange = clearPerformanceAudit;
  auditEl('Kind').onchange = auditEl('Search').oninput = showAuditRows;
  clearPerformanceAudit();
}

async function runPerformanceAudit(event) {
  event.preventDefault();
  if (!isPermissionAdmin() || auditRequest) return;
  clearPerformanceAudit();
  const month = auditEl('Month').value, actor = permissionActor();
  const request = auditRequest = new AbortController();
  auditEl('Run').disabled = true;
  auditEl('Status').textContent = '正在逐条比对本月排班和飞书明细…';
  try {
    const response = await fetch(API_BASE + '/api/admin/performance-audit', {
      method: 'POST', signal: request.signal, headers: {'Content-Type':'application/json'},
      body: JSON.stringify({actor, month}),
    });
    const result = await response.json();
    if (request !== auditRequest || !isPermissionAdmin() || actor.id !== permissionActor()?.id) return;
    if (!response.ok || !result.ok || result.month !== month) {
      auditEl('Status').textContent = result.error || '核对未完成，请稍后重试。';
      return;
    }
    auditReport = result;
    const count = result.issues.length;
    const time = new Date(result.checkedAt).toLocaleTimeString('zh-CN', {timeZone:'Asia/Shanghai', hour:'2-digit', minute:'2-digit'});
    auditEl('Time').textContent = time + ' 核对 · ' + (result.frozen ? '已封账' : '未封账');
    const changed = result.changed || result.revision !== serverRevision || hasPendingSync();
    const caution = changed || result.pendingSync;
    auditEl('Status').textContent = '排班应有 ' + result.expectedCount + ' 条　飞书实有 ' + result.actualCount + ' 条　'
      + (count ? count + ' 项待核对' : caution ? '暂未发现差异' : '未发现差异')
      + (caution ? '。排班有变更或同步尚未完成，请稍后重新核对。' : '');
    if (!count) return;
    const select = auditEl('Kind');
    select.add(new Option('全部（' + count + '）', ''));
    for (const [key, label] of Object.entries(auditKinds)) {
      if (result.counts[key]) select.add(new Option(label + '（' + result.counts[key] + '）',key));
    }
    auditEl('Results').hidden = false;
    showAuditRows();
  } catch {
    if (request === auditRequest) auditEl('Status').textContent = '未能完整读取明细，请检查网络后重新核对。';
  } finally {
    if (request === auditRequest) {
      auditRequest = null;
      auditEl('Run').disabled = false;
    }
  }
}

function showAuditRows() {
  if (!auditReport || !isPermissionAdmin()) return;
  const filter = auditEl('Kind').value, query = auditEl('Search').value.trim().toLowerCase();
  const rows = auditReport.issues.filter(row => (!filter || row.kind === filter)
    && [row.teacher, row.videoName].some(value => value.toLowerCase().includes(query)));
  const body = auditEl('Rows');
  body.innerHTML = rows.map(row => `<tr>
    <td>${esc(row.teacher || '未填执行人')}<small>${esc(row.date)}</small></td>
    <td>${esc(row.type)}<small>${esc(row.videoName)}</small></td>
    <td>${esc(String(row.expectedPoints ?? '—'))}</td>
    <td>${esc(String(row.actualPoints ?? (row.kind === 'pending' ? '待填' : '—')))}</td>
    <td><strong>${esc(auditKinds[row.kind])}</strong><small>${esc(row.detail)}</small></td>
  </tr>`).join('') || '<tr><td colspan="5">没有匹配项，请调整筛选条件。</td></tr>';
  body.closest('.audit-scroll').scrollTop = 0;
}
