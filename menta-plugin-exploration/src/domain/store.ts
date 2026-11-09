import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { MentaError, taskSchema, type Task, type TaskId } from './model.ts'

export const explorationDomain = defineDomain({
  name: 'menta_exploration', version: 1, layout: 'per-record',
  tables: { tasks: domainTable<TaskId, Task>(taskSchema) },
})
export interface TaskStore {
  list(): Task[]
  get(id: TaskId): Task
  put(task: Task): Promise<void>
  change(id: TaskId, mutate: (draft: Task) => void): Promise<Task>
  close(): Promise<void>
}
function changed(current: Task, mutate: (draft: Task) => void): Task {
  const draft = structuredClone(current)
  mutate(draft)
  draft.revision++; draft.updatedAt = Date.now()
  return taskSchema.parse(draft)
}
export class DomainTaskStore implements TaskStore {
  constructor(private readonly domain: Domain<typeof explorationDomain>) {}
  list(): Task[] { return [...this.domain.table('tasks').entries()].map(([, task]) => structuredClone(task)) }
  get(id: TaskId): Task {
    const task = this.domain.table('tasks').get(id)
    if (!task) throw new MentaError('TASK_NOT_FOUND', 'Task not found')
    return structuredClone(task)
  }
  async put(task: Task): Promise<void> { await this.domain.table('tasks').put(task.id, task) }
  async change(id: TaskId, mutate: (draft: Task) => void): Promise<Task> {
    return structuredClone(await this.domain.table('tasks').update(id, current => changed(current, mutate)))
  }
  async close(): Promise<void> { await this.domain.close() }
}

/** Deterministic store for domain/runtime tests; production uses Menta storageDomain. */
export class MemoryTaskStore implements TaskStore {
  private records = new Map<TaskId, Task>()
  private writes: Promise<unknown> = Promise.resolve()
  list(): Task[] { return [...this.records.values()].map(task => structuredClone(task)) }
  get(id: TaskId): Task {
    const task = this.records.get(id)
    if (!task) throw new MentaError('TASK_NOT_FOUND', 'Task not found')
    return structuredClone(task)
  }
  async put(task: Task): Promise<void> { this.records.set(task.id, structuredClone(taskSchema.parse(task))) }
  change(id: TaskId, mutate: (draft: Task) => void): Promise<Task> {
    const operation = this.writes.then(() => {
      const next = changed(this.get(id), mutate); this.records.set(id, next); return structuredClone(next)
    })
    this.writes = operation.catch(() => undefined)
    return operation
  }
  async close(): Promise<void> { await this.writes }
}
