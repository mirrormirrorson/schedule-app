function cleanText(value, max = 200) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function numericId(value, fallback = 1) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

class DingTalkDirectory {
  constructor({ client, rootDeptId = 1, cacheMs = 6 * 60 * 60 * 1000, logger = console }) {
    this.client = client;
    this.rootDeptId = numericId(rootDeptId);
    this.cacheMs = Math.max(5 * 60 * 1000, Number(cacheMs) || 6 * 60 * 60 * 1000);
    this.logger = logger;
    this.people = [];
    this.refreshedAt = 0;
    this.refreshPromise = null;
  }

  get configured() {
    return Boolean(this.client && this.client.credentialsConfigured);
  }

  async call(path, body, attempt = 0) {
    const token = await this.client.accessToken();
    const payload = await this.client.request(
      `https://oapi.dingtalk.com${path}?access_token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      },
    );
    if (Number(payload.errcode || 0) !== 0) {
      if (attempt < 4 && /90002|qps|限流|调用.*过多/i.test(String(payload.errmsg || ''))) {
        await new Promise(resolve => setTimeout(resolve, 2000 * (2 ** attempt)));
        return this.call(path, body, attempt + 1);
      }
      throw new Error(payload.errmsg || `DingTalk directory error ${payload.errcode}`);
    }
    return payload.result;
  }

  async listSubDepartments(deptId) {
    const result = await this.call('/topapi/v2/department/listsub', {
      dept_id: numericId(deptId),
      language: 'zh_CN',
    });
    return Array.isArray(result) ? result : [];
  }

  async listDepartmentUsers(deptId) {
    const users = [];
    let cursor = 0;
    do {
      const result = await this.call('/topapi/v2/user/list', {
        dept_id: numericId(deptId),
        cursor,
        size: 100,
        order_field: 'entry_asc',
        contain_access_limit: false,
        language: 'zh_CN',
      }) || {};
      users.push(...(Array.isArray(result.list) ? result.list : []));
      if (!result.has_more) break;
      cursor = Number(result.next_cursor);
    } while (Number.isFinite(cursor) && cursor >= 0);
    return users;
  }

  async collectDepartments() {
    const departments = new Map([[this.rootDeptId, this.rootDeptId === 679021886 ? '运营一部' : '公司']]);
    this.departmentPaths = new Map([[this.rootDeptId, [departments.get(this.rootDeptId)]]]);
    this.thirdDepartments = new Map();
    const queue = [this.rootDeptId];
    while (queue.length) {
      const parentId = queue.shift();
      const children = await this.listSubDepartments(parentId);
      for (const child of children) {
        const id = numericId(child && child.dept_id, 0);
        if (!id || departments.has(id)) continue;
        departments.set(id, cleanText(child.name, 100) || '未命名部门');
        this.departmentPaths.set(id, [...this.departmentPaths.get(parentId), departments.get(id)]);
        this.thirdDepartments.set(id, parentId === this.rootDeptId ? cleanText(child.name, 100) : this.thirdDepartments.get(parentId));
        queue.push(id);
      }
    }
    return departments;
  }

  async refresh() {
    if (!this.configured) throw new Error('DingTalk directory credentials are not configured');
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = (async () => {
      const departments = await this.collectDepartments();
      const peopleById = new Map();
      for (const [deptId, department] of departments.entries()) {
        const users = await this.listDepartmentUsers(deptId);
        for (const user of users) {
          if (!user || user.active === false) continue;
          const userId = cleanText(user.userid, 128);
          const name = cleanText(user.name, 100);
          if (!userId || !name) continue;
          const existing = peopleById.get(userId);
          const parts = this.departmentPaths.get(deptId) || [department];
          if (!existing || parts.length > existing.departmentDepth) {
            peopleById.set(userId, { userId, name, department, thirdDepartment: this.thirdDepartments.get(deptId) || department, departmentPath: parts.filter(part => part !== '公司').join('-'), departmentDepth: parts.length });
          }
        }
      }
      this.people = [...peopleById.values()].map(({ departmentDepth, ...person }) => person).sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'));
      this.refreshedAt = Date.now();
      return this.people;
    })().finally(() => { this.refreshPromise = null; });
    return this.refreshPromise;
  }

  async search(query, limit = 20) {
    const keyword = cleanText(query, 100).toLocaleLowerCase('zh-CN');
    if (!keyword) return [];
    if (!this.refreshedAt || Date.now() - this.refreshedAt >= this.cacheMs) await this.refresh();
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    return this.people
      .filter(person => `${person.name}\n${person.department}`.toLocaleLowerCase('zh-CN').includes(keyword))
      .slice(0, safeLimit);
  }

  async refreshManually(){
    if(this.manualRefreshPromise)return this.manualRefreshPromise;
    if(this.lastManualRefresh&&Date.now()-this.lastManualRefresh<10*60*1000)return {cached:true};
    this.manualRefreshPromise=(async()=>{await this.refresh();this.lastManualRefresh=Date.now();return {cached:false};})().finally(()=>{this.manualRefreshPromise=null;});
    return this.manualRefreshPromise;
  }

  status() {
    return {
      configured: this.configured,
      cached: this.people.length,
      refreshedAt: this.refreshedAt ? new Date(this.refreshedAt).toISOString() : null,
      cacheSeconds: Math.round(this.cacheMs / 1000),
    };
  }
}

module.exports = { DingTalkDirectory };
