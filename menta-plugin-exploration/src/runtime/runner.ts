import { randomUUID } from 'node:crypto'
import { addIntent, MentaError, link, newNode, requireNode, requireRun, validateEvidence,
  type GraphNode, type NodeId, type Task, type TaskId } from '../domain/model.ts'
import type { TaskStore } from '../domain/store.ts'
import type { SessionPage } from '../protocol.ts'

export interface RunTools {
  addIntent(title: string, parents: NodeId[], priority: number, detail?: string, dependsOn?: NodeId[]): Promise<string>
  retryIntent(id: NodeId, reason: string): Promise<void>
  finishIntent(outcome: 'done' | 'blocked', summary: string): Promise<void>
  proveGoal(goalId: NodeId, evidenceNodes: NodeId[]): Promise<void>
  fact(title: string, detail: string, evidenceIds: string[], receipt: string, assetIds?: string[]): Promise<string>
  finding(title: string, detail: string, severity: NonNullable<GraphNode['severity']>, evidenceIds: string[], assetIds: string[], receipt: string): Promise<string>
  retest(outcome: NonNullable<GraphNode['retestOutcome']>, detail: string, evidenceIds: string[], receipt: string): Promise<string>
}
export interface ExplorationDriver {
  plan(task: Task, tools: RunTools, signal: AbortSignal): Promise<void>
  work(task: Task, intent: GraphNode, tools: RunTools, signal: AbortSignal): Promise<void>
  summarize(task: Task, nodes: GraphNode[], signal: AbortSignal): Promise<string>
  question(task: Task, question: string, sessionId: string, signal: AbortSignal, progress?: (answer: string) => void): Promise<string>
  session?(sessionId: string, offset: number, limit: number): Promise<SessionPage>
  close(): Promise<void>
}
export interface RunnerConfig { workerConcurrency: number; maxPlannerRounds: number; runTimeoutMs: number }
interface ActiveRun {
  controller: AbortController
  done: Promise<void>
  wake(): void
  dirty: boolean
  wakeVersion: number
}

/** Owns admission and state transitions; Menta owns the actual Agent loops and tool execution. */
export class ExplorationRunner {
  private active = new Map<TaskId, ActiveRun>()
  private closing = false
  private workerSlots = 0
  constructor(readonly store: TaskStore, readonly driver: ExplorationDriver, readonly config: RunnerConfig) {
    if (!Number.isInteger(config.workerConcurrency) || config.workerConcurrency < 1 || config.workerConcurrency > 16) throw new Error('Invalid worker concurrency')
    if (!Number.isInteger(config.maxPlannerRounds) || config.maxPlannerRounds < 1 || config.runTimeoutMs < 1) throw new Error('Invalid task execution budget')
  }
  async recover(): Promise<void> {
    for (const task of this.store.list()) {
      if (task.status === 'running' || task.questions.some(question => question.status === 'running')) {
        await this.store.change(task.id, draft => {
          if (draft.status === 'running') { draft.status = 'paused'; draft.epoch++; draft.error = 'Interrupted by Host restart; resume explicitly' }
          for (const node of draft.nodes) if (node.state === 'running') node.state = 'paused'
          for (const question of draft.questions) if (question.status === 'running') question.status = 'interrupted'
        })
      }
    }
  }
  async start(id: TaskId): Promise<Task> {
    if (this.closing) throw new MentaError('CLOSED', 'Exploration service is closing')
    if (this.active.has(id)) throw new MentaError('ALREADY_RUNNING', 'Task is already running or still stopping')
    const run: ActiveRun = { controller: new AbortController(), done: Promise.resolve(), wake() {}, dirty: true, wakeVersion: 0 }
    this.active.set(id, run)
    try {
      const task = await this.store.change(id, draft => {
        if (draft.status === 'cancelled' || draft.status === 'completed') throw new MentaError('TERMINAL_TASK', 'Add an open goal before resuming a completed task; cancelled tasks cannot resume')
        draft.status = 'running'; draft.epoch++; draft.error = undefined
        for (const node of draft.nodes) if (node.kind === 'intent' && node.state === 'paused') node.state = 'open'
      })
      run.done = this.loop(id, task.epoch, run).catch(async error => {
        const current = this.store.get(id)
        if (current.status !== 'running' || current.epoch !== task.epoch) return
        await this.store.change(id, draft => {
          if (draft.epoch !== task.epoch || draft.status !== 'running') return
          draft.status = 'failed'; draft.epoch++; draft.error = error instanceof Error ? error.message : String(error)
          for (const node of draft.nodes) if (node.state === 'running') node.state = 'paused'
        })
      }).finally(() => { if (this.active.get(id) === run) this.active.delete(id) })
      // Keep failures observable to wait()/stop() without an unhandled rejection.
      void run.done.catch(() => undefined)
      return task
    } catch (error) { this.active.delete(id); throw error }
  }
  notify(id: TaskId): void {
    const run = this.active.get(id)
    if (run) { run.dirty = true; run.wake() }
  }
  async stop(id: TaskId, action: 'pause' | 'cancel'): Promise<Task> {
    const task = await this.store.change(id, draft => {
      if (draft.status === 'cancelled' || draft.status === 'completed') return
      draft.status = action === 'pause' ? 'paused' : 'cancelled'; draft.epoch++
      for (const node of draft.nodes) {
        if (node.kind === 'intent' && (node.state === 'running' || node.state === 'open' || node.state === 'paused')) {
          node.state = action === 'pause' ? 'paused' : 'cancelled'
        }
      }
    })
    const run = this.active.get(id)
    if (run) { run.controller.abort(new Error(`Task ${action}`)); run.wake(); await run.done }
    return this.store.get(task.id)
  }
  async wait(id: TaskId): Promise<void> { await this.active.get(id)?.done }
  async close(): Promise<void> {
    this.closing = true
    const outcomes = await Promise.allSettled([...this.active.keys()].map(id => this.stop(id, 'pause')))
    await this.driver.close()
    const rejected = outcomes.filter(result => result.status === 'rejected')
    if (rejected.length) throw new AggregateError(rejected.map(result => result.reason), 'Task shutdown failed')
  }
  private tools(id: TaskId, epoch: number, intent?: GraphNode): RunTools {
    let added = 0
    const mutate = async (fn: (draft: Task) => void): Promise<Task> => this.store.change(id, draft => {
      requireRun(draft, epoch)
      if (intent) {
        const current = requireNode(draft, intent.id, 'intent')
        if (current.state !== 'running' || current.runId !== intent.runId) throw new MentaError('STALE_RUN', 'Worker execution has been superseded')
      }
      fn(draft)
    })
    return {
      addIntent: async (title, parents, priority, detail, dependsOn) => {
        if (intent) throw new MentaError('ROLE_DENIED', 'Workers cannot create exploration directions')
        let result = ''
        await mutate(task => {
          if (added >= 4) throw new MentaError('DIRECTION_BUDGET', '每轮最多新增四个方向，请优先安排前置条件已满足的方向')
          const count = task.nodes.length
          result = addIntent(task, title, parents, priority, detail, dependsOn).id
          if (task.nodes.length > count) added++
        })
        return result
      },
      retryIntent: async (nodeId, reason) => {
        if (intent) throw new MentaError('ROLE_DENIED', '执行者不能重派方向')
        await mutate(task => {
          const node = requireNode(task, nodeId, 'intent')
          if (!['blocked', 'exhausted', 'cancelled'].includes(node.state) || node.attempts >= 3) throw new MentaError('RETRY_DENIED', '仅可重试受阻、耗尽或已取消的方向，每个方向最多执行三次')
          node.state = 'open'; node.detail = `${node.detail}\n\n重试依据：${reason}`.slice(-64000); node.result = undefined; node.error = undefined
          node.updatedAt = Date.now()
        })
      },
      finishIntent: async (outcome, summary) => {
        if (!intent) throw new MentaError('ROLE_DENIED', '仅执行者可以提交方向结论')
        await mutate(task => {
          const node = requireNode(task, intent.id, 'intent')
          const hasResult = task.nodes.some(candidate => candidate.runId === intent.runId && ['fact', 'finding'].includes(candidate.kind))
          if (outcome === 'done' && (!hasResult || (node.retestOf && (!node.retestOutcome || node.retestOutcome === 'inconclusive')))) throw new MentaError('RESULT_REQUIRED', '完成方向需要本次执行保存的结果；受阻或复测不确定请使用 blocked')
          node.result = { outcome, summary }
        })
      },
      proveGoal: async (goalId, evidenceNodes) => {
        if (intent) throw new MentaError('ROLE_DENIED', 'Workers cannot mark goals achieved')
        await mutate(task => {
          if (evidenceNodes.length === 0) throw new MentaError('PROOF_REQUIRED', 'Goal completion requires fact or finding references')
          const goal = requireNode(task, goalId, 'goal')
          // The final goal must not cancel queued work or disguise blocked tests as coverage.
          if (task.nodes.filter(node => node.kind === 'goal' && node.state === 'open').length === 1) {
            const unfinished = task.nodes.filter(node => node.kind === 'intent' && node.state !== 'done')
            if (unfinished.length) throw new MentaError('INCOMPLETE_COVERAGE', `仍有 ${unfinished.length} 个方向未完成，不能判定任务达成：${unfinished.slice(0, 8).map(node => `${node.id} (${node.state})`).join(', ')}`)
          }
          evidenceNodes.forEach(nodeId => {
            const node = requireNode(task, nodeId)
            if (!['fact', 'finding'].includes(node.kind) || node.state !== 'confirmed') throw new MentaError('INVALID_PROOF', 'Proof must be a confirmed fact or finding')
            link(task, nodeId, goal.id, 'supports')
          })
          goal.state = 'met'; goal.updatedAt = Date.now(); goal.lastRound = task.round
        })
      },
      fact: async (title, detail, evidenceIds, receipt, assetIds = []) => {
        if (!intent) throw new MentaError('ROLE_DENIED', 'Only a Worker may write execution facts')
        let result = ''
        await mutate(task => {
          if (task.receipts[receipt]) { result = task.receipts[receipt]; return }
          validateEvidence(task, evidenceIds)
          if (assetIds.some(assetId => !task.assets.some(asset => asset.id === assetId))) throw new MentaError('ASSET_NOT_FOUND', 'Asset does not belong to this task')
          const node = newNode(task, 'fact', title, detail); node.evidenceIds = evidenceIds; node.assetIds = assetIds; node.runId = intent.runId
          task.nodes.push(node); link(task, intent.id, node.id, 'yields')
          task.receipts[receipt] = node.id; result = node.id
        })
        return result
      },
      retest: async (outcome, detail, evidenceIds, receipt) => {
        if (!intent?.retestOf) throw new MentaError('ROLE_DENIED', 'Only the assigned retest Worker may record a retest outcome')
        let result = ''
        await mutate(task => {
          if (task.receipts[receipt]) { result = task.receipts[receipt]; return }
          if (outcome !== 'inconclusive' && evidenceIds.length === 0) throw new MentaError('PROOF_REQUIRED', 'A conclusive retest requires fresh evidence')
          validateEvidence(task, evidenceIds)
          const original = requireNode(task, intent.retestOf!, 'finding')
          if (evidenceIds.length && evidenceIds.every(id => original.evidenceIds.includes(id))) throw new MentaError('OLD_EVIDENCE', 'A retest must include evidence beyond the original finding')
          const current = requireNode(task, intent.id, 'intent'); current.retestOutcome = outcome
          const fact = newNode(task, 'fact', `复测${outcome === 'confirmed' ? '已复现' : outcome === 'not-reproduced' ? '未复现' : '不确定'}：${original.title}`, detail)
          fact.runId = intent.runId
          fact.evidenceIds = evidenceIds; fact.assetIds = original.assetIds
          task.nodes.push(fact); link(task, intent.id, fact.id, 'yields')
          task.receipts[receipt] = fact.id; result = fact.id
        })
        return result
      },
      finding: async (title, detail, severity, evidenceIds, assetIds, receipt) => {
        if (!intent) throw new MentaError('ROLE_DENIED', 'Only a Worker may report execution findings')
        let result = ''
        await mutate(task => {
          if (task.receipts[receipt]) { result = task.receipts[receipt]; return }
          if (!evidenceIds.length) throw new MentaError('PROOF_REQUIRED', 'A finding must reference stored evidence')
          validateEvidence(task, evidenceIds)
          if (assetIds.some(assetId => !task.assets.some(asset => asset.id === assetId))) throw new MentaError('ASSET_NOT_FOUND', 'Asset does not belong to this task')
          const node = newNode(task, 'finding', title, detail)
          node.runId = intent.runId
          node.evidenceIds = evidenceIds; node.assetIds = assetIds; node.severity = severity
          task.nodes.push(node); link(task, intent.id, node.id, 'yields'); task.receipts[receipt] = node.id; result = node.id
        })
        return result
      },
    }
  }
  private async loop(id: TaskId, epoch: number, run: ActiveRun): Promise<void> {
    const workers = new Set<Promise<void>>()
    let workerFailure: unknown
    let wakeResolve: (() => void) | undefined
    run.wake = () => { run.wakeVersion++; wakeResolve?.(); wakeResolve = undefined }
    const abort = () => run.wake()
    run.controller.signal.addEventListener('abort', abort)
    try {
      while (!run.controller.signal.aborted) {
        const observedWake = run.wakeVersion
        if (workerFailure) throw workerFailure
        let task = this.store.get(id)
        let goalProgress = false
        if (task.status !== 'running' || task.epoch !== epoch) break
        if (run.dirty) {
          run.dirty = false
          if (task.round >= this.config.maxPlannerRounds) throw new MentaError('PLANNING_BUDGET', 'Planner round budget exhausted')
          task = await this.store.change(id, draft => { requireRun(draft, epoch); draft.round++ })
          const openGoals = task.nodes.filter(node => node.kind === 'goal' && node.state === 'open').length
          await this.driver.plan(task, this.tools(id, epoch), AbortSignal.any([run.controller.signal, AbortSignal.timeout(this.config.runTimeoutMs)]))
          task = this.store.get(id)
          goalProgress = task.nodes.filter(node => node.kind === 'goal' && node.state === 'open').length < openGoals
        }
        if (task.nodes.filter(node => node.kind === 'goal' && node.state === 'open').length === 0) {
          await this.store.change(id, draft => {
            requireRun(draft, epoch); draft.status = 'completed'; draft.epoch++
            for (const node of draft.nodes) if (node.kind === 'intent' && ['running', 'open'].includes(node.state)) node.state = 'cancelled'
          })
          run.controller.abort(new Error('Goals achieved')); break
        }
        const frontier = task.nodes.filter(node => node.kind === 'intent' && node.state === 'open' && node.dependsOn.every(id => requireNode(task, id, 'intent').state === 'done'))
          .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt)
        for (const candidate of frontier) {
          if (this.workerSlots >= this.config.workerConcurrency) break
          // Reserve before the durable claim await: concurrent task loops share this budget.
          this.workerSlots++
          let claimed: GraphNode | undefined
          try {
            task = await this.store.change(id, draft => {
              requireRun(draft, epoch)
              const node = requireNode(draft, candidate.id, 'intent')
              if (node.state !== 'open') return
              node.state = 'running'; node.runId = randomUUID(); node.result = undefined; node.attempts++; node.updatedAt = Date.now(); node.lastRound = draft.round
              claimed = structuredClone(node)
            })
          } catch (error) { this.releaseWorkerSlot(); throw error }
          if (!claimed) { this.releaseWorkerSlot(); continue }
          const intent = claimed
          const work = this.executeWorker(task, intent, epoch, run).catch(error => { workerFailure = error }).finally(() => {
            workers.delete(work); run.dirty = true; this.releaseWorkerSlot()
          })
          workers.add(work)
        }
        if (run.dirty) continue
        if (workers.size === 0 && frontier.length === 0) {
          if (goalProgress) { run.dirty = true; continue }
          throw new MentaError('NO_DIRECTION', 'No runnable exploration direction; add a hint or retry a blocked intent')
        }
        await new Promise<void>(resolve => { wakeResolve = resolve; if (run.dirty || run.controller.signal.aborted || run.wakeVersion !== observedWake) run.wake() })
      }
    } finally {
      run.controller.abort(new Error('Task execution stopped'))
      run.controller.signal.removeEventListener('abort', abort)
      const outcomes = await Promise.allSettled(workers)
      const failed = outcomes.filter(result => result.status === 'rejected')
      if (failed.length) throw new AggregateError(failed.map(result => result.reason), 'Worker settlement failed')
    }
  }
  private releaseWorkerSlot(): void {
    this.workerSlots--
    for (const run of this.active.values()) run.wake()
  }
  private async executeWorker(task: Task, intent: GraphNode, epoch: number, run: ActiveRun): Promise<void> {
    const timeout = AbortSignal.timeout(this.config.runTimeoutMs)
    let error: unknown
    try { await this.driver.work(task, intent, this.tools(task.id, epoch, intent), AbortSignal.any([run.controller.signal, timeout])) }
    catch (caught) { error = caught }
    if (run.controller.signal.aborted) return
    await this.store.change(task.id, draft => {
      if (draft.epoch !== epoch || draft.status !== 'running') return
      const node = requireNode(draft, intent.id, 'intent')
      if (node.runId !== intent.runId || node.state !== 'running') return
      node.state = timeout.aborted ? 'exhausted' : error ? 'blocked' : node.result?.outcome ?? 'blocked'
      if (node.retestOf && !node.retestOutcome) node.retestOutcome = 'inconclusive'
      node.error = error instanceof Error ? error.message : error ? String(error) : !node.result ? '执行者未提交明确结论；不能视为方向完成' : node.result.outcome === 'blocked' ? node.result.summary : undefined
      node.updatedAt = Date.now(); node.lastRound = draft.round
    })
  }
}
