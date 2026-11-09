import { MentaError, type GraphNode, type Task } from '../domain/model.ts'
import { assertInScope, type ExplorationWorkbench } from '../workbench.ts'
import type { MentaDriverConfig } from './menta-driver.ts'

export interface HttpInput { url: string; method: string; headers?: { name: string; value: string }[]; body?: string; bodyBase64?: string }
/** Explicit requests only: no automatic redirects, shared cookie jar or hidden cross-origin credentials. */
export async function requestEvidence(workbench: ExplorationWorkbench, task: Task, intent: GraphNode, input: HttpInput, source: string, signal: AbortSignal, config: MentaDriverConfig): Promise<string> {
  const method = input.method.toUpperCase()
  if (!['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new MentaError('METHOD_DENIED', '不支持此 HTTP 方法')
  if (input.body !== undefined && input.bodyBase64 !== undefined) throw new MentaError('INVALID_BODY', 'body 与 bodyBase64 只能选择一个')
  if (input.bodyBase64 !== undefined && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(input.bodyBase64)) throw new MentaError('INVALID_BODY', 'bodyBase64 必须使用标准 Base64')
  const requestBody = input.bodyBase64 !== undefined ? Buffer.from(input.bodyBase64, 'base64') : input.body !== undefined ? Buffer.from(input.body) : undefined
  if (requestBody && (['GET', 'HEAD'].includes(method) || requestBody.length > 131072)) throw new MentaError('INVALID_BODY', 'GET/HEAD 不接受正文，其他请求正文上限 128 KiB')
  if ((input.headers?.length ?? 0) > 100) throw new MentaError('INVALID_HEADERS', '请求头数量超过上限')
  const headers = new Headers({ accept: '*/*' })
  for (const header of input.headers ?? []) {
    if (header.name.length + header.value.length > 16384 || /[\r\n]/u.test(header.name + header.value)) throw new MentaError('INVALID_HEADERS', '请求头无效或过长')
    if (/^(host|content-length|connection|transfer-encoding|upgrade)$/iu.test(header.name)) throw new MentaError('INVALID_HEADERS', '传输层请求头由 HTTP 客户端管理')
    headers.set(header.name, header.value)
  }
  const current = workbench.store.get(task.id)
  if (current.epoch !== task.epoch || current.status !== 'running') throw new MentaError('STALE_RUN', '任务执行已变更')
  const url = assertInScope(current, input.url), started = Date.now()
  const response = await fetch(url, { headers, method, body: requestBody, redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(config.requestTimeoutMs)]) })
  const reader = response.body?.getReader(), chunks: Uint8Array[] = []
  let bytes = 0, truncated = false
  if (reader) {
    try {
      for (;;) {
        const item = await reader.read(); if (item.done) break
        const remaining = config.maxResponseBytes - bytes
        chunks.push(item.value.subarray(0, Math.max(0, remaining))); bytes += Math.min(item.value.byteLength, Math.max(0, remaining))
        if (item.value.byteLength > remaining) { truncated = true; await reader.cancel(); break }
      }
    } finally { reader.releaseLock() }
  }
  const body = Buffer.concat(chunks)
  const packet = { format: 'menta-http-v2', requestHeaders: [...headers], requestBodyBase64: requestBody?.toString('base64'), capturedAt: started, durationMs: Date.now() - started,
    statusText: response.statusText, url: url.href, method, status: response.status, headers: [...response.headers], bodyBase64: body.toString('base64'), truncated }
  const evidenceId = await workbench.attach(task.id, { name: `${method} ${url.pathname} · ${response.status}`.slice(0, 200), mime: 'application/json', content: Buffer.from(JSON.stringify(packet)).toString('base64'), source }, task.epoch)
  const assetId = await workbench.asset(task.id, url.href, url.hostname, task.epoch)
  return JSON.stringify({ status: response.status, headers: packet.headers, body: body.toString('utf8').slice(0, 16000), truncated, toolPreviewTruncated: body.toString('utf8').length > 16000, capturedBytes: body.length, evidenceId, assetId, intentId: intent.id })
}
