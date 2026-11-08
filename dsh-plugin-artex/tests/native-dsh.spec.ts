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
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjections from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeExecutor from '@deepseek-ai/dsh-tool-executor-native'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { newTask } from '../src/domain/model.ts'
import { DomainTaskStore, explorationDomain } from '../src/domain/store.ts'
import { DshExplorationDriver } from '../src/runtime/dsh-driver.ts'
import { ExplorationWorkbench } from '../src/workbench.ts'
import * as ArtexPlugin from '../src/index.ts'
import { FixtureModel } from './fixtures/model.ts'

describe('published native DSH integration', () => {
  it('drives real DSH Agents, scoped tools and persistent Sessions using a deterministic model fixture', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-artex-native-'))
    const ctx = new Context(); let workbench: ExplorationWorkbench | undefined
    const events: SessionEvent[] = []
    try {
      await ctx.plugin(LlmRuntime)
      await ctx.plugin(SessionStore)
      await ctx.plugin(SessionProjections)
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      await ctx.plugin(NativeExecutor)
      await ctx.plugin(AgentRegistry)
      await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
      await ctx.plugin(DefaultModel, { provider: 'artex-fixture', model: 'fixture' })
      const adapter = new FixtureModel(); ctx.llm.registerAdapter(['artex-fixture'], adapter)
      await ctx.plugin(AgentLoop, { agents: [] })
      ctx.on('session/event', (_session, event) => { events.push(event) })
      await ctx.plugin(Storage)
      await ctx.plugin(StorageJson, { root: join(root, 'domain') })
      await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      const plugin = ctx.plugin(ArtexPlugin, { workerConcurrency: 2, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 1024, questionTimeoutMs: 1000,
        maxAgentSteps: 10, requireNetworkApproval: true, maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      await plugin
      workbench = ctx.artex
      const store = workbench.store
      const task = newTask({ title: 'Native DSH fixture', description: 'Verify two deterministic properties', goals: ['Both fixture properties observed'], cwd: root, scope: [] })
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
      expect(toolSets.some(names => names.includes('artex_add_intent'))).toBe(true)
      expect(toolSets.some(names => names.includes('artex_record_fact'))).toBe(true)
      expect(toolSets.every(names => !(names.includes('artex_add_intent') && names.includes('artex_record_fact')))).toBe(true)
      const beforeQuestion = store.get(task.id)
      const answer = await workbench.question(task.id, 'Which observations were recorded?')
      expect(answer.answer).toContain('Read-only fixture answer')
      expect(store.get(task.id).nodes).toEqual(beforeQuestion.nodes)
      expect(store.get(task.id).epoch).toBe(beforeQuestion.epoch)
      await store.change(task.id, draft => { draft.round = 20 })
      const digestId = await workbench.compact(task.id)
      expect(store.get(task.id).nodes.find(node => node.id === digestId)?.members?.length).toBeGreaterThanOrEqual(2)
      expect(adapter.requests.slice(-2).every(request => !request.tools?.length)).toBe(true)
      expect((await readdir(join(root, 'sessions'), { recursive: true })).some(name => name.endsWith('.jsonl'))).toBe(true)
      expect(ctx.agents.list()).toHaveLength(0)
      await plugin.dispose(); workbench = undefined
      const reopened = new DomainTaskStore(await ctx.storageDomain.open(explorationDomain))
      expect(reopened.get(task.id).status).toBe('completed')
      expect(reopened.get(task.id).nodes.filter(node => node.kind === 'fact')).toHaveLength(2)
      await reopened.close()
    } finally { await workbench?.close(); await ctx.fiber.dispose(); await rm(root, { recursive: true, force: true }) }
  })
  it.each([false, true])('uses native approval with allowed-once=%s and never dispatches an unanswered request', async allowed => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-artex-approval-'))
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
      await ctx.plugin(DefaultModel, { provider: 'artex-fixture', model: 'fixture' })
      await ctx.plugin(UserApproval, { policy: 'ask' })
      if (allowed) ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
      ctx.llm.registerAdapter(['artex-fixture'], new FixtureModel(`${origin}/fixture`, true))
      await ctx.plugin(AgentLoop, { agents: [] })
      await ctx.plugin(Storage); await ctx.plugin(StorageJson, { root: join(root, 'domain') }); await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      await ctx.plugin(ArtexPlugin, { workerConcurrency: 2, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 8192, questionTimeoutMs: 1000,
        maxAgentSteps: 10, requireNetworkApproval: true, maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      workbench = ctx.artex
      const task = newTask({ title: 'Approval fixture', description: 'Use the owned fixture only', goals: ['Observe HTTP fixture'], cwd: root, scope: [origin] })
      await workbench.store.put(task)
      await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
      expect(received).toBe(allowed ? 2 : 0)
      expect(approvals).toBe(allowed ? 2 : 0)
      expect(workbench.store.get(task.id).evidence.length > 0).toBe(allowed)
      if (allowed) {
        expect(workbench.store.get(task.id).status).toBe('completed')
        const finding = workbench.store.get(task.id).nodes.find(node => node.kind === 'finding')!
        expect(workbench.coverage(task.id)).toMatchObject({ total: 1, evidenced: 1 })
        expect(workbench.report(task.id)).toContain('SHA-256')
        await workbench.retest(task.id, finding.id)
        await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
        expect(workbench.store.get(task.id).status).toBe('completed')
        expect(workbench.store.get(task.id).nodes.find(node => node.retestOf === finding.id)?.retestOutcome).toBe('not-reproduced')
        expect(workbench.store.get(task.id).nodes.find(node => node.id === finding.id)?.state).toBe('confirmed')
        expect(received).toBe(3); expect(approvals).toBe(3)
      }
      expect(ctx.agents.list()).toHaveLength(0)
    } finally {
      await workbench?.close(); await ctx.fiber.dispose()
      server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
      await rm(root, { recursive: true, force: true })
    }
  })
  it('pauses and resumes real native Agents with stable worker Session identities and drained ownership', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-artex-resume-'))
    const ctx = new Context(); let workbench: ExplorationWorkbench | undefined
    try {
      await ctx.plugin(LlmRuntime); await ctx.plugin(SessionStore); await ctx.plugin(SessionProjections)
      await ctx.plugin(SystemPrompt); await ctx.plugin(ToolRuntime); await ctx.plugin(NativeExecutor); await ctx.plugin(AgentRegistry)
      await ctx.plugin(JsonlPersistence, { root: join(root, 'sessions'), compression: 'none' })
      await ctx.plugin(DefaultModel, { provider: 'artex-fixture', model: 'fixture' })
      const adapter = new FixtureModel()
      let announce!: () => void; const entered = new Promise<void>(resolve => { announce = resolve }); let paused = false
      adapter.beforeRequest = async options => {
        if (paused || !options.tools?.some(tool => tool.name === 'artex_record_fact')) return
        paused = true; announce()
        await new Promise<void>(resolve => { if (options.signal?.aborted) resolve(); else options.signal?.addEventListener('abort', () => resolve(), { once: true }) })
        options.signal?.throwIfAborted()
      }
      ctx.llm.registerAdapter(['artex-fixture'], adapter); await ctx.plugin(AgentLoop, { agents: [] })
      await ctx.plugin(Storage); await ctx.plugin(StorageJson, { root: join(root, 'domain') }); await ctx.plugin(StorageDomain, { backend: 'json', routes: {} })
      await ctx.plugin(ArtexPlugin, { workerConcurrency: 1, maxPlannerRounds: 10, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 8192, questionTimeoutMs: 1000,
        maxAgentSteps: 10, requireNetworkApproval: true, maxResponseBytes: 4096, requestTimeoutMs: 1000 })
      workbench = ctx.artex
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
