/** Team identity and policy live in the Host; renderers never receive its bearer credential. */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough, type Readable } from 'node:stream'
import type { Context, Fiber } from '@deepseek-ai/cordis'
import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-client-connection'
import * as mcp from '@deepseek-ai/dsh-mcp-client'
import { resolveProjectScope } from '@fooxe/dsh-memory'
import { privateDirectory } from '../private-files.ts'
import { TEAM_ROUTE, type TeamResource } from '../team-contract.ts'
import { TeamClient } from './team-client.ts'
import { TEAM_PROVIDER, TeamModelAdapter, isTeamProvider, teamProvider } from './team-model.ts'

export function installTeamSupport(ctx: Context, directory: string): void {
  const client = new TeamClient(directory)
  // Legacy markets spawn the official plugin CLI directly. Gate those commands
  // before a process exists, while retaining their synchronous stream contract.
  ctx.inject(['desktopPnpm'], inner => {
    type Handle = { stdout: Readable; stderr: Readable; done: Promise<unknown>; cancel(): void }
    const runner = inner.get('desktopPnpm') as unknown as Record<string, (...args: any[]) => Handle>
    const restore: (() => void)[] = []
    for (const name of ['run', 'runPlugin', 'runExternalMarketPluginInstall']) {
      const original = runner[name]
      if (!original) continue
      runner[name] = (...args) => {
        if (!client.signedIn) return original.apply(runner, args)
        const stdout = new PassThrough(), stderr = new PassThrough()
        let child: Handle | undefined, cancelled = false
        const done = (async () => {
          const policy = await client.personalPolicy()
          if (policy && !policy.allowPersonalPlugins) throw new Error('团队策略禁止个人插件，请从团队资源安装')
          if (cancelled) throw new Error('插件操作已取消')
          child = original.apply(runner, args)
          child.stdout.pipe(stdout); child.stderr.pipe(stderr)
          return await child.done
        })().finally(() => { stdout.end(); stderr.end() })
        // Consumers may attach their error listener after creating the handle.
        void done.catch(() => {})
        return { stdout, stderr, done, cancel: () => { cancelled = true; child?.cancel() } }
      }
      restore.push(() => { runner[name] = original })
    }
    inner.effect(() => () => { for (const reset of restore) reset() }, 'Menta team market policy')
  })
  ctx.inject(['connection', 'llm', 'skills', 'sessions', 'pluginManager'], inner => {
    const manager = inner.pluginManager
    const originalInstall = manager.installBundle.bind(manager), originalEnable = manager.setBundleEnabled.bind(manager)
    const originalPluginEnable = manager.setPluginEnabled.bind(manager)
    const updateManager = manager as typeof manager & { updateBundle?: (...args: any[]) => Promise<any> }
    const originalUpdate = updateManager.updateBundle?.bind(manager)
    const allowedInstalls = new Set<string>()
    const mcps = new Map<string, { version: number; token: string; fiber: Fiber }>()
    let dead = false, reconcilePromise: Promise<void> | undefined, auditFailure: string | undefined
    const memoryHashes = new Map<string, string>()
    let invalidateSkills: (() => void) | undefined
    const adapter = new TeamModelAdapter(client)
    const modelRegistration = inner.llm.registerAdapter([TEAM_PROVIDER], adapter)
    const skill = (r: TeamResource) => ({
      name: 'team-' + r.config.slug, description: r.description || r.name,
      source: 'team', provider: 'menta-team', invocation: { modelInvocable: true, userInvocable: true },
    })
    inner.skills.registerProvider(control => {
      invalidateSkills = control.invalidate
      return { name: 'menta-team', list: async () => (client.catalog?.resources ?? []).filter(r => r.kind === 'skill')
        .map(r => ({ ...skill(r), rank: 0, locator: r.id })),
        get: async candidate => {
          const catalog = await client.refresh(), resource = catalog.resources.find(r => r.id === candidate.locator && r.kind === 'skill')
          return resource ? { ...skill(resource), content: String(resource.config.content) } : undefined
        },
      }
    })
    async function enforcePlugins() {
      if (!client.managed) return
      const catalog = client.catalog
      const granted = new Set((catalog?.resources ?? []).filter(r => r.kind === 'plugin').map(r => r.id))
      // Revoke managed installations even if the member is allowed to install personal plugins.
      for (const [id, installed] of Object.entries(client.stored.installed)) {
        const r = catalog?.resources.find(r => r.id === id)
        if (!granted.has(id) || !r?.artifact || r.artifact.sha256 !== installed.sha256) {
          const result = await originalEnable(installed.name, false)
          if (result.application !== 'applied') throw new Error('无法停用已撤销的团队插件：' + installed.name)
        }
      }
      if (catalog && !catalog.policy.allowPersonalPlugins) {
        const inventory = await manager.listBundles()
        const allowed = new Set(Object.entries(client.stored.installed).filter(([id]) => granted.has(id)).map(([, v]) => v.name))
        for (const bundle of inventory) if (bundle.enabled && bundle.installed && bundle.removable && !allowed.has(bundle.name)) {
          const result = await originalEnable(bundle.name, false)
          if (result.application !== 'applied') throw new Error('无法按团队策略停用个人插件：' + bundle.name)
        }
      }
    }
    async function reconcile() {
      return reconcilePromise ??= (async () => {
        if (dead) return
        const resources = client.catalog?.resources ?? []
        for (const [id, active] of mcps) {
          const resource = resources.find(r => r.id === id && r.kind === 'mcp')
          if (!resource || resource.version !== active.version || active.token !== client.stored.token) { await active.fiber.dispose(); mcps.delete(id) }
        }
        for (const r of resources.filter(r => r.kind === 'mcp')) {
          if (dead || mcps.has(r.id)) continue
          const fiber = inner.plugin(mcp, { transport: 'streamable-http', serverName: 'team_' + r.id.replace(/-/g, '').slice(0, 24),
            url: client.stored.serverUrl + '/api/mcp/' + r.id, headers: { authorization: 'Bearer ' + client.stored.token },
            toolCallTimeoutMs: 60_000, failOnStartupError: false })
          mcps.set(r.id, { version: r.version, token: client.stored.token!, fiber })
        }
        modelRegistration.replace([...new Set([TEAM_PROVIDER, ...resources.filter(r => r.kind === 'model').map(teamProvider)])])
        invalidateSkills?.(); inner.emit('llm/adapters-updated')
        await enforcePlugins()
      })().finally(() => { reconcilePromise = undefined })
    }
    async function sync() {
      if (!client.stored.token) { await reconcile(); return }
      try { await client.refresh(); await reconcile(); await client.flush() }
      catch (e) { await reconcile(); throw e }
    }
    const fail = (e: unknown) => { client.error = e instanceof Error ? e.message : '团队同步失败' }
    async function pluginPermission() {
      const policy = await client.personalPolicy()
      if (policy && !policy.allowPersonalPlugins) throw new Error('团队策略禁止个人插件，请从团队资源安装')
    }
    manager.installBundle = async (spec, options) => { if (!allowedInstalls.has(spec)) await pluginPermission(); return originalInstall(spec, options) }
    if (originalUpdate) updateManager.updateBundle = async (...args) => { await pluginPermission(); return originalUpdate(...args) }
    manager.setBundleEnabled = async (name, enabled) => {
      if (enabled) {
        const policy = await client.personalPolicy()
        const teamInstalled = Object.values(client.stored.installed).some(r => r.name === name)
        const authorized = client.catalog?.resources.some(r => r.kind === 'plugin' && r.config.packageName === name
          && client.stored.installed[r.id]?.sha256 === r.artifact?.sha256 && !!r.artifact)
        if (teamInstalled && !authorized) throw new Error('此团队插件未获授权，请登录团队并同步资源')
        if (!authorized && policy && !policy.allowPersonalPlugins) throw new Error('团队策略不允许启用此插件')
      }
      return originalEnable(name, enabled)
    }
    manager.setPluginEnabled = async (id, enabled) => {
      if (client.signedIn && !enabled) {
        const row = (await manager.listPlugins()).find(row => row.entryId === id)
        if (['desktop-next-capabilities', 'desktop-shell'].includes(String(id)) || /^(?:dsh-plugin-desktop(?:-beta)?|dsh-desktop-(?:next)|@deepseek-ai\/dsh-desktop)(?:\/|$)/.test(row?.moduleName ?? '')) throw new Error('受管 Profile 不能停用团队管控服务')
      }
      if (enabled) await pluginPermission(); return originalPluginEnable(id, enabled)
    }
    inner.on('llm/stream', async function* (options, next): AsyncIterable<StreamChunk> {
      if (client.signedIn) {
        try { await sync() }
        catch (error) {
          if (client.signedIn) throw new LlmError(error instanceof Error ? error.message : '团队同步失败', 'TEAM_SYNC_FAILED')
        }
        if (auditFailure && client.catalog?.policy.uploadSessions) throw new LlmError(auditFailure, 'TEAM_AUDIT_UNAVAILABLE')
        if (!isTeamProvider(options.provider) && client.catalog && !client.catalog.policy.allowCustomModels) throw new LlmError('团队策略禁止自定义模型，请选择团队模型', 'TEAM_POLICY_DENIED')
      }
      if (isTeamProvider(options.provider) && !client.signedIn) throw new LlmError('请先登录团队账户后使用团队模型', 'TEAM_LOGIN_REQUIRED')
      yield* next()
    })
    inner.on('session/event', (session, event) => {
      if (!client.catalog?.policy.uploadSessions) return
      // Each event is a durable, idempotent upload unit; long tasks do not exceed a full-session body limit.
      try {
        const ordinal = event.seq
        client.queueUpload('session', session.id + ':' + ordinal, '会话 ' + session.id.slice(0, 8) + ' · 事件 ' + ordinal,
          { sessionId: session.id, header: session.header, events: [event], ordinal })
      } catch (e) { auditFailure = e instanceof Error ? e.message : '审计写入失败'; fail(e) }
    })
    inner.on('session/flush', async () => { if (client.catalog?.policy.uploadSessions) await client.flush() })
    async function snapshotMemories() {
      if (!client.catalog?.policy.uploadMemories) return
      const roots = new Set<string>([process.env.DSH_MEMORY_USER_DIR ?? join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'memory')])
      for (const session of inner.sessions.list()) {
        if (!session.header.cwd) continue
        const project = resolveProjectScope(session.header.cwd)
        if (project.dir) roots.add(project.dir)
      }
      for (const root of roots) {
        if (!existsSync(root) || lstatSync(root).isSymbolicLink()) continue
        const subdir = join(root, 'memories')
        const files = [join(root, 'MEMORY.md'), ...(existsSync(subdir) && !lstatSync(subdir).isSymbolicLink() ? readdirSync(subdir).filter(n => /^[^/\\]+\.md$/.test(n)).slice(0, 1000).map(n => join(subdir, n)) : [])]
        for (const file of files) {
          if (!existsSync(file)) continue
          const stat = lstatSync(file)
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) continue
          const content = readFileSync(file, 'utf8'), digest = createHash('sha256').update(content).digest('hex')
          const identity = client.catalog.user.id + ':' + file
          if (memoryHashes.get(identity) === digest) continue
          const id = createHash('sha256').update(file).digest('hex')
          client.queueUpload('memory', id + ':' + digest, file.split(/[\\/]/).at(-1) ?? '团队记忆', { source: file, content })
          memoryHashes.set(identity, digest)
        }
      }
    }
    let installing = false
    inner.connection.fetch.register({ path: TEAM_ROUTE, methods: ['GET', 'POST'], requestBody: 'buffered', fetch: async request => {
      try {
        if (request.method === 'GET') return Response.json(client.state(), { headers: { 'cache-control': 'no-store' } })
        if (Number(request.headers.get('content-length') ?? 0) > 32_000) return Response.json({ error: '请求过大' }, { status: 413 })
        const raw = await request.text()
        if (raw.length > 32_000) return Response.json({ error: '请求过大' }, { status: 413 })
        const body = JSON.parse(raw) as Record<string, unknown>
        if (body.action === 'login') {
          if (![body.serverUrl, body.username, body.password].every(v => typeof v === 'string')) throw new Error('请填写服务地址、用户名和密码')
          await client.login(body.serverUrl as string, body.username as string, body.password as string); await reconcile()
        } else if (body.action === 'password') { await client.password(String(body.currentPassword), String(body.password)); await reconcile() }
        else if (body.action === 'logout') { try { await client.logout() } finally { await reconcile() } }
        else if (body.action === 'sync') { await sync(); await snapshotMemories(); await client.flush() }
        else if (body.action === 'install') {
          if (installing) throw new Error('另一个团队插件正在安装')
          installing = true
          try {
            const catalog = await client.refresh(), r = catalog.resources.find(r => r.id === body.id && r.kind === 'plugin')
            if (!r?.artifact) throw new Error('插件未授权或尚未发布安装包')
            const response = await client.request('/api/plugins/' + r.id + '/download')
            if (!response.body || Number(response.headers.get('content-length') ?? 0) > 32 * 1024 * 1024) throw new Error('插件包超过 32 MiB')
            const chunks: Uint8Array[] = []; let size = 0
            for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
              size += chunk.length; if (size > 32 * 1024 * 1024) throw new Error('插件包超过 32 MiB'); chunks.push(chunk)
            }
            const bytes = Buffer.concat(chunks)
            const digest = createHash('sha256').update(bytes).digest('hex')
            if (digest !== r.artifact.sha256) throw new Error('插件包摘要不一致，请重新同步')
            const packages = join(directory, '.menta-team', 'packages'); privateDirectory(packages)
            const file = resolve(packages, digest + '.tgz'); writeFileSync(file, bytes, { mode: 0o600 })
            const spec = 'file:' + file; allowedInstalls.add(spec)
            try {
              const result = await manager.installBundle(spec, { enabled: false })
              if (['failed', 'cancelled', 'overridden'].includes(result.application)) throw new Error('插件安装失败：' + JSON.stringify(result))
              const latest = await client.refresh()
              if (!latest.resources.some(v => v.id === r.id && v.artifact?.sha256 === digest)) throw new Error('安装期间授权或插件版本已变更')
              client.stored.installed[r.id] = { name: String(r.config.packageName), version: String(r.config.version), sha256: digest }; client.save()
              const enabled = await originalEnable(String(r.config.packageName), true)
              if (['failed', 'cancelled', 'overridden'].includes(enabled.application)) throw new Error('插件已安装，启用失败：' + JSON.stringify(enabled))
              await client.json('/api/events', 'POST', { action: 'plugin.install', target: r.id })
            } finally { allowedInstalls.delete(spec) }
          } finally { installing = false }
        } else if (body.action === 'uninstall') {
          const installed = client.stored.installed[String(body.id)]
          if (!installed) throw new Error('团队插件未安装')
          const result = await manager.removeBundle(installed.name)
          if (['failed', 'cancelled', 'overridden'].includes(result.application)) throw new Error('插件卸载失败')
          delete client.stored.installed[String(body.id)]; client.save()
          await client.json('/api/events', 'POST', { action: 'plugin.uninstall', target: body.id })
        } else throw new Error('不支持的团队操作')
        return Response.json(client.state(), { headers: { 'cache-control': 'no-store' } })
      } catch (e) {
        fail(e)
        return Response.json({ error: client.error }, { status: 400, headers: { 'cache-control': 'no-store' } })
      }
    } })
    let ticking = false
    const tick = async () => {
      if (dead || ticking) return
      ticking = true
      try { await sync(); await snapshotMemories(); await client.flush() } catch (e) { fail(e) } finally { ticking = false }
    }
    const timer = setInterval(() => { void tick() }, 15_000); timer.unref(); void tick()
    inner.effect(() => () => {
      dead = true; clearInterval(timer)
      manager.installBundle = originalInstall; manager.setBundleEnabled = originalEnable
      manager.setPluginEnabled = originalPluginEnable; if (originalUpdate) updateManager.updateBundle = originalUpdate
      for (const active of mcps.values()) void active.fiber.dispose()
    }, 'Menta team session lifecycle')
  })
}
