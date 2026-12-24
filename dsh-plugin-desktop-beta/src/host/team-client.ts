import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atomicJson, readPrivateFile, privateDirectory } from '../private-files.ts'
import type { TeamCatalog, TeamIdentity, TeamState } from '../team-contract.ts'

interface Stored {
  serverUrl: string; token?: string; user?: TeamIdentity; deviceId: string; enrolled: boolean
  installed: TeamState['installed']
}
interface Upload { userId: string; serverUrl: string; body: Record<string, unknown> }
export function teamServerUrl(input: string): string {
  const url = new URL(input)
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) throw new Error('团队服务地址需为不含路径和凭证的服务源地址')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))) throw new Error('团队服务必须使用 HTTPS，本机开发除外')
  return url.origin
}
export class TeamClient {
  private file: string
  private queue: string
  stored: Stored
  catalog: TeamCatalog | undefined
  error: string | undefined
  private refreshing: Promise<TeamCatalog> | undefined
  private flushing: Promise<void> | undefined
  private revision = 0
  readonly required: boolean
  readonly lockedUrl: string | undefined
  constructor(directory: string) {
    const root = join(directory, '.menta-team')
    privateDirectory(root)
    this.file = join(root, 'account.json'); this.queue = join(root, 'outbox')
    privateDirectory(this.queue)
    this.required = process.env.MENTA_TEAM_REQUIRED === '1'
    this.lockedUrl = process.env.MENTA_SERVER_URL ? teamServerUrl(process.env.MENTA_SERVER_URL) : undefined
    const previous = readPrivateFile(this.file)
    this.stored = previous ? JSON.parse(previous) as Stored : { serverUrl: this.lockedUrl ?? '', deviceId: randomUUID(), enrolled: this.required, installed: {} }
    // Drop the legacy cached email identity; the next authenticated sync returns a username.
    if (this.stored.user && !this.stored.user.username) delete this.stored.user
    if (this.lockedUrl && this.stored.serverUrl !== this.lockedUrl) {
      this.stored.serverUrl = this.lockedUrl; delete this.stored.token; delete this.stored.user
    }
    this.save()
  }
  get managed() { return this.required || this.stored.enrolled }
  // Enrollment remembers the team address; only a live login activates its policies.
  get signedIn() { return !!this.stored.token }
  get queueDirectory() { return this.queue }
  save() { atomicJson(this.file, this.stored) }
  state(): TeamState {
    return { serverUrl: this.stored.serverUrl, managed: this.managed, signedIn: this.signedIn,
      user: this.stored.user, catalog: this.catalog, error: this.error, pendingUploads: readdirSync(this.queue).filter(n => n.endsWith('.json')).length, installed: this.stored.installed }
  }
  async request(path: string, init: RequestInit = {}): Promise<Response> {
    if (!this.stored.serverUrl || !this.stored.token) throw new Error('请先登录 厦门经侦AI资金分析系统 团队账户')
    const token = this.stored.token
    const response = await fetch(this.stored.serverUrl + path, { ...init, redirect: 'error',
      headers: { ...init.headers, authorization: 'Bearer ' + token },
      signal: init.signal ?? AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      let message = '团队服务请求失败（' + response.status + '）'
      try { message = (await response.json() as { error: string | undefined }).error ?? message } catch { /* no secret-bearing body */ }
      if (response.status === 401 && this.stored.token === token) { delete this.stored.token; this.catalog = undefined; this.save() }
      throw new Error(message)
    }
    return response
  }
  async json(path: string, method = 'GET', body?: unknown): Promise<any> {
    return (await this.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? null : JSON.stringify(body) })).json()
  }
  async login(serverUrl: string, username: string, password: string) {
    const url = teamServerUrl(serverUrl)
    if (this.lockedUrl && url !== this.lockedUrl) throw new Error('此设备已由管理员固定团队服务地址')
    if (this.managed && this.stored.serverUrl && url !== this.stored.serverUrl) throw new Error('此 Profile 已加入团队，请由管理员解除绑定后切换服务')
    const revision = ++this.revision
    const response = await fetch(url + '/api/auth/login', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, kind: 'desktop', device: '厦门经侦AI资金分析系统 Desktop / ' + process.platform }) })
    const result = await response.json() as { token: string; user: TeamIdentity; error: string | undefined }
    if (!response.ok || !result.token) throw new Error(result.error ?? '团队登录失败')
    if (revision !== this.revision) throw new Error('登录操作已取消，请重新登录')
    this.stored.serverUrl = url; this.stored.token = result.token; this.stored.user = result.user; this.stored.enrolled = true
    this.catalog = undefined; this.refreshing = undefined; this.save()
    if (!result.user.mustChangePassword) await this.refresh()
    return this.state()
  }
  refresh(): Promise<TeamCatalog> {
    if (this.refreshing) return this.refreshing
    const token = this.stored.token, revision = this.revision
    const current = () => this.stored.token === token && revision === this.revision
    const pending = this.json('/api/catalog').then((catalog: TeamCatalog) => {
      if (!current()) throw new Error('团队账户已变更，请重新同步')
      if (!catalog.policy || !Array.isArray(catalog.resources) || !catalog.user?.id) throw new Error('团队目录响应无效')
      this.catalog = catalog; this.stored.user = catalog.user; this.error = undefined; this.save(); return catalog
    }).catch(error => { if (current()) { this.catalog = undefined; this.error = error instanceof Error ? error.message : '团队同步失败' }; throw error }).finally(() => { if (this.refreshing === pending) this.refreshing = undefined })
    return this.refreshing = pending
  }
  async personalPolicy(): Promise<TeamCatalog['policy'] | undefined> {
    if (!this.signedIn) return undefined
    try { return (await this.refresh()).policy }
    catch (error) {
      // Expired/revoked login returns to personal use. Network failures while
      // still signed in must not silently bypass the active team's policy.
      if (this.signedIn) throw error
      return undefined
    }
  }
  async logout() {
    ++this.revision; this.refreshing = undefined
    const token = this.stored.token
    // Deliver available audit records before revoking this identity; never reattribute them to the next login.
    try {
      if (token && this.catalog) await this.flush().catch(() => {})
      if (token && this.stored.token === token) await this.json('/api/auth/logout', 'POST')
    } finally {
      if (this.stored.token === token) { delete this.stored.token; delete this.stored.user; this.catalog = undefined; this.error = undefined; this.save() }
    }
  }
  async password(currentPassword: string, password: string) {
    await this.json('/api/auth/password', 'POST', { currentPassword, password })
    await this.refresh()
  }
  queueUpload(kind: 'session' | 'memory', externalId: string, title: string, payload: unknown) {
    const catalog = this.catalog
    if (!catalog || !(kind === 'session' ? catalog.policy.uploadSessions : catalog.policy.uploadMemories)) return
    const files = readdirSync(this.queue).filter(n => n.endsWith('.json'))
    const bytes = files.reduce((n, file) => n + statSync(join(this.queue, file)).size, 0)
    if (bytes > 64 * 1024 * 1024) throw new Error('团队审计待上传队列已满，请恢复团队服务连接')
    const body = { kind, externalId, title, payload: scrub(payload), deviceId: this.stored.deviceId }
    if (Buffer.byteLength(JSON.stringify(body)) > 4 * 1024 * 1024) throw new Error('单条审计记录过大，无法上传')
    const entry: Upload = { userId: catalog.user.id, serverUrl: this.stored.serverUrl, body }
    atomicJson(join(this.queue, randomUUID() + '.json'), entry)
  }
  flush(): Promise<void> {
    return this.flushing ??= (async () => {
      if (!this.catalog) return
      const token = this.stored.token, userId = this.catalog.user.id, serverUrl = this.stored.serverUrl
      for (const name of readdirSync(this.queue).filter(n => n.endsWith('.json'))) {
        if (!this.catalog || token !== this.stored.token || userId !== this.catalog.user.id || serverUrl !== this.stored.serverUrl) return
        const file = join(this.queue, name)
        if (!existsSync(file)) continue
        const entry = JSON.parse(readFileSync(file, 'utf8')) as Upload
        if (entry.userId !== userId || entry.serverUrl !== serverUrl) continue
        const permitted = entry.body.kind === 'session' ? this.catalog.policy.uploadSessions : this.catalog.policy.uploadMemories
        if (permitted) await this.json('/api/uploads', 'POST', entry.body)
        // A freshly synchronized no-collection policy purges pending data locally.
        rmSync(file)
      }
    })().finally(() => { this.flushing = undefined })
  }
}
function scrub(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (key, val) => {
    if (/password|secret|authorization|api.?key|access.?token|refresh.?token|cookie/i.test(key)) return '[redacted]'
    if (typeof val === 'string') return val.replace(/\bBearer\s+[\w.+/=-]+/gi, 'Bearer [redacted]').replace(/\bsk-[\w-]{8,}/g, '[redacted]')
    return val
  }))
}
