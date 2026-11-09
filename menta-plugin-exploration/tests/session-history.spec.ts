import { describe, expect, it } from 'vitest'
import { createUserMessage, createAssistantMessage, createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type SessionEvent } from '@deepseek-ai/dsh-session'
import { newTask, taskSchema, taskSessions } from '../src/domain/model.ts'
import { navigationOwnerProjection, sessionEntries } from '../src/runtime/session-history.ts'

describe('task-owned history', () => {
  it('recognizes historical source tags without renaming, archiving, or rewriting sessions', () => {
    const task = newTask({ title: 'A task', description: 'A task brief', cwd: '/tmp', goals: ['A goal'], scope: [] })
    const message = createUserMessage({ content: [{ type: 'text', text: 'Recorded context' }], source: { kind: 'menta-exploration', taskId: task.id, role: 'worker' } })
    const event: SessionEvent<'user/message'> = { type: 'user/message', seq: SessionSeq(0), time: 1, surfaceOp: 'append', data: message }
    expect(navigationOwnerProjection.apply(null, event)).toEqual({ panelId: 'menta-exploration', taskId: task.id, role: 'worker' })
    expect(sessionEntries([event])).toMatchObject([{ seq: 0, kind: 'context', text: 'Recorded context', time: 1 }])
    expect(sessionEntries([{ ...event, data: { ...message, content: [{ type: 'text', text: 'x'.repeat(20000) }] } } as SessionEvent])[0]!.text).toHaveLength(16384)
  })
  it('preserves references from tasks saved before the session catalog existed', () => {
    const task = newTask({ title: 'Old task', description: 'Existing task', cwd: '/tmp', goals: ['A goal'], scope: [] })
    task.round = 1
    const { sessions: _, ...old } = task
    const restored = taskSchema.parse(old)
    expect(taskSessions(restored)).toEqual([{ id: task.plannerSessionId, title: task.title, role: 'planner' }])
  })
  it('keeps mixed assistant text and each committed call once, with result correlation and errors', () => {
    const callId = ToolCallId('owned-call')
    const common = { time: 1 }
    const entries = sessionEntries([
      { ...common, seq: SessionSeq(0), type: 'assistant/message', surfaceOp: 'append', data: { turn: 1, step: 1, stream: [], message: createAssistantMessage({ source: { provider: 'fixture', model: 'fixture' }, content: [
        { type: 'text', text: '读取实际文件。' }, { type: 'tool-call', id: callId, name: 'read', arguments: '{"file_path":"proof.txt"}' },
      ] }) } },
      { ...common, seq: SessionSeq(1), type: 'tool/call', data: { turn: 1, step: 1, callId, name: 'read', arguments: '{"file_path":"proof.txt"}' } },
      { ...common, seq: SessionSeq(2), type: 'tool/result', surfaceOp: 'append', data: { turn: 1, step: 1, message: createToolResultMessage({ callId, isError: true, content: [{ type: 'text', text: 'File not found' }] }) } },
    ])
    expect(entries.map(entry => entry.kind)).toEqual(['assistant', 'call', 'tool'])
    expect(entries[0]?.text).toBe('读取实际文件。')
    expect(entries[1]).toMatchObject({ name: 'read', callId: 'owned-call' })
    expect(entries[2]).toMatchObject({ name: 'read', callId: 'owned-call', isError: true, text: 'File not found' })
  })
})
