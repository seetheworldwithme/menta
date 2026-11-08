import { useEffect, useState, type FormEvent } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-connection/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { z } from 'zod'
import { taskSchema, taskSummarySchema, type GraphNode, type Task, type TaskId, type TaskSummary } from '../domain/model.ts'
import type { Action } from '../protocol.ts'
import { en, zh, type Key } from './locales.ts'
import { styles } from './styles.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { artex: Key } }
type T = (key: Key) => string
type Call = (request: Action, signal?: AbortSignal) => Promise<unknown>
const PANEL_ID = 'artex-exploration' as MainPanelId
const lines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
function download(name: string, content: BlobPart, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url)
}
function Icon(): React.JSX.Element {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m5 5 14 1-7 13L5 5Zm0 0 7 7 7-6M12 12v7"/><circle cx="5" cy="5" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="19" r="2"/></svg>
}
export const inject = ['slots', 'locale', 'connection', 'uiWorkspace', 'sessions']
export function apply(ctx: Context): void {
  ctx.locale.register('artex', { zh, en })
  const t = ctx.locale.bind('artex')
  const connection = ctx.get('connection') as ConnectionHandle
  const call: Call = async (request, signal) => {
    const result = await connection.rpc.call('/api', 'artex/action', request, signal)
    if (!result.ok) throw new Error(`${result.error.message} (${result.error.code})`)
    return result.value
  }
  const openSession = async (id: string) => {
    // Disposed Workers remain durable; refresh the official catalog before retaining one.
    await ctx.sessions.refresh()
    ctx.uiWorkspace.openSession(id as SessionId)
  }
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: 'artex', inject: () => ({ call, t, openSession }) }, WorkbenchPage))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 35, locale: 'artex', label: () => t('title') }, Icon))
}

export function WorkbenchPage({ call, t, openSession }: { call: Call; t: T; openSession(id: string): Promise<void> }): React.JSX.Element {
  const [tasks, setTasks] = useState<TaskSummary[]>([])
  const [selected, setSelected] = useState<TaskId>()
  const [task, setTask] = useState<Task>()
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let reading = false
    const read = async () => {
      if (reading || controller.signal.aborted) return
      reading = true
      try {
        const catalog = z.array(taskSummarySchema).parse(await call({ action: 'list' }, controller.signal))
        const detail = selected ? taskSchema.parse(await call({ action: 'get', taskId: selected }, controller.signal)) : undefined
        if (!controller.signal.aborted) { setTasks(catalog); setTask(detail); setLoaded(true) }
      } catch (caught) { if (!controller.signal.aborted) setError(message(caught)) }
      finally { reading = false }
    }
    void read()
    const timer = setInterval(() => { void read() }, 2000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [call, selected, refresh])
  const perform = async (request: Action): Promise<unknown> => {
    setBusy(true); setError('')
    try { const result = await call(request); setRefresh(value => value + 1); return result }
    catch (caught) { setError(message(caught)); throw caught }
    finally { setBusy(false) }
  }
  const act = (request: Action) => { void perform(request).catch(() => undefined) }
  return <div className="artexPage"><style>{styles}</style>
    <header className="artexToolbar"><div className="artexActions">{selected && <button onClick={() => { setSelected(undefined); setTask(undefined) }}>{t('back')}</button>}<h1>{task?.title ?? t('title')}</h1></div>
      <div className="artexActions"><button onClick={() => setRefresh(value => value + 1)}>{t('refresh')}</button><button data-primary onClick={() => setCreating(value => !value)}>{creating ? t('close') : t('newTask')}</button></div></header>
    {error && <div role="alert" className="artexError">{error}</div>}
    {creating ? <NewTask t={t} busy={busy} create={async input => {
      const result = taskSchema.parse(await perform({ action: 'create', input })); setCreating(false); setTask(result); setSelected(result.id)
    }}/> : selected ? task ? <TaskDetail key={task.id} task={task} t={t} busy={busy} act={act} perform={perform} openSession={id => { void openSession(id).catch(caught => setError(message(caught))) }}/> : <p>{t('loading')}</p> : <>
      <input className="artexSearch" aria-label={t('search')} placeholder={t('search')} value={search} onChange={event => setSearch(event.target.value)}/>
      {!loaded ? <p>{t('loading')}</p> : tasks.length === 0 ? <div className="artexEmpty">{t('empty')}</div> : <table><thead><tr><th>{t('name')}</th><th>{t('status')}</th><th>{t('intents')}</th><th>{t('findings')}</th><th>{t('actions')}</th></tr></thead><tbody>
        {tasks.filter(item => item.title.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.updatedAt - a.updatedAt).map(item => <tr key={item.id}><td><button onClick={() => setSelected(item.id)}>{item.title}</button></td><td>{t(`status_${item.status}`)}</td><td>{item.intents}</td><td>{item.findings}</td><td><button onClick={() => setSelected(item.id)}>{t('overview')}</button></td></tr>)}
      </tbody></table>}
    </>}
  </div>
}
function NewTask({ t, busy, create }: { t: T; busy: boolean; create(input: Extract<Action, { action: 'create' }>['input']): Promise<void> }): React.JSX.Element {
  const [title, setTitle] = useState(''); const [description, setDescription] = useState(''); const [goals, setGoals] = useState(''); const [cwd, setCwd] = useState(''); const [scope, setScope] = useState('')
  return <form className="artexForm" onSubmit={event => { event.preventDefault(); void create({ title, description, goals: lines(goals), cwd, scope: lines(scope) }).catch(() => undefined) }}>
    <label>{t('name')}<input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)}/></label>
    <label>{t('description')}<textarea required value={description} onChange={event => setDescription(event.target.value)}/></label>
    <label>{t('goals')} · {t('onePerLine')}<textarea required value={goals} onChange={event => setGoals(event.target.value)}/></label>
    <label>{t('cwd')}<input required value={cwd} onChange={event => setCwd(event.target.value)}/></label>
    <label>{t('scope')}<textarea value={scope} onChange={event => setScope(event.target.value)}/></label>
    <p className="artexMuted">{t('scopeNote')}</p><div><button data-primary disabled={busy}>{t('create')}</button></div>
  </form>
}
type Tab = 'overview' | 'graph' | 'findings' | 'assets' | 'evidence' | 'questions' | 'report'
function TaskDetail({ task, t, busy, act, perform, openSession }: { task: Task; t: T; busy: boolean; act(request: Action): void; perform(request: Action): Promise<unknown>; openSession(id: string): void }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('overview'); const [cancelConfirm, setCancelConfirm] = useState(false)
  const [selected, setSelected] = useState<GraphNode['id']>()
  const [scope, setScope] = useState(task.scope.join('\n'))
  const scopeText = task.scope.join('\n')
  useEffect(() => setScope(scopeText), [scopeText])
  const [assetUrl, setAssetUrl] = useState(''); const [assetTitle, setAssetTitle] = useState('')
  const [question, setQuestion] = useState(''); const [report, setReport] = useState(''); const [coverage, setCoverage] = useState('')
  const node = task.nodes.find(item => item.id === selected)
  const tabs: Tab[] = ['overview', 'graph', 'findings', 'assets', 'evidence', 'questions', 'report']
  return <>
    <div className="artexToolbar"><div className="artexStats"><span>{t(`status_${task.status}`)}</span><span>{t('round')} {task.round}</span><span>{t('revision')} {task.revision}</span></div><div className="artexActions">
      <button disabled={busy || task.status === 'running' || task.status === 'cancelled' || task.status === 'completed'} onClick={() => act({ action: 'start', taskId: task.id })}>{t('start')}</button>
      <button disabled={busy || task.status !== 'running'} onClick={() => act({ action: 'pause', taskId: task.id })}>{t('pause')}</button>
      <button disabled={busy || task.status === 'cancelled' || task.status === 'completed'} onClick={() => { if (cancelConfirm) act({ action: 'cancel', taskId: task.id }); setCancelConfirm(value => !value) }}>{t(cancelConfirm ? 'confirmCancel' : 'cancel')}</button>
    </div></div>
    {task.error && <div className="artexError">{task.error}</div>}
    <p className="artexMuted">{t('approvalNote')}</p>
    <div className="artexTabs" role="tablist">{tabs.map(item => <button className="artexTab" role="tab" key={item} aria-selected={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}</div>
    {tab === 'overview' && <>
      <p>{task.description}</p><div className="artexSection"><h2>{t('goals')}</h2>{task.nodes.filter(item => item.kind === 'goal').map(item => <div className="artexItem" key={item.id}>{item.title} <span className="artexMuted">{t(`state_${item.state}`)}</span></div>)}
      <TextAction t={t} label="goal" busy={busy} submit={text => perform({ action: 'goal', taskId: task.id, text })}/></div>
      <div className="artexSection"><h2>{t('hint')}</h2>{task.nodes.filter(item => item.kind === 'hint').map(item => <p key={item.id}>{item.title}</p>)}<TextAction t={t} label="hint" busy={busy} submit={text => perform({ action: 'hint', taskId: task.id, text })}/></div>
      <div className="artexSection artexForm"><label>{t('scope')}<textarea value={scope} onChange={event => setScope(event.target.value)}/></label><p className="artexMuted">{t('scopeNote')}</p><div><button disabled={busy} onClick={() => act({ action: 'scope', taskId: task.id, origins: lines(scope) })}>{t('scopeSave')}</button></div></div>
    </>}
    {tab === 'graph' && <><div className="artexToolbar"><span className="artexMuted">{task.nodes.length} / {task.edges.length}</span><button disabled={busy} onClick={() => act({ action: 'compact', taskId: task.id })}>{t('compact')}</button></div><div className="artexSplit"><Graph task={task} selected={selected} select={setSelected} t={t}/><aside className="artexDetail"><h2>{t('nodeDetail')}</h2>{node ? <><p>{t(`kind_${node.kind}`)} · {t(`state_${node.state}`)}</p><h3>{node.title}</h3><pre>{node.detail}</pre>{node.error && <p role="alert">{node.error}</p>}{node.retestOutcome && <p>{node.retestOutcome}</p>}{node.sessionId && <button onClick={() => openSession(node.sessionId!)}>{t('openSession')}</button>}{node.evidenceIds.map(id => <p key={id} className="artexMuted">{t('evidence')}: {id}</p>)}</> : <p className="artexMuted">{t('noItems')}</p>}</aside></div></>}
    {tab === 'findings' && <div className="artexList">{task.nodes.filter(item => item.kind === 'finding').map(item => <Finding key={item.id} task={task} node={item} t={t} busy={busy} perform={perform} act={act}/>)}{!task.nodes.some(item => item.kind === 'finding') && <p className="artexMuted">{t('noItems')}</p>}</div>}
    {tab === 'assets' && <><div className="artexToolbar"><span>{task.assets.length}</span><button disabled={busy} onClick={() => { void perform({ action: 'coverage', taskId: task.id }).then(value => setCoverage(JSON.stringify(value, null, 2))).catch(() => undefined) }}>{t('coverage')}</button></div>{coverage && <pre>{coverage}</pre>}
      {task.assets.map(asset => <div className="artexItem" key={asset.id}><div>{asset.title}</div><code>{asset.url}</code></div>)}<form className="artexForm artexSection" onSubmit={event => { event.preventDefault(); void perform({ action: 'asset', taskId: task.id, url: assetUrl, title: assetTitle }).then(() => { setAssetUrl(''); setAssetTitle('') }).catch(() => undefined) }}><label>{t('assetUrl')}<input required type="url" value={assetUrl} onChange={event => setAssetUrl(event.target.value)}/></label><label>{t('assetTitle')}<input value={assetTitle} onChange={event => setAssetTitle(event.target.value)}/></label><div><button disabled={busy}>{t('addAsset')}</button></div></form></>}
    {tab === 'evidence' && <><label>{t('upload')}<input type="file" disabled={busy} onChange={event => {
      const file = event.target.files?.[0]; if (!file) return
      void file.arrayBuffer().then(buffer => { const bytes = new Uint8Array(buffer); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return perform({ action: 'evidence', taskId: task.id, name: file.name, mime: file.type || 'application/octet-stream', content: btoa(binary), source: 'user upload' }) }).catch(() => undefined)
      event.target.value = ''
    }}/></label><div className="artexList">{task.evidence.map(item => <div className="artexItem" key={item.id}><div className="artexToolbar"><span>{item.name} · {item.size}</span><button onClick={() => { const binary = atob(item.content); const body = Uint8Array.from(binary, character => character.charCodeAt(0)); download(item.name, body, item.mime) }}>{t('download')}</button></div><p className="artexMuted">SHA-256 {item.sha256}</p><p className="artexMuted">{t('source')}: {item.source}</p></div>)}</div></>}
    {tab === 'questions' && <><form className="artexForm" onSubmit={event => { event.preventDefault(); void perform({ action: 'question', taskId: task.id, question }).then(() => setQuestion('')).catch(() => undefined) }}><label>{t('question')}<textarea required maxLength={4000} value={question} onChange={event => setQuestion(event.target.value)}/></label><div><button disabled={busy}>{t('request')}</button></div></form>{[...task.questions].reverse().map(item => <div className="artexItem" key={item.id}><h3>{item.question}</h3><p className="artexMuted">{t(`question_${item.status}`)} · {t('snapshot')} {item.snapshotRevision}</p><pre>{item.answer || item.error}</pre></div>)}</>}
    {tab === 'report' && <><div className="artexActions"><button disabled={busy} onClick={() => { void perform({ action: 'report', taskId: task.id }).then(value => setReport(z.string().parse(value))).catch(() => undefined) }}>{t('refresh')}</button><button disabled={!report} onClick={() => download(`${task.title}.md`, report, 'text/markdown;charset=utf-8')}>{t('exportReport')}</button></div><pre>{report}</pre></>}
  </>
}
function TextAction({ t, label, busy, submit }: { t: T; label: 'hint' | 'goal'; busy: boolean; submit(text: string): Promise<unknown> }): React.JSX.Element {
  const [text, setText] = useState('')
  return <form className="artexForm" onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(text).then(() => setText('')).catch(() => undefined) }}><label>{t(label)}<textarea required value={text} onChange={event => setText(event.target.value)}/></label><div><button disabled={busy}>{t('add')}</button></div></form>
}
function Finding({ task, node, t, busy, act, perform }: { task: Task; node: GraphNode; t: T; busy: boolean; act(request: Action): void; perform(request: Action): Promise<unknown> }): React.JSX.Element {
  const [report, setReport] = useState(node.report ?? node.detail)
  return <article className="artexItem"><div className="artexToolbar"><h2>{node.title}</h2><span>{node.severity}</span></div><pre>{node.detail}</pre><p className="artexMuted">{t('evidence')}: {node.evidenceIds.map(id => task.evidence.find(item => item.id === id)?.name ?? id).join(', ')}</p><label>{t('report')}<textarea value={report} onChange={event => setReport(event.target.value)}/></label><div className="artexActions"><button disabled={busy} onClick={() => { void perform({ action: 'finding-report', taskId: task.id, nodeId: node.id, report }).catch(() => undefined) }}>{t('saveReport')}</button><button disabled={busy} onClick={() => act({ action: 'retest', taskId: task.id, nodeId: node.id })}>{t('retest')}</button></div></article>
}
function Graph({ task, selected, select, t }: { task: Task; selected?: GraphNode['id']; select(id: GraphNode['id']): void; t: T }): React.JSX.Element {
  const kinds = (['goal', 'hint', 'intent', 'fact', 'finding', 'digest'] as const).filter(kind => task.nodes.some(node => node.kind === kind))
  const positions = new Map<GraphNode['id'], { x: number; y: number }>()
  for (const [column, kind] of kinds.entries()) task.nodes.filter(node => node.kind === kind).forEach((node, row) => positions.set(node.id, { x: column * 190 + 8, y: row * 88 + 24 }))
  const height = Math.max(260, ...[...positions.values()].map(position => position.y + 80))
  return <div className="artexGraph"><svg width={Math.max(220, kinds.length * 190 + 8)} height={height} role="group" aria-label={t('graph')}>
    {task.edges.map((edge, index) => { const from = positions.get(edge.from); const to = positions.get(edge.to); return from && to ? <line key={index} x1={from.x + 164} y1={from.y + 28} x2={to.x} y2={to.y + 28}/> : null })}
    {task.nodes.map(node => { const at = positions.get(node.id)!; return <g key={node.id} transform={`translate(${at.x},${at.y})`} role="button" tabIndex={0} aria-selected={node.id === selected} aria-label={`${t(`kind_${node.kind}`)}: ${node.title}`} onClick={() => select(node.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(node.id) } }}><title>{node.title}</title><rect width="164" height="60" rx="8"/><text x="10" y="20">{t(`kind_${node.kind}`)} · {t(`state_${node.state}`)}</text><text x="10" y="43">{node.title.length > 16 ? `${node.title.slice(0, 16)}…` : node.title}</text></g> })}
  </svg></div>
}
