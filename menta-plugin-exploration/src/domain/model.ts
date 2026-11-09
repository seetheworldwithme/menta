import { z } from 'zod'

const randomUUID = () => globalThis.crypto.randomUUID()

export const taskIdSchema = z.string().uuid().brand<'MentaTaskId'>()
export const nodeIdSchema = z.string().uuid().brand<'MentaNodeId'>()
export type TaskId = z.infer<typeof taskIdSchema>
export type NodeId = z.infer<typeof nodeIdSchema>
const text = z.string().trim().min(1).max(16000)
const id = z.string().uuid()
export const nodeSchema = z.object({
  id: nodeIdSchema, kind: z.enum(['goal', 'intent', 'fact', 'finding', 'hint', 'digest']),
  title: text, detail: z.string().max(64000).default(''),
  state: z.enum(['open', 'running', 'paused', 'done', 'blocked', 'exhausted', 'cancelled', 'met', 'abandoned', 'confirmed', 'dismissed', 'active', 'superseded']),
  priority: z.number().int().min(0).max(10).default(5),
  createdAt: z.number(), updatedAt: z.number(), lastRound: z.number().int(),
  sessionId: z.string().optional(), runId: z.string().optional(), error: z.string().optional(),
  dependsOn: z.array(nodeIdSchema).default([]), attempts: z.number().int().nonnegative().default(0),
  nativeTools: z.array(z.string()).optional(),
  result: z.object({ outcome: z.enum(['done', 'blocked']), summary: z.string().min(1).max(4000) }).optional(),
  evidenceIds: z.array(id).default([]), assetIds: z.array(id).default([]),
  severity: z.enum(['info', 'low', 'medium', 'high', 'critical']).optional(),
  report: z.string().max(128000).optional(), members: z.array(nodeIdSchema).optional(),
  retestOf: nodeIdSchema.optional(), retestOutcome: z.enum(['confirmed', 'not-reproduced', 'inconclusive']).optional(),
})
export type GraphNode = z.infer<typeof nodeSchema>
export const evidenceSchema = z.object({
  id, name: z.string().min(1).max(200), mime: z.string().max(200),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u), size: z.number().int().nonnegative(),
  content: z.string().max(1400000), createdAt: z.number(), source: z.string().max(1000),
})
export const taskSessionSchema = z.object({
  id: z.string().uuid(), role: z.enum(['planner', 'worker', 'summary', 'question']), title: z.string().max(16000),
})
export type TaskSession = z.infer<typeof taskSessionSchema>
export const taskSchema = z.object({
  id: taskIdSchema, title: z.string().trim().min(1).max(200), description: text,
  cwd: z.string().min(1), status: z.enum(['paused', 'running', 'completed', 'cancelled', 'failed']),
  revision: z.number().int().nonnegative(), epoch: z.number().int().nonnegative(),
  round: z.number().int().nonnegative(), plannerSessionId: z.string().uuid(),
  createdAt: z.number(), updatedAt: z.number(), error: z.string().optional(),
  scope: z.array(z.string().url()).max(100),
  nativeToolsEnabled: z.boolean().default(false),
  sessions: z.array(taskSessionSchema).default([]),
  nodes: z.array(nodeSchema),
  edges: z.array(z.object({ from: nodeIdSchema, to: nodeIdSchema, relation: z.enum(['supports', 'spawns', 'yields', 'covers', 'retests']) })),
  assets: z.array(z.object({ id, url: z.string().url(), title: z.string().max(1000), createdAt: z.number() })),
  receipts: z.record(z.string(), z.string()),
  evidence: z.array(evidenceSchema),
  questions: z.array(z.object({ id, question: text, answer: z.string().max(64000), status: z.enum(['running', 'done', 'failed', 'interrupted']), snapshotRevision: z.number().int(), createdAt: z.number(), sessionId: z.string().uuid(), error: z.string().optional() })),
})
export type Task = z.infer<typeof taskSchema>
/** Include references written before the task session catalog was introduced. */
export function taskSessions(task: Task): TaskSession[] {
  const sessions = new Map(task.sessions.map(session => [session.id, session]))
  const add = (session: TaskSession) => { if (!sessions.has(session.id)) sessions.set(session.id, session) }
  if (task.round > 0) add({ id: task.plannerSessionId, role: 'planner', title: task.title })
  for (const node of task.nodes) if (node.sessionId) add({ id: node.sessionId, role: 'worker', title: node.title })
  for (const question of task.questions) add({ id: question.sessionId, role: 'question', title: question.question })
  return [...sessions.values()]
}
export const taskSummarySchema = taskSchema.pick({ id: true, title: true, status: true, revision: true, updatedAt: true }).extend({ goals: z.number(), findings: z.number(), intents: z.number() })
export type TaskSummary = z.infer<typeof taskSummarySchema>
export type Evidence = z.infer<typeof evidenceSchema>
export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200), description: text,
  goals: z.array(text).min(1).max(50), cwd: z.string().min(1),
  scope: z.array(z.string().url()).max(100).default([]),
  nativeToolsEnabled: z.boolean().default(true),
})
export type CreateTask = z.input<typeof createTaskSchema>

export class MentaError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'MentaError' }
}
export function newNode(task: Task, kind: GraphNode['kind'], title: string, detail = ''): GraphNode {
  const now = Date.now()
  return nodeSchema.parse({ id: randomUUID(), kind, title, detail,
    state: kind === 'fact' || kind === 'finding' ? 'confirmed' : kind === 'hint' || kind === 'digest' ? 'active' : 'open',
    createdAt: now, updatedAt: now, lastRound: task.round })
}
export function newTask(input: CreateTask): Task {
  const now = Date.now()
  const task = taskSchema.parse({ id: randomUUID(), ...input, nativeToolsEnabled: input.nativeToolsEnabled ?? true, status: 'paused', revision: 0, epoch: 0, round: 0,
    plannerSessionId: randomUUID(), createdAt: now, updatedAt: now,
    nodes: [], edges: [], assets: [], evidence: [], questions: [], receipts: {},
    scope: [...new Set((input.scope ?? []).map(origin => {
      const url = new URL(origin)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new MentaError('INVALID_SCOPE', 'Scope entries must be HTTP(S) origins without paths or credentials')
      }
      return url.origin
    }))] })
  task.nodes.push(...input.goals.map(goal => newNode(task, 'goal', goal)))
  return task
}
export function requireNode(task: Task, nodeId: NodeId, kind?: GraphNode['kind']): GraphNode {
  const node = task.nodes.find(candidate => candidate.id === nodeId)
  if (!node || (kind !== undefined && node.kind !== kind)) throw new MentaError('NODE_NOT_FOUND', 'Node does not belong to this task or has the wrong kind')
  return node
}
export function requireRun(task: Task, epoch: number): void {
  if (task.status !== 'running' || task.epoch !== epoch) throw new MentaError('STALE_RUN', 'The task has stopped or this execution has been superseded')
}
export function link(task: Task, from: NodeId, to: NodeId, relation: Task['edges'][number]['relation']): void {
  requireNode(task, from); requireNode(task, to)
  if (from === to) throw new MentaError('INVALID_EDGE', 'A node cannot link to itself')
  if (!task.edges.some(edge => edge.from === from && edge.to === to && edge.relation === relation)) task.edges.push({ from, to, relation })
}
export function addIntent(task: Task, title: string, parents: NodeId[], priority = 5, detail = '', dependsOn: NodeId[] = []): GraphNode {
  if (parents.length === 0) throw new MentaError('PARENT_REQUIRED', 'An intent must refer to a goal, fact, hint, or prior intent')
  parents.forEach(parent => requireNode(task, parent))
  dependsOn.forEach(id => requireNode(task, id, 'intent'))
  const key = title.trim().replace(/\s+/gu, ' ').toLowerCase()
  const existing = task.nodes.find(node => node.kind === 'intent' && node.title.trim().replace(/\s+/gu, ' ').toLowerCase() === key)
  if (existing) return existing
  const node = newNode(task, 'intent', title, detail)
  node.dependsOn = [...new Set(dependsOn)]
  node.priority = priority; node.sessionId = randomUUID()
  task.nodes.push(node)
  parents.forEach(parent => link(task, parent, node.id, 'spawns'))
  return node
}
export function validateEvidence(task: Task, evidenceIds: string[]): void {
  if (evidenceIds.some(evidenceId => !task.evidence.some(evidence => evidence.id === evidenceId))) {
    throw new MentaError('EVIDENCE_NOT_FOUND', 'Evidence must already exist in this task')
  }
}
export function hotNodeIds(task: Task): Set<NodeId> {
  const live = task.nodes.filter(node => node.kind === 'intent' && ['open', 'running', 'paused'].includes(node.state)).map(node => node.id)
  const hot = new Set(live); const queue = [...live]
  while (queue.length) {
    const current = queue.pop()
    for (const edge of task.edges) {
      if (edge.relation === 'covers' || edge.relation === 'supports') continue
      if (edge.to === current && !hot.has(edge.from)) { hot.add(edge.from); queue.push(edge.from) }
    }
  }
  for (const edge of task.edges) if (live.includes(edge.from)) hot.add(edge.to)
  return hot
}
export function graphContext(task: Task): object {
  const hot = hotNodeIds(task)
  const covered = new Set(task.nodes.filter(node => node.kind === 'digest' && node.state === 'active').flatMap(node => node.members ?? []).filter(id => !hot.has(id)))
  return { taskId: task.id, title: task.title, description: task.description, scope: task.scope, round: task.round,
    nodes: task.nodes.filter(node => !covered.has(node.id)).map(({ report: _report, ...node }) => ({ ...node, detail: node.detail.slice(0, 1200), detailTruncated: node.detail.length > 1200 })),
    completionBlockers: task.nodes.filter(node => node.kind === 'intent' && node.state !== 'done').map(node => ({ id: node.id, title: node.title, state: node.state, result: node.result })),
    capabilities: { httpMethods: ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'], customHeaders: true, requestBody: true, nativeToolsEnabled: task.nativeToolsEnabled, nativeTools: '以本轮角色提示列出的宿主工具及其审批状态为准' },
    edges: task.edges, assets: task.assets, evidence: task.evidence.map(({ id, name, mime, size }) => ({ id, name, mime, size })) }
}
