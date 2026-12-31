// Local-only adapter. Production integration must use a transactional database outbox.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const TEST_TABLES = { orders: 'tbljxPVA82jCVBYX', items: 'tblWfMPvnPS9xyGD' };
const BASE = 'WDqmbOJvwaVAcYsBOwicXi5vnpc';
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

function collectOrders(state) {
  const result = {};
  const people = [...(state.internalPeople || []), ...(state.externalPeople || []), ...Object.values(state.weekPeople || {}).flat()];
  for (const [week, groups] of Object.entries(state.schedules || {})) {
    for (const cells of Object.values(groups || {})) for (const [key, entries] of Object.entries(cells || {})) {
      const match = /^(.*)_(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (!match) continue;
      for (const entry of Array.isArray(entries) ? entries : []) {
        if (entry.kind !== 'structured-v1' || !entry.orderId) continue;
        if(!require('../public/js/rollout-policy').countable(entry,match[2]))continue;
        // Only the legacy free-text migration has a cutoff. New structured orders
        // may legitimately target an earlier calendar week during testing/correction.
        if (entry.schemaVersion !== 2 && week < '2026-11-23') continue;
        const externalIds = new Set([...(state.externalPeople || []), ...Object.values(state.weekPeople || {}).flat().filter(p => p && p._cat === 'external')].map(p => p.id));
        if (entry.external || externalIds.has(match[1]) || !(state.internalPeople||[]).some(p=>p.id===match[1])) continue;
        if (result[entry.orderId]) throw new Error('Duplicate structured order ID; sync paused');
        const person = people.find(p => p.id === match[1]);
        result[entry.orderId] = { ...entry, items: entry.items.map(item => ({ ...item })), personId: match[1], date: match[2], teacher: person ? person.name : match[1] };
      }
    }
  }
  const shootingDays = new Map();
  for (const order of Object.values(result)) for (const item of order.items) {
    if (!item.manualScore && ['rule-24','rule-25'].includes(item.ruleId)) {
      const key = order.personId + '_' + order.date;
      if (!shootingDays.has(key)) shootingDays.set(key, []);
      shootingDays.get(key).push(item);
    }
  }
  for (const items of shootingDays.values()) {
    const base = items.reduce((sum,item) => sum + Number(item.score || 0), 0);
    if (base > 9) {
      let allocated = 0;
      items.forEach((item,index) => { const score = index === items.length - 1 ? 9 - allocated : Math.round(9 * Number(item.score) / base * 100) / 100; item.baseScore = item.score; item.score = Math.round(score * 100) / 100; allocated += item.score; });
    }
  }
  return result;
}

class FeishuLocalSync {
  constructor({ directory, cli, databaseUrl = '', debounceMs = 60000, runner, persistence }) {
    if (databaseUrl && !persistence) throw new Error('Local Feishu adapter refuses production/Postgres storage');
    this.persistence=persistence;
    this.directory = directory; this.cli = cli; this.debounceMs = debounceMs;
    this.runner = runner || (async args => {
      const { stdout } = await execFile(cli, args, { cwd: directory, windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
      const response = JSON.parse(stdout);
      if (!response.ok) throw new Error('Feishu command failed');
      return response.data;
    });
    if(!persistence){fs.mkdirSync(directory, { recursive: true });this.file = path.join(directory, 'feishu-sync.json');}
    this.state = persistence ? structuredClone(persistence.initialState) : fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, 'utf8')) : { observed: {}, jobs: {}, mappings: {}, projects: [], projectUpdated: 0 };
    if (this.state.projectScope !== 'vewoychZ6O' || this.state.projectOrder !== 'bottom-first') { this.state.projects = []; this.state.projectUpdated = 0; }
  }
  persist() {
    if(this.persistence)return this.persistence.save(this.state);
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.state, null, 2));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  async call(command, table, args = []) {
    return this.runner(['base', command, '--base-token', BASE, '--table-id', table, '--profile', 'zhangyajing', '--as', 'user', ...args]);
  }
  async write(table, fields, recordId) {
    if (!Object.values(TEST_TABLES).includes(table)) throw new Error('Not an allowlisted test table');
    // Recover by stable business ID after a crash/timeout before retrying a create.
    if (!recordId) {
      const key = table === TEST_TABLES.orders ? '排班单ID' : '视频明细ID';
      const found = await this.call('+record-list', table, ['--format', 'json', '--limit', '2', '--filter-json', JSON.stringify({ logic: 'and', conditions: [[key, '==', fields[key]]] })]);
      if ((found.record_id_list || []).length > 1) throw new Error('Duplicate remote business key; sync paused');
      recordId = (found.record_id_list || [])[0];
    }
    const result = await this.call('+record-upsert', table, [...(recordId ? ['--record-id', recordId] : []), '--json', JSON.stringify(fields)]);
    let id = recordId || result.record?.id || result.record?.record_id;
    if (!id) {
      const key = table === TEST_TABLES.orders ? '排班单ID' : '视频明细ID';
      const created = await this.call('+record-list', table, ['--format', 'json', '--limit', '2', '--filter-json', JSON.stringify({ logic: 'and', conditions: [[key, '==', fields[key]]] })]);
      if (created.record_id_list?.length === 1) id = created.record_id_list[0];
    }
    if (!id) throw new Error('Missing Feishu record ID');
    return id;
  }
  async remove(table, recordId) {
    if (!Object.values(TEST_TABLES).includes(table)) throw new Error('Not an allowlisted test table');
    if (recordId) await this.call('+record-delete', table, ['--record-id', recordId, '--yes']);
  }
  observe(snapshot) {
    const orders = collectOrders(snapshot);
    for (const id of new Set([...Object.keys(this.state.observed), ...Object.keys(orders)])) {
      const hash = orders[id] ? digest(orders[id]) : null;
      if ((this.state.observed[id] || null) === hash) continue;
      this.state.jobs[id] = { entry: orders[id] || null, due: Date.now() + this.debounceMs, attempts: 0 };
      if (hash) this.state.observed[id] = hash; else delete this.state.observed[id];
    }
    this.persist(); this.schedule();
  }
  schedule() {
    clearTimeout(this.timer);
    if (this.closed || this.running) return;
    const jobs = Object.values(this.state.jobs);
    if (!jobs.length) return;
    this.timer = setTimeout(() => this.flush(), Math.max(10, Math.min(...jobs.map(j => j.due)) - Date.now()));
    this.timer.unref?.();
  }
  async deliver(id, job) {
    const mapping = this.state.mappings[id] ||= { items: {} };
    const entry = job.entry;
    if (!entry) {
      for (const [itemId, recordId] of Object.entries(mapping.items)) {
        await this.remove(TEST_TABLES.items, recordId); delete mapping.items[itemId]; this.persist();
      }
      await this.remove(TEST_TABLES.orders, mapping.order);
      delete this.state.mappings[id]; this.persist(); return;
    }
    const common = { '排班日期': entry.date + ' 00:00:00', '剪辑老师': entry.teacher, '项目名称': entry.projectName, '对接人': entry.contact?.name || '', '所属部门': entry.contact?.department || '' };
    mapping.order = await this.write(TEST_TABLES.orders, { ...common, '排班单ID': id, '待同步项目': entry.projectSource === 'temporary', '条数': entry.items.length, '总分': entry.items.reduce((n,i) => n + Number(i.score || 0), 0), '视频名称汇总': entry.items.map(i => i.videoName).join('\n'), '最后同步时间': new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) }, mapping.order);
    this.persist();
    for (const item of entry.items) {
      mapping.items[item.id] = await this.write(TEST_TABLES.items, { ...common, '视频明细ID': item.id, '排班单': [{ id: mapping.order }], '制作类型': item.productionType, '视频名称': item.videoName, '产品类型': item.productType, '难度分级': item.difficulty, '等级': item.grade, '分数': Number(item.baseScore ?? item.score), '核算积分': Number(item.score), '管理员调整': Boolean(item.manualScore) }, mapping.items[item.id]);
      this.persist();
    }
    for (const [itemId, recordId] of Object.entries(mapping.items)) if (!entry.items.some(i => i.id === itemId)) {
      await this.remove(TEST_TABLES.items, recordId); delete mapping.items[itemId]; this.persist();
    }
  }
  async flush() {
    if (this.running || this.closed) return;
    this.running = true;
    try {
      // Deliver live edits before historical conversions. A batch may already
      // have retired other jobs, or an edit may have replaced an old job.
      const jobs=Object.entries(this.state.jobs).sort((a,b)=>Number(a[1].kind==='points')-Number(b[1].kind==='points'));
      for (const [id, job] of jobs) {
        if (this.closed) break;
        if (this.state.jobs[id] !== job || job.due > Date.now()) continue;
        try {
          await this.deliver(id, job);
          if (this.state.jobs[id] === job) delete this.state.jobs[id];
          this.state.lastSuccess = new Date().toISOString(); this.state.lastError = null;
        } catch (error) {
          job.attempts++; job.due = Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(job.attempts, 6));
          this.state.lastError = 'Feishu delivery failed; queued for retry';
          console.error('[feishu-local]', error.message);
        }
        this.persist();
      }
    } finally { this.running = false; this.schedule(); }
  }
  async refreshProjects() {
    if (this.projectPromise) return this.projectPromise;
    this.projectPromise = (async () => {
      const projects = []; let rev;
      for (let offset = 0; ; offset += 200) {
        const page = await this.call('+record-list', 'tblvkspdeoOEUxYu', ['--view-id', 'vewoychZ6O', '--field-id', 'fldOAPtAlA', '--field-id', 'fldLX1QHzt', '--field-id', 'fld1ypXt1e', '--limit', '200', '--offset', String(offset), '--format', 'json']);
        if (rev !== undefined && rev !== page.rev) throw new Error('Project source changed during pagination; retry later');
        rev = page.rev;
        page.record_id_list.forEach((id,i) => {
          const row = page.data[i];
          if (!row?.[0]) return;
          const departments = [row[1], row[2]].flat().filter(Boolean).map(value => typeof value === 'object' ? value.name : String(value));
          projects.push({ id, name: String(row[0]), departments, sourceIndex: offset + i });
        });
        if (!page.has_more) break;
        if (!page.record_id_list.length) throw new Error('Empty incomplete project page');
      }
      this.state.projects = projects; this.state.projectScope = 'vewoychZ6O'; this.state.projectOrder = 'bottom-first'; this.state.projectUpdated = Date.now(); this.persist(); return projects;
    })().finally(() => { this.projectPromise = null; });
    return this.projectPromise;
  }
  projects() {
    if (Date.now() - this.state.projectUpdated > 6 * 3600000) this.refreshProjects().catch(() => {});
    return this.state.projects;
  }
  status() { return { pending: Object.keys(this.state.jobs).length, lastSuccess: this.state.lastSuccess || null, error: this.state.lastError || null, projectCount: this.state.projects.length, projectUpdated: this.state.projectUpdated, mode: 'test-tables-only' }; }
  close() { this.closed = true; clearTimeout(this.timer); clearInterval(this.projectTimer); }
}
module.exports = { FeishuLocalSync, collectOrders, TEST_TABLES };
