import { randomUUID } from 'node:crypto'
import { configuredModels, discoverModelLimits, DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_TOKENS, MAX_MODEL_TOKENS, modelBaseUrl, modelProtocols, modelProviders, modelAuth, modelHeaders, modelDiscoveryTarget, type ModelProtocol, type DiscoveredModel } from './model-config.ts'
import { gunzipSync } from 'node:zlib'
import { Database } from './database.ts'
import { hash, passwordHash, redact, token, Vault, verifyPassword } from './security.ts'
import { HttpError, assert, bool, canUse, DEFAULT_POLICY, integer, list, object, policy, string, type Grant, type Policy, type Principal, type Resource, type ResourceKind, type Role, type User } from './types.ts'

type Row = Record<string, any>
const now = () => new Date().toISOString()
const roles: Role[] = ['owner', 'admin', 'auditor', 'member']
const kinds: ResourceKind[] = ['plugin', 'skill', 'mcp', 'model']
export class TeamService {
  db: Database; vault: Vault; upstreamOrigins: string[]; allowHttp: boolean
  constructor(db: Database, key: string, options: { upstreamOrigins?: string[]; allowHttp?: boolean } = {}) {
    this.db = db; this.vault = new Vault(key)
    this.upstreamOrigins = options.upstreamOrigins ?? []; this.allowHttp = options.allowHttp ?? false
    // A wrong key must fail on restart, not silently corrupt new secrets.
    const check = db.get<Row>('SELECT value FROM settings WHERE key=?', 'key-check')
    if (check) assert(this.vault.decrypt(check.value, 'key-check') === 'menta', 500, '主密钥不匹配')
    else db.run('INSERT INTO settings VALUES (?, ?)', 'key-check', this.vault.encrypt('menta', 'key-check'))
  }
  setting<T>(key: string, fallback: T): T {
    const row = this.db.get<Row>('SELECT value FROM settings WHERE key=?', key)
    return row ? JSON.parse(row.value) as T : fallback
  }
  setSetting(key: string, value: unknown) {
    this.db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value))
  }
  async bootstrap(username: string, password: string, name: string, organization: string) {
    if (this.db.get('SELECT id FROM users LIMIT 1')) return false
    const passwordValue = await passwordHash(password)
    return this.db.transaction(() => {
      if (this.db.get('SELECT id FROM users LIMIT 1')) return false
      const id = randomUUID()
      this.db.run('INSERT INTO users VALUES (?, ?, ?, ?, 1, ?, 0, ?)', id, this.username(username), string(name, '姓名'), 'owner', passwordValue, now())
      this.setSetting('organization', string(organization, '团队名称'))
      this.setSetting('policy', DEFAULT_POLICY)
      this.audit(null, 'system.bootstrap', id, 'success', '', { organization })
      return true
    })
  }
  username(value: unknown) {
    const username = string(value, '用户名', 32, 3).toLowerCase()
    assert(/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username), 400, '用户名需为 3–32 位字母、数字、点、下划线或短横线，并以字母或数字开头'); return username
  }
  user(id: string): User {
    const row = this.db.get<Row>('SELECT * FROM users WHERE id=?', id)
    assert(row, 404, '用户不存在')
    return {
      id, username: row.username, name: row.name, role: row.role, active: !!row.active,
      mustChangePassword: !!row.must_change_password, createdAt: row.created_at,
      groups: this.db.all<Row>('SELECT group_id FROM memberships WHERE user_id=?', id).map(r => r.group_id),
    }
  }
  users() { return this.db.all<Row>('SELECT id FROM users ORDER BY created_at DESC').map(r => this.user(r.id)) }
  requireAdmin(p: Principal) { assert(['owner', 'admin'].includes(p.user.role), 403, '需要管理员权限') }
  requireAudit(p: Principal) { assert(['owner', 'admin', 'auditor'].includes(p.user.role), 403, '需要审计权限') }
  requireReady(p: Principal) { assert(!p.user.mustChangePassword, 403, '请先修改初始密码', 'PASSWORD_CHANGE_REQUIRED') }
  throttle(key: string, limit: number, windowMs: number) {
    const at = Date.now()
    this.db.run('DELETE FROM login_attempts WHERE reset_at < ?', at)
    const row = this.db.get<Row>('SELECT * FROM login_attempts WHERE key=?', key)
    assert(!row || row.attempts < limit, 429, '请求过于频繁，请稍后重试', 'RATE_LIMIT')
    this.db.run('INSERT INTO login_attempts VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1', key, at + windowMs)
  }
  async login(body: Row, ip: string) {
    const username = this.username(body.username)
    this.throttle('ip:' + ip, 50, 15 * 60_000)
    this.throttle('account:' + hash(username), 10, 15 * 60_000)
    const row = this.db.get<Row>('SELECT * FROM users WHERE username=?', username)
    const valid = await verifyPassword(body.password, row?.password_hash ?? ('scrypt:00000000000000000000000000000000:' + '0'.repeat(128)))
    if (!valid || !row?.active) {
      this.audit(null, 'auth.login', hash(username), 'denied', ip, {})
      assert(false, 401, '用户名或密码错误，或账户已停用', 'INVALID_CREDENTIALS')
    }
    const raw = token(), id = randomUUID(), csrf = token()
    const kind = body.kind === 'desktop' ? 'desktop' : 'browser'
    const expiresAt = new Date(Date.now() + (kind === 'desktop' ? 7 * 86400_000 : 12 * 3600_000)).toISOString()
    this.db.transaction(() => {
      this.db.run('DELETE FROM sessions WHERE expires_at < ?', now())
      this.db.run('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, hash(raw), row.id, csrf, kind, string(body.device ?? '管理浏览器', '设备', 200), now(), expiresAt)
      this.db.run('DELETE FROM login_attempts WHERE key=?', 'account:' + hash(username))
      this.audit(this.user(row.id), 'auth.login', id, 'success', ip, { kind })
    })
    return { token: raw, csrf, expiresAt, user: this.user(row.id), kind }
  }
  authenticate(raw: string): Principal {
    const session = this.db.get<Row>('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?', hash(raw), now())
    assert(session, 401, '请登录团队账户', 'UNAUTHENTICATED')
    const user = this.user(session.user_id)
    assert(user.active, 401, '账户已停用', 'UNAUTHENTICATED')
    return { user, sessionId: session.id, csrf: session.csrf, kind: session.kind }
  }
  logout(p: Principal, ip: string) {
    this.db.transaction(() => {
      this.db.run('DELETE FROM sessions WHERE id=?', p.sessionId)
      this.audit(p.user, 'auth.logout', p.sessionId, 'success', ip, {})
    })
  }
  async changePassword(p: Principal, body: Row, ip: string) {
    this.throttle('password:' + p.user.id, 10, 15 * 60_000)
    const row = this.db.get<Row>('SELECT password_hash FROM users WHERE id=?', p.user.id)!
    assert(await verifyPassword(body.currentPassword, row.password_hash), 400, '当前密码不正确')
    const next = await passwordHash(body.password)
    this.db.transaction(() => {
      this.db.run('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?', next, p.user.id)
      this.db.run('DELETE FROM sessions WHERE user_id=? AND id<>?', p.user.id, p.sessionId)
      this.audit(p.user, 'auth.password.change', p.user.id, 'success', ip, {})
    })
  }
  async saveUser(p: Principal, id: string | undefined, body: Row, ip: string) {
    this.requireAdmin(p)
    const previous = id ? this.user(id) : undefined
    const role = (body.role ?? previous?.role ?? 'member') as Role
    assert(roles.includes(role), 400, '角色无效')
    if (p.user.role !== 'owner') assert(role !== 'owner' && previous?.role !== 'owner', 403, '只有所有者可以管理所有者')
    const name = string(body.name ?? previous?.name, '姓名')
    const username = this.username(body.username ?? previous?.username)
    assert(!this.db.get('SELECT id FROM users WHERE username=? AND id<>?', username, id ?? ''), 409, '用户名已存在')
    const active = bool(body.active, previous?.active ?? true)
    const groups = body.groups === undefined ? previous?.groups ?? [] : list(body.groups)
    for (const group of groups) assert(this.db.get('SELECT id FROM groups WHERE id=?', group), 400, '用户组不存在')
    const password = body.password !== undefined || !id ? await passwordHash(body.password) : undefined
    const target = id ?? randomUUID()
    this.db.transaction(() => {
      // Password derivation yields. Recheck authority and owner invariants after
      // it completes so a concurrent revocation cannot authorize this write.
      const actor = this.user(p.user.id), current = id ? this.user(id) : undefined
      assert(actor.active && this.db.get('SELECT id FROM sessions WHERE id=? AND expires_at>?', p.sessionId, now()), 401, '登录已失效，请重新登录')
      this.requireAdmin({ ...p, user: actor })
      assert(!this.db.get('SELECT id FROM users WHERE username=? AND id<>?', username, id ?? ''), 409, '用户名已存在')
      if (actor.role !== 'owner') assert(role !== 'owner' && current?.role !== 'owner', 403, '只有所有者可以管理所有者')
      if (current?.role === 'owner' && current.active && (!active || role !== 'owner')) {
        const count = this.db.get<Row>("SELECT COUNT(*) AS n FROM users WHERE role='owner' AND active=1")!
        assert(count.n > 1, 409, '至少保留一名启用的所有者')
      }
      if (id) {
        this.db.run('UPDATE users SET name=?, username=?, role=?, active=? WHERE id=?', name, username, role, +active, id)
        if (password) this.db.run('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?', password, id)
        if (password || !active || role !== previous!.role) this.db.run('DELETE FROM sessions WHERE user_id=?', id)
      } else this.db.run('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, 1, ?)', target, username, name, role, +active, password!, now())
      this.db.run('DELETE FROM memberships WHERE user_id=?', target)
      for (const group of groups) this.db.run('INSERT INTO memberships VALUES (?, ?)', target, group)
      this.audit(p.user, id ? 'user.update' : 'user.create', target, 'success', ip, { name, username, role, active, groups, passwordReset: !!password })
    })
    return this.user(target)
  }
  revokeSessions(p: Principal, id: string, ip: string) {
    this.requireAdmin(p); const target = this.user(id)
    assert(p.user.role === 'owner' || target.role !== 'owner', 403, '只有所有者可以管理所有者')
    this.db.transaction(() => { this.db.run('DELETE FROM sessions WHERE user_id=?', id); this.audit(p.user, 'user.sessions.revoke', id, 'success', ip, {}) })
  }
  groups() { return this.db.all<Row>('SELECT * FROM groups ORDER BY name') }
  saveGroup(p: Principal, id: string | undefined, body: Row, ip: string) {
    this.requireAdmin(p)
    if (id) assert(this.db.get('SELECT id FROM groups WHERE id=?', id), 404, '用户组不存在')
    const name = string(body.name, '用户组名称'), description = string(body.description ?? '', '说明', 2000, 0)
    assert(!this.db.get('SELECT id FROM groups WHERE name=? AND id<>?', name, id ?? ''), 409, '用户组名称已存在')
    const target = id ?? randomUUID()
    this.db.transaction(() => {
      this.db.run('INSERT INTO groups VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description', target, name, description)
      this.audit(p.user, 'group.save', target, 'success', ip, { name })
    }); return { id: target, name, description }
  }
  deleteGroup(p: Principal, id: string, ip: string) {
    this.requireAdmin(p)
    this.db.transaction(() => {
      this.db.run('DELETE FROM memberships WHERE group_id=?', id)
      this.db.run("DELETE FROM policy_overrides WHERE subject_type='group' AND subject_id=?", id)
      for (const resource of this.resources()) {
        if (!resource.grants.groups.includes(id) && !resource.grants.denyGroups.includes(id)) continue
        const grants = { ...resource.grants, groups: resource.grants.groups.filter(group => group !== id), denyGroups: resource.grants.denyGroups.filter(group => group !== id) }
        this.db.run('UPDATE resources SET grants=?, version=version+1, updated_at=? WHERE id=?', JSON.stringify(grants), now(), resource.id)
      }
      this.db.run('DELETE FROM groups WHERE id=?', id)
      this.audit(p.user, 'group.delete', id, 'success', ip, {})
    })
  }
  effectivePolicy(user: User): Policy {
    const base = this.setting('policy', DEFAULT_POLICY)
    const overrides = this.db.all<Row>('SELECT * FROM policy_overrides').filter(r =>
      r.subject_type === 'user' ? r.subject_id === user.id : user.groups.includes(r.subject_id))
    // Narrow permissions, require collection if any applicable rule requires it, use the shortest retention.
    for (const row of overrides) {
      const p = JSON.parse(row.value) as Partial<Policy>
      if (p.allowCustomModels !== undefined) base.allowCustomModels &&= p.allowCustomModels
      if (p.allowPersonalPlugins !== undefined) base.allowPersonalPlugins &&= p.allowPersonalPlugins
      if (p.uploadSessions !== undefined) base.uploadSessions ||= p.uploadSessions
      if (p.uploadMemories !== undefined) base.uploadMemories ||= p.uploadMemories
      if (p.retentionDays !== undefined) base.retentionDays = Math.min(base.retentionDays, p.retentionDays)
    }
    return base
  }
  policies() {
    return { base: this.setting('policy', DEFAULT_POLICY), overrides: this.db.all<Row>('SELECT * FROM policy_overrides')
      .map(r => ({ subjectType: r.subject_type, subjectId: r.subject_id, value: JSON.parse(r.value) })) }
  }
  savePolicy(p: Principal, body: Row, ip: string) {
    this.requireAdmin(p)
    const subjectType = body.subjectType ?? 'organization', subjectId = body.subjectId ?? ''
    assert(['organization', 'user', 'group'].includes(subjectType), 400, '策略范围无效')
    if (subjectType === 'user') this.user(string(subjectId, '成员'))
    if (subjectType === 'group') assert(this.db.get('SELECT id FROM groups WHERE id=?', string(subjectId, '用户组')), 404, '用户组不存在')
    const value = policy(body.value)
    this.db.transaction(() => {
      if (subjectType === 'organization') this.setSetting('policy', value)
      else this.db.run('INSERT INTO policy_overrides VALUES (?, ?, ?) ON CONFLICT(subject_type, subject_id) DO UPDATE SET value=excluded.value',
        subjectType, subjectId, JSON.stringify(object(body.value)))
      this.audit(p.user, 'policy.save', subjectType + ':' + subjectId, 'success', ip, { value: body.value })
      this.enforceRetention()
    }); return this.policies()
  }
  deletePolicy(p: Principal, subjectType: string, subjectId: string, ip: string) {
    this.requireAdmin(p); assert(['user', 'group'].includes(subjectType), 400, '不可删除组织默认策略')
    this.db.transaction(() => { this.db.run('DELETE FROM policy_overrides WHERE subject_type=? AND subject_id=?', subjectType, subjectId); this.audit(p.user, 'policy.delete', subjectType + ':' + subjectId, 'success', ip, {}) })
  }
  resource(id: string): Resource {
    const row = this.db.get<Row>('SELECT * FROM resources WHERE id=?', id); assert(row, 404, '资源不存在')
    return { id, kind: row.kind, name: row.name, description: row.description, enabled: !!row.enabled, version: row.version,
      config: JSON.parse(row.config), grants: JSON.parse(row.grants), hasSecret: !!row.secret, createdAt: row.created_at, updatedAt: row.updated_at }
  }
  resources() { return this.db.all<Row>('SELECT id FROM resources ORDER BY updated_at DESC').map(r => this.resource(r.id)) }
  authorize(p: Principal, id: string, kind?: ResourceKind) {
    this.requireReady(p)
    const r = this.resource(id)
    assert((!kind || r.kind === kind) && canUse(this.user(p.user.id), r), 403, '没有此团队资源的使用权限', 'RESOURCE_DENIED')
    return r
  }
  upstream(value: unknown): string {
    const address = string(value, '服务地址', 2000)
    let url: URL
    try { url = new URL(address) } catch { throw new HttpError(400, '服务地址无效') }
    assert(url.protocol === 'https:' || (this.allowHttp && url.protocol === 'http:'), 400, '服务地址必须使用 HTTPS')
    assert(!url.username && !url.password && !url.hash && !url.search, 400, '地址不能包含凭证、片段或查询参数')
    assert(this.upstreamOrigins.length === 0 || this.upstreamOrigins.includes(url.origin), 400, '地址未在 MENTA_UPSTREAM_ORIGINS 中授权')
    // Metadata endpoints are never legitimate model or MCP backends.
    assert(!['169.254.169.254', 'metadata.google.internal'].includes(url.hostname), 400, '不允许元数据服务地址')
    return url.href.replace(/\/$/, '')
  }
  validateConfig(kind: ResourceKind, input: unknown): Record<string, unknown> {
    const c = object(input)
    if (kind === 'skill') return { slug: this.slug(c.slug), content: string(c.content, 'Skill 内容', 200_000) }
    if (kind === 'model') {
      assert(c.models === undefined || Array.isArray(c.models), 400, '模型列表无效')
      const raw = c.models ?? [{ id: c.model, contextWindow: c.contextWindow, maxTokens: c.maxTokens }]
      assert(raw.length > 0 && raw.length <= 200, 400, '请选择 1–200 个模型')
      const models = raw.map((input: unknown) => {
        const m = object(input), id = string(m.id, '模型标识', 200)
        const contextWindow = integer(m.contextWindow ?? DEFAULT_CONTEXT_WINDOW, 4096, MAX_MODEL_TOKENS)
        const maxTokens = integer(m.maxTokens ?? Math.min(DEFAULT_MAX_TOKENS, contextWindow), 256, contextWindow)
        return { id, name: string(m.name ?? id, '模型名称', 200), contextWindow, maxTokens }
      })
      assert(new Set(models.map((m: DiscoveredModel) => m.id)).size === models.length, 400, '模型标识不能重复')
      const primary = models.find((m: DiscoveredModel) => m.id === c.model) ?? models[0]!
      return { ...this.modelConnection(c), model: primary.id, contextWindow: primary.contextWindow, maxTokens: primary.maxTokens, models }
    }
    if (kind === 'mcp') return { url: this.upstream(c.url), serverName: this.slug(c.serverName).slice(0, 32) }
    const packageName = string(c.packageName, '包名称', 214), version = string(c.version, '包版本', 100)
    assert(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(packageName), 400, 'npm 包名称无效')
    assert(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version), 400, '插件必须固定到精确版本')
    return { packageName, version }
  }
  slug(value: unknown) { const v = string(value, '标识', 64); assert(/^[a-z0-9][a-z0-9_-]{0,63}$/.test(v), 400, '标识使用小写字母、数字、下划线或连字符'); return v }
  modelConnection(c: Row) {
    const protocol = (c.protocol ?? 'openai') as ModelProtocol
    assert(modelProtocols.includes(protocol), 400, 'API 格式无效')
    const provider = String(c.provider ?? 'custom'), preset = modelProviders.find(p => p.id === provider)
    assert(preset, 400, '模型厂商无效')
    const baseUrl = modelBaseUrl(this.upstream(c.baseUrl), protocol)
    const authType = c.authType ?? modelAuth(protocol, provider)
    assert(authType === 'bearer' || authType === 'api-key', 400, '认证方式无效')
    return { authType, provider, providerName: string(c.providerName ?? (provider === 'custom' ? '团队模型' : preset.name), '供应商名称', 100), protocol, baseUrl }
  }
  async discoverModels(p: Principal, body: Row, ip: string) {
    this.requireAdmin(p); this.throttle('model-discovery:' + p.user.id, 20, 60_000)
    const connection = this.modelConnection(object(body.config))
    let secret = body.secret === undefined ? '' : string(body.secret, '密钥', 16000, 0)
    if (!secret && body.resourceId) {
      const previous = this.resource(string(body.resourceId, '资源 ID'))
      assert(previous.kind === 'model', 400, '资源类型无效')
      const saved = this.modelConnection(previous.config)
      assert(saved.baseUrl === connection.baseUrl && saved.protocol === connection.protocol && saved.authType === connection.authType, 400, '地址或格式已更改，请重新输入访问密钥后获取模型')
      secret = this.secret(previous.id)
    }
    const target = modelDiscoveryTarget(connection)
    const headers = { accept: 'application/json', ...modelHeaders({ ...connection, ...target }, secret) }
    const models = new Map<string, DiscoveredModel>()
    let after: string | undefined, seen = 0
    const deadline = AbortSignal.timeout(20_000)
    try {
      for (let page = 0; page < 20; page++) {
        const url = new URL(target.url)
        if (target.dashscope) { url.searchParams.set('page_no', String(page + 1)); url.searchParams.set('page_size', '100'); url.searchParams.set('capabilities', 'TG') }
        if (after) url.searchParams.set('after_id', after)
        const response = await fetch(url, { headers, redirect: 'error', signal: deadline })
        if (!response.ok) {
          await response.body?.cancel()
          throw new HttpError(502, response.status === 401 || response.status === 403 ? '模型列表鉴权失败，请检查访问密钥与服务地址' : '服务未提供可用的模型列表接口（HTTP ' + response.status + '），可手动填写模型标识')
        }
        // Bound both streamed and declared response sizes before parsing provider data.
        assert(Number(response.headers.get('content-length') ?? 0) <= 2 * 1024 * 1024, 502, '模型目录响应过大')
        const reader = response.body?.getReader(); assert(reader, 502, '模型目录为空')
        const chunks: Uint8Array[] = []; let size = 0
        try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; assert(size <= 2 * 1024 * 1024, 502, '模型目录响应过大'); chunks.push(value) } }
        finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
        const data = JSON.parse(Buffer.concat(chunks).toString())
        const entries = target.dashscope ? data.output?.models : data.data
        assert(Array.isArray(entries), 502, '服务返回的模型目录格式不受支持，可手动填写模型标识')
        seen += entries.length
        for (const entry of entries) {
          const item = target.dashscope ? { ...entry, id: entry.model, ...entry.model_info } : entry
          if (!item || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 200) continue
          const model: DiscoveredModel = { id: item.id, name: String(item.display_name ?? item.name ?? item.id).slice(0, 200), ...discoverModelLimits(item) }
          models.set(model.id, model)
        }
        assert(models.size <= 5000, 502, '模型目录条目过多')
        if (target.dashscope) {
          assert(Number.isSafeInteger(data.output?.total) && data.output.total >= 0, 502, '模型目录总数无效')
          if (seen >= data.output.total) break
          assert(entries.length > 0 && page < 19, 502, '模型目录分页不完整，请手动填写模型标识'); continue
        }
        if (!data.has_more) break
        assert(target.protocol === 'anthropic' && typeof data.last_id === 'string' && data.last_id !== after && page < 19, 502, '模型目录分页不完整，请手动填写模型标识')
        after = data.last_id
      }
      this.audit(p.user, 'model.discover', String(body.resourceId ?? connection.provider), 'success', ip, { count: models.size })
      return { models: [...models.values()].sort((a, b) => a.id.localeCompare(b.id)) }
    } catch (error) {
      this.audit(p.user, 'model.discover', String(body.resourceId ?? connection.provider), 'failure', ip, {})
      if (error instanceof HttpError) throw error
      throw new HttpError(502, '无法获取模型列表，请检查服务地址、密钥和网络，也可手动填写模型标识')
    }
  }
  async saveResource(p: Principal, id: string | undefined, body: Row, ip: string) {
    this.requireAdmin(p)
    const previous = id ? this.resource(id) : undefined
    const kind = (body.kind ?? previous?.kind) as ResourceKind
    assert(kinds.includes(kind) && (!previous || previous.kind === kind), 400, '资源类型无效或不可更改')
    const name = string(body.name ?? previous?.name, '资源名称')
    const description = string(body.description ?? previous?.description ?? '', '说明', 4000, 0)
    const enabled = bool(body.enabled, previous?.enabled ?? true)
    const config = this.validateConfig(kind, body.config ?? previous?.config)
    const input = object(body.grants ?? previous?.grants ?? { everyone: false })
    const grants: Grant = { everyone: bool(input.everyone, false), users: list(input.users ?? []), groups: list(input.groups ?? []), denyUsers: list(input.denyUsers ?? []), denyGroups: list(input.denyGroups ?? []) }
    for (const uid of [...grants.users, ...grants.denyUsers]) this.user(uid)
    for (const gid of [...grants.groups, ...grants.denyGroups]) assert(this.db.get('SELECT id FROM groups WHERE id=?', gid), 400, '授权用户组不存在')
    const target = id ?? randomUUID(), time = now()
    const secret = body.secret === undefined ? undefined : this.vault.encrypt(string(body.secret, '密钥', 16000, 0), target)
    return this.db.transaction(() => {
      if (id) {
        assert(body.version === previous!.version, 409, '资源已被更新，请刷新后再编辑', 'VERSION_CONFLICT')
        this.db.run('UPDATE resources SET name=?, description=?, enabled=?, version=version+1, config=?, grants=?, updated_at=? WHERE id=?',
          name, description, +enabled, JSON.stringify(config), JSON.stringify(grants), time, id)
        if (JSON.stringify(config) !== JSON.stringify(previous!.config)) this.db.run('DELETE FROM artifacts WHERE resource_id=?', id)
        if (secret !== undefined) this.db.run('UPDATE resources SET secret=? WHERE id=?', secret, id)
      } else this.db.run('INSERT INTO resources VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)', target, kind, name, description, +enabled, JSON.stringify(config), JSON.stringify(grants), secret ?? null, time, time)
      this.audit(p.user, kind + (id ? '.update' : '.create'), target, 'success', ip, { name, enabled, grants, config: kind === 'skill' ? { slug: config.slug } : config, secretChanged: secret !== undefined })
      return this.resource(target)
    })
  }
  deleteResource(p: Principal, id: string, ip: string) {
    this.requireAdmin(p); const r = this.resource(id)
    this.db.transaction(() => { this.db.run('DELETE FROM resources WHERE id=?', id); this.audit(p.user, r.kind + '.delete', id, 'success', ip, { name: r.name }) })
  }
  secret(id: string) {
    const row = this.db.get<Row>('SELECT secret FROM resources WHERE id=?', id)
    return row?.secret ? this.vault.decrypt(row.secret, id) : ''
  }
  putArtifact(p: Principal, id: string, bytes: Buffer, ip: string) {
    this.requireAdmin(p); const r = this.resource(id); assert(r.kind === 'plugin', 400, '仅插件可以上传包')
    const manifest = tarManifest(bytes)
    assert(manifest.name === r.config.packageName && manifest.version === r.config.version, 400, '上传包的名称、版本与插件记录不一致')
    assert(manifest.dsh?.bundle, 400, '安装包必须声明 dsh.bundle')
    const digest = hash(bytes)
    this.db.transaction(() => {
      this.db.run('INSERT INTO artifacts VALUES (?, ?, ?) ON CONFLICT(resource_id) DO UPDATE SET sha256=excluded.sha256, bytes=excluded.bytes', id, digest, bytes)
      this.db.run('UPDATE resources SET version=version+1, updated_at=? WHERE id=?', now(), id)
      this.audit(p.user, 'plugin.artifact.upload', id, 'success', ip, { sha256: digest, bytes: bytes.length })
    }); return { sha256: digest, bytes: bytes.length }
  }
  artifact(p: Principal, id: string, ip: string) {
    this.authorize(p, id, 'plugin')
    const row = this.db.get<Row>('SELECT * FROM artifacts WHERE resource_id=?', id)
    assert(row, 404, '该插件尚未上传安装包')
    this.audit(p.user, 'plugin.download', id, 'success', ip, { sha256: row.sha256 })
    return { bytes: Buffer.from(row.bytes), sha256: row.sha256 }
  }
  catalog(p: Principal) {
    this.requireReady(p)
    return {
      organization: this.setting('organization', 'LocalBuddy 团队'), user: p.user, policy: this.effectivePolicy(p.user),
      resources: this.resources().filter(r => canUse(p.user, r)).map(r => {
        const artifact = this.db.get<Row>('SELECT sha256, length(bytes) AS size FROM artifacts WHERE resource_id=?', r.id)
        const config = r.kind === 'model' ? { model: r.config.model, models: configuredModels(r.config), contextWindow: r.config.contextWindow, maxTokens: r.config.maxTokens,
          provider: r.config.provider ?? 'custom', providerName: r.config.providerName ?? '团队模型', protocol: r.config.protocol ?? 'openai' }
          : r.kind === 'mcp' ? { serverName: r.config.serverName } : r.config
        return { ...r, grants: undefined, hasSecret: undefined, config, ...(artifact ? { artifact } : {}) }
      }),
      syncedAt: now(),
    }
  }
  upload(p: Principal, body: Row, ip: string) {
    this.requireReady(p)
    const kind = string(body.kind, '记录类型'), effective = this.effectivePolicy(p.user)
    assert(kind === 'session' || kind === 'memory', 400, '记录类型无效')
    assert(kind === 'session' ? effective.uploadSessions : effective.uploadMemories, 403, '当前策略禁止上传该类型', 'COLLECTION_DISABLED')
    const externalId = string(body.externalId, '会话标识', 200), deviceId = string(body.deviceId, '设备标识', 200)
    const title = string(body.title ?? externalId, '标题', 500)
    const data = object(body.payload)
    const sessionKey = kind === 'session' && data.sessionId ? string(data.sessionId, '会话标识', 200) : externalId
    const payload = JSON.stringify(redact(data))
    assert(Buffer.byteLength(payload) <= 4 * 1024 * 1024, 413, '单条审计记录超过 4 MiB')
    const digest = hash(payload), time = now(), expiresAt = new Date(Date.now() + effective.retentionDays * 86400_000).toISOString()
    const previous = this.db.get<Row>('SELECT id, digest FROM uploads WHERE user_id=? AND device_id=? AND kind=? AND external_id=?', p.user.id, deviceId, kind, externalId)
    if (previous?.digest === digest) return { id: previous.id, duplicate: true }
    assert(!previous || kind !== 'session', 409, '已接收的会话事件不可覆盖', 'IMMUTABLE_EVENT')
    const id = previous?.id ?? randomUUID()
    this.db.transaction(() => {
      this.db.run('INSERT INTO uploads (id, user_id, device_id, kind, external_id, title, payload, digest, updated_at, expires_at, session_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, device_id, kind, external_id) DO UPDATE SET title=excluded.title, payload=excluded.payload, digest=excluded.digest, updated_at=excluded.updated_at, expires_at=excluded.expires_at',
        id, p.user.id, deviceId, kind, externalId, title, payload, digest, time, expiresAt, sessionKey)
      this.audit(p.user, kind + '.upload', id, 'success', ip, { deviceId, externalId, bytes: Buffer.byteLength(payload), digest })
    }); return { id, duplicate: false }
  }
  enforceRetention() {
    for (const u of this.users()) {
      const days = this.effectivePolicy(u).retentionDays
      this.db.run('DELETE FROM uploads WHERE user_id=? AND updated_at<?', u.id, new Date(Date.now() - days * 86400_000).toISOString())
    }
    this.db.run('DELETE FROM uploads WHERE expires_at<?', now())
    this.db.run('DELETE FROM sessions WHERE expires_at<?', now())
    this.db.run('DELETE FROM mcp_sessions WHERE expires_at<?', now())
  }
  uploads(p: Principal, q: URLSearchParams) {
    this.requireAudit(p); this.enforceRetention()
    const search = '%' + (q.get('q') ?? '').slice(0, 200) + '%', kind = q.get('kind') ?? ''
    const page = this.page(q)
    const where = 'WHERE (title LIKE ? OR external_id LIKE ? OR user_id IN (SELECT id FROM users WHERE name LIKE ? OR username LIKE ?)) AND (?=\'\' OR kind=?)'
    const args = [search, search, search, search, kind, kind]
    const grouping = ' GROUP BY user_id, device_id, kind, session_key'
    const total = this.db.get<Row>('SELECT COUNT(*) AS n FROM (SELECT session_key FROM uploads ' + where + grouping + ') AS grouped', ...args)!.n
    return { total, ...page, items: this.db.all<Row>('SELECT MIN(id) AS id, user_id, (SELECT name FROM users WHERE id=uploads.user_id) AS user_name, (SELECT username FROM users WHERE id=uploads.user_id) AS user_username, device_id, kind, session_key AS external_id, MIN(title) AS title, COUNT(*) AS event_count, MAX(updated_at) AS updated_at, MIN(expires_at) AS expires_at FROM uploads ' + where + grouping + ' ORDER BY updated_at DESC LIMIT ? OFFSET ?', ...args, page.limit, page.offset) }
  }
  uploadDetail(p: Principal, id: string, ip: string) {
    this.requireAudit(p); this.enforceRetention()
    const row = this.db.get<Row>('SELECT * FROM uploads WHERE id=?', id); assert(row, 404, '记录不存在或已到期')
    this.audit(p.user, 'audit.content.read', id, 'success', ip, {})
    if (row.kind === 'session') {
      const parts = this.db.all<Row>('SELECT payload FROM uploads WHERE user_id=? AND device_id=? AND kind=? AND session_key=? ORDER BY updated_at',
        row.user_id, row.device_id, row.kind, row.session_key).map(r => JSON.parse(r.payload)).sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0))
      return { ...row, external_id: row.session_key, title: '会话 ' + row.session_key, payload: { sessionId: row.session_key, header: parts[0]?.header, events: parts.flatMap(p => p.events ?? [p]) } }
    }
    return { ...row, payload: JSON.parse(row.payload) }
  }
  deleteUpload(p: Principal, id: string, ip: string) {
    this.requireAdmin(p)
    const row = this.db.get<Row>('SELECT * FROM uploads WHERE id=?', id); assert(row, 404, '记录不存在')
    this.db.transaction(() => { this.db.run('DELETE FROM uploads WHERE user_id=? AND device_id=? AND kind=? AND session_key=?', row.user_id, row.device_id, row.kind, row.session_key); this.audit(p.user, 'audit.content.delete', id, 'success', ip, {}) })
  }
  page(q: URLSearchParams) {
    const limit = Math.max(1, Math.min(100, Number(q.get('limit')) || 30)), offset = Math.max(0, Math.min(1_000_000, Number(q.get('offset')) || 0))
    return { limit: Math.floor(limit), offset: Math.floor(offset) }
  }
  audits(p: Principal, q: URLSearchParams): { limit: number; offset: number; total: number; items: Row[] } {
    this.requireAudit(p)
    const term = '%' + (q.get('q') ?? '').slice(0, 200) + '%', outcome = q.get('outcome') ?? ''
    const page = this.page(q), args = [term, term, outcome, outcome]
    const where = "WHERE (action LIKE ? OR actor_name LIKE ?) AND (?='' OR outcome=?)"
    return { ...page, total: this.db.get<Row>('SELECT COUNT(*) AS n FROM audits ' + where, ...args)!.n,
      items: this.db.all<Row>('SELECT * FROM audits ' + where + ' ORDER BY seq DESC LIMIT ? OFFSET ?', ...args, page.limit, page.offset).map(r => ({ ...r, detail: JSON.parse(r.detail) })) }
  }
  audit(user: User | null, action: string, target: string, outcome: string, ip: string, detail: unknown) {
    const previous = this.db.get<Row>('SELECT seq, hash FROM audits ORDER BY seq DESC LIMIT 1')
    const row = { id: randomUUID(), seq: (previous?.seq ?? 0) + 1, at: now(), actorId: user?.id ?? null, actorName: user?.name ?? '系统',
      action, target, outcome, ip, detail: JSON.stringify(redact(detail)), prevHash: previous?.hash ?? '' }
    const digest = hash(JSON.stringify(row))
    this.db.run('INSERT INTO audits VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      row.id, row.seq, row.at, row.actorId, row.actorName, action, target, outcome, ip, row.detail, row.prevHash, digest)
  }
  verifyAudit() {
    let previous = '', count = 0
    for (const r of this.db.all<Row>('SELECT * FROM audits ORDER BY seq')) {
      const row = { id: r.id, seq: r.seq, at: r.at, actorId: r.actor_id, actorName: r.actor_name, action: r.action, target: r.target, outcome: r.outcome, ip: r.ip, detail: r.detail, prevHash: r.prev_hash }
      if (r.prev_hash !== previous || hash(JSON.stringify(row)) !== r.hash) return { valid: false, count, failedAt: r.seq }
      previous = r.hash; count++
    }
    return { valid: true, count, head: previous }
  }
  overview(p: Principal) {
    this.requireAudit(p)
    const resources = this.resources(), users = this.users()
    return {
      organization: this.setting('organization', 'LocalBuddy 团队'),
      members: users.filter(u => u.active).length, resources: resources.filter(r => r.enabled).length,
      devices: this.db.get<Row>("SELECT COUNT(*) AS n FROM sessions WHERE kind='desktop' AND expires_at>?", now())!.n,
      collected: this.db.get<Row>('SELECT COUNT(*) AS n FROM uploads')!.n,
      kinds: Object.fromEntries(kinds.map(k => [k, resources.filter(r => r.kind === k && r.enabled).length])),
      recent: this.audits(p, new URLSearchParams('limit=8')).items,
      policy: this.setting('policy', DEFAULT_POLICY),
    }
  }
}
function tarManifest(bytes: Buffer): Row {
  let tar: Buffer
  try { tar = gunzipSync(bytes, { maxOutputLength: 128 * 1024 * 1024 }) } catch { assert(false, 400, '插件包必须是有效的 .tgz（展开后不超过 128 MiB）') }
  let manifest: Row | undefined, extendedPath: string | undefined
  const safe = (path: string) => assert(!path.startsWith('/') && !path.includes('\\') && !path.includes('\0') && !path.split('/').includes('..'), 400, '安装包包含不安全路径')
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512), name = header.subarray(0, 100).toString().replace(/\0.*$/s, '')
    if (!name) break
    const prefix = header.subarray(345, 500).toString().replace(/\0.*$/s, '')
    const path = extendedPath ?? (prefix ? prefix + '/' + name : name)
    const size = parseInt(header.subarray(124, 136).toString().replace(/\0.*$/s, '').trim() || '0', 8)
    assert(Number.isSafeInteger(size) && size >= 0 && offset + 512 + size <= tar.length, 400, '安装包长度无效')
    const checksum = parseInt(header.subarray(148, 156).toString().trim(), 8)
    assert(checksum === header.reduce((sum, byte, i) => sum + (i >= 148 && i < 156 ? 32 : byte), 0), 400, '安装包头校验失败')
    safe(path)
    if (header[156] === 120) {
      // npm tar uses per-file POSIX extended headers for long paths. Read their
      // byte lengths, and reject sparse/size/link overrides before pnpm sees them.
      const data = tar.subarray(offset + 512, offset + 512 + size)
      assert(size <= 64 * 1024 && !extendedPath, 400, '扩展包头无效')
      for (let pos = 0; pos < data.length;) {
        const space = data.indexOf(32, pos), length = Number(data.subarray(pos, space).toString())
        assert(space > pos && Number.isSafeInteger(length) && length > space - pos + 2 && pos + length <= data.length && data[pos + length - 1] === 10, 400, '扩展包头长度无效')
        const entry = data.subarray(space + 1, pos + length - 1).toString(), separator = entry.indexOf('='), key = entry.slice(0, separator), value = entry.slice(separator + 1)
        assert(['path', 'mtime', 'ctime', 'atime', 'uid', 'gid', 'uname', 'gname', 'charset', 'comment'].includes(key), 400, '安装包含不支持的扩展属性')
        if (key === 'path') { safe(value); assert(!extendedPath, 400, '扩展路径重复'); extendedPath = value }
        pos += length
      }
      offset += 512 + Math.ceil(size / 512) * 512
      continue
    }
    assert([0, 48, 53].includes(header[156]!), 400, '安装包仅允许普通文件和目录')
    assert(path === 'package' || path.startsWith('package/'), 400, '安装包内容必须位于 package 目录')
    if (path === 'package/package.json') {
      assert(!manifest && size < 1024 * 1024, 400, '包清单重复或过大')
      try { manifest = object(JSON.parse(tar.subarray(offset + 512, offset + 512 + size).toString())) } catch { assert(false, 400, '插件清单必须是有效 JSON') }
    }
    extendedPath = undefined
    offset += 512 + Math.ceil(size / 512) * 512
  }
  assert(manifest, 400, '安装包缺少 package/package.json'); return manifest
}
