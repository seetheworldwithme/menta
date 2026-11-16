import { describe, expect, it } from 'vitest'
import { setTimeout as delay } from 'node:timers/promises'
import { addIntent, graphContext, newNode, newTask, taskSchema, type GraphNode, type Task } from '../src/domain/model.ts'
import { MemoryTaskStore } from '../src/domain/store.ts'
import { ExplorationRunner, type ExplorationDriver, type RunTools } from '../src/runtime/runner.ts'
import { ExplorationWorkbench, coldCandidates, type WorkbenchConfig } from '../src/workbench.ts'

const config: WorkbenchConfig = { workerConcurrency: 2, maxPlannerRounds: 30, runTimeoutMs: 10000, coldRounds: 2, minDigestNodes: 2, maxAttachmentBytes: 1024, questionTimeoutMs: 1000 }
const makeTask = () => newTask({ title: 'Deterministic exploration', description: 'Observe four independent fixture properties', goals: ['Observe all four properties'], cwd: process.cwd(), scope: ['https://fixture.test'] })
class FixtureDriver implements ExplorationDriver {
  active = 0; peak = 0; plans = 0; sessions: string[] = []
  async plan(task: Task, tools: RunTools): Promise<void> {
    this.plans++
    const facts = task.nodes.filter(node => node.kind === 'fact')
    const goal = task.nodes.find(node => node.kind === 'goal' && node.state === 'open')!
    if (facts.length >= 4) { await tools.proveGoal(goal.id, facts.map(node => node.id)); return }
    for (let i = 0; i < 4; i++) await tools.addIntent(`Observe fixture ${i}`, [goal.id], 5)
  }
  async work(_task: Task, intent: GraphNode, tools: RunTools, signal: AbortSignal): Promise<void> {
    this.active++; this.peak = Math.max(this.peak, this.active); this.sessions.push(intent.sessionId!)
    try {
      await delay(5, undefined, { signal })
      await tools.fact(intent.title, 'Deterministic fixture observation', [], `fixture:${intent.id}`)
      await tools.fact(intent.title, 'Duplicate delivery', [], `fixture:${intent.id}`)
      await tools.finishIntent('done', 'Fixture verified')
    } finally { this.active-- }
  }
  async summarize(_task: Task, nodes: GraphNode[]): Promise<string> { return nodes.map(node => `${node.id}: ${node.title}`).join('\n') }
  async question(task: Task, _question: string, _sessionId: string, _signal: AbortSignal, _progress?: (answer: string) => void): Promise<string> { return `Snapshot revision ${task.revision}` }
  async close(): Promise<void> {}
}

describe('native exploration state and runtime', () => {
  it.each([0, 30])('continues beyond 30 planning rounds from round %s, ignoring legacy profile caps', async initialRound => {
    const store = new MemoryTaskStore(), task = makeTask(), driver = new FixtureDriver()
    task.round = initialRound
    await store.put(task)
    driver.plan = async (snapshot, tools) => {
      driver.plans++
      const facts = snapshot.nodes.filter(node => node.kind === 'fact')
      if (facts.length === 40) await tools.proveGoal(snapshot.nodes[0]!.id, facts.map(node => node.id))
      else await tools.addIntent(`Observe property ${facts.length}`, [snapshot.nodes[0]!.id], 5)
    }
    const runner = new ExplorationRunner(store, driver, { ...config, maxPlannerRounds: 1 })
    try {
      await runner.start(task.id); await runner.wait(task.id)
      expect(store.get(task.id)).toMatchObject({ status: 'completed', round: initialRound + 41, error: undefined })
      expect(store.get(task.id).nodes.filter(node => node.kind === 'fact')).toHaveLength(40)
    } finally { await runner.close() }
  })
  it('continues planning after partial goal progress until every goal is settled', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); task.nodes.push(newNode(task, 'goal', 'Independently summarize all observed properties')); await store.put(task)
    const runner = new ExplorationRunner(store, new FixtureDriver(), config)
    await runner.start(task.id); await runner.wait(task.id)
    expect(store.get(task.id).status).toBe('completed')
    expect(store.get(task.id).nodes.filter(node => node.kind === 'goal').every(node => node.state === 'met')).toBe(true)
    await runner.close()
  })
  it('rejects premature completion while queued directions remain (9 done, 19 pending regression)', async () => {
    const store = new MemoryTaskStore(), task = makeTask(), goal = task.nodes[0]!
    for (let index = 0; index < 28; index++) { const node = addIntent(task, `Direction ${index}`, [goal.id]); if (index < 9) node.state = 'done' }
    const fact = newNode(task, 'fact', 'Anonymous surface observed'); task.nodes.push(fact)
    await store.put(task)
    const driver = new FixtureDriver()
    driver.plan = async (_snapshot, tools) => {
      await expect(tools.proveGoal(goal.id, [fact.id])).rejects.toMatchObject({ code: 'INCOMPLETE_COVERAGE' })
      throw new Error('Stop regression fixture after checking admission')
    }
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await runner.wait(task.id)
    expect(store.get(task.id).nodes.find(node => node.id === goal.id)?.state).toBe('open')
    expect(store.get(task.id).nodes.filter(node => node.kind === 'intent' && node.state === 'open')).toHaveLength(19)
    expect(store.get(task.id).nodes.filter(node => node.state === 'cancelled')).toHaveLength(0)
    await runner.close()
  })
  it('waits for explicit prerequisites and retries a blocked direction without duplicate titles', async () => {
    const store = new MemoryTaskStore(), task = makeTask(); await store.put(task)
    const driver = new FixtureDriver(), order: string[] = []
    let loginRuns = 0
    driver.plan = async (snapshot, tools) => {
      const goal = snapshot.nodes[0]!
      const directions = snapshot.nodes.filter(node => node.kind === 'intent')
      if (!directions.length) {
        const login = await tools.addIntent('Login fixture', [goal.id], 1, 'Acquire owned fixture session')
        await tools.addIntent('Authenticated fixture', [goal.id], 10, 'Use the acquired fixture session', [login as GraphNode['id']])
      } else if (directions.some(node => node.state === 'blocked')) await tools.retryIntent(directions.find(node => node.state === 'blocked')!.id, 'Fixture prerequisite now available')
      else if (directions.every(node => node.state === 'done')) await tools.proveGoal(goal.id, snapshot.nodes.filter(node => node.kind === 'fact').map(node => node.id))
    }
    driver.work = async (_snapshot, intent, tools) => {
      order.push(intent.title)
      if (intent.title === 'Login fixture' && ++loginRuns === 1) { await tools.finishIntent('blocked', 'Fixture needs retry'); return }
      await tools.fact(intent.title, 'Owned result', [], intent.runId!)
      await tools.finishIntent('done', 'Verified fixture prerequisite')
    }
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await runner.wait(task.id)
    expect(order).toEqual(['Login fixture', 'Login fixture', 'Authenticated fixture'])
    expect(store.get(task.id).status).toBe('completed')
    expect(store.get(task.id).nodes.find(node => node.title === 'Login fixture')).toMatchObject({ state: 'done', attempts: 2 })
    await runner.close()
  })
  it('does not count a silent Worker exit as a successful direction', async () => {
    const store = new MemoryTaskStore(), task = makeTask(); await store.put(task)
    const driver = new FixtureDriver()
    driver.plan = async (snapshot, tools) => { if (!snapshot.nodes.some(node => node.kind === 'intent')) await tools.addIntent('No result fixture', [snapshot.nodes[0]!.id], 5) }
    driver.work = async () => {}
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await runner.wait(task.id)
    expect(store.get(task.id).nodes.find(node => node.kind === 'intent')).toMatchObject({ state: 'blocked', error: expect.stringContaining('未提交明确结论') })
    expect(store.get(task.id).nodes[0]?.state).toBe('open')
    await runner.close()
  })
  it('shares the Worker concurrency budget across simultaneously running tasks without losing slot wakeups', async () => {
    const store = new MemoryTaskStore(); const first = makeTask(); const second = makeTask()
    await store.put(first); await store.put(second)
    const driver = new FixtureDriver(); const runner = new ExplorationRunner(store, driver, config)
    await Promise.all([runner.start(first.id), runner.start(second.id)])
    await Promise.all([runner.wait(first.id), runner.wait(second.id)])
    expect(store.get(first.id).status).toBe('completed'); expect(store.get(second.id).status).toBe('completed')
    expect(driver.peak).toBe(2); expect(driver.active).toBe(0)
    await runner.close()
  })
  it('persists a real planning failure instead of leaving the task falsely running after cleanup cancellation', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    const driver = new FixtureDriver(); driver.plan = async () => { throw new Error('Fixture planner failure') }
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await runner.wait(task.id)
    expect(store.get(task.id)).toMatchObject({ status: 'failed', error: expect.stringContaining('Fixture planner failure') })
    expect(store.get(task.id).error).toContain('打开任务会话')
    await runner.close()
  })
  it('completes a deterministic planning/worker/replanning loop with bounded workers and idempotent writes', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    const driver = new FixtureDriver(); const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await runner.wait(task.id)
    const result = store.get(task.id)
    expect(result.status).toBe('completed')
    expect(result.nodes.filter(node => node.kind === 'intent')).toHaveLength(4)
    expect(result.nodes.filter(node => node.kind === 'fact')).toHaveLength(4)
    expect(result.nodes.find(node => node.kind === 'goal')?.state).toBe('met')
    expect(driver.peak).toBe(2); expect(driver.active).toBe(0)
    expect(new Set(driver.sessions).size).toBe(4)
    expect(driver.plans).toBeGreaterThan(1)
    await runner.close()
  })
  it('fences late writes on pause and resumes the same intent/session without duplicate admission', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    let enter!: () => void; const entered = new Promise<void>(resolve => { enter = resolve })
    let lateRejected = false; let runs = 0
    const sessions: string[] = []
    const driver = new FixtureDriver()
    driver.plan = async (snapshot, tools) => {
      const goal = snapshot.nodes.find(node => node.kind === 'goal')!
      const facts = snapshot.nodes.filter(node => node.kind === 'fact')
      if (facts.length) await tools.proveGoal(goal.id, facts.map(node => node.id))
      else await tools.addIntent('One resumable fixture', [goal.id], 5)
    }
    driver.work = async (_snapshot, intent, tools, signal) => {
      sessions.push(intent.sessionId!); runs++
      if (runs === 1) {
        enter()
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
        try { await tools.fact('Late result', '', [], 'late') } catch { lateRejected = true }
      } else { await tools.fact('Resumed observation', '', [], 'resumed'); await tools.finishIntent('done', 'Resumed fixture verified') }
    }
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await entered
    await expect(runner.start(task.id)).rejects.toMatchObject({ code: 'ALREADY_RUNNING' })
    await runner.stop(task.id, 'pause')
    expect(lateRejected).toBe(true)
    expect(store.get(task.id).nodes.filter(node => node.kind === 'fact')).toHaveLength(0)
    expect(store.get(task.id).status).toBe('paused')
    await runner.start(task.id); await runner.wait(task.id)
    expect(store.get(task.id).status).toBe('completed')
    expect(sessions[0]).toBe(sessions[1]); expect(runs).toBe(2)
    await runner.close()
  })
  it('cancels active work, drains it, and refuses to restart a cancelled task', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    let ready!: () => void; const entered = new Promise<void>(resolve => { ready = resolve })
    const driver = new FixtureDriver()
    driver.work = async (_snapshot, _intent, _tools, signal) => { ready(); await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })) }
    const runner = new ExplorationRunner(store, driver, config)
    await runner.start(task.id); await entered; await runner.stop(task.id, 'cancel')
    expect(store.get(task.id).status).toBe('cancelled')
    expect(store.get(task.id).nodes.some(node => node.state === 'running')).toBe(false)
    await expect(runner.start(task.id)).rejects.toMatchObject({ code: 'TERMINAL_TASK' })
    await runner.close()
  })
  it('recovers crash-orphaned tasks to explicit pause and interrupts side questions', async () => {
    const store = new MemoryTaskStore(); const task = makeTask()
    task.status = 'running'; const intent = addIntent(task, 'Interrupted intent', [task.nodes[0]!.id]); intent.state = 'running'
    task.questions.push({ id: crypto.randomUUID(), question: 'Old question', answer: '', status: 'running', snapshotRevision: 0, createdAt: Date.now(), sessionId: crypto.randomUUID() })
    await store.put(task)
    const runner = new ExplorationRunner(store, new FixtureDriver(), config)
    await runner.recover()
    expect(store.get(task.id).status).toBe('paused')
    expect(store.get(task.id).nodes.find(node => node.id === intent.id)?.state).toBe('paused')
    expect(store.get(task.id).questions[0]?.status).toBe('interrupted')
    await runner.close()
  })
})

describe('workbench data and advanced operations', () => {
  it('preserves the native-tool boundary for old tasks and rejects agent-side capability grants', async () => {
    const store = new MemoryTaskStore(), task = makeTask()
    const { nativeToolsEnabled: _removed, ...legacy } = task
    const restored = taskSchema.parse(legacy)
    expect(restored.nativeToolsEnabled).toBe(false)
    expect(task.nativeToolsEnabled).toBe(true)
    await store.put(restored)
    const workbench = new ExplorationWorkbench(store, new FixtureDriver(), config)
    await expect(workbench.execute({ action: 'capabilities', taskId: task.id, nativeToolsEnabled: true }, 'agent')).rejects.toMatchObject({ code: 'USER_ONLY' })
    await workbench.execute({ action: 'capabilities', taskId: task.id, nativeToolsEnabled: true })
    expect(store.get(task.id)).toMatchObject({ nativeToolsEnabled: true, status: 'paused' })
    await workbench.close()
  })
  it('keeps scope changes user-only and rejects invalid origins and out-of-scope assets', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    const workbench = new ExplorationWorkbench(store, new FixtureDriver(), config)
    await expect(workbench.execute({ action: 'scope', taskId: task.id, origins: ['https://other.test'] }, 'agent')).rejects.toMatchObject({ code: 'USER_ONLY' })
    await expect(workbench.asset(task.id, 'https://other.test/', 'Outside')).rejects.toMatchObject({ code: 'OUT_OF_SCOPE' })
    expect(() => newTask({ title: 'Invalid', description: 'Invalid scope', goals: ['Goal'], cwd: '/', scope: ['https://fixture.test/path'] })).toThrow('origins')
    await workbench.close()
  })
  it('preserves and hashes attachments, calculates evidence-based coverage, and exports reports with provenance', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    const workbench = new ExplorationWorkbench(store, new FixtureDriver(), config)
    const assetId = await workbench.asset(task.id, 'https://fixture.test/a', 'Fixture')
    const evidenceId = await workbench.attach(task.id, { name: 'fixture.txt', mime: 'text/plain', content: Buffer.from('recorded fixture response').toString('base64'), source: 'deterministic fixture' })
    expect(await workbench.attach(task.id, { name: 'duplicate.txt', mime: 'text/plain', content: Buffer.from('recorded fixture response').toString('base64'), source: 'duplicate' })).toBe(evidenceId)
    await store.change(task.id, draft => {
      const finding = newNode(draft, 'finding', 'Fixture finding', 'Verified fixture'); finding.assetIds = [assetId]; finding.evidenceIds = [evidenceId]; finding.severity = 'low'; draft.nodes.push(finding)
    })
    expect(workbench.coverage(task.id)).toMatchObject({ total: 1, evidenced: 1, untested: [] })
    expect(workbench.report(task.id)).toContain('SHA-256')
    expect(workbench.report(task.id)).toContain(evidenceId)
    await expect(workbench.attach(task.id, { name: 'too large', mime: 'text/plain', source: 'fixture', content: Buffer.alloc(1025).toString('base64') })).rejects.toMatchObject({ code: 'ATTACHMENT_TOO_LARGE' })
    await workbench.close()
  })
  it('summarizes only cold settled nodes and preserves originals; a retest reopens planning with lineage', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); task.round = 5
    const intent = addIntent(task, 'Old direction', [task.nodes[0]!.id]); intent.state = 'done'; intent.lastRound = 0
    const fact = newNode(task, 'fact', 'Old fact'); fact.lastRound = 0; task.nodes.push(fact)
    task.edges.push({ from: intent.id, to: fact.id, relation: 'yields' })
    const finding = newNode(task, 'finding', 'Original finding'); task.nodes.push(finding); task.status = 'completed'
    await store.put(task)
    const workbench = new ExplorationWorkbench(store, new FixtureDriver(), config)
    expect(coldCandidates(task, 2).map(node => node.id)).toEqual([intent.id, fact.id])
    const digestId = await workbench.compact(task.id)
    expect(store.get(task.id).nodes.find(node => node.id === digestId)?.members).toHaveLength(2)
    expect(store.get(task.id).nodes.some(node => node.id === fact.id)).toBe(true)
    await store.change(task.id, draft => { addIntent(draft, 'Follow up the summarized fact', [fact.id]) })
    expect(JSON.stringify(graphContext(store.get(task.id)))).toContain(fact.id)
    await workbench.retest(task.id, finding.id)
    expect(store.get(task.id).status).toBe('paused')
    expect(store.get(task.id).edges.some(edge => edge.from === finding.id && edge.relation === 'retests')).toBe(true)
    await workbench.close()
  })
  it('records an independently evidenced retest outcome while preserving the original finding', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); task.nodes[0]!.state = 'met'; task.status = 'completed'
    const original = newNode(task, 'finding', 'Original fixture finding'); task.nodes.push(original); await store.put(task)
    const driver = new FixtureDriver()
    const workbench = new ExplorationWorkbench(store, driver, config)
    const oldEvidence = await workbench.attach(task.id, { name: 'original', mime: 'text/plain', content: Buffer.from('original').toString('base64'), source: 'fixture' })
    const freshEvidence = await workbench.attach(task.id, { name: 'retest', mime: 'text/plain', content: Buffer.from('fresh retest').toString('base64'), source: 'fixture' })
    await store.change(task.id, draft => { draft.nodes.find(node => node.id === original.id)!.evidenceIds = [oldEvidence] })
    await workbench.retest(task.id, original.id)
    driver.plan = async (snapshot, tools) => {
      const goal = snapshot.nodes.find(node => node.kind === 'goal' && node.state === 'open')
      const fact = snapshot.nodes.find(node => node.kind === 'fact')
      if (goal && fact) await tools.proveGoal(goal.id, [fact.id])
    }
    driver.work = async (_snapshot, _intent, tools) => {
      await expect(tools.retest('confirmed', 'Old evidence alone', [oldEvidence], 'old')).rejects.toMatchObject({ code: 'OLD_EVIDENCE' })
      await tools.retest('not-reproduced', 'Fresh fixture response differs', [freshEvidence], 'new')
      await tools.finishIntent('done', 'Fresh retest verified')
    }
    await workbench.runner.start(task.id); await workbench.runner.wait(task.id)
    const result = store.get(task.id)
    expect(result.status).toBe('completed')
    expect(result.nodes.find(node => node.retestOf === original.id)?.retestOutcome).toBe('not-reproduced')
    expect(result.nodes.find(node => node.id === original.id)).toMatchObject({ state: 'confirmed', evidenceIds: [oldEvidence] })
    await workbench.close()
  })
  it('answers side questions from a frozen snapshot without changing the graph or task execution epoch', async () => {
    const store = new MemoryTaskStore(); const task = makeTask(); await store.put(task)
    const workbench = new ExplorationWorkbench(store, new FixtureDriver(), config)
    const accepted = await workbench.question(task.id, 'What is known?')
    expect(accepted.status).toBe('running')
    await workbench.waitQuestion(task.id)
    const result = workbench.questionRows(task.id).at(-1)!
    expect(result.status).toBe('done'); expect(result.snapshotRevision).toBe(0)
    expect(store.get(task.id).nodes).toEqual(task.nodes)
    expect(store.get(task.id).epoch).toBe(task.epoch)
    await workbench.close()
  })
  it('acknowledges admission before generation and supports partial output, deduplicated retries and isolated cancellation', async () => {
    const store = new MemoryTaskStore(), task = makeTask(); await store.put(task)
    const driver = new FixtureDriver()
    let started!: () => void
    const ready = new Promise<void>(resolve => { started = resolve })
    driver.question = async (_task, _question, _session, signal, progress) => {
      progress?.('已经确认的**部分结果**'); started()
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      signal.throwIfAborted(); return 'Never committed'
    }
    const workbench = new ExplorationWorkbench(store, driver, config)
    const requestId = crypto.randomUUID()
    const row = await workbench.execute({ action: 'question', taskId: task.id, question: 'What is known?', requestId }) as Task['questions'][number]
    await ready
    expect(row.status).toBe('running')
    expect(workbench.questionRows(task.id)[0]?.answer).toContain('部分结果')
    expect(await workbench.execute({ action: 'question', taskId: task.id, question: 'What is known?', requestId })).toMatchObject({ id: row.id })
    await expect(workbench.question(task.id, 'Different question')).rejects.toMatchObject({ code: 'BUSY' })
    await workbench.execute({ action: 'question-cancel', taskId: task.id, questionId: crypto.randomUUID() })
    expect(workbench.questionRows(task.id)[0]?.status).toBe('running')
    await workbench.execute({ action: 'question-cancel', taskId: task.id, questionId: row.id })
    expect(store.get(task.id).questions).toMatchObject([{ status: 'interrupted', answer: '已经确认的**部分结果**' }])
    expect(store.get(task.id).epoch).toBe(task.epoch)
    expect(store.get(task.id).nodes).toEqual(task.nodes)
    await workbench.close()
  })
  it('settles timed-out answers and releases admission without losing partial text', async () => {
    const store = new MemoryTaskStore(), task = makeTask(); await store.put(task)
    const driver = new FixtureDriver()
    driver.question = async (_task, _question, _session, signal, progress) => {
      progress?.('Partial answer')
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      signal.throwIfAborted(); return ''
    }
    const workbench = new ExplorationWorkbench(store, driver, { ...config, questionTimeoutMs: 30 })
    await workbench.question(task.id, 'Timeout fixture'); await workbench.waitQuestion(task.id)
    expect(workbench.questionRows(task.id)[0]).toMatchObject({ status: 'failed', answer: 'Partial answer' })
    await workbench.question(task.id, 'Retry fixture'); await workbench.waitQuestion(task.id)
    expect(workbench.questionRows(task.id)).toHaveLength(2)
    await workbench.close()
  })

})
