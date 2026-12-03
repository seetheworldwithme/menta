import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { configuredModels, modelHeaders } from './model-config.ts'
import { TeamService } from './service.ts'
import { assert, HttpError, object, type Principal } from './types.ts'
export interface ServerOptions { publicUrl: string; staticDir?: string; secureCookie?: boolean }
export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data))
}
export async function readBody(req: IncomingMessage, max = 5 * 1024 * 1024): Promise<Buffer> {
  assert(Number(req.headers['content-length'] ?? 0) <= max, 413, '请求内容过大')
  const chunks: Buffer[] = []; let size = 0
  for await (const chunk of req) {
    size += chunk.length; assert(size <= max, 413, '请求内容过大'); chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}
async function readJson(req: IncomingMessage) {
  assert(req.headers['content-type']?.split(';')[0] === 'application/json', 415, '请使用 application/json')
  try { return object(JSON.parse((await readBody(req)).toString())) }
  catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'JSON 格式无效') }
}
export function createTeamServer(service: TeamService, options: ServerOptions) {
  const origin = new URL(options.publicUrl).origin, secure = options.secureCookie ?? origin.startsWith('https:')
  const cookie = (value: string, age: number) => 'menta_session=' + value + '; HttpOnly; Path=/; SameSite=Strict; Max-Age=' + age + (secure ? '; Secure' : '')
  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('cache-control', 'no-store')
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    if (secure) res.setHeader('strict-transport-security', 'max-age=31536000')
    const requestId = randomUUID(); res.setHeader('x-request-id', requestId)
    let principal: Principal | undefined
    const ip = req.socket.remoteAddress ?? ''
    let path = '/'
    const method = req.method ?? 'GET'
    try {
      let url: URL
      try { url = new URL(req.url ?? '/', origin); path = url.pathname } catch { throw new HttpError(400, '请求地址无效') }
      if (path === '/healthz') { json(res, 200, { status: 'ok', service: 'menta-server' }); return }
      if (!path.startsWith('/api/')) {
        assert(method === 'GET' || method === 'HEAD', 405, '方法不支持')
        assert(options.staticDir, 404, '管理端未构建，请运行 yarn team:build')
        const root = resolve(options.staticDir), requested = resolve(root, '.' + decodeURIComponent(path))
        assert(requested === root || requested.startsWith(root + sep), 404, '文件不存在')
        let file = requested
        try { if (!(await stat(file)).isFile()) file = resolve(root, 'index.html') }
        catch { assert(!extname(path), 404, '文件不存在'); file = resolve(root, 'index.html') }
        const bytes = await readFile(file)
        const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' }
        res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
        res.end(method === 'HEAD' ? undefined : bytes); return
      }
      // No wildcard CORS; Desktop calls originate in its authenticated Node Host.
      assert(!req.headers.origin || req.headers.origin === origin, 403, '来源不被允许')
      assert(!['cross-site'].includes(String(req.headers['sec-fetch-site'] ?? '')), 403, '跨站请求不被允许')
      if (path === '/api/auth/login' && method === 'POST') {
        const result = await service.login(await readJson(req), ip)
        if (result.kind === 'browser') res.setHeader('set-cookie', cookie(result.token, 12 * 3600))
        json(res, 200, { ...result, token: result.kind === 'desktop' ? result.token : undefined }); return
      }
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
      const rawCookie = /(?:^|;\s*)menta_session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
      principal = service.authenticate(bearer ?? rawCookie ?? '')
      assert(bearer ? principal.kind === 'desktop' : principal.kind === 'browser', 401, '登录凭证类型不匹配')
      if (!bearer && !['GET', 'HEAD'].includes(method)) assert(req.headers['x-menta-csrf'] === principal.csrf, 403, '安全令牌无效，请刷新页面')
      const p = principal
      if (path === '/api/auth/me' && method === 'GET') { json(res, 200, { user: p.user, csrf: p.csrf, organization: service.setting('organization', 'LocalBuddy 团队'), policy: service.effectivePolicy(p.user) }); return }
      if (path === '/api/auth/logout' && method === 'POST') { service.logout(p, ip); res.setHeader('set-cookie', cookie('', 0)); json(res, 200, { ok: true }); return }
      if (path === '/api/auth/password' && method === 'POST') { await service.changePassword(p, await readJson(req), ip); json(res, 200, { ok: true }); return }
      service.requireReady(p)
      if (path === '/api/catalog' && method === 'GET') { json(res, 200, service.catalog(p)); return }
      if (path === '/api/uploads' && method === 'POST') { json(res, 200, service.upload(p, await readJson(req), ip)); return }
      if (path === '/api/events' && method === 'POST') {
        const body = await readJson(req)
        assert(['plugin.install', 'plugin.uninstall', 'desktop.sync', 'desktop.policy.denied', 'web.start', 'web.stop', 'web.expired', 'web.failure'].includes(String(body.action)), 400, '事件类型无效')
        service.audit(p.user, 'client.' + body.action, String(body.target ?? '').slice(0, 200), body.outcome === 'failure' ? 'failure' : 'success', ip, { deviceReported: true })
        json(res, 200, { ok: true }); return
      }
      let match = /^\/api\/plugins\/([^/]+)\/download$/.exec(path)
      if (match && method === 'GET') {
        const artifact = service.artifact(p, match[1]!, ip)
        res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': 'attachment; filename="plugin.tgz"', 'x-content-sha256': artifact.sha256 })
        res.end(artifact.bytes); return
      }
      match = /^\/api\/models\/([^/]+)\/v1\/(chat\/completions|messages)$/.exec(path)
      if (match && method === 'POST') {
        service.throttle('model:' + p.user.id, 120, 60_000)
        const r = service.authorize(p, match[1]!, 'model'), body = await readJson(req)
        const model = configuredModels(r.config).find(m => m.id === (body.model === undefined || body.model === r.id ? r.config.model : body.model))
        assert(model, 403, '此模型未在团队配置中授权')
        const anthropic = r.config.protocol === 'anthropic'
        assert(match[2] === (anthropic ? 'messages' : 'chat/completions'), 400, '模型 API 格式与配置不一致')
        assert(Array.isArray(body.messages) && body.messages.length <= 5000, 400, '消息列表无效')
        assert(body.stream === true || body.stream === false || body.stream === undefined, 400, 'stream 值无效')
        const allowed = anthropic ? ['messages', 'system', 'stream', 'tools', 'tool_choice', 'temperature', 'top_p', 'top_k', 'stop_sequences']
          : ['messages', 'stream', 'tools', 'tool_choice', 'temperature', 'top_p', 'stop', 'response_format', 'stream_options', 'parallel_tool_calls']
        const forwarded = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key)))
        const max = Number(body.max_tokens ?? body.max_completion_tokens ?? model.maxTokens)
        assert(Number.isSafeInteger(max) && max > 0, 400, '输出长度无效')
        forwarded.model = model.id; forwarded.max_tokens = Math.min(max, model.maxTokens)
        service.audit(p.user, 'model.call', r.id, 'started', ip, { stream: body.stream === true, model: model.id })
        await proxy(req, res, service.upstream(r.config.baseUrl) + (anthropic ? '/messages' : '/chat/completions'), {
          method: 'POST', body: JSON.stringify(forwarded), headers: { 'content-type': 'application/json', ...modelHeaders(service.modelConnection(r.config), service.secret(r.id)) },
        }, status => service.audit(p.user, 'model.result', r.id, status < 400 ? 'success' : 'failure', ip, { status }))
        return
      }
      match = /^\/api\/mcp\/([^/]+)$/.exec(path)
      if (match && ['GET', 'POST', 'DELETE'].includes(method)) {
        service.throttle('mcp:' + p.user.id, 600, 60_000)
        const r = service.authorize(p, match[1]!, 'mcp')
        const headers: Record<string, string> = { accept: 'application/json, text/event-stream' }
        const secret = service.secret(r.id); if (secret) headers.authorization = 'Bearer ' + secret
        if (req.headers['mcp-protocol-version']) headers['mcp-protocol-version'] = String(req.headers['mcp-protocol-version']).slice(0, 40)
        const clientSession = req.headers['mcp-session-id']
        if (clientSession) {
          const session = service.db.get<Record<string, any>>('SELECT * FROM mcp_sessions WHERE id=? AND session_id=? AND resource_id=? AND expires_at>?',
            String(clientSession), p.sessionId, r.id, new Date().toISOString())
          assert(session, 404, 'MCP 会话已过期')
          headers['mcp-session-id'] = session.upstream_id
        }
        let body: string | undefined
        if (method === 'POST') { const input = await readJson(req); headers['content-type'] = 'application/json'; body = JSON.stringify(input) }
        service.audit(p.user, 'mcp.call', r.id, 'started', ip, { method })
        await proxy(req, res, service.upstream(r.config.url), { method, headers, body: body ?? null },
          status => service.audit(p.user, 'mcp.result', r.id, status < 400 ? 'success' : 'failure', ip, { status }),
          upstream => {
            const sid = upstream.headers.get('mcp-session-id')
            if (sid) {
              const id = clientSession ? String(clientSession) : randomUUID()
              service.db.run('INSERT INTO mcp_sessions VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET upstream_id=excluded.upstream_id, expires_at=excluded.expires_at',
                id, p.sessionId, r.id, sid, new Date(Date.now() + 86400_000).toISOString())
              res.setHeader('mcp-session-id', id)
            }
            if (method === 'DELETE' && clientSession) service.db.run('DELETE FROM mcp_sessions WHERE id=? AND session_id=?', String(clientSession), p.sessionId)
          })
        return
      }
      if (path === '/api/admin/overview' && method === 'GET') { json(res, 200, service.overview(p)); return }
      if (path === '/api/admin/audits' && method === 'GET') { json(res, 200, service.audits(p, url.searchParams)); return }
      if (path === '/api/admin/audits/verify' && method === 'GET') { service.requireAudit(p); json(res, 200, service.verifyAudit()); return }
      if (path === '/api/admin/uploads' && method === 'GET') { json(res, 200, service.uploads(p, url.searchParams)); return }
      match = /^\/api\/admin\/uploads\/([^/]+)$/.exec(path)
      if (match && method === 'GET') { json(res, 200, service.uploadDetail(p, match[1]!, ip)); return }
      if (match && method === 'DELETE') { service.deleteUpload(p, match[1]!, ip); json(res, 200, { ok: true }); return }
      service.requireAdmin(p)
      if (path === '/api/admin/models/discover' && method === 'POST') { json(res, 200, await service.discoverModels(p, await readJson(req), ip)); return }
      if (path === '/api/admin/users' && method === 'GET') { json(res, 200, service.users()); return }
      if (path === '/api/admin/users' && method === 'POST') { json(res, 201, await service.saveUser(p, undefined, await readJson(req), ip)); return }
      match = /^\/api\/admin\/users\/([^/]+)(\/revoke)?$/.exec(path)
      if (match && !match[2] && method === 'PATCH') { json(res, 200, await service.saveUser(p, match[1], await readJson(req), ip)); return }
      if (match?.[2] && method === 'POST') { service.revokeSessions(p, match[1]!, ip); json(res, 200, { ok: true }); return }
      if (path === '/api/admin/groups' && method === 'GET') { json(res, 200, service.groups()); return }
      if (path === '/api/admin/groups' && method === 'POST') { json(res, 201, service.saveGroup(p, undefined, await readJson(req), ip)); return }
      match = /^\/api\/admin\/groups\/([^/]+)$/.exec(path)
      if (match && method === 'PATCH') { json(res, 200, service.saveGroup(p, match[1], await readJson(req), ip)); return }
      if (match && method === 'DELETE') { service.deleteGroup(p, match[1]!, ip); json(res, 200, { ok: true }); return }
      if (path === '/api/admin/resources' && method === 'GET') { json(res, 200, service.resources()); return }
      if (path === '/api/admin/resources' && method === 'POST') { json(res, 201, await service.saveResource(p, undefined, await readJson(req), ip)); return }
      match = /^\/api\/admin\/resources\/([^/]+)(\/artifact)?$/.exec(path)
      if (match?.[2] && method === 'PUT') { json(res, 200, service.putArtifact(p, match[1]!, await readBody(req, 32 * 1024 * 1024), ip)); return }
      if (match && !match[2] && method === 'PATCH') { json(res, 200, await service.saveResource(p, match[1], await readJson(req), ip)); return }
      if (match && method === 'DELETE') { service.deleteResource(p, match[1]!, ip); json(res, 200, { ok: true }); return }
      if (path === '/api/admin/policies' && method === 'GET') { json(res, 200, service.policies()); return }
      if (path === '/api/admin/policies' && method === 'PUT') { json(res, 200, service.savePolicy(p, await readJson(req), ip)); return }
      match = /^\/api\/admin\/policies\/(user|group)\/([^/]+)$/.exec(path)
      if (match && method === 'DELETE') { service.deletePolicy(p, match[1]!, match[2]!, ip); json(res, 200, { ok: true }); return }
      throw new HttpError(404, '接口不存在')
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500
      if (principal && status === 403) service.audit(principal.user, 'access.denied', path, 'denied', ip, { method })
      if (res.headersSent) { res.destroy(); return }
      json(res, status, { error: error instanceof HttpError ? error.message : '服务处理失败，请联系管理员', code: error instanceof HttpError ? error.code : 'INTERNAL_ERROR', requestId })
      if (!(error instanceof HttpError)) process.stderr.write('[menta-server] request failed ' + requestId + ' ' + (error instanceof Error ? error.name : 'Error') + '\n')
    }
  })
  server.requestTimeout = 30_000; server.headersTimeout = 15_000; server.keepAliveTimeout = 5000
  return server
}
async function proxy(_req: IncomingMessage, res: ServerResponse, url: string, init: RequestInit,
  completed: (status: number) => void, prepare?: (upstream: Response) => void) {
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 10 * 60_000)
  const close = () => { if (!res.writableFinished) controller.abort() }; res.once('close', close)
  let status = 502, delivered = false
  try {
    const upstream = await fetch(url, { ...init, redirect: 'error', signal: controller.signal })
    status = upstream.status
    // Provider error bodies can echo credentials or internal endpoints; do not forward them.
    if (!upstream.ok) { await upstream.body?.cancel(); throw new HttpError(status >= 500 ? 502 : status, '上游服务拒绝请求', 'UPSTREAM_ERROR') }
    prepare?.(upstream)
    const type = upstream.headers.get('content-type') ?? 'application/json'
    assert(/^(application\/json|text\/event-stream)(;|$)/i.test(type) || upstream.status === 204 || upstream.status === 202, 502, '上游响应类型无效')
    res.writeHead(status, { 'content-type': type, 'x-accel-buffering': 'no' })
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body as any), res)
    else res.end()
    delivered = true
  } finally { clearTimeout(timeout); res.off('close', close); completed(delivered || status >= 400 ? status : 502) }
}
