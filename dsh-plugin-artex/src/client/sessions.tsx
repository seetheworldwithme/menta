import { useEffect, useState } from 'react'
import { taskSessions, type Task } from '../domain/model.ts'
import { sessionPageSchema, type Action, type SessionPage } from '../protocol.ts'
import type { T } from './locales.ts'
import { Empty, Icon } from './ui.tsx'

export function TaskSessions({ task, t, call, selected, select }: {
  task: Task; t: T; call(request: Action, signal?: AbortSignal): Promise<unknown>; selected?: string; select(id: string): void
}) {
  const sessions = taskSessions(task)
  const active = sessions.find(session => session.id === selected) ?? sessions[0]
  const [offset, setOffset] = useState(0), [page, setPage] = useState<SessionPage>(), [error, setError] = useState('')
  useEffect(() => { setOffset(0); setPage(undefined); setError('') }, [active?.id])
  useEffect(() => {
    if (!active) return
    const controller = new AbortController(); let reading = false
    const read = async () => {
      if (reading || controller.signal.aborted) return
      reading = true
      try {
        const value = sessionPageSchema.parse(await call({ action: 'session', taskId: task.id, sessionId: active.id, offset, limit: 50 }, controller.signal))
        if (!controller.signal.aborted) { setPage(value); setError('') }
      } catch (caught) { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : String(caught)) }
      finally { reading = false }
    }
    void read(); const timer = setInterval(() => { void read() }, 2000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [call, task.id, active?.id, offset])
  if (!active) return <Empty icon="chat" title={t('noSessions')} body={t('sessionsHelp')}/>
  const changePage = (value: number) => { setPage(undefined); setOffset(value) }
  return <div className="axSessionLayout"><nav className="axSessionList" aria-label={t('taskSessions')}>{sessions.map(session =>
    <button key={session.id} aria-current={active.id === session.id ? 'page' : undefined} onClick={() => select(session.id)}>
      <span className="axEyebrow">{t(`role_${session.role}`)}</span><strong>{session.title}</strong>
    </button>)}</nav><article className="axSessionReader" aria-label={t('sessionHistory')}>
    <header><span className="axEyebrow">{t(`role_${active.role}`)}</span><h2>{active.title}</h2><p className="axMuted">{t('sessionsHelp')}</p></header>
    {error && <p role="alert" className="axFailureText">{error}</p>}
    {!page ? <p>{t('loading')}</p> : !page.entries.length ? <p className="axMuted">{t('noSessionMessages')}</p> : page.entries.map(entry =>
      entry.kind === 'assistant' ? <div key={entry.seq} className="axSessionMessage"><span className="axEyebrow">{t('sessionAssistant')}</span><p className="axProse">{entry.text}</p></div>
        : <details key={entry.seq} className="axSessionEvent"><summary>{t(`session_${entry.kind}`)} <span>#{entry.seq}</span></summary><pre>{entry.text}</pre></details>)}
    <footer className="axActions"><button disabled={offset === 0} onClick={() => changePage(Math.max(0, offset - 50))}><Icon name="chevron"/>{t('sessionPrevious')}</button><span className="axQuiet">{t('sessionPage')} {Math.floor(offset / 50) + 1}</span><button disabled={!page?.hasMore} onClick={() => changePage(page!.nextOffset)}>{t('sessionNext')}<Icon name="chevron"/></button></footer>
  </article></div>
}
