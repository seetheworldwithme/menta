import { useEffect, useState } from 'react'
import { taskSessions, type Task, type TaskSession } from '../domain/model.ts'
import { sessionPageSchema, type Action, type SessionPage } from '../protocol.ts'
import type { T } from './locales.ts'
import { Markdown } from './markdown.tsx'
import { Empty, Icon, Status, dateLabel } from './ui.tsx'

type Entry = SessionPage['entries'][number]
const roles: TaskSession['role'][] = ['worker', 'planner', 'question', 'summary']
const compactTitle = (title: string) => title.replace(/^https?:\/\/[^\s]+\s+/u, '')
function callHint(text: string): string {
  try {
    const value = JSON.parse(text)
    return String(value.url ?? value.file_path ?? value.path ?? value.command ?? value.title ?? value.summary ?? '').slice(0, 150)
  } catch { return '' }
}
function ToolEvent({ entry, result, t }: { entry: Entry; result?: Entry; t: T }) {
  const failed = result?.isError ?? entry.isError
  return <details className="axSessionTool" data-error={failed || undefined}>
    <summary><Icon name="branch" size={13}/><code>{entry.name ?? t('session_tool')}</code><span className="axToolHint">{callHint(entry.text)}</span><span className="axQuiet">{result || entry.kind === 'tool' ? t(failed ? 'toolFailed' : 'toolReturned') : t('session_call')}</span></summary>
    {entry.kind === 'call' && <div><span className="axEyebrow">{t('toolArguments')}</span><pre>{entry.text}</pre></div>}
    {(result || entry.kind === 'tool') && <div><span className="axEyebrow">{t('session_tool')}</span><pre>{result?.text ?? entry.text}</pre></div>}
  </details>
}
function Transcript({ page, t }: { page: SessionPage; t: T }) {
  const contexts = page.entries.filter(entry => entry.kind === 'context').filter((entry, index, all) => all.findIndex(item => item.text === entry.text) === index)
  const calls = new Set(page.entries.filter(entry => entry.kind === 'call').map(entry => entry.callId))
  const results = new Map(page.entries.filter(entry => entry.kind === 'tool').map(entry => [entry.callId, entry]))
  return <>
    {contexts.length > 0 && <details className="axSessionContext"><summary>{t('session_context')} <span className="axCount">{contexts.length}</span></summary>{contexts.map(entry => <pre key={entry.seq}>{entry.text}</pre>)}</details>}
    {page.entries.map(entry => {
      if (entry.kind === 'context' || (entry.kind === 'tool' && entry.callId && calls.has(entry.callId))) return null
      if (entry.kind === 'call' || entry.kind === 'tool') return <ToolEvent key={entry.seq} entry={entry} result={entry.kind === 'call' ? results.get(entry.callId) : undefined} t={t}/>
      if (entry.kind === 'assistant') return <div key={entry.seq} className="axSessionMessage"><span className="axEyebrow">{t('sessionAssistant')}{entry.time ? ` · ${dateLabel(entry.time)}` : ''}</span><Markdown text={entry.text} t={t}/></div>
      return <details key={entry.seq} className="axSessionStatus"><summary>{t('session_status')}</summary><pre>{entry.text}</pre></details>
    })}
  </>
}
export function TaskSessions({ task, t, call, selected, select }: {
  task: Task; t: T; call(request: Action, signal?: AbortSignal): Promise<unknown>; selected?: string; select(id: string): void
}) {
  const sessions = taskSessions(task)
  const active = sessions.find(session => session.id === selected)
    ?? sessions.find(session => task.nodes.some(node => node.sessionId === session.id && node.state === 'running')) ?? sessions.at(-1)
  const [offset, setOffset] = useState(0), [page, setPage] = useState<SessionPage>(), [error, setError] = useState(''), [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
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
  const visible = sessions.filter(session => (filter === 'all' || session.role === filter) && session.title.toLowerCase().includes(query.toLowerCase()))
  const node = task.nodes.find(node => node.sessionId === active.id)
  return <div className="axSessionLayout"><nav className="axSessionList" aria-label={t('taskSessions')}>
    <div className="axSessionFilters"><div className="axSearch"><Icon name="search" size={14}/><input aria-label={t('searchSessions')} placeholder={t('searchSessions')} value={query} onChange={event => setQuery(event.target.value)}/></div><select aria-label={t('sessionRole')} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">{t('allSessions')} · {sessions.length}</option>{roles.map(role => <option value={role} key={role}>{t(`role_${role}`)} · {sessions.filter(session => session.role === role).length}</option>)}</select></div>
    <div className="axSessionGroups">{!visible.length && <p className="axMuted">{t('noMatches')}</p>}{roles.map(role => {
      const group = visible.filter(session => session.role === role).reverse()
      if (!group.length) return null
      return <section key={role}><h3>{t(`role_${role}`)}<span className="axCount">{group.length}</span></h3>{group.map(session => {
        const item = task.nodes.find(node => node.sessionId === session.id)
        return <button className="axSessionEntry" key={session.id} title={session.title} aria-label={`${t(`role_${role}`)} · ${session.title}`} aria-current={active.id === session.id ? 'page' : undefined} onClick={() => select(session.id)}><strong>{compactTitle(session.title)}</strong>{item && <Status value={item.state} node t={t}/>}</button>
      })}</section>
    })}</div></nav><article className="axSessionReader" aria-label={t('sessionHistory')}>
    <header><div className="axRow"><span className="axEyebrow">{t(`role_${active.role}`)}</span>{node && <Status value={node.state} node t={t}/>}</div><h2>{active.title}</h2>{node?.nativeTools && <details className="axSessionCapabilities"><summary>{t('availableTools')} · {node.nativeTools.length}</summary><p>{node.nativeTools.join(' · ') || t('nativeDisabled')}</p></details>}</header>
    {error && <p role="alert" className="axFailureText">{error}</p>}
    {!page ? <p>{t('loading')}</p> : !page.entries.length ? <p className="axMuted">{t('noSessionMessages')}</p> : <Transcript page={page} t={t}/>}
    <footer className="axActions"><button disabled={offset === 0} onClick={() => changePage(Math.max(0, offset - 50))}><Icon name="chevron"/>{t('sessionPrevious')}</button><span className="axQuiet">{t('sessionPage')} {Math.floor(offset / 50) + 1}</span><button disabled={!page?.hasMore} onClick={() => changePage(page!.nextOffset)}>{t('sessionNext')}<Icon name="chevron"/></button></footer>
  </article></div>
}
