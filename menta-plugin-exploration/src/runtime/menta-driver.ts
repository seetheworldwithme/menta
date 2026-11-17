import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, AgentHandle, AgentSetup } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import { BlockAssembler, createUserMessage, type ContextFormed } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-persistence'
import type {} from '@deepseek-ai/dsh-session-projection-cache'
import { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeToolExecutor from '@deepseek-ai/dsh-tool-executor-native'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { MentaError, graphContext, nodeIdSchema, taskSessions, type GraphNode, type Task } from '../domain/model.ts'
import { assertInScope, type ExplorationWorkbench } from '../workbench.ts'
import type { ExplorationDriver, RunTools } from './runner.ts'
import type { SessionPage } from '../protocol.ts'
import { sessionEntries } from './session-history.ts'
import { requestEvidence } from './http.ts'
import { decodeText, httpEvidenceSchema } from '../domain/http-evidence.ts'
import { instructions, taskBoundary } from './prompts.ts'
import { selectWorkerTools } from './capabilities.ts'
import { agentFailure } from '../domain/execution-errors.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap { 'menta-exploration': { kind: 'menta-exploration'; taskId: string; role: string } & ContextFormed }
}
export interface MentaDriverConfig {
  maxAgentSteps: number
  requireNetworkApproval: boolean
  maxResponseBytes: number
  requestTimeoutMs: number
  workerNativeTools?: string[]
}
const output = {
  schema: { type: 'string' as const },
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: String(value) }],
}


/** Native Menta Agent factory consumer; it owns handles, never implements a model loop. */
export class MentaExplorationDriver implements ExplorationDriver {
  private workbench?: ExplorationWorkbench
  private handles = new Set<AgentHandle>()
  private pending = new Set<Promise<unknown>>()
  private closed = false
  constructor(private readonly ctx: Context, private readonly config: MentaDriverConfig) {}
  bind(workbench: ExplorationWorkbench): void { this.workbench = workbench }
  /** Refresh only known task sessions whose cold navigation summaries predate this plugin revision. */
  async refreshHistoricalNavigation(): Promise<void> {
    const cache = this.ctx.get('sessionProjectionCache')
    if (!cache || !this.workbench) return
    const ids = new Set(this.workbench.store.list().flatMap(task => taskSessions(task).map(session => session.id)))
    for (const raw of ids) {
      const id = SessionId(raw)
      const stored = await this.ctx.sessionPersistence.stat(id)
      if (!stored || cache.cachedSnapshot(stored.header)?.values.navigationOwner) continue
      const handle = await this.ctx.sessionPersistence.open(id, 'read')
      try { cache.coldSnapshot(handle.header, handle.inheritedEventCount, (await handle.read()).events) }
      finally { await handle.close() }
    }
  }
  async plan(task: Task, tools: RunTools, signal: AbortSignal): Promise<void> {
    // Each round reasons from the durable graph, not an ever-growing stack of obsolete full snapshots.
    const previous = await this.ctx.sessionPersistence.stat(SessionId(task.plannerSessionId), { signal })
    const sessionId = previous ? randomUUID() : task.plannerSessionId
    if (sessionId !== task.plannerSessionId) await this.workbench?.store.change(task.id, draft => { draft.plannerSessionId = sessionId })
    await this.invoke(task, 'planner', sessionId, { snapshot: graphContext(task) }, signal,
      scope => { this.installPlanner(scope, tools); this.installReader(scope, task) })
  }
  async work(task: Task, intent: GraphNode, tools: RunTools, signal: AbortSignal): Promise<void> {
    if (!intent.sessionId) throw new MentaError('MISSING_SESSION', 'Intent has no stable worker session identity')
    const cwd = join(task.cwd, '.menta-exploration', task.id, intent.id)
    await mkdir(cwd, { recursive: true })
    await this.invoke(task, 'worker', intent.sessionId, { intent, snapshot: graphContext(task) }, signal,
      (scope, agent) => { this.installWorker(scope, task, intent, tools, agent); this.installReader(scope, task) }, undefined, cwd)
  }
  async summarize(task: Task, nodes: GraphNode[], signal: AbortSignal): Promise<string> {
    return this.invoke(task, 'summary', randomUUID(), { nodes }, signal)
  }
  async question(task: Task, question: string, sessionId: string, signal: AbortSignal, progress?: (answer: string) => void): Promise<string> {
    const sessionIds = new Set([task.plannerSessionId, ...task.nodes.flatMap(node => node.sessionId ? [node.sessionId] : [])])
    const excerpts = [...this.handles].filter(handle => sessionIds.has(String(handle.agent.session.id))).map(handle => ({
      sessionId: handle.agent.session.id,
      entries: sessionEntries(handle.agent.session.snapshotEvents().slice(-12)).slice(-3).map(entry => ({ kind: entry.kind, text: entry.text.slice(0, 2000) })),
    }))
    return this.invoke(task, 'question', sessionId, { question, snapshotRevision: task.revision, snapshot: graphContext(task), excerpts: excerpts.slice(-6), history: task.questions.filter(item => item.status === 'done').slice(-4).map(item => ({ question: item.question, answer: item.answer.slice(0, 4000) })) }, signal, undefined, progress)
  }
  private async invoke(task: Task, role: keyof typeof instructions, sessionId: string, input: object, signal: AbortSignal, install?: (scope: Context, agent: Agent) => void, progress?: (answer: string) => void, cwd = task.cwd): Promise<string> {
    if (this.closed) throw new MentaError('CLOSED', 'Menta exploration driver is closed')
    signal.throwIfAborted()
    await this.workbench?.store.change(task.id, draft => {
      if (!draft.sessions.some(session => session.id === sessionId)) draft.sessions.push({ id: sessionId, role,
        title: role === 'worker' ? draft.nodes.find(node => node.sessionId === sessionId)?.title ?? draft.title
          : role === 'question' ? draft.questions.find(question => question.sessionId === sessionId)?.question ?? draft.title : role === 'planner' ? `${draft.title} · 第 ${task.round} 轮` : draft.title })
    })
    let exceeded = false
    let steps = 0
    const setup: AgentSetup = async (scope, agent) => {
      // Desktop's filesystem/shell/browser capabilities belong to a preset scope,
      // not the Host's global tool registry. Bind it before selecting allowed tools.
      if (role === 'worker' && task.nativeToolsEnabled) {
        const presets = this.ctx.get('agentPresets')
        if (presets) {
          const recorded = presets.presetForSession(agent.session)
          const preset = await presets.mount(scope, recorded ?? undefined)
          if (!recorded) agent.session.append('agent-preset/selected', { agentPreset: preset.id })
        }
      }
      // A private native executor makes an empty capability set truly tool-free, including in PTC profiles.
      await scope.plugin(NativeToolExecutor)
      // Each new/resumed scope is configured independently; child scopes do not inherit parent restrictions.
      const nativeTools = role === 'worker' && task.nativeToolsEnabled ? selectWorkerTools(scope.tools.definitions(agent).map(tool => tool.name), this.config.workerNativeTools) : []
      scope.tools.restrict({ allow: nativeTools })
      if (role === 'worker') await this.workbench?.store.change(task.id, draft => {
        const node = draft.nodes.find(node => node.sessionId === sessionId && node.state === 'running')
        if (draft.epoch === task.epoch && node) node.nativeTools = nativeTools
      })
      scope.systemPrompt.section({ name: 'mentaExploration:role', order: 100,
        text: `${instructions[role]}\n\n${taskBoundary}\n\n本轮宿主原生工具：${nativeTools.join('、') || '无'}。本方向产物目录（写文件时显式使用）：${cwd}。原始任务工作区：${task.cwd}。原生工具仍受宿主沙箱、浏览器开关及审批策略限制，不能要求绕过；不在列表中的能力不可假设存在。`, interpolate: false })
      scope.on('agent/pre-step', async (_payload, next) => {
        if (++steps > this.config.maxAgentSteps) { exceeded = true; return { kind: 'reject' } }
        return next()
      })
      if (progress) {
        let assembler = new BlockAssembler()
        scope.on('agent/assistant-stream', ({ frame }) => {
          if (frame.type === 'start') { assembler = new BlockAssembler(); progress('') }
          if (frame.type === 'chunk') {
            assembler.push(frame.chunk)
            if (frame.chunk.type === 'text-delta' || frame.chunk.type === 'block-end') {
              progress(assembler.interruptedBlocks().flatMap(block => block.type === 'text' ? [block.text] : []).join('\n'))
            }
          }
        })
      }
      install?.(scope, agent)
    }
    const selection = this.ctx.agentDefaultModel.currentSelection()
    const creation = this.open(sessionId, cwd, setup, selection, signal)
    this.pending.add(creation)
    let handle: AgentHandle
    try { handle = await creation } finally { this.pending.delete(creation) }
    this.handles.add(handle)
    const abort = () => handle.agent.cancel({ kind: 'user' })
    signal.addEventListener('abort', abort, { once: true })
    try {
      signal.throwIfAborted()
      handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: JSON.stringify(input) }], source: { kind: 'menta-exploration', taskId: task.id, role } }))
      await handle.agent.whenIdle()
      signal.throwIfAborted()
      const events = handle.agent.session.snapshotEvents()
      await this.ctx.sessions.flush(handle.agent.session)
      if (exceeded) throw new MentaError('AGENT_STEP_BUDGET', `本次 Agent 会话达到 ${this.config.maxAgentSteps} 步的执行上限。请查看会话是否反复调用工具，补充明确提示后重试。\n会话：${sessionId}`)
      const failures = events.filter(event => event.type === 'turn/end').at(-1)
      // Turn errors remain failures even when whenIdle() itself settles successfully.
      if (failures?.type === 'turn/end' && failures.data.reason.kind !== 'completed') throw new MentaError('AGENT_FAILED', agentFailure(failures.data.reason, role, sessionId))
      const last = events.filter(event => event.type === 'assistant/message').at(-1)
      const text = last?.type === 'assistant/message' ? last.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n') : ''
      if ((role === 'summary' || role === 'question') && !text.trim()) throw new MentaError('EMPTY_ANSWER', `模型未返回可读取的回答。请检查模型服务或打开任务会话查看记录后重试。\n会话：${sessionId}`)
      return text
    } finally {
      signal.removeEventListener('abort', abort)
      await handle.dispose()
      this.handles.delete(handle)
    }
  }
  private async open(sessionId: string, cwd: string, setup: AgentSetup, agentOptions: Agent['options'], signal: AbortSignal): Promise<AgentHandle> {
    const id = SessionId(sessionId)
    // Use the service contract, not error-class identity across separately installed bundles.
    const stored = await this.ctx.sessionPersistence.stat(id, { signal })
    if (stored) return this.ctx.agents.resume({ resumeSessionId: id, setup, signal })
    return this.ctx.agents.create({ sessionId: id, meta: { cwd }, agentOptions, setup, signal })
  }
  private installPlanner(scope: Context, tools: RunTools): void {
    scope.tools.register(defineTool({
      name: 'menta_add_intent', description: '创建一个范围明确且不重复的探索方向，关联已有父节点。',
      parameters: { title: { type: 'string', required: true }, parents: { type: 'array', items: { type: 'string' }, required: true }, priority: { type: 'integer', required: true }, detail: { type: 'string', description: '具体验收条件、测试账号/数据前置及不得遗漏的限制' }, dependsOn: { type: 'array', items: { type: 'string' }, description: '必须先完成的方向 ID；有登录等前置依赖时填写' } }, output,
      execute: async args => tools.addIntent(args.title, args.parents.map(id => nodeIdSchema.parse(id)), args.priority, args.detail, args.dependsOn?.map(id => nodeIdSchema.parse(id))),
    }))
    scope.tools.register(defineTool({
      name: 'menta_retry_intent', description: '重试受阻、预算耗尽或旧任务收官时取消的方向，保留历史，并说明新增证据或修正措施。每个方向最多执行三次。',
      parameters: { intentId: { type: 'string', required: true }, reason: { type: 'string', required: true } }, output,
      execute: async args => { await tools.retryIntent(nodeIdSchema.parse(args.intentId), args.reason); return '方向已重新排队' },
    }))
    scope.tools.register(defineTool({
      name: 'menta_prove_goal', description: '使用能证明目标的已有 confirmed 事实或发现节点标记目标达成。',
      parameters: { goalId: { type: 'string', required: true }, evidenceNodes: { type: 'array', items: { type: 'string' }, required: true } }, output,
      execute: async args => { await tools.proveGoal(nodeIdSchema.parse(args.goalId), args.evidenceNodes.map(id => nodeIdSchema.parse(id))); return '目标已更新' },
    }))
  }
  private installWorker(scope: Context, task: Task, intent: GraphNode, tools: RunTools, agent: Agent): void {
    const workbench = this.workbench
    if (!workbench) throw new Error('Menta exploration driver has no bound workbench')
    scope.tools.register(defineTool({
      name: 'menta_capture_tool_result', description: '把本执行会话已完成的原生工具结果保存为证据。callId 可从调用记录读取；不传则保存最近一条原生工具结果。不会保存模型自述为证据。',
      parameters: { callId: { type: 'string' }, name: { type: 'string', required: true } }, output,
      execute: async args => {
        const events = agent.session.snapshotEvents()
        const calls = new Map(events.flatMap(event => event.type === 'tool/call' ? [[String(event.data.callId), event.data] as const] : []))
        const result = [...events].reverse().find(event => event.type === 'tool/result' && (!args.callId || String(event.data.message.toolCallId) === args.callId) && selectWorkerTools([calls.get(String(event.data.message.toolCallId))?.name ?? '']).length)
        if (!result || result.type !== 'tool/result') throw new MentaError('RESULT_NOT_FOUND', '未找到本会话中已完成的原生工具结果')
        const raw = JSON.stringify({ sessionId: intent.sessionId, call: calls.get(String(result.data.message.toolCallId)), result: result.data.message })
        if (Buffer.byteLength(raw) > workbench.config.maxAttachmentBytes) throw new MentaError('ATTACHMENT_TOO_LARGE', '工具结果过大；请先用原生工具读取有界片段后再保存')
        const evidenceId = await workbench.attach(task.id, { name: args.name.slice(0, 200), mime: 'application/json', content: Buffer.from(raw).toString('base64'), source: `${intent.sessionId}:${result.data.message.toolCallId}` }, task.epoch)
        return JSON.stringify({ evidenceId, callId: result.data.message.toolCallId })
      },
    }))
    scope.tools.register(defineTool({
      name: 'menta_record_fact', description: '保存当前方向的真实观察，附已有证据和资产 ID；detail 使用中文 Markdown，明确观察与推测。',
      parameters: { title: { type: 'string', required: true }, detail: { type: 'string', required: true }, evidenceIds: { type: 'array', items: { type: 'string' }, required: true }, assetIds: { type: 'array', items: { type: 'string' }, required: true } }, output,
      execute: (args, exec) => tools.fact(args.title, args.detail, args.evidenceIds, `${intent.sessionId}:${exec.callId}`, args.assetIds),
    }))
    scope.tools.register(defineTool({
      name: 'menta_report_finding', description: '保存本任务中已真实验证的发现，引用已存储的证据。detail 使用中文 Markdown，包含复现步骤、证据、影响与限制。',
      parameters: { title: { type: 'string', required: true }, detail: { type: 'string', required: true }, severity: { type: 'string', required: true }, evidenceIds: { type: 'array', items: { type: 'string' }, required: true }, assetIds: { type: 'array', items: { type: 'string' }, required: true } }, output,
      execute: (args, exec) => {
        const severity = args.severity
        if (!['info', 'low', 'medium', 'high', 'critical'].includes(severity)) throw new MentaError('INVALID_SEVERITY', 'Unknown severity')
        return tools.finding(args.title, args.detail, severity as NonNullable<GraphNode['severity']>, args.evidenceIds, args.assetIds, `${intent.sessionId}:${exec.callId}`)
      },
    }))
    scope.tools.register(defineTool({
      name: 'menta_record_retest', description: '记录当前复测结果。确定结论必须引用新证据，保留原始发现和证据。',
      parameters: { outcome: { type: 'string', required: true }, detail: { type: 'string', required: true }, evidenceIds: { type: 'array', items: { type: 'string' }, required: true } }, output,
      execute: (args, exec) => {
        if (args.outcome !== 'confirmed' && args.outcome !== 'not-reproduced' && args.outcome !== 'inconclusive') throw new MentaError('INVALID_OUTCOME', 'Unknown retest outcome')
        return tools.retest(args.outcome, args.detail, args.evidenceIds, `${intent.sessionId}:${exec.callId}`)
      },
    }))
    scope.tools.register(defineTool({
      name: 'menta_finish_intent', description: '提交本方向最终结论。done 必须有本次真实执行记录；缺少凭据、浏览器或其他能力时使用 blocked，不能把未验证记为完成。',
      parameters: { outcome: { type: 'string', enum: ['done', 'blocked'], required: true }, summary: { type: 'string', required: true } }, output,
      execute: async (args, exec) => { await tools.finishIntent(args.outcome, args.summary); exec.concludeTurn(); return '方向结论已保存' },
    }))
    scope.tools.register(defineTool({
      name: 'menta_http_request', description: '在任务 origin 范围内发送 HTTP 请求，支持认证头、Cookie 和正文。重定向不自动跟随。保存请求/响应证据并返回 ID；输出正文只预览 16000 字，余下使用 menta_read_record。网络请求不逐次批准。',
      parameters: { url: { type: 'string', required: true }, method: { type: 'string', enum: ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'], required: true },
        headers: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { name: { type: 'string', required: true }, value: { type: 'string', required: true } } }, description: '明确发送的头，如 Content-Type、Authorization、Cookie、Origin、Range。认证信息由当前任务提供，不共享其他任务会话。' },
        body: { type: 'string', description: '原始请求正文，如 JSON、表单文本或 multipart 内容；最多 128 KiB。JSON 请同时设置 Content-Type。' },
        bodyBase64: { type: 'string', description: '二进制正文，不能与 body 同时使用。' } }, output,
      execute: (args, exec) => requestEvidence(workbench, task, intent, args, `${intent.sessionId}:${exec.callId}`, exec.signal, this.config),
    }))
    scope.tools.guard(exec => {
      const current = workbench.store.get(task.id)
      if (current.status !== 'running' || current.epoch !== task.epoch) return 'Task execution changed'
      const worker = current.nodes.find(node => node.id === intent.id)
      if (worker?.state !== 'running' || worker.runId !== intent.runId || worker.result) return '该方向已结算或执行身份已变更'
      if (exec.name === 'browser_navigate' || exec.name === 'browser_open_tab') {
        const args = exec.arguments as { url?: unknown }
        if (typeof args?.url === 'string') { try { assertInScope(current, args.url) } catch { return '目标 URL 不在任务范围内' } }
      }
      return undefined
    })
  }
  private installReader(scope: Context, task: Task): void {
    scope.tools.register(defineTool({
      name: 'menta_read_record', description: '读取当前任务的完整节点或已保存 HTTP 正文，不发送网络请求。可按文字搜索并分页；响应明确标注采集是否截断。',
      parameters: { id: { type: 'string', required: true }, offset: { type: 'integer' }, limit: { type: 'integer' }, query: { type: 'string' } }, output,
      execute: async args => {
        const current = this.workbench!.store.get(task.id)
        const node = current.nodes.find(node => node.id === args.id)
        const evidence = current.evidence.find(item => item.id === args.id)
        if (!node && !evidence) throw new MentaError('RECORD_NOT_FOUND', '记录不属于当前任务')
        let text = node ? JSON.stringify(node) : Buffer.from(evidence!.content, 'base64').toString('utf8')
        let truncated = false
        if (evidence) {
          let parsed
          try { parsed = httpEvidenceSchema.safeParse(JSON.parse(text)) } catch { /* Text attachment. */ }
          if (parsed?.success) {
            text = decodeText(Buffer.from(parsed.data.bodyBase64, 'base64'), parsed.data.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '').text
            truncated = parsed.data.truncated
          }
        }
        const limit = Math.max(1, Math.min(16000, args.limit ?? 8000))
        let offset = Math.max(0, args.offset ?? 0)
        if (args.query) { const found = text.toLowerCase().indexOf(args.query.toLowerCase(), offset); if (found < 0) return JSON.stringify({ id: args.id, found: false, capturedTruncated: truncated, totalCharacters: text.length }); offset = Math.max(offset, found - 200) }
        return JSON.stringify({ id: args.id, text: text.slice(offset, offset + limit), offset, nextOffset: Math.min(offset + limit, text.length), hasMore: offset + limit < text.length, capturedTruncated: truncated, totalCharacters: text.length })
      },
    }))
  }
  async session(sessionId: string, offset: number, limit: number): Promise<SessionPage> {
    const id = SessionId(sessionId)
    const live = this.ctx.sessions.get(id)
    let events
    if (live) events = live.snapshotEvents().slice(offset, offset + limit + 1)
    else {
      if (!await this.ctx.sessionPersistence.stat(id)) return { sessionId, entries: [], nextOffset: offset, hasMore: false }
      const handle = await this.ctx.sessionPersistence.open(id, 'read')
      try { events = (await handle.read(offset, limit + 1)).events } finally { await handle.close() }
    }
    return { sessionId, entries: sessionEntries(events.slice(0, limit)), nextOffset: offset + Math.min(limit, events.length), hasMore: events.length > limit }
  }
  async close(): Promise<void> {
    this.closed = true
    await Promise.allSettled(this.pending)
    const outcomes = await Promise.allSettled([...this.handles].map(handle => handle.dispose()))
    this.handles.clear()
    const failed = outcomes.filter(item => item.status === 'rejected')
    if (failed.length) throw new AggregateError(failed.map(item => item.reason), 'Menta Agent cleanup failed')
  }
}
