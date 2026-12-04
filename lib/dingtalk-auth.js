'use strict';
const crypto = require('crypto');
const fs = require('fs');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const random = () => crypto.randomBytes(32).toString('base64url');
const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(v => v.trim().split('=')).filter(v => v.length === 2));
const safe = handler => (req,res,next) => Promise.resolve(handler(req,res,next)).catch(() => res.status(503).json({ok:false,error:'登录服务暂不可用，请稍后重试'}));

// Opaque, bounded in-memory sessions: no Neon polling/writes and no tokens in browser storage.
class DingTalkAuth {
  constructor({ enabled = false, client, getClient = () => client, corpId, redirectUri, bindings = {}, resolveUser, directoryCall, now = Date.now }) {
    Object.assign(this, { enabled, getClient, corpId, redirectUri, bindings, resolveUser, directoryCall, now });
    this.states = new Map(); this.sessions = new Map();
    if (enabled) {
      const url = new URL(redirectUri);
      if (url.pathname !== '/auth/dingtalk/callback' || url.search || url.hash || url.username || url.password
        || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) throw Error('钉钉登录回调必须为 HTTPS（本机除外）且路径为 /auth/dingtalk/callback');
      this.origin = url.origin; this.secure = url.protocol === 'https:';
    }
  }
  get client() { return this.getClient(); }
  get configured() { return Boolean(this.client?.credentialsConfigured && this.corpId && Object.keys(this.bindings).length); }
  prune(map) { for (const [key, value] of map) if (value.expires <= this.now()) map.delete(key); }
  cookie(res, key, value, seconds) { res.append('Set-Cookie', `${key}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${this.secure ? '; Secure' : ''}`); }
  session(req) { this.prune(this.sessions); return this.sessions.get(hash(cookies(req).schedule_session || '')); }
  mount(app) {
    app.get('/api/auth/session', safe(async (req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!this.enabled) return res.json({ required: false });
      const session = this.session(req);
      const user = session ? await this.resolveUser(session.localId) : null;
      res.json({ required: true, configured: this.configured, user: user || null });
    }));
    app.get('/auth/dingtalk/start', (req, res) => {
      res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer');
      if (!this.enabled || !this.configured) return res.status(503).send('钉钉登录待配置：应用权限、回调地址及经复核的账号绑定。');
      this.prune(this.states);
      if (this.states.size >= 1000) return res.status(429).send('登录请求较多，请稍后重试');
      const state = random(), browser = random();
      this.states.set(hash(state), { browser: hash(browser), expires: this.now() + 5 * 60000 });
      this.cookie(res, 'schedule_oauth', browser, 300);
      const url = new URL('https://login.dingtalk.com/oauth2/auth');
      url.search = new URLSearchParams({ client_id: this.client.clientId, redirect_uri: this.redirectUri, response_type: 'code', scope: 'openid corpid', corpId: this.corpId, prompt: 'consent', state }).toString();
      res.redirect(url.href);
    });
    app.get('/auth/dingtalk/callback', async (req, res) => {
      res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer');
      if (!this.enabled) return res.sendStatus(404);
      const key = hash(String(req.query.state || '')), pending = this.states.get(key);
      this.states.delete(key); this.cookie(res, 'schedule_oauth', '', 0);
      if (!pending || pending.expires <= this.now() || pending.browser !== hash(cookies(req).schedule_oauth || '')) return res.status(400).send('登录校验失效，请重新登录');
      try {
        const code = req.query.authCode || req.query.code;
        if (typeof code !== 'string' || !code || code.length > 2048) throw Error('code');
        const token = await this.client.request('https://api.dingtalk.com/v1.0/oauth2/userAccessToken', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: this.client.clientId, clientSecret: this.client.clientSecret, code, grantType: 'authorization_code' }),
        });
        if (!token.accessToken || token.corpId !== this.corpId) throw Error('corp');
        const profile = await this.client.request('https://api.dingtalk.com/v1.0/contact/users/me', { headers: { 'x-acs-dingtalk-access-token': token.accessToken } });
        if (!profile.unionId) throw Error('profile');
        const membership = await this.directoryCall('/topapi/user/getbyunionid', { unionid: profile.unionId });
        if (!membership?.userid || Number(membership.contact_type) !== 0) throw Error('membership');
        const staff = await this.directoryCall('/topapi/v2/user/get', { userid: membership.userid });
        if (staff?.userid !== membership.userid || staff.active !== true) throw Error('inactive');
        const binding = Object.hasOwn(this.bindings, membership.userid) && this.bindings[membership.userid];
        const user = binding ? await this.resolveUser(binding.localUserId) : null;
        // Explicit immutable userId binding, never trust a nickname to grant legacy administrator access.
        if (!user || staff.name !== binding.name || user.name !== binding.name) return res.redirect('/?loginError=binding');
        this.prune(this.sessions);
        if (this.sessions.size >= 1000) throw Error('capacity');
        const previous = cookies(req).schedule_session;
        if (previous) this.sessions.delete(hash(previous));
        const session = random(); this.sessions.set(hash(session), { localId: user.id, expires: this.now() + 8 * 3600000 });
        this.cookie(res, 'schedule_session', session, 8 * 3600);
        res.redirect('/');
      } catch (_) { res.redirect('/?loginError=authorization'); }
    });
    app.post('/api/auth/logout', (req, res) => {
      if (this.enabled && req.headers.origin !== this.origin) return res.sendStatus(403);
      this.sessions.delete(hash(cookies(req).schedule_session || ''));
      this.cookie(res, 'schedule_session', '', 0); res.json({ ok: true });
    });
    app.use(safe(async (req, res, next) => {
      if (!this.enabled || (!req.path.startsWith('/api/') && req.path !== '/js/project-catalog.js')
        || req.path === '/api/health' || req.path === '/api/internal/group-notifications/daily') return next();
      res.set('Cache-Control', 'no-store');
      const session = this.session(req);
      const user = session ? await this.resolveUser(session.localId) : null;
      if (!user) return res.status(401).json({ ok: false, error: '请通过钉钉登录', authRequired: true });
      if (req.path === '/api/user/identify') return res.status(403).json({ ok: false, error: '仅允许钉钉登录，不支持手填姓名' });
      if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== this.origin) return res.status(403).json({ ok: false, error: '请求来源校验失败' });
      if (req.body && !Buffer.isBuffer(req.body)) {
        req.body.actor = { id: user.id, name: user.name };
        const history = Array.isArray(req.body) ? req.body : req.body.historyEntries;
        if (Array.isArray(history)) for (const entry of history) entry.user = user.name;
        if (req.path === '/api/history/append' && !Array.isArray(req.body)) req.body.user = user.name;
        if (req.path === '/api/presence') req.body.userName = user.name;
      }
      req.query.actorId = user.id; req.query.actorName = user.name;
      next();
    }));
  }
}
function loadAuthBindings(file) { return file ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : {}; }
module.exports = { DingTalkAuth, loadAuthBindings };
