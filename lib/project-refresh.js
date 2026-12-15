'use strict';

const CACHE_MS = 6 * 60 * 60 * 1000;
const RETRY_MINUTES = [1, 5, 15, 60];

// A read of the project catalogue must never gate startup or initiate a
// second request while an earlier attempt is running or backing off.
class ProjectRefresh {
  constructor(sync, { timeoutMs = 45_000, logger = console } = {}) {
    this.sync = sync;
    this.timeoutMs = timeoutMs;
    this.logger = logger;
    this.failures = 0;
    this.retryAt = null;
    this.error = null;
  }

  status() {
    return { running: Boolean(this.pending), error: this.error, retryAt: this.retryAt };
  }

  cached() {
    const { projects, projectUpdated } = this.sync.state;
    if (!this.closed && !this.pending && !this.retryAt &&
        (!projects.length || !projectUpdated || Date.now() - projectUpdated >= CACHE_MS)) {
      this.refresh().catch(() => {});
    }
    return projects;
  }

  refresh() {
    if (this.pending) return this.pending;
    if (this.closed || this.retryAt) return Promise.reject(new Error('项目刷新暂不可用'));
    this.pending = this.run().finally(() => { this.pending = null; });
    return this.pending;
  }

  async run() {
    const sync = this.sync;
    const controller = this.controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    try {
      // Do not race a promise that writes state: an expired page request
      // may resolve after the next attempt. Only commit a complete result.
      const timeout = new Promise((_, reject) => controller.signal.addEventListener('abort',
        () => reject(new Error('项目读取超时')), { once: true }));
      const projects = await Promise.race([sync.api.projects(controller.signal), timeout]);
      clearTimeout(timer);
      controller.signal.throwIfAborted();
      if (!Array.isArray(projects) || !projects.length) throw new Error('项目列表为空');
      Object.assign(sync.state, {
        projects, projectUpdated: Date.now(), projectScope: 'vewoychZ6O', projectOrder: 'bottom-first',
      });
      sync.persist();
      await sync.durable();
      if (!this.closed) await sync.onProjectsRefreshed?.();
      this.failures = 0;
      this.error = null;
      return projects;
    } catch {
      if (this.closed) throw new Error('项目刷新已停止');
      const delay = RETRY_MINUTES[Math.min(this.failures++, RETRY_MINUTES.length - 1)] * 60_000;
      this.error = sync.state.projects.length ? '项目更新失败，暂用已缓存的项目。' : '项目更新失败，暂时没有缓存项目。';
      this.retryAt = new Date(Date.now() + delay).toISOString();
      this.logger.warn('[project-refresh]', this.error, this.retryAt);
      this.retryTimer = setTimeout(() => {
        this.retryAt = null;
        this.refresh().catch(() => {});
      }, delay);
      this.retryTimer.unref?.();
      throw new Error(this.error);
    } finally {
      clearTimeout(timer);
      this.controller = null;
    }
  }

  close() {
    this.closed = true;
    this.controller?.abort();
    clearTimeout(this.retryTimer);
  }
}

module.exports = { ProjectRefresh };
