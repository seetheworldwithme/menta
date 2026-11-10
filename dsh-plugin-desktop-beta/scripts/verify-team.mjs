/** Real upstream Host + temporary team server; no Electron UI or live user data. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DesktopHostProcess } from '../lib/host-process.js'
import { NextProfiles } from '../lib/profiles.js'
import { Database } from '../../menta-server/src/database.ts'
import { TeamService } from '../../menta-server/src/service.ts'
import { createTeamServer } from '../../menta-server/src/server.ts'

const root = fileURLToPath(new URL('..', import.meta.url)), home = mkdtempSync(join(tmpdir(), 'menta-team-host-'))
const db = new Database(':memory:'), password = 'Smoke-Only-Password-2026'
const service = new TeamService(db, 'ac'.repeat(32), { allowHttp: true })
const backend = createTeamServer(service, { publicUrl: 'http://127.0.0.1:4317' })
let calls = 0, personalCalls = 0, host
const upstream = createServer(async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk)
  if (req.url === '/personal/v1/messages') {
    assert.equal(req.headers['x-api-key'], 'smoke-personal-key')
    assert.equal(JSON.parse(Buffer.concat(chunks).toString()).model, 'deepseek-flash'); personalCalls++
    const events = [
      { type: 'message_start', message: { id: 'personal-reply', type: 'message', role: 'assistant', model: 'deepseek-flash', content: [], stop_reason: null, usage: { input_tokens: 4, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Personal model connected' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 4 } },
      { type: 'message_stop' },
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(events.map(event => 'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n').join('')); return
  }
  if (req.url === '/mcp') {
    assert.equal(req.headers.authorization, 'Bearer smoke-mcp-key')
    if (req.method !== 'POST') { res.writeHead(405); res.end(); return }
    const input = JSON.parse(Buffer.concat(chunks).toString())
    if (input.id === undefined) { res.writeHead(202); res.end(); return }
    const result = input.method === 'initialize' ? { protocolVersion: input.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'team-smoke', version: '1.0.0' } }
      : input.method === 'tools/list' ? { tools: [{ name: 'echo', description: 'Local smoke tool', inputSchema: { type: 'object', properties: {} } }] }
      : { content: [{ type: 'text', text: 'Team MCP connected' }] }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jsonrpc: '2.0', id: input.id, result })); return
  }
  const body = JSON.parse(Buffer.concat(chunks).toString())
  assert.equal(req.headers.authorization, 'Bearer smoke-private-key')
  assert.equal(body.model, 'fixture-model'); calls++
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  res.end('data: {"choices":[{"delta":{"content":"Team model connected"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
})
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const close = server => new Promise(resolve => server.close(resolve))
try {
  await listen(backend); await listen(upstream)
  const serverUrl = 'http://127.0.0.1:' + backend.address().port
  await service.bootstrap('owner', password, 'Host smoke', 'Host smoke team')
  const principal = service.authenticate((await service.login({ username: 'owner', password, kind: 'desktop' }, '')).token)
  service.savePolicy(principal, { value: { allowPersonalPlugins: true } }, '')
  const skill = await service.saveResource(principal, undefined, { kind: 'skill', name: '发布检查', config: { slug: 'release-check', content: 'Check release evidence.' }, grants: { everyone: true } }, '')
  const model = await service.saveResource(principal, undefined, { kind: 'model', name: 'Fixture model', config: { baseUrl: 'http://127.0.0.1:' + upstream.address().port + '/v1', model: 'fixture-model' }, secret: 'smoke-private-key', grants: { everyone: true } }, '')
  const mcp = await service.saveResource(principal, undefined, { kind: 'mcp', name: 'Fixture MCP', config: { serverName: 'fixture', url: 'http://127.0.0.1:' + upstream.address().port + '/mcp' }, secret: 'smoke-mcp-key', grants: { everyone: true } }, '')
  const toolName = 'mcp__team_' + mcp.id.replace(/-/g, '').slice(0, 24) + '__echo'
  const plugin = await service.saveResource(principal, undefined, { kind: 'plugin', name: 'Host probe', config: { packageName: 'menta-team-host-probe', version: '1.0.0' }, grants: { everyone: true } }, '')
  const source = join(home, 'artifact', 'package'); mkdirSync(source, { recursive: true })
  writeFileSync(join(source, 'package.json'), JSON.stringify({ name: 'menta-team-host-probe', version: '1.0.0', type: 'module', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
  writeFileSync(join(source, 'cordis.patch.yml'), '- insert:\n    - id: team-host-probe\n      name: ./probe.js\n')
  writeFileSync(join(source, 'probe.js'), `export const inject = ['connection', 'llm', 'skills', 'sessions', 'tools'];
export function apply(ctx) {
  ctx.connection.fetch.register({ path: '/api/team-host-probe', methods: ['POST'], requestBody: 'buffered', fetch: async request => {
    try {
      const body = await request.json();
      if (body.action === 'inspect') return Response.json({ models: await ctx.llm.listModels('menta-team'), skills: await ctx.skills.list(), hasMcp: !!ctx.tools.get(body.toolName) });
      if (body.action === 'mcp') return Response.json(await ctx.tools.get(body.toolName).execute({}, { signal: new AbortController().signal }));
      const session = ctx.sessions.create(); session.append('turn/start', { turn: 0 });
      const chunks = []; for await (const chunk of ctx.llm.stream({ provider: body.provider, model: body.model, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }] })) chunks.push(chunk);
      return Response.json({ chunks, sessionId: session.id });
    } catch (error) { return Response.json({ error: error.message }, { status: 400 }); }
  } });
}`)
  const artifact = join(home, 'probe.tgz')
  execFileSync('tar', ['--format=ustar', '-czf', artifact, '-C', join(home, 'artifact'), 'package'], { env: { ...process.env, COPYFILE_DISABLE: '1' } })
  service.putArtifact(principal, plugin.id, readFileSync(artifact), '')
  const personalSource = join(home, 'personal-artifact', 'package'); mkdirSync(personalSource, { recursive: true })
  writeFileSync(join(personalSource, 'package.json'), JSON.stringify({ name: 'menta-personal-host-probe', version: '1.0.0', type: 'module', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
  writeFileSync(join(personalSource, 'cordis.patch.yml'), '- insert:\n    - id: personal-host-probe\n      name: ./probe.js\n')
  writeFileSync(join(personalSource, 'probe.js'), readFileSync(join(source, 'probe.js'), 'utf8').replace('/api/team-host-probe', '/api/personal-host-probe'))
  const personalArtifact = join(home, 'personal-probe.tgz')
  execFileSync('tar', ['--format=ustar', '-czf', personalArtifact, '-C', join(home, 'personal-artifact'), 'package'], { env: { ...process.env, COPYFILE_DISABLE: '1' } })
  const profiles = new NextProfiles(home), directory = profiles.ensure('desktop')
  profiles.setFeatures('desktop', { remoteControl: false, market: false, dshMarket: false })
  host = new DesktopHostProcess(process.execPath, root, directory, undefined, {
    ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1', MENTA_SERVER_URL: serverUrl, MENTA_TEAM_REQUIRED: '1',
    DEEPSEEK_API_KEY: 'smoke-personal-key', DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + upstream.address().port + '/personal',
  }, undefined, undefined, undefined, join(root, 'scripts', 'fixtures', 'isolated-user-host.mjs'))
  const ready = await host.start(), origin = new URL(ready.url).origin
  const landing = await fetch(ready.url, { redirect: 'manual' }), cookie = landing.headers.get('set-cookie')?.split(';')[0]
  await landing.body?.cancel(); assert.ok(cookie)
  const request = async (path, body) => {
    const response = await fetch(origin + path, { method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90_000) })
    const value = await response.json(); return { status: response.status, value }
  }
  const team = body => request('/api/menta-team', body)
  assert.equal((await team()).value.managed, true)
  assert.equal((await team()).value.signedIn, false)
  const personalInstall = await request('/api/pluginManager/installBundle', { type: 'client-request', rpcId: crypto.randomUUID(), method: 'pluginManager/installBundle', payload: { args: { spec: 'file:' + personalArtifact } } })
  assert.equal(personalInstall.value.result.ok, true, JSON.stringify(personalInstall))
  assert.equal(personalInstall.value.result.value.application, 'applied', JSON.stringify(personalInstall))
  const personal = () => request('/api/personal-host-probe', { provider: 'deepseek-official', model: 'deepseek-flash' })
  const beforeLogin = await personal()
  assert.equal(beforeLogin.status, 200, JSON.stringify(beforeLogin))
  assert.ok(beforeLogin.value.chunks.some(r => r.type === 'text-delta' && r.text === 'Personal model connected'))
  assert.equal(personalCalls, 1)
  assert.equal(service.uploads(principal, new URLSearchParams()).total, 0, 'Personal sessions must not be uploaded before team login')
  const login = await team({ action: 'login', serverUrl, username: 'owner', password })
  assert.equal(login.status, 200, JSON.stringify(login)); assert.equal(login.value.catalog.resources.length, 4)
  assert.ok(!JSON.stringify(login.value).includes('smoke-private-key')); assert.equal(login.value.token, undefined)
  const installed = await team({ action: 'install', id: plugin.id })
  assert.equal(installed.status, 200, JSON.stringify(installed))
  let inspected
  for (let i = 0; i < 50; i++) {
    inspected = await request('/api/team-host-probe', { action: 'inspect', toolName })
    if (inspected.value.hasMcp) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(inspected.value.hasMcp, true, 'Team MCP must register in the real tool directory')
  const called = await request('/api/team-host-probe', { action: 'mcp', toolName })
  assert.equal(called.status, 200, JSON.stringify(called)); assert.ok(JSON.stringify(called.value).includes('Team MCP connected'))
  assert.equal(inspected.status, 200, JSON.stringify(inspected))
  assert.ok(inspected.value.models.some(r => r.id === model.id && r.name === 'fixture-model'))
  assert.ok(inspected.value.skills.some(r => r.name === 'team-release-check'))
  const generated = await request('/api/team-host-probe', { provider: 'menta-team', model: model.id })
  assert.equal(generated.status, 200, JSON.stringify(generated))
  assert.ok(generated.value.chunks.some(r => r.type === 'text-delta' && r.text === 'Team model connected'), JSON.stringify(generated))
  assert.equal(calls, 1)
  const denied = await request('/api/team-host-probe', { provider: 'deepseek', model: 'deepseek-chat' })
  assert.equal(denied.status, 400); assert.match(denied.value.error, /团队策略/)
  await team({ action: 'sync' })
  assert.ok(service.uploads(principal, new URLSearchParams()).total > 0, 'Actual SessionStore events must reach audit storage')
  service.deleteResource(principal, skill.id, '')
  await team({ action: 'sync' })
  assert.ok(!(await request('/api/team-host-probe', { action: 'inspect' })).value.skills.some(r => r.name === 'team-release-check'))
  service.deleteResource(principal, mcp.id, '')
  await team({ action: 'sync' })
  assert.equal((await request('/api/team-host-probe', { action: 'inspect', toolName })).value.hasMcp, false)
  service.deleteResource(principal, plugin.id, '')
  assert.equal((await team({ action: 'sync' })).status, 200)
  const revoked = await fetch(origin + '/api/team-host-probe', { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: '{}' })
  assert.equal(revoked.status, 404, 'Revoked plugin must unload its actual Host route'); await revoked.body?.cancel()
  assert.equal((await team({ action: 'logout' })).status, 200)
  assert.equal((await team()).value.managed, true)
  const uploadsBeforePersonalUse = service.uploads(principal, new URLSearchParams()).total
  const afterLogout = await personal()
  assert.equal(afterLogout.status, 200, JSON.stringify(afterLogout)); assert.equal(personalCalls, 2)
  const signedOut = await request('/api/personal-host-probe', { action: 'inspect', toolName })
  assert.deepEqual(signedOut.value.models, []); assert.equal(signedOut.value.hasMcp, false)
  assert.ok(!signedOut.value.skills.some(r => r.name === 'team-release-check'))
  const teamDenied = await request('/api/personal-host-probe', { provider: 'menta-team', model: model.id })
  assert.equal(teamDenied.status, 400); assert.match(teamDenied.value.error, /登录团队/)
  await team({ action: 'sync' })
  assert.equal(service.uploads(principal, new URLSearchParams()).total, uploadsBeforePersonalUse, 'Signed-out personal sessions must stay local')
  assert.equal(service.verifyAudit().valid, true)
  console.log('verify-team: signed-out personal API-key model/plugin use, login policy, team model/Skill/MCP/plugin authorization and revocation, session uploads, and personal use without uploads after logout passed')
} finally {
  if (host) await host.stop(true)
  await close(backend); await close(upstream); db.close(); rmSync(home, { recursive: true, force: true })
}
