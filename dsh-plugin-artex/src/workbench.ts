import { createHash, randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { ArtexError, createTaskSchema, evidenceSchema, hotNodeIds, link, newNode, newTask,
  requireNode, addIntent, taskSessions, type GraphNode, type NodeId, type Task, type TaskId } from './domain/model.ts'
import type { TaskStore } from './domain/store.ts'
import { ExplorationRunner, type ExplorationDriver, type RunnerConfig } from './runtime/runner.ts'

export interface WorkbenchConfig extends RunnerConfig {
  coldRounds: number; minDigestNodes: number; maxAttachmentBytes: number; questionTimeoutMs: number
}
export { actionSchema } from './protocol.ts'
import type { Action } from './protocol.ts'
export type { Action } from './protocol.ts'
export function assertInScope(task: Task, target: string): URL {
  const url = new URL(target)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (task.scope.length > 0 && !task.scope.includes(url.origin))) {
    throw new ArtexError('OUT_OF_SCOPE', 'Target origin is outside the task scope')
  }
  return url
}
export function coldCandidates(task: Task, coldRounds: number): GraphNode[] {
  const hot = hotNodeIds(task)
  const covered = new Set(task.nodes.filter(node => node.kind === 'digest' && node.state === 'active').flatMap(node => node.members ?? []))
  return task.nodes.filter(node => ['intent', 'fact'].includes(node.kind) && !['open', 'running', 'paused'].includes(node.state)
    && !hot.has(node.id) && !covered.has(node.id) && task.round - node.lastRound >= coldRounds)
}

export class ExplorationWorkbench {
  readonly runner: ExplorationRunner
  private questions = new Map<TaskId, { controller: AbortController; done: Promise<void> }>()
  private compactions = new Map<TaskId, { controller: AbortController; done: Promise<string> }>()
  private closed = false
  constructor(readonly store: TaskStore, readonly driver: ExplorationDriver, readonly config: WorkbenchConfig) {
    this.runner = new ExplorationRunner(store, driver, config)
  }
  async execute(request: Action, caller: 'user' | 'agent' = 'user'): Promise<unknown> {
    if (this.closed) throw new ArtexError('CLOSED', 'Exploration service is closing')
    if (caller === 'agent' && ['scope', 'create', 'evidence'].includes(request.action)) throw new ArtexError('USER_ONLY', 'Granting task scope and uploading evidence require a user action')
    switch (request.action) {
      case 'list': return this.store.list().map(task => ({ id: task.id, title: task.title, status: task.status, revision: task.revision, updatedAt: task.updatedAt,
        goals: task.nodes.filter(node => node.kind === 'goal' && node.state === 'met').length,
        intents: task.nodes.filter(node => node.kind === 'intent').length,
        findings: task.nodes.filter(node => node.kind === 'finding').length }))
      case 'create': {
        const input = createTaskSchema.parse(request.input)
        if (!isAbsolute(input.cwd)) throw new ArtexError('INVALID_CWD', 'Working directory must be absolute')
        const task = newTask(input); await this.store.put(task); return task
      }
      case 'get': return this.store.get(request.taskId)
      case 'session': {
        const task = this.store.get(request.taskId)
        if (!taskSessions(task).some(session => session.id === request.sessionId)) throw new ArtexError('SESSION_NOT_FOUND', 'Session does not belong to this task')
        if (!this.driver.session) throw new ArtexError('UNAVAILABLE', 'Session history is unavailable')
        return this.driver.session(request.sessionId, request.offset, request.limit)
      }
      case 'start': return this.runner.start(request.taskId)
      case 'pause': return this.runner.stop(request.taskId, 'pause')
      case 'cancel': {
        const question = this.questions.get(request.taskId); const compaction = this.compactions.get(request.taskId)
        question?.controller.abort(new Error('Task cancelled')); compaction?.controller.abort(new Error('Task cancelled'))
        const task = await this.runner.stop(request.taskId, 'cancel')
        await Promise.allSettled([question?.done, compaction?.done])
        return this.store.get(task.id)
      }
      case 'goal': {
        const task = await this.store.change(request.taskId, draft => {
          if (draft.status === 'cancelled') throw new ArtexError('TERMINAL_TASK', 'Cancelled task is immutable')
          draft.nodes.push(newNode(draft, 'goal', request.text))
          if (draft.status === 'completed') draft.status = 'paused'
        }); this.runner.notify(task.id); return task
      }
      case 'hint': {
        const task = await this.store.change(request.taskId, draft => { draft.nodes.push(newNode(draft, 'hint', request.text)) })
        this.runner.notify(task.id); return task
      }
      case 'scope': {
        // Scope changes require quiescence so an already-admitted request cannot outlive its authority.
        const before = this.store.get(request.taskId)
        const validated = newTask({ title: before.title, description: before.description, goals: ['scope validation'], cwd: before.cwd, scope: request.origins })
        await this.runner.stop(request.taskId, 'pause')
        return this.store.change(request.taskId, draft => {
          draft.scope = validated.scope
        })
      }
      case 'asset': return this.asset(request.taskId, request.url, request.title)
      case 'evidence': return this.attach(request.taskId, request)
      case 'finding-report': return this.store.change(request.taskId, task => { requireNode(task, request.nodeId, 'finding').report = request.report })
      case 'coverage': return this.coverage(request.taskId)
      case 'report': return this.report(request.taskId)
      case 'retest': return this.retest(request.taskId, request.nodeId)
      case 'compact': return { digestId: await this.compact(request.taskId) }
      case 'question': return this.question(request.taskId, request.question)
    }
  }
  async asset(id: TaskId, target: string, title: string, epoch?: number): Promise<string> {
    let result = ''
    await this.store.change(id, task => {
      if (epoch !== undefined && (task.epoch !== epoch || task.status !== 'running')) throw new ArtexError('STALE_RUN', 'Task execution changed')
      const url = assertInScope(task, target).href
      const existing = task.assets.find(asset => asset.url === url)
      if (existing) { result = existing.id; return }
      result = randomUUID(); task.assets.push({ id: result, url, title, createdAt: Date.now() })
    })
    return result
  }
  async attach(id: TaskId, input: { name: string; mime: string; content: string; source: string }, epoch?: number): Promise<string> {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(input.content)) throw new ArtexError('INVALID_ATTACHMENT', 'Attachment must use canonical base64')
    const body = Buffer.from(input.content, 'base64')
    if (body.byteLength > this.config.maxAttachmentBytes) throw new ArtexError('ATTACHMENT_TOO_LARGE', 'Attachment exceeds configured size limit')
    const hash = createHash('sha256').update(body).digest('hex')
    let result = ''
    await this.store.change(id, task => {
      if (epoch !== undefined && (task.epoch !== epoch || task.status !== 'running')) throw new ArtexError('STALE_RUN', 'Task execution changed')
      const existing = task.evidence.find(evidence => evidence.sha256 === hash)
      if (existing) { result = existing.id; return }
      const evidence = evidenceSchema.parse({ id: randomUUID(), ...input, size: body.byteLength, sha256: hash, createdAt: Date.now() })
      task.evidence.push(evidence); result = evidence.id
    })
    return result
  }
  coverage(id: TaskId): { total: number; evidenced: number; untested: Task['assets'] } {
    const task = this.store.get(id)
    const tested = new Set(task.nodes.filter(node => ['fact', 'finding'].includes(node.kind) && node.state === 'confirmed' && node.evidenceIds.length > 0).flatMap(node => node.assetIds))
    const assets = task.assets.filter(asset => task.scope.length === 0 || task.scope.includes(new URL(asset.url).origin))
    return { total: assets.length, evidenced: assets.filter(asset => tested.has(asset.id)).length, untested: assets.filter(asset => !tested.has(asset.id)) }
  }
  report(id: TaskId): string {
    const task = this.store.get(id)
    const lines = [`# ${task.title}`, '', task.description, '', `Task: ${task.id}`, `Revision: ${task.revision}`, `Status: ${task.status}`, '', '## Scope', ...task.scope.map(origin => `- ${origin}`), '', '## Goals', ...task.nodes.filter(node => node.kind === 'goal').map(node => `- [${node.state}] ${node.title}`), '', '## Findings']
    for (const node of task.nodes.filter(candidate => candidate.kind === 'finding')) {
      lines.push('', `### ${node.title}`, '', `Severity: ${node.severity ?? 'info'}; state: ${node.state}`, '', node.report ?? node.detail, '', 'Evidence:')
      for (const evidenceId of node.evidenceIds) {
        const evidence = task.evidence.find(candidate => candidate.id === evidenceId)
        if (evidence) lines.push(`- ${evidence.name} (${evidence.id}, SHA-256 ${evidence.sha256}, ${evidence.size} bytes)`)
      }
    }
    return lines.join('\n')
  }
  async retest(id: TaskId, findingId: NodeId): Promise<Task> {
    const result = await this.store.change(id, task => {
      if (task.status === 'cancelled') throw new ArtexError('TERMINAL_TASK', 'Cancelled task cannot run a retest')
      const finding = requireNode(task, findingId, 'finding')
      const goal = newNode(task, 'goal', `Retest: ${finding.title}`, `Independently verify finding ${finding.id}; preserve the original evidence and record the new result.`)
      task.nodes.push(goal)
      const intent = addIntent(task, `${goal.title} (${goal.id})`, [goal.id, finding.id], 9)
      intent.retestOf = finding.id
      link(task, finding.id, intent.id, 'retests')
      if (task.status === 'completed') task.status = 'paused'
    })
    this.runner.notify(id); return result
  }
  async compact(id: TaskId): Promise<string> {
    if (this.compactions.has(id)) throw new ArtexError('BUSY', 'Task compaction is already running')
    const task = this.store.get(id)
    const candidates = coldCandidates(task, this.config.coldRounds)
    if (candidates.length < this.config.minDigestNodes) throw new ArtexError('NOT_COLD', 'Not enough settled cold nodes to summarize')
    const controller = new AbortController()
    const done = (async () => {
      const summary = await this.driver.summarize(task, candidates, AbortSignal.any([controller.signal, AbortSignal.timeout(this.config.runTimeoutMs)]))
      controller.signal.throwIfAborted()
      let digestId = ''
      await this.store.change(id, draft => {
        const eligible = new Map(coldCandidates(draft, this.config.coldRounds).map(node => [node.id, node]))
        if (candidates.some(node => eligible.get(node.id)?.updatedAt !== node.updatedAt)) throw new ArtexError('STALE_SUMMARY', 'Exploration changed while the summary was generated')
        const digest = newNode(draft, 'digest', `Exploration summary (${candidates.length})`, summary)
        digest.members = candidates.map(node => node.id); draft.nodes.push(digest)
        digest.members.forEach(nodeId => link(draft, digest.id, nodeId, 'covers')); digestId = digest.id
      })
      return digestId
    })().finally(() => this.compactions.delete(id))
    this.compactions.set(id, { controller, done }); return done
  }
  async question(id: TaskId, question: string): Promise<Task['questions'][number]> {
    if (this.questions.has(id) || this.questions.size >= 4) throw new ArtexError('BUSY', 'A side question is already running or the concurrency limit has been reached')
    const snapshot = this.store.get(id)
    const record: Task['questions'][number] = { id: randomUUID(), question, answer: '', status: 'running', snapshotRevision: snapshot.revision, createdAt: Date.now(), sessionId: randomUUID() }
    const controller = new AbortController()
    // Reserve admission synchronously, before the first persistent await.
    const active = { controller, done: Promise.resolve() }
    this.questions.set(id, active)
    active.done = (async () => {
      await this.store.change(id, task => { task.questions.push(record) })
      try {
        const answer = await this.driver.question(snapshot, question, record.sessionId, AbortSignal.any([controller.signal, AbortSignal.timeout(this.config.questionTimeoutMs)]))
        controller.signal.throwIfAborted()
        await this.store.change(id, task => { const row = task.questions.find(item => item.id === record.id); if (row) { row.answer = answer; row.status = 'done' } })
      } catch (error) {
        await this.store.change(id, task => { const row = task.questions.find(item => item.id === record.id); if (row) { row.status = controller.signal.aborted ? 'interrupted' : 'failed'; row.error = error instanceof Error ? error.message : String(error) } })
      }
    })().finally(() => this.questions.delete(id))
    await active.done
    return this.store.get(id).questions.find(item => item.id === record.id) ?? record
  }
  async close(): Promise<void> {
    this.closed = true
    for (const item of this.questions.values()) item.controller.abort(new Error('Workbench disposed'))
    for (const item of this.compactions.values()) item.controller.abort(new Error('Workbench disposed'))
    const outcomes = await Promise.allSettled([this.runner.close(), ...[...this.questions.values()].map(item => item.done), ...[...this.compactions.values()].map(item => item.done)])
    await this.store.close()
    const failed = outcomes.filter((item): item is PromiseRejectedResult => item.status === 'rejected').filter(item => !(item.reason instanceof Error && /abort|disposed/iu.test(item.reason.message)))
    if (failed.length) throw new AggregateError(failed.map(item => item.reason), 'Workbench teardown failed')
  }
}
