import { z } from 'zod'
import { createTaskSchema, taskIdSchema, nodeIdSchema } from './domain/model.ts'

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('create'), input: createTaskSchema }),
  z.object({ action: z.enum(['get', 'start', 'pause', 'cancel', 'coverage', 'report', 'compact']), taskId: taskIdSchema }),
  z.object({ action: z.literal('goal'), taskId: taskIdSchema, text: z.string().trim().min(1).max(16000) }),
  z.object({ action: z.literal('hint'), taskId: taskIdSchema, text: z.string().trim().min(1).max(16000) }),
  z.object({ action: z.literal('scope'), taskId: taskIdSchema, origins: z.array(z.string().url()).max(100) }),
  z.object({ action: z.literal('asset'), taskId: taskIdSchema, url: z.string().url(), title: z.string().max(1000) }),
  z.object({ action: z.literal('evidence'), taskId: taskIdSchema, name: z.string().min(1).max(200), mime: z.string().max(200), content: z.string().max(1400000), source: z.string().max(1000) }),
  z.object({ action: z.literal('finding-report'), taskId: taskIdSchema, nodeId: nodeIdSchema, report: z.string().max(128000) }),
  z.object({ action: z.literal('retest'), taskId: taskIdSchema, nodeId: nodeIdSchema }),
  z.object({ action: z.literal('question'), taskId: taskIdSchema, question: z.string().trim().min(1).max(4000) }),
])
export type Action = z.infer<typeof actionSchema>
