import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { SessionPage } from '../protocol.ts'

const ownerSchema = z.object({ panelId: z.literal('artex-exploration'), taskId: z.string().uuid(), role: z.string() }).nullable()
type NavigationOwner = z.infer<typeof ownerSchema>
const readableArguments = (value: string): string => {
  try { return JSON.stringify(JSON.parse(value), null, 2) } catch { return value }
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap { navigationOwner: NavigationOwner }
}
/** Fold existing source tags too, so historical exploration sessions move with their tasks. */
export const navigationOwnerProjection = {
  key: 'navigationOwner', stateVersion: 1, stateSchema: ownerSchema, init: (): NavigationOwner => null,
  apply: (state, event) => {
    if (state || event.type !== 'user/message' || event.data.source.kind !== 'artex') return state
    return ownerSchema.parse({ panelId: 'artex-exploration', taskId: event.data.source.taskId, role: event.data.source.role })
  },
  wire: { viewSchema: ownerSchema, view: state => state },
} satisfies ProjectionDefinition<'navigationOwner', NavigationOwner>
/** Return readable committed text and tool calls; never execute or resume the session. */
export function sessionEntries(events: readonly SessionEvent[]): SessionPage['entries'] {
  const entries: SessionPage['entries'] = []
  for (const event of events) {
    let kind: SessionPage['entries'][number]['kind']; let text: string
    if (event.type === 'user/message') {
      kind = 'context'; text = event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
    } else if (event.type === 'assistant/message' || event.type === 'tool/result') {
      kind = event.type === 'tool/result' ? 'tool' : 'assistant'
      if (kind === 'assistant' && !event.data.message.content.some(block => block.type === 'text' && block.text.trim())) kind = 'call'
      text = event.data.message.content.flatMap(block => block.type === 'text' ? [block.text]
        : block.type === 'tool-call' ? [`${block.name}\n${readableArguments(block.arguments)}`] : []).join('\n')
    } else if (event.type === 'turn/end') {
      kind = 'status'; text = JSON.stringify(event.data.reason)
    } else continue
    if (text) entries.push({ seq: event.seq, kind, text: text.length > 16384 ? `${text.slice(0, 16383)}…` : text })
  }
  return entries
}
