import { z } from 'zod'
import { createTaskSchema, taskIdSchema, nodeIdSchema } from './domain/model.ts'

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('create'), input: createTaskSchema }),
  z.object({ action: z.enum(['start', 'pause', 'cancel', 'coverage', 'report', 'compact', 'questions']), taskId: taskIdSchema }),
  z.object({ action: z.literal('get'), taskId: taskIdSchema, includeEvidence: z.boolean().optional() }),
  z.object({ action: z.literal('evidence-get'), taskId: taskIdSchema, evidenceId: z.string().uuid() }),
  z.object({ action: z.literal('question-cancel'), taskId: taskIdSchema, questionId: z.string().uuid() }),
  z.object({ action: z.literal('goal'), taskId: taskIdSchema, text: z.string().trim().min(1).max(16000) }),
  z.object({ action: z.literal('hint'), taskId: taskIdSchema, text: z.string().trim().min(1).max(16000) }),
  z.object({ action: z.literal('scope'), taskId: taskIdSchema, origins: z.array(z.string().url()).max(100) }),
  z.object({ action: z.literal('capabilities'), taskId: taskIdSchema, nativeToolsEnabled: z.boolean() }),
  z.object({ action: z.literal('asset'), taskId: taskIdSchema, url: z.string().url(), title: z.string().max(1000) }),
  z.object({ action: z.literal('evidence'), taskId: taskIdSchema, name: z.string().min(1).max(200), mime: z.string().max(200), content: z.string().max(1400000), source: z.string().max(1000) }),
  z.object({ action: z.literal('finding-report'), taskId: taskIdSchema, nodeId: nodeIdSchema, report: z.string().max(128000) }),
  z.object({ action: z.literal('retest'), taskId: taskIdSchema, nodeId: nodeIdSchema }),
  z.object({ action: z.literal('question'), taskId: taskIdSchema, question: z.string().trim().min(1).max(4000), requestId: z.string().uuid().optional() }),
  z.object({ action: z.literal('session'), taskId: taskIdSchema, sessionId: z.string().uuid(), offset: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(50) }),
])
export type Action = z.infer<typeof actionSchema>
export const sessionPageSchema = z.object({
  sessionId: z.string().uuid(), nextOffset: z.number().int().nonnegative(), hasMore: z.boolean(),
  entries: z.array(z.object({ seq: z.number().int(), kind: z.enum(['assistant', 'context', 'call', 'tool', 'status']), text: z.string().max(16384),
    callId: z.string().optional(), name: z.string().optional(), isError: z.boolean().optional(), time: z.number().optional() })),
})
export type SessionPage = z.infer<typeof sessionPageSchema>
