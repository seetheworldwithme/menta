import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
export class WebError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export function check(value: unknown, status: number, message: string): asserts value { if (!value) throw new WebError(status, message) }
export const random = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const tenantId = (server: string, user: string) => 'u-' + digest(server + '\0' + user).slice(0, 32)
export function json(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(value))
}
export async function body(req: IncomingMessage, max = 16_384): Promise<Record<string, unknown>> {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 415, '请使用 JSON 请求')
  let size = 0; const chunks: Buffer[] = []
  for await (const chunk of req) { size += chunk.length; check(size <= max, 413, '请求过大'); chunks.push(Buffer.from(chunk)) }
  try { const value = JSON.parse(Buffer.concat(chunks).toString()); check(value && typeof value === 'object' && !Array.isArray(value), 400, '请求格式无效'); return value }
  catch (e) { if (e instanceof WebError) throw e; throw new WebError(400, 'JSON 格式无效') }
}
export function security(res: ServerResponse) {
  res.setHeader('cache-control', 'no-store'); res.setHeader('referrer-policy', 'no-referrer')
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY')
}
export function fail(res: ServerResponse, e: unknown) {
  if (res.headersSent) { res.destroy(); return }
  json(res, e instanceof WebError ? e.status : 503, { error: e instanceof WebError ? e.message : '服务暂时不可用，请稍后重试' })
}
export interface Identity { id: string; username: string; name: string; role: string; mustChangePassword: boolean }
export interface Login { token: string; expiresAt: string; user: Identity }
export interface Team {
  login(username: string, password: string): Promise<Login>
  call(token: string, path: string, method?: string, data?: unknown): Promise<any>
}
export class TeamApi implements Team {
  readonly origin: string
  constructor(origin: string) { this.origin = origin }
  async call(token: string, path: string, method = 'GET', data?: unknown): Promise<any> {
    const r = await fetch(this.origin + path, { method, redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) })
    const value = await r.json() as any
    if (!r.ok) throw new WebError(r.status, String(value.error ?? '团队服务暂不可用'))
    return value
  }
  login(username: string, password: string): Promise<Login> { return this.call('', '/api/auth/login', 'POST', { username, password, kind: 'desktop', device: 'Menta Web' }) }
}
