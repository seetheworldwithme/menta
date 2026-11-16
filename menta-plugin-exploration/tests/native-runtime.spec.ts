import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import UserApproval from '@deepseek-ai/dsh-user-approval'
import DefaultModel from '@deepseek-ai/dsh-agent-default-model'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjections from '@deepseek-ai/dsh-session-projection'
import SessionProjectionCache from '@deepseek-ai/dsh-session-projection-cache'
import { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { newTask, taskSessions } from '../src/domain/model.ts'
import { DomainTaskStore, explorationDomain } from '../src/domain/store.ts'
import { ExplorationWorkbench } from '../src/workbench.ts'
import * as MentaPlugin from '../src/index.ts'
import { FixtureModel } from './fixtures/model.ts'

describe('published native Menta integration', () => {
  it('drives real Menta Agents, scoped tools and persistent Sessions using a deterministic model fixture', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-menta-exploration-native-'))
    const ctx = new Context(); let workbench: ExplorationWorkbench | undefined
    const events: SessionEvent[] = []
    let nativeExecutions = 0, nativeApprovals = 0
    try {
      await ctx.plugin(LlmRuntime)
      await ctx.plugin(SessionStore)
      await ctx.plugin(SessionProjections)
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      ctx.tools.register(defineTool({ name: 'bash', description: 'Owned inert approval fixture', parameters: {},
        output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
        execute: async () => { nativeExecutions++; return 'This must remain blocked by approval' } }))
      await ctx.plugin(UserApproval, { policy: 'ask' })
      ctx.on('tools/pre-execute', async (exec, next) => exec.name === 'bash' ? { kind: 'ask', reason: 'Owned native tool approval fixture' } : next())
      ctx.on('approval/request', async () => { nativeApprovals++; return 'rejected' })
      await ctx.plugin(NativeExecutor)
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
      await ctx.plugin(DefaultModel, { provider: 'menta-exploration-fixture', model: 'fixture' })
      const adapter = new FixtureModel(); adapter.nativeProbe = true; ctx.llm.registerAdapter(['menta-exploration-fixture'], adapter)
      await ctx.plugin(AgentLoop, { agents: [] })
      ctx.on('session/event', (_session, event) => { events.push(event) })
      await ctx.plugin(Storage)
      await ctx.plugin(StorageJson, { root: join(root, 'domain') })
      await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      await ctx.plugin(SessionProjectionCache, { writeEveryEvents: 100, writeIntervalMs: 1000 })
      // This log and cache were produced before the ownership projection was registered.
      const legacy = newTask({ title: 'Legacy navigation', description: 'Existing session', goals: ['A goal'], cwd: root, scope: [] })
      legacy.round = 1
      const oldStore = new DomainTaskStore(await ctx.storageDomain.open(explorationDomain))
      await oldStore.put(legacy); await oldStore.close()
      const oldAgent = await ctx.agents.create({ sessionId: SessionId(legacy.plannerSessionId), meta: { cwd: root },
        agentOptions: ctx.agentDefaultModel.currentSelection(), setup: async scope => { await scope.plugin(NativeExecutor); scope.tools.restrict({ allow: [] }) } })
      oldAgent.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Historical task context' }], source: { kind: 'menta-exploration', taskId: legacy.id, role: 'planner' } }))
      await oldAgent.agent.whenIdle(); await ctx.sessions.flush(oldAgent.agent.session)
      const legacyHeader = oldAgent.agent.session.header
      await ctx.sessionProjectionCache.write(oldAgent.agent.session); await oldAgent.dispose()
      expect(ctx.sessionProjectionCache.cachedSnapshot(legacyHeader)?.values.navigationOwner).toBeUndefined()
      const plugin = ctx.plugin(MentaPlugin, { workerConcurrency: 2, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 1024, questionTimeoutMs: 1000,
        maxAgentSteps: 10, requireNetworkApproval: true, maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      await plugin
      workbench = ctx.mentaExploration
      for (let attempts = 0; attempts < 20 && !ctx.sessionProjectionCache.cachedSnapshot(legacyHeader)?.values.navigationOwner; attempts++) await new Promise(resolve => setTimeout(resolve, 10))
      expect(ctx.sessionProjectionCache.cachedSnapshot(legacyHeader)?.values.navigationOwner).toEqual({ panelId: 'menta-exploration', taskId: legacy.id, role: 'planner' })
      const store = workbench.store
      const task = newTask({ title: 'Native Menta fixture', description: 'Verify two deterministic properties', goals: ['Both fixture properties observed'], cwd: root, scope: [] })
      await store.put(task)
      await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
      const result = store.get(task.id)
      expect(result.error).toBeUndefined()
      expect(result.status).toBe('completed')
      expect(result.nodes.filter(node => node.kind === 'fact')).toHaveLength(2)
      expect(events.some(event => event.type === 'tool/result')).toBe(true)
      expect(events.some(event => event.type === 'agent/inbox/spliced')).toBe(true)
      expect(adapter.requests.length).toBeGreaterThan(4)
      const toolSets = adapter.requests.map(request => request.tools?.map(tool => tool.name) ?? [])
      expect(toolSets.some(names => names.includes('menta_add_intent'))).toBe(true)
      expect(toolSets.some(names => names.includes('menta_record_fact'))).toBe(true)
      expect(toolSets.every(names => !(names.includes('menta_add_intent') && names.includes('menta_record_fact')))).toBe(true)
      expect(toolSets.some(names => names.includes('bash') && names.includes('menta_record_fact'))).toBe(true)
      expect(toolSets.filter(names => names.includes('menta_add_intent')).every(names => !names.includes('bash'))).toBe(true)
      expect(nativeExecutions).toBe(0); expect(nativeApprovals).toBe(2)
      expect(result.evidence).toHaveLength(2)
      expect(JSON.parse(Buffer.from(result.evidence[0]!.content, 'base64').toString())).toMatchObject({ call: { name: 'bash' }, result: { isError: true } })
      const beforeQuestion = store.get(task.id)
      adapter.readOnlyDelayMs = 100
      await workbench.question(task.id, 'Which observations were recorded?')
      await expect.poll(() => workbench!.questionRows(task.id).at(-1)).toMatchObject({ status: 'running', answer: expect.stringContaining('Read-only fixture') })
      await workbench.waitQuestion(task.id)
      const answer = workbench.questionRows(task.id).at(-1)!
      adapter.readOnlyDelayMs = 0
      expect(answer.answer).toContain('Read-only fixture answer')
      expect(store.get(task.id).nodes).toEqual(beforeQuestion.nodes)
      expect(store.get(task.id).epoch).toBe(beforeQuestion.epoch)
      await store.change(task.id, draft => { draft.round = 20 })
      const digestId = await workbench.compact(task.id)
      expect(store.get(task.id).nodes.find(node => node.id === digestId)?.members?.length).toBeGreaterThanOrEqual(2)
      expect(adapter.requests.slice(-2).every(request => !request.tools?.length)).toBe(true)
      expect((await readdir(join(root, 'sessions'), { recursive: true })).some(name => name.endsWith('.jsonl'))).toBe(true)
      expect(ctx.agents.list()).toHaveLength(0)
      const records = taskSessions(store.get(task.id))
      expect(records.filter(session => session.role === 'worker')).toHaveLength(2)
      expect(records.some(session => session.role === 'summary')).toBe(true)
      const firstPage = await workbench.execute({ action: 'session', taskId: task.id, sessionId: task.plannerSessionId, offset: 0, limit: 10 })
      expect(firstPage).toMatchObject({ sessionId: task.plannerSessionId, nextOffset: 10, hasMore: true })
      expect(await workbench.execute({ action: 'session', taskId: task.id, sessionId: task.plannerSessionId, offset: 10, limit: 100 })).toHaveProperty('entries')
      const other = newTask({ title: 'Other task', description: 'Independent task', goals: ['A goal'], cwd: root, scope: [] })
      await store.put(other)
      await expect(workbench.execute({ action: 'session', taskId: other.id, sessionId: task.plannerSessionId, offset: 0, limit: 10 })).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' })
      // whenIdle() resolves even after a failed turn: retain the structured failure from its log.
      adapter.beforeRequest = async () => { throw new LlmError('Owned provider refused request', 'AUTH', { status: 401 }) }
      await workbench.runner.start(other.id); await workbench.runner.wait(other.id)
      const failed = store.get(other.id)
      expect(failed.status).toBe('failed')
      expect(failed.error).toContain('认证失败')
      expect(failed.error).toContain('Owned provider refused request · AUTH · 401')
      expect(failed.error).toContain(failed.plannerSessionId)
      const failureLog = await workbench.execute({ action: 'session', taskId: other.id, sessionId: failed.plannerSessionId, offset: 0, limit: 100 })
      expect(JSON.stringify(failureLog)).toContain('Owned provider refused request')
      expect(ctx.agents.list()).toHaveLength(0)
      adapter.beforeRequest = undefined
      await workbench.runner.start(other.id); await workbench.runner.wait(other.id)
      expect(store.get(other.id)).toMatchObject({ status: 'completed', error: undefined })
      await plugin.dispose(); workbench = undefined
      const reopened = new DomainTaskStore(await ctx.storageDomain.open(explorationDomain))
      expect(reopened.get(task.id).status).toBe('completed')
      expect(reopened.get(task.id).nodes.filter(node => node.kind === 'fact')).toHaveLength(2)
      await reopened.close()
    } finally { await workbench?.close(); await ctx.fiber.dispose(); await rm(root, { recursive: true, force: true }) }
  })
  it.each([undefined, true, false])('runs scoped HTTP without per-request approval (legacy setting=%s)', async legacySetting => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-menta-exploration-approval-'))
    const ctx = new Context(); let workbench: ExplorationWorkbench | undefined
    let received = 0; let approvals = 0
    const server = createServer((_request, response) => { received++; response.end(`Owned deterministic HTTP fixture ${received}`) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing HTTP fixture address')
    const origin = `http://127.0.0.1:${address.port}`
    try {
      await ctx.plugin(LlmRuntime); await ctx.plugin(SessionStore); await ctx.plugin(SessionProjections)
      await ctx.plugin(SystemPrompt); await ctx.plugin(ToolRuntime); await ctx.plugin(NativeExecutor); await ctx.plugin(AgentRegistry)
      await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
      await ctx.plugin(DefaultModel, { provider: 'menta-exploration-fixture', model: 'fixture' })
      await ctx.plugin(UserApproval, { policy: 'ask' })
      ctx.on('approval/request', async () => { approvals++; return 'rejected' })
      ctx.llm.registerAdapter(['menta-exploration-fixture'], new FixtureModel(`${origin}/fixture`, true))
      await ctx.plugin(AgentLoop, { agents: [] })
      await ctx.plugin(Storage); await ctx.plugin(StorageJson, { root: join(root, 'domain') }); await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      await ctx.plugin(SessionProjectionCache, { writeEveryEvents: 100, writeIntervalMs: 1000 })
      await ctx.plugin(MentaPlugin, { workerConcurrency: 2, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 8192, questionTimeoutMs: 1000,
        maxAgentSteps: 10, ...(legacySetting === undefined ? {} : {requireNetworkApproval: legacySetting}), maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      workbench = ctx.mentaExploration
      const task = newTask({ title: 'Approval fixture', description: 'Use the owned fixture only', goals: ['Observe HTTP fixture'], cwd: root, scope: legacySetting === undefined ? [] : [origin] })
      await workbench.store.put(task)
      await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
      expect(received).toBe(2)
      expect(approvals).toBe(0)
      expect(workbench.store.get(task.id).evidence.length).toBe(2)
      const storedEvidence = workbench.store.get(task.id).evidence[0]!
      const packet = JSON.parse(Buffer.from(storedEvidence.content, 'base64').toString())
      expect(packet).toMatchObject({ format: 'menta-http-v2', method: 'GET', status: 200, requestHeaders: [['accept', '*/*']], truncated: false })
      expect(Buffer.from(packet.bodyBase64, 'base64').toString()).toContain('Owned deterministic HTTP fixture')
      expect(packet.durationMs).toBeGreaterThanOrEqual(0)
      const lightweight = await workbench.execute({ action: 'get', taskId: task.id, includeEvidence: false }) as typeof task
      expect(lightweight.evidence.every(item => item.content === '')).toBe(true)
      expect(await workbench.execute({ action: 'evidence-get', taskId: task.id, evidenceId: storedEvidence.id })).toEqual(storedEvidence)
      {
        expect(workbench.store.get(task.id).status).toBe('completed')
        const finding = workbench.store.get(task.id).nodes.find(node => node.kind === 'finding')!
        expect(workbench.coverage(task.id)).toMatchObject({ total: 1, evidenced: 1 })
        expect(workbench.report(task.id)).toContain('SHA-256')
        await workbench.retest(task.id, finding.id)
        await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
        expect(workbench.store.get(task.id).status).toBe('completed')
        expect(workbench.store.get(task.id).nodes.find(node => node.retestOf === finding.id)?.retestOutcome).toBe('not-reproduced')
        expect(workbench.store.get(task.id).nodes.find(node => node.id === finding.id)?.state).toBe('confirmed')
        expect(received).toBe(3); expect(approvals).toBe(0)
      }
      const outside = newTask({ title: 'Scope guard', description: 'An explicit origin restriction', goals: ['Scope stays enforced'], cwd: root, scope: ['http://127.0.0.1:1'] })
      await workbench.store.put(outside)
      await workbench.runner.start(outside.id); await workbench.runner.wait(outside.id)
      expect(received).toBe(3)
      expect(workbench.store.get(outside.id).evidence).toHaveLength(0)
      expect(approvals).toBe(0)
      expect(ctx.agents.list()).toHaveLength(0)
    } finally {
      await workbench?.close(); await ctx.fiber.dispose()
      server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
  it('pauses and resumes real native Agents with stable worker Session identities and drained ownership', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-menta-exploration-resume-'))
    const ctx = new Context(); let workbench: ExplorationWorkbench | undefined
    try {
      await ctx.plugin(LlmRuntime); await ctx.plugin(SessionStore); await ctx.plugin(SessionProjections)
      await ctx.plugin(SystemPrompt); await ctx.plugin(ToolRuntime); await ctx.plugin(NativeExecutor); await ctx.plugin(AgentRegistry)
      await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
      await ctx.plugin(DefaultModel, { provider: 'menta-exploration-fixture', model: 'fixture' })
      const adapter = new FixtureModel()
      let announce!: () => void; const entered = new Promise<void>(resolve => { announce = resolve }); let paused = false
      adapter.beforeRequest = async options => {
        if (paused || !options.tools?.some(tool => tool.name === 'menta_record_fact')) return
        paused = true; announce()
        await new Promise<void>(resolve => { if (options.signal?.aborted) resolve(); else options.signal?.addEventListener('abort', () => resolve(), { once: true }) })
        options.signal?.throwIfAborted()
      }
      ctx.llm.registerAdapter(['menta-exploration-fixture'], adapter); await ctx.plugin(AgentLoop, { agents: [] })
      await ctx.plugin(Storage); await ctx.plugin(StorageJson, { root: join(root, 'domain') }); await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      await ctx.plugin(SessionProjectionCache, { writeEveryEvents: 100, writeIntervalMs: 1000 })
      await ctx.plugin(MentaPlugin, { workerConcurrency: 1, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 8192, questionTimeoutMs: 1000,
        maxAgentSteps: 10, requireNetworkApproval: true, maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      workbench = ctx.mentaExploration
      const task = newTask({ title: 'Native resume fixture', description: 'Pause before a native worker dispatches tools', goals: ['Observe both fixture properties'], cwd: root, scope: [] })
      await workbench.store.put(task)
      await workbench.runner.start(task.id); await entered
      await workbench.runner.stop(task.id, 'pause')
      const stopped = workbench.store.get(task.id)
      const sessionIds = stopped.nodes.filter(node => node.kind === 'intent').map(node => node.sessionId)
      expect(stopped.status).toBe('paused'); expect(ctx.agents.list()).toHaveLength(0)
      await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
      const result = workbench.store.get(task.id)
      expect(result.status).toBe('completed')
      expect(result.nodes.filter(node => node.kind === 'fact')).toHaveLength(2)
      expect(result.nodes.filter(node => node.kind === 'intent').map(node => node.sessionId)).toEqual(sessionIds)
      expect(ctx.agents.list()).toHaveLength(0)
    } finally { await workbench?.close(); await ctx.fiber.dispose(); await rm(root, { recursive: true, force: true }) }
  })
})
