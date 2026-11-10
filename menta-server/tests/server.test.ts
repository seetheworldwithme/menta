import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Database } from '../src/database.ts'
import { TeamService } from '../src/service.ts'
import { createTeamServer } from '../src/server.ts'
const key = '12'.repeat(32), password = 'Test-Only-Password-2026'
test('migrates existing email identities without changing credentials, sessions, grants or audit integrity', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'menta-username-migration-')), path = join(dir, 'test.sqlite')
  let db = new Database(path)
  try {
    let service = new TeamService(db, key)
    await service.bootstrap('admin', password, '管理员', '迁移测试')
    const login = await service.login({ username: 'admin', password, kind: 'desktop' }, '')
    const principal = service.authenticate(login.token)
    const member = await service.saveUser(principal, undefined, { username: 'second-admin', name: '成员', password }, '')
    const group = service.saveGroup(principal, undefined, { name: '研发' }, '')
    await service.saveUser(principal, member.id, { groups: [group.id] }, '')
    const resource = await service.saveResource(principal, undefined, { kind: 'skill', name: '检查', config: { slug: 'check', content: 'check' }, grants: { users: [member.id] } }, '')
    service.audit(principal.user, 'legacy.user', member.id, 'success', '', { email: 'legacy@example.com' })
    const credentials = db.all('SELECT id, password_hash FROM users ORDER BY id'), audits = db.all('SELECT * FROM audits ORDER BY seq')
    // Recreate a version-2 database on disk, including colliding local parts.
    db.run('ALTER TABLE users RENAME COLUMN username TO email')
    db.run('UPDATE users SET email=? WHERE id=?', 'admin@menta.local', principal.user.id)
    db.run('UPDATE users SET email=? WHERE id=?', 'ADMIN@another.example', member.id)
    db.run('DELETE FROM migrations WHERE version=3'); db.close()
    db = new Database(path); service = new TeamService(db, key)
    const users = service.users()
    assert.deepEqual(users.map(u => u.username).sort(), ['admin', 'admin-2'])
    assert.ok(users.every(u => !('email' in u)))
    assert.equal(db.all<{ name: string }>('PRAGMA table_info(users)').some(c => c.name === 'email'), false)
    assert.deepEqual(db.all('SELECT id, password_hash FROM users ORDER BY id'), credentials)
    assert.deepEqual(db.all('SELECT * FROM audits ORDER BY seq'), audits)
    assert.equal(service.authenticate(login.token).user.id, principal.user.id)
    assert.deepEqual(service.user(member.id).groups, [group.id])
    assert.ok(service.resources().find(r => r.id === resource.id)?.grants.users.includes(member.id))
    assert.equal(service.verifyAudit().valid, true)
    for (const u of users) assert.equal((await service.login({ username: u.username.toUpperCase(), password, kind: 'desktop' }, '')).user.id, u.id)
    db.close(); db = new Database(path)
    assert.deepEqual(new TeamService(db, key).users().map(u => u.username).sort(), ['admin', 'admin-2'])
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
})
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'menta-server-test-')), db = new Database(join(dir, 'test.sqlite'))
  const service = new TeamService(db, key, { allowHttp: true })
  await service.bootstrap('owner', password, '测试所有者', '测试团队')
  const server = createTeamServer(service, { publicUrl: 'http://127.0.0.1:4317' })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const base = 'http://127.0.0.1:' + (server.address() as any).port
  const call = async (path: string, options: { method?: string; body?: unknown; token?: string; cookie?: string; csrf?: string; headers?: Record<string, string> } = {}) => {
    const res = await fetch(base + '/api' + path, { method: options.method ?? (options.body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json',
      ...(options.token ? { authorization: 'Bearer ' + options.token } : {}), ...(options.cookie ? { cookie: options.cookie } : {}), ...(options.csrf ? { 'x-menta-csrf': options.csrf } : {}), ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body) })
    const text = await res.text(); let data: any
    try { data = JSON.parse(text) } catch { data = text }
    return { status: res.status, data, res }
  }
  const login = async (username = 'owner', kind = 'desktop') => {
    const result = await call('/auth/login', { body: { username, password, kind } }); assert.equal(result.status, 200); return result.data
  }
  const owner = await login()
  const createMember = async (name = 'member', role = 'member') => {
    const username = name.length < 3 ? 'user-' + name : name
    const created = await call('/admin/users', { token: owner.token, body: { username, name, role, password } })
    assert.equal(created.status, 201)
    const account = await login(username)
    const changed = await call('/auth/password', { token: account.token, body: { currentPassword: password, password } })
    assert.equal(changed.status, 200)
    return { ...account, user: created.data }
  }
  return { dir, db, service, server, base, call, login, owner, createMember, close: async () => { await new Promise<void>(r => server.close(() => r())); db.close(); rmSync(dir, { recursive: true, force: true }) } }
}
test('browser cookies, CSRF, password gate, role checks and user suspension', async () => {
  const f = await fixture()
  try {
    const browser = await f.call('/auth/login', { body: { username: 'owner', password } })
    assert.equal(browser.data.token, undefined)
    const cookie = browser.res.headers.get('set-cookie')!.split(';')[0]!
    assert.match(browser.res.headers.get('set-cookie')!, /HttpOnly/)
    assert.equal((await f.call('/admin/groups', { cookie, body: { name: '安全组' } })).status, 403)
    assert.equal((await f.call('/admin/groups', { cookie, csrf: browser.data.csrf, body: { name: '安全组' } })).status, 201)
    assert.equal((await f.call('/auth/login', { body: { username: 'owner', password }, headers: { origin: 'https://evil.example' } })).status, 403)
    const created = await f.call('/admin/users', { token: f.owner.token, body: { username: 'new', name: '新人', password } })
    const newcomer = await f.login('new')
    assert.equal((await f.call('/catalog', { token: newcomer.token })).data.code, 'PASSWORD_CHANGE_REQUIRED')
    const member = await f.createMember()
    assert.equal((await f.call('/admin/users', { token: member.token })).status, 403)
    assert.equal((await f.call('/admin/audits', { token: member.token })).status, 403)
    assert.equal((await f.call('/admin/users/' + member.user.id, { token: f.owner.token, method: 'PATCH', body: { active: false } })).status, 200)
    assert.equal((await f.call('/catalog', { token: member.token })).status, 401)
    assert.equal((await f.call('/admin/users/' + f.owner.user.id, { token: f.owner.token, method: 'PATCH', body: { role: 'member' } })).status, 409)
    assert.equal((await f.call('/admin/users/' + created.data.id, { token: f.owner.token, method: 'PATCH', body: { password: 'replacement-password-2026' } })).status, 200)
    assert.equal((await f.call('/catalog', { token: newcomer.token })).status, 401)
    assert.equal(f.service.verifyAudit().valid, true)
  } finally { await f.close() }
})
test('uses normalized usernames throughout login and member management and rejects email login', async () => {
  const f = await fixture()
  try {
    assert.equal((await f.call('/auth/login', { body: { username: ' OWNER ', password, kind: 'desktop' } })).data.user.username, 'owner')
    assert.equal((await f.call('/auth/login', { body: { email: 'owner@example.com', password } })).status, 400)
    const member = await f.call('/admin/users', { token: f.owner.token, body: { username: 'RELEASE_BOT', name: '发布助手', password } })
    assert.equal(member.status, 201); assert.equal(member.data.username, 'release_bot'); assert.equal(member.data.email, undefined)
    assert.equal((await f.call('/admin/users', { token: f.owner.token, body: { username: 'release_bot', name: '重名', password } })).status, 409)
    for (const username of ['bad@example.com', 'ab', 'has space', '-bad', 'x'.repeat(33)]) {
      assert.equal((await f.call('/admin/users', { token: f.owner.token, body: { username, name: '无效', password } })).status, 400)
    }
    const renamed = await f.call('/admin/users/' + member.data.id, { token: f.owner.token, method: 'PATCH', body: { username: 'release.new' } })
    assert.equal(renamed.data.username, 'release.new')
    assert.equal((await f.call('/auth/login', { body: { username: 'release_bot', password } })).status, 401)
    assert.equal((await f.login('release.new')).user.id, member.data.id)
    assert.ok(!JSON.stringify((await f.call('/admin/users', { token: f.owner.token })).data).includes('email'))
  } finally { await f.close() }
})
test('group grants, explicit denial, revocation and optimistic resource edits', async () => {
  const f = await fixture()
  try {
    const member = await f.createMember(), other = await f.createMember('other')
    const g = await f.call('/admin/groups', { token: f.owner.token, body: { name: '研发' } })
    await f.call('/admin/users/' + member.user.id, { token: f.owner.token, method: 'PATCH', body: { groups: [g.data.id] } })
    const resource = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'skill', name: '代码审核', config: { slug: 'code-review', content: '先检查边界条件' }, grants: { groups: [g.data.id] } } })
    assert.equal(resource.status, 201)
    assert.equal((await f.call('/catalog', { token: member.token })).data.resources.length, 1)
    assert.equal((await f.call('/catalog', { token: other.token })).data.resources.length, 0)
    const deny = await f.call('/admin/resources/' + resource.data.id, { token: f.owner.token, method: 'PATCH', body: { version: 1, grants: { everyone: true, denyUsers: [member.user.id] } } })
    assert.equal(deny.status, 200)
    assert.equal((await f.call('/catalog', { token: member.token })).data.resources.length, 0)
    assert.equal((await f.call('/catalog', { token: other.token })).data.resources.length, 1)
    assert.equal((await f.call('/admin/resources/' + resource.data.id, { token: f.owner.token, method: 'PATCH', body: { version: 1, enabled: false } })).status, 409)
    assert.equal((await f.call('/admin/resources', { token: member.token, body: { kind: 'model', name: '绕过' } })).status, 403)
  } finally { await f.close() }
})
test('collection policy, restrictive merge, redaction, deduplication, retention and audited content access', async () => {
  const f = await fixture()
  try {
    const member = await f.createMember(), auditor = await f.createMember('auditor', 'auditor')
    const body = { kind: 'session', externalId: 'session-a:1', deviceId: 'device-a', title: '会话测试', payload: { events: [{ type: 'message', data: 'Bearer abcdefsecret', apiKey: 'a-secret-key' }] } }
    const uploaded = await f.call('/uploads', { token: member.token, body })
    assert.equal(uploaded.status, 200)
    assert.equal((await f.call('/uploads', { token: member.token, body })).data.duplicate, true)
    assert.equal((await f.call('/uploads', { token: member.token, body: { ...body, kind: 'memory' } })).status, 403)
    assert.equal((await f.call('/admin/uploads/' + uploaded.data.id, { token: member.token })).status, 403)
    const detail = await f.call('/admin/uploads/' + uploaded.data.id, { token: auditor.token })
    assert.equal(detail.status, 200)
    assert(!JSON.stringify(detail.data).includes('a-secret-key'))
    assert(!JSON.stringify(detail.data).includes('abcdefsecret'))
    assert.equal((await f.call('/admin/users', { token: auditor.token })).status, 403)
    await f.call('/admin/policies', { token: f.owner.token, method: 'PUT', body: { subjectType: 'user', subjectId: member.user.id, value: { allowCustomModels: true, uploadMemories: true, retentionDays: 7 } } })
    const effective = (await f.call('/catalog', { token: member.token })).data.policy
    assert.equal(effective.allowCustomModels, false); assert.equal(effective.uploadMemories, true); assert.equal(effective.retentionDays, 7)
    f.db.run('UPDATE uploads SET updated_at=?, expires_at=?', '2020-01-01', '2020-01-02')
    assert.equal((await f.call('/admin/uploads', { token: auditor.token })).data.total, 0)
    assert(f.service.audits(f.service.authenticate(f.owner.token), new URLSearchParams('limit=100')).items.some(r => r.action === 'audit.content.read'))
    assert.equal(f.service.verifyAudit().valid, true)
    f.db.run("UPDATE audits SET detail='{}' WHERE action='session.upload'")
    assert.equal(f.service.verifyAudit().valid, false)
  } finally { await f.close() }
})
test('encrypted model secret, authorized streaming proxy and immediate revocation', async () => {
  const f = await fixture(); let observed: any
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    observed = { url: req.url, auth: req.headers.authorization, body: JSON.parse(raw) }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: {"choices":[{"delta":{"content":"团队响应"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  })
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r))
  try {
    const member = await f.createMember(), other = await f.createMember('other')
    const r = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'model', name: '团队模型', secret: 'provider-test-secret',
      config: { baseUrl: 'http://127.0.0.1:' + (upstream.address() as any).port + '/v1', model: 'private-model', maxTokens: 512 }, grants: { users: [member.user.id] } } })
    assert.equal(r.status, 201)
    assert(!JSON.stringify(r.data).includes('provider-test-secret'))
    assert(!String(f.db.get<any>('SELECT secret FROM resources WHERE id=?', r.data.id)!.secret).includes('provider-test-secret'))
    const path = '/models/' + r.data.id + '/v1/chat/completions', body = { model: r.data.id, messages: [{ role: 'user', content: '你好' }], stream: true, max_tokens: 9000 }
    assert.equal((await f.call(path, { token: other.token, body })).status, 403)
    const response = await f.call(path, { token: member.token, body }); assert.equal(response.status, 200); assert.match(response.data, /团队响应/)
    assert.equal(observed.auth, 'Bearer provider-test-secret'); assert.equal(observed.body.model, 'private-model'); assert.equal(observed.body.max_tokens, 512)
    const catalog = (await f.call('/catalog', { token: member.token })).data
    assert.equal(catalog.resources[0].config.baseUrl, undefined)
    await f.call('/admin/resources/' + r.data.id, { token: f.owner.token, method: 'PATCH', body: { version: 1, enabled: false } })
    assert.equal((await f.call(path, { token: member.token, body })).status, 403)
    assert.equal(f.service.verifyAudit().valid, true)
  } finally { await new Promise<void>(r => upstream.close(() => r())); await f.close() }
})
function tarEntry(path: string, content: Buffer, type = 48) {
  const header = Buffer.alloc(512)
  header.write(path); header.write('0000644\0', 100); header.write(content.length.toString(8).padStart(11, '0') + '\0', 124); header[156] = type
  header.fill(32, 148, 156); const checksum = header.reduce((a, b) => a + b, 0); header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148)
  return Buffer.concat([header, content, Buffer.alloc(Math.ceil(content.length / 512) * 512 - content.length)])
}
function packageBytes(name = '@team/review', version = '1.0.0') {
  return gzipSync(Buffer.concat([tarEntry('package/package.json', Buffer.from(JSON.stringify({ name, version, dsh: { bundle: true } }))), Buffer.alloc(1024)]))
}
test('plugin artifacts enforce identity and grants; database backup retains encrypted data', async () => {
  const f = await fixture()
  try {
    const member = await f.createMember(), other = await f.createMember('other')
    const r = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'plugin', name: '代码审核插件', config: { packageName: '@team/review', version: '1.0.0' }, grants: { users: [member.user.id] } } })
    const p = f.service.authenticate(f.owner.token)
    assert.throws(() => f.service.putArtifact(p, r.data.id, packageBytes('wrong'), ''), /不一致/)
    const artifact = f.service.putArtifact(p, r.data.id, packageBytes(), '')
    assert.equal((await f.call('/plugins/' + r.data.id + '/download', { token: other.token })).status, 403)
    const download = await fetch(f.base + '/api/plugins/' + r.data.id + '/download', { headers: { authorization: 'Bearer ' + member.token } })
    assert.equal(download.status, 200); assert.equal(download.headers.get('x-content-sha256'), artifact.sha256)
    const target = join(f.dir, 'backup.sqlite'); f.db.backup(target)
    const restored = new Database(target)
    try { const service = new TeamService(restored, key); assert.equal(service.users().length, 3); assert.equal(service.verifyAudit().valid, true); assert.throws(() => new TeamService(restored, '34'.repeat(32))) } finally { restored.close() }
  } finally { await f.close() }
})
test('group deletion cleans resource grants, and tar extended paths cannot escape the package', async () => {
  const f = await fixture()
  try {
    const p = f.service.authenticate(f.owner.token), group = f.service.saveGroup(p, undefined, { name: 'temporary' }, '')
    const r = await f.service.saveResource(p, undefined, { kind: 'plugin', name: 'PAX plugin', config: { packageName: '@team/review', version: '1.0.0' }, grants: { groups: [group.id] } }, '')
    f.service.deleteGroup(p, group.id, '')
    assert.deepEqual(f.service.resource(r.id).grants.groups, [])
    const archive = (path: string) => {
      let record = 'path=' + path + '\n', size = Buffer.byteLength(record) + 2
      while (size !== Buffer.byteLength(String(size) + ' ' + record)) size = Buffer.byteLength(String(size) + ' ' + record)
      return gzipSync(Buffer.concat([tarEntry('PaxHeader', Buffer.from(size + ' ' + record), 120), tarEntry('placeholder', Buffer.from(JSON.stringify({ name: '@team/review', version: '1.0.0', dsh: { bundle: true } }))), Buffer.alloc(1024)]))
    }
    assert.ok(f.service.putArtifact(p, r.id, archive('package/package.json'), '').sha256)
    assert.throws(() => f.service.putArtifact(p, r.id, archive('../package.json'), ''), /不安全路径/)
    const updated = f.service.resource(r.id)
    await f.service.saveResource(p, r.id, { version: updated.version, name: 'Editable after group removal' }, '')
  } finally { await f.close() }
})
test('MCP proxy binds upstream sessions to member login and does not expose upstream credentials', async () => {
  const f = await fixture(); const upstreamId = 'upstream-session-private'
  const upstream = createServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    assert.equal(req.headers.authorization, 'Bearer mcp-secret')
    res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': upstreamId }); res.end('{"jsonrpc":"2.0","id":1,"result":{}}')
  })
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r))
  try {
    const a = await f.createMember('a'), b = await f.createMember('b')
    const resource = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'mcp', name: '文档', secret: 'mcp-secret', config: { serverName: 'docs', url: 'http://127.0.0.1:' + (upstream.address() as any).port }, grants: { everyone: true } } })
    const path = '/mcp/' + resource.data.id, body = { jsonrpc: '2.0', method: 'initialize', id: 1 }
    const first = await f.call(path, { token: a.token, body }); assert.equal(first.status, 200)
    const sid = first.res.headers.get('mcp-session-id')!; assert.notEqual(sid, upstreamId)
    assert.equal((await f.call(path, { token: b.token, body, headers: { 'mcp-session-id': sid } })).status, 404)
    assert.equal((await f.call(path, { token: a.token, body, headers: { 'mcp-session-id': sid } })).status, 200)
  } finally { await new Promise<void>(r => upstream.close(() => r())); await f.close() }
})
test('failed login is rate limited and resource address validation rejects credential and metadata URLs', async () => {
  const f = await fixture()
  try {
    for (let i = 0; i < 10; i++) assert.equal((await f.call('/auth/login', { body: { username: 'missing', password: 'wrong' } })).status, 401)
    assert.equal((await f.call('/auth/login', { body: { username: 'missing', password: 'wrong' } })).status, 429)
    assert.throws(() => f.service.upstream('http://169.254.169.254/latest'))
    assert.throws(() => f.service.upstream('https://key:secret@example.com/v1'))
    f.service.upstreamOrigins = ['https://allowed.example']
    assert.throws(() => f.service.upstream('https://other.example/v1'))
  } finally { await f.close() }
})

test('model discovery is admin-only, deduplicated, paginated and never moves a saved credential to a new endpoint', async () => {
  const f = await fixture(), calls: { url: string; auth?: string; key?: string }[] = []
  const upstream = createServer((req, res) => {
    calls.push({ url: req.url!, auth: req.headers.authorization, key: req.headers['x-api-key'] as string })
    if (req.url === '/error/models') { res.writeHead(401); res.end('secret-should-not-escape'); return }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(req.url?.includes('after_id=') ? { data: [{ id: 'model-b', display_name: '模型 B' }], has_more: false } : {
      data: [{ id: 'model-a', name: '模型 A', context_window: 131072, max_output_tokens: 16384 }, { id: 'model-a', name: '模型 A' }, { id: null }],
      ...(req.url?.startsWith('/anthropic/') ? { has_more: true, last_id: 'model-a' } : {}),
    }))
  })
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r))
  const baseUrl = 'http://127.0.0.1:' + (upstream.address() as any).port
  try {
    const member = await f.createMember()
    const config = { baseUrl: baseUrl + '/v1/chat/completions', model: 'model-a', provider: 'deepseek', providerName: '公司 DeepSeek' }
    const resource = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'model', name: '模型 A', config, secret: 'private-provider-key', grants: { everyone: true } } })
    assert.equal(resource.status, 201); assert.equal(resource.data.config.baseUrl, baseUrl + '/v1')
    const body = { config, resourceId: resource.data.id }
    assert.equal((await f.call('/admin/models/discover', { token: member.token, body })).status, 403)
    const result = await f.call('/admin/models/discover', { token: f.owner.token, body })
    assert.equal(result.status, 200); assert.deepEqual(result.data.models.map((m: any) => m.id), ['model-a'])
    assert.equal(calls.at(-1)?.auth, 'Bearer private-provider-key')
    const count = calls.length
    assert.equal((await f.call('/admin/models/discover', { token: f.owner.token, body: { ...body, config: { ...config, baseUrl: baseUrl + '/other' } } })).status, 400)
    assert.equal(calls.length, count)
    const pages = await f.call('/admin/models/discover', { token: f.owner.token, body: { config: { baseUrl: baseUrl + '/anthropic', protocol: 'anthropic' }, secret: 'new-private-key' } })
    assert.equal(pages.status, 200); assert.equal(pages.data.models.length, 2); assert.equal(calls.at(-1)?.url, '/anthropic/v1/models?after_id=model-a'); assert.equal(calls.at(-1)?.key, 'new-private-key')
    const error = await f.call('/admin/models/discover', { token: f.owner.token, body: { config: { baseUrl: baseUrl + '/error' } } })
    assert.equal(error.status, 502); assert(!JSON.stringify(error.data).includes('secret-should-not-escape'))
    const catalog = (await f.call('/catalog', { token: member.token })).data
    assert.equal(catalog.resources[0].config.providerName, '公司 DeepSeek')
    assert(!JSON.stringify(catalog).includes(baseUrl)); assert(!JSON.stringify(catalog).includes('private-provider-key'))
    assert(!JSON.stringify(f.service.audits(f.service.authenticate(f.owner.token), new URLSearchParams())).includes('private-provider-key'))
  } finally { await new Promise<void>(r => upstream.close(() => r())); await f.close() }
})

test('Messages proxy preserves native blocks, enforces format and output cap, and revokes access', async () => {
  const f = await fixture(); let observed: any
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk
    observed = { headers: req.headers, url: req.url, body: JSON.parse(raw) }
    res.setHeader('content-type', 'text/event-stream'); res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n')
  })
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r))
  try {
    const member = await f.createMember(), other = await f.createMember('outsider')
    const r = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'model', name: 'MiniMax', secret: 'messages-secret', grants: { users: [member.user.id] },
      config: { provider: 'minimax', protocol: 'anthropic', baseUrl: 'http://127.0.0.1:' + (upstream.address() as any).port + '/anthropic', model: 'real-model', maxTokens: 1024 } } })
    assert.equal(r.status, 201)
    const messages = [{ role: 'assistant', content: [{ type: 'thinking', thinking: 'plan', signature: 'opaque-signature' }, { type: 'tool_use', id: 't1', name: 'lookup', input: { id: 1 } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'found' }] }]
    const body = { model: r.data.id, messages, system: 'help', stream: true, max_tokens: 9000, base_url: 'https://evil.example', tools: [{ name: 'lookup', input_schema: { type: 'object' } }] }
    const path = '/models/' + r.data.id + '/v1/'
    assert.equal((await f.call(path + 'messages', { token: other.token, body })).status, 403)
    assert.equal((await f.call(path + 'chat/completions', { token: member.token, body })).status, 400)
    assert.equal((await f.call(path + 'messages', { token: member.token, body })).status, 200)
    assert.equal(observed.url, '/anthropic/v1/messages'); assert.equal(observed.headers['x-api-key'], 'messages-secret'); assert.equal(observed.headers['anthropic-version'], '2023-06-01'); assert.equal(observed.headers.authorization, undefined)
    assert.equal(observed.body.model, 'real-model'); assert.equal(observed.body.max_tokens, 1024); assert.equal(observed.body.base_url, undefined); assert.deepEqual(observed.body.messages, messages)
    await f.call('/admin/resources/' + r.data.id, { token: f.owner.token, method: 'PATCH', body: { version: 1, enabled: false } })
    assert.equal((await f.call(path + 'messages', { token: member.token, body })).status, 403)
  } finally { await new Promise<void>(r => upstream.close(() => r())); await f.close() }
})

test('one team connection persists two models and forwards only the selected authorized model with its own capacity', async () => {
  const f = await fixture(), calls: any[] = []
  const upstream = createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk
    calls.push({ url: req.url, body: JSON.parse(raw) }); res.setHeader('content-type', 'application/json'); res.end('{}')
  })
  await new Promise<void>(r => upstream.listen(0, '127.0.0.1', r))
  try {
    const member = await f.createMember()
    for (const protocol of ['openai', 'anthropic']) {
      const config = { provider: 'zhipu', providerName: '智谱 Coding', protocol, baseUrl: 'http://127.0.0.1:' + (upstream.address() as any).port + '/v1',
        models: [{ id: 'glm-5.3', contextWindow: 1000000, maxTokens: 128000 }, { id: 'glm-5.3-flash' }] }
      const resource = await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'model', name: '智谱 Coding', config, secret: 'private-key', grants: { users: [member.user.id] } } })
      assert.equal(resource.status, 201)
      const id = resource.data.id, catalog = (await f.call('/catalog', { token: member.token })).data
      const publicModel = catalog.resources.find((r: any) => r.id === id)
      assert.deepEqual(publicModel.config.models.map((m: any) => m.id), ['glm-5.3', 'glm-5.3-flash'])
      assert(!JSON.stringify(publicModel).includes('private-key')); assert(!JSON.stringify(publicModel).includes(config.baseUrl))
      assert.equal(publicModel.config.models[1].contextWindow, 128000); assert.equal(publicModel.config.models[1].maxTokens, 32000)
      const path = '/models/' + id + '/v1/' + (protocol === 'openai' ? 'chat/completions' : 'messages')
      for (const [model, cap] of [['glm-5.3', 128000], ['glm-5.3-flash', 32000]] as const) {
        const r = await f.call(path, { token: member.token, body: { model, messages: [], max_tokens: 200000 } })
        assert.equal(r.status, 200); assert.equal(calls.at(-1).body.model, model); assert.equal(calls.at(-1).body.max_tokens, cap)
      }
      const before = calls.length
      assert.equal((await f.call(path, { token: member.token, body: { model: 'unapproved', messages: [] } })).status, 403)
      assert.equal(calls.length, before)
      // Legacy session routes still select the original primary model.
      assert.equal((await f.call(path, { token: member.token, body: { model: id, messages: [] } })).status, 200)
      assert.equal(calls.at(-1).body.model, 'glm-5.3')
      assert.equal((await f.call('/admin/resources/' + id, { token: f.owner.token, method: 'PATCH', body: { version: 1, config: { ...config, models: [config.models[0]] } } })).status, 200)
      assert.equal((await f.call(path, { token: member.token, body: { model: 'glm-5.3-flash', messages: [] } })).status, 403)
      for (const models of [[], [{ id: 'a' }, { id: 'a' }], [{ id: 'a', contextWindow: 4096, maxTokens: 8192 }]]) {
        assert.equal((await f.call('/admin/resources', { token: f.owner.token, body: { kind: 'model', name: 'invalid', config: { ...config, models } } })).status, 400)
      }
    }
  } finally { await new Promise<void>(r => upstream.close(() => r())); await f.close() }
})
