import { describe, expect, it } from 'vitest'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'
import { newTask, taskSchema, taskSessions } from '../src/domain/model.ts'
import { navigationOwnerProjection, sessionEntries } from '../src/runtime/session-history.ts'

describe('task-owned history', () => {
  it('recognizes historical source tags without renaming, archiving, or rewriting sessions', () => {
    const task = newTask({ title: 'A task', description: 'A task brief', cwd: '/tmp', goals: ['A goal'], scope: [] })
    const message = createUserMessage({ content: [{ type: 'text', text: 'Recorded context' }], source: { kind: 'artex', taskId: task.id, role: 'worker' } })
    const event: SessionEvent<'user/message'> = { type: 'user/message', seq: SessionSeq(0), time: 1, surfaceOp: 'append', data: message }
    expect(navigationOwnerProjection.apply(null, event)).toEqual({ panelId: 'artex-exploration', taskId: task.id, role: 'worker' })
    expect(sessionEntries([event])).toEqual([{ seq: 0, kind: 'context', text: 'Recorded context' }])
    expect(sessionEntries([{ ...event, data: { ...message, content: [{ type: 'text', text: 'x'.repeat(20000) }] } } as SessionEvent])[0]!.text).toHaveLength(16384)
  })
  it('preserves references from tasks saved before the session catalog existed', () => {
    const task = newTask({ title: 'Old task', description: 'Existing task', cwd: '/tmp', goals: ['A goal'], scope: [] })
    task.round = 1
    const { sessions: _, ...old } = task
    const restored = taskSchema.parse(old)
    expect(taskSessions(restored)).toEqual([{ id: task.plannerSessionId, title: task.title, role: 'planner' }])
  })
})
