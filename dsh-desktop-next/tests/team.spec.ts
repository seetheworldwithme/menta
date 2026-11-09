import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { Context } from '@deepseek-ai/cordis'
import { expect, it, vi } from 'vitest'
const { Database } = await import(new URL('../../menta-server/src/database.ts', import.meta.url).href)
const { TeamService } = await import(new URL('../../menta-server/src/service.ts', import.meta.url).href)
const { createTeamServer } = await import(new URL('../../menta-server/src/server.ts', import.meta.url).href)
import { TeamClient, teamServerUrl } from '../src/host/team-client.ts'
import { parseTeamStream, TeamModelAdapter } from '../src/host/team-model.ts'
import { installTeamSupport } from '../src/host/team.ts'

const password = 'Team-Test-Password-2026'
async function backend() {
  const dir = mkdtempSync(join(tmpdir(), 'menta-desktop-team-')), db = new Database(':memory:')
  const service = new TeamService(db, 'ab'.repeat(32), { allowHttp: true })
  await service.bootstrap('owner@example.com', password, '所有者', '测试团队')
  const login = await service.login({ email: 'owner@example.com', password, kind: 'desktop' }, 'test')
  const principal = service.authenticate(login.token)
  const server = createTeamServer(service, { publicUrl: 'http://127.0.0.1:4317' })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const url = 'http://127.0.0.1:' + (server.address() as any).port
  return { dir, db, service, principal, url, close: async () => { await new Promise<void>(r => server.close(() => r())); db.close(); rmSync(dir, { recursive: true, force: true }) } }
}
it('keeps desktop credentials out of renderer state; retains enrollment and retries a durable audit outbox', async () => {
  const f = await backend()
  try {
    const client = new TeamClient(f.dir)
    await client.login(f.url, 'owner@example.com', password)
    expect(JSON.stringify(client.state())).not.toContain(client.stored.token!)
    client.queueUpload('session', 's:0', '会话', { sessionId: 's', events: [{ type: 'message', apiKey: 'test-private-key' }] })
    const queued = readdirSync(client.queueDirectory)[0]!
    expect(readFileSync(join(client.queueDirectory, queued), 'utf8')).not.toContain('test-private-key')
    const restored = new TeamClient(f.dir)
    await restored.refresh(); await restored.flush()
    expect(restored.state().pendingUploads).toBe(0)
    expect(f.service.uploads(f.principal, new URLSearchParams()).total).toBe(1)
    await restored.logout()
    expect(restored.managed).toBe(true); expect(restored.state().signedIn).toBe(false)
    await expect(restored.login('http://localhost:3', 'owner@example.com', password)).rejects.toThrow('已加入团队')
    expect(() => teamServerUrl('http://example.com')).toThrow('HTTPS')
    expect(() => teamServerUrl('https://user:password@example.com')).toThrow('凭证')
  } finally { await f.close() }
})
it('purges unsent collection after a fresh no-collection policy and never attributes another account data', async () => {
  const f = await backend()
  try {
    const client = new TeamClient(f.dir); await client.login(f.url, 'owner@example.com', password)
    client.queueUpload('session', 's:0', '会话', { events: [] })
    f.service.savePolicy(f.principal, { value: { uploadSessions: false } }, 'test')
    await client.refresh(); await client.flush()
    expect(client.state().pendingUploads).toBe(0)
    expect(f.service.uploads(f.principal, new URLSearchParams()).total).toBe(0)
  } finally { await f.close() }
})
it('assembles text, reasoning, tool arguments and usage across split SSE frames; rejects truncation', async () => {
  const content = [
    { choices: [{ delta: { reasoning_content: '检查' } }] },
    { choices: [{ delta: { content: '你好' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-1', function: { name: 'lookup', arguments: '{"id":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '1}' } }] }, finish_reason: 'tool_calls' }] },
    { choices: [], usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 } },
  ].map(v => 'data: ' + JSON.stringify(v) + '\r\n\r\n').join('') + 'data: [DONE]\r\n\r\n'
  const bytes = new TextEncoder().encode(content)
  const response = new Response(new ReadableStream({ start(controller) { for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7)); controller.close() } }))
  const chunks = []; for await (const c of parseTeamStream(response)) chunks.push(c)
  expect(chunks.find(c => c.type === 'block-end' && c.block.type === 'tool-call')).toMatchObject({ block: { arguments: '{"id":1}', name: 'lookup' } })
  expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
  expect(chunks.at(-2)).toEqual({ type: 'usage', usage: { inputTokens: 8, outputTokens: 4, totalTokens: 12 } })
  await expect((async () => { for await (const _ of parseTeamStream(new Response('data: {"choices":[]}\n\n'))) { /* drain */ } })()).rejects.toThrow('提前中断')
})
it('mounts Host routes and shared skills; blocks unapproved model and plugin calls and revokes resources', async () => {
  const f = await backend(), ctx = new Context()
  vi.stubEnv('MENTA_SERVER_URL', f.url); vi.stubEnv('MENTA_TEAM_REQUIRED', '1')
  let route: any, skillProvider: any, adapter: TeamModelAdapter | undefined
  const install = vi.fn(async (..._args: unknown[]) => ({ application: 'applied', changed: true, stage: 'install', target: 'fixture' }))
  const enable = vi.fn(async (..._args: unknown[]) => ({ application: 'applied', changed: true, stage: 'enable', target: 'fixture' }))
  const manager = { installBundle: install, setBundleEnabled: enable, setPluginEnabled: enable, updateBundle: install,
    removeBundle: install, listBundles: async () => [], listPlugins: async () => [] }
  const spawn = vi.fn(() => ({ stdout: new PassThrough(), stderr: new PassThrough(), done: Promise.resolve({ exitCode: 0 }), cancel() {} }))
  const runner = { run: spawn, runPlugin: spawn }
  try {
    ctx.provide('connection', { fetch: { register: (r: any) => { route = r } } } as any)
    ctx.provide('llm', { registerAdapter: (_: unknown, value: TeamModelAdapter) => { adapter = value } } as any)
    ctx.provide('skills', { registerProvider: (create: any) => { skillProvider = create({ invalidate() {}, signal: new AbortController().signal }) } } as any)
    ctx.provide('sessions', { list: () => [] } as any)
    ctx.provide('pluginManager', manager as any)
    ctx.provide('desktopPnpm', runner as any)
    const resource = await f.service.saveResource(f.principal, undefined, { kind: 'skill', name: '发布检查', config: { slug: 'release', content: '检查回滚材料' }, grants: { everyone: true } }, '')
    await ctx.plugin(inner => installTeamSupport(inner, f.dir))
    await vi.waitFor(() => expect(route).toBeDefined())
    const response = await route.fetch(new Request(f.url, { method: 'POST', body: JSON.stringify({ action: 'login', serverUrl: f.url, email: 'owner@example.com', password }) }))
    expect(response.status).toBe(200)
    expect(JSON.stringify(await response.json())).not.toContain('"token"')
    const skills = await skillProvider.list(); expect(skills[0].name).toBe('team-release')
    expect((await skillProvider.get(skills[0])).content).toBe('检查回滚材料')
    expect(await adapter!.listModels('menta-team')).toEqual([])
    await expect(manager.installBundle('unapproved-plugin' as never)).rejects.toThrow('团队策略')
    await expect(runner.runPlugin().done).rejects.toThrow('团队策略')
    expect(spawn).not.toHaveBeenCalled()
    await expect((async () => {
      const stream = ctx.waterfall({} as any, 'llm/stream', { provider: 'personal', model: 'm', messages: [] }, async function* () { yield { type: 'finish', reason: { kind: 'stop' } } as any })
      for await (const _ of stream as AsyncIterable<unknown>) { /* policy must reject before dispatch */ }
    })()).rejects.toThrow('团队策略禁止自定义模型')
    f.service.deleteResource(f.principal, resource.id, '')
    expect(await skillProvider.get(skills[0])).toBeUndefined()
    const logout = await route.fetch(new Request(f.url, { method: 'POST', body: JSON.stringify({ action: 'logout' }) }))
    expect(logout.status).toBe(200)
    await expect(manager.installBundle('unapproved-plugin' as never)).rejects.toThrow('登录')
  } finally { await ctx.fiber.dispose(); vi.unstubAllEnvs(); await f.close() }
})
it('does not restore an old catalog or clear a new login when an earlier request finishes late', async () => {
  const f = await backend()
  try {
    const client = new TeamClient(f.dir); await client.login(f.url, 'owner@example.com', password)
    const original = globalThis.fetch, oldToken = client.stored.token
    let release!: (response: Response) => void
    const delayed = new Promise<Response>(resolve => { release = resolve })
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => String(url).endsWith('/api/catalog') && (init?.headers as any)?.authorization === 'Bearer ' + oldToken ? delayed : original(url, init))
    const stale = client.refresh(); const rejected = expect(stale).rejects.toThrow()
    await client.login(f.url, 'owner@example.com', password)
    const freshToken = client.stored.token
    release(Response.json({ error: 'old login revoked' }, { status: 401 }))
    await rejected
    expect(client.stored.token).toBe(freshToken)
    expect(client.catalog?.user.id).toBe(f.principal.user.id)
    spy.mockRestore()
  } finally { vi.restoreAllMocks(); await f.close() }
})
