import { useEffect, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { z } from 'zod'
import { createTaskSchema, taskSchema, taskSummarySchema, type Task, type TaskId, type TaskSummary } from '../domain/model.ts'
import type { Action } from '../protocol.ts'
import { en, zh, type Key, type T } from './locales.ts'
import { styles } from './styles.ts'
import { executionError } from '../domain/execution-errors.ts'
import { Icon, Modal, Status, dateLabel, type Glyph } from './ui.tsx'
import { TaskSessions } from './sessions.tsx'
import { Questions } from './questions.tsx'
import { TaskWizard } from './wizard.tsx'
import { Execution, GraphPanel, Findings, Resources, Report, TaskSettings, type SectionProps } from './sections.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { mentaExploration: Key } }
export type Call = (request: Action, signal?: AbortSignal) => Promise<unknown>
interface Navigation { selected?: TaskId }
const PANEL_ID = 'menta-exploration' as MainPanelId
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
export const inject = ['slots', 'locale', 'connection']
export function apply(ctx: Context): void {
  ctx.locale.register('mentaExploration', { zh, en })
  const t = ctx.locale.bind('mentaExploration')
  const connection = ctx.get('connection') as ConnectionHandle
  const navigation: Navigation = {}
  const call: Call = async (request, signal) => {
    const result = await connection.rpc.call('/api', 'menta-exploration/action', request, signal)
    if (!result.ok) throw new Error(`${result.error.message} (${result.error.code})`)
    return result.value
  }
  ctx.slots.inject('main', () => ctx.slots.register({ name:'main', key:PANEL_ID, locale:'mentaExploration', inject:() => ({call,t,navigation}) }, WorkbenchPage))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({name:'sidebar.panellist', id:PANEL_ID, order:35, locale:'mentaExploration', label:() => t('title')}, () => <Icon name="explore" size={20}/>))
}
export function WorkbenchPage({ call,t,navigation = {} }: { call: Call; t:T; navigation?:Navigation }) {
  const [tasks,setTasks]=useState<TaskSummary[]>([]),[selected,setSelected]=useState<TaskId | undefined>(navigation.selected),[task,setTask]=useState<Task>()
  const [creating,setCreating]=useState(false),[search,setSearch]=useState(''),[filter,setFilter]=useState('all'),[error,setError]=useState('')
  const [busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[refresh,setRefresh]=useState(0)
  const select=(id?:TaskId) => {navigation.selected=id;setSelected(id);setTask(undefined);setError('')}
  useEffect(() => {
    const controller=new AbortController();let reading=false
    const read=async () => {if(reading || controller.signal.aborted)return;reading=true;try{
      const [catalogResult,detailResult]=await Promise.all([call({action:'list'},controller.signal),selected ? call({action:'get',taskId:selected,includeEvidence:false},controller.signal) : undefined])
      const catalog=z.array(taskSummarySchema).parse(catalogResult)
      const detail=detailResult ? taskSchema.parse(detailResult) : undefined
      if(!controller.signal.aborted){setTasks(catalog);setTask(detail);setLoaded(true)}
    }catch(caught){if(!controller.signal.aborted)setError(message(caught))}finally{reading=false}}
    void read();const timer=setInterval(() => {void read()},2000)
    return () => {controller.abort();clearInterval(timer)}
  },[call,selected,refresh])
  const perform=async (request:Action):Promise<unknown> => {setBusy(true);setError('');try{const value=await call(request);setRefresh(value => value+1);return value}catch(caught){setError(message(caught));throw caught}finally{setBusy(false)}}
  const visible=tasks.filter(item => (!search || item.title.toLowerCase().includes(search.toLowerCase())) && (filter === 'all' || item.status === filter)).sort((a,b) => b.updatedAt-a.updatedAt)
  return <div className="axApp"><style>{styles}</style><nav className="axTaskNav" aria-label={t('allTasks')}><div className="axNavHeader"><button className="axNavTitle" onClick={() => select()}><Icon name="explore"/>{t('workspaceTitle')}</button><button className="axIconButton" aria-label={t('newTask')} onClick={() => setCreating(true)}><Icon name="plus"/></button></div><div className="axSearch"><Icon name="search" size={14}/><input aria-label={t('search')} placeholder={t('search')} value={search} onChange={event => setSearch(event.target.value)}/></div><div className="axNavFilters"><button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('allTasks')} <span>{tasks.length}</span></button><button aria-pressed={filter === 'running'} onClick={() => setFilter('running')}>{t('activeTasks')} <span>{tasks.filter(task => task.status === 'running').length}</span></button></div><div className="axNavCaption">{t('recentTasks')}</div><div className="axTaskList">{!loaded ? <p className="axMuted">{t('loading')}</p> : !visible.length ? <p className="axMuted">{t(tasks.length ? 'noMatches' : 'empty')}</p> : visible.map(item => <button className="axTaskEntry" aria-current={selected === item.id ? 'page' : undefined} key={item.id} onClick={() => select(item.id)}><div className="axRow"><span className={`axTaskDot axTaskDot-${item.status}`}/><strong>{item.title}</strong></div><div><span>{t(`status_${item.status}`)}</span><span>{dateLabel(item.updatedAt)}</span></div>{item.findings > 0 && <small><Icon name="shield" size={12}/>{item.findings} {t('findings')}</small>}</button>)}</div><div className="axNavFooter"><Icon name="shield" size={14}/><span>{t('approvalTitle')}</span><button className="axIconButton" aria-label={t('refresh')} onClick={() => setRefresh(value => value+1)}><Icon name="refresh" size={14}/></button></div></nav>
    <div className="axWorkspace">{error && <div className="axErrorBanner" role="alert"><Icon name="alert"/><div><strong>{t('actionFailed')}</strong><p>{error}</p></div><button className="axIconButton" aria-label={t('close')} onClick={() => setError('')}><Icon name="close"/></button></div>}{selected ? task ? <TaskWorkspace key={task.id} {...{task,t,busy,perform,call}}/> : <div className="axLoading">{t('loading')}</div> : <div className="axLanding"><div className="axLandingMark"><Icon name="explore" size={30}/></div><span className="axEyebrow">LocalBuddy</span><h1>{t('workspaceTitle')}</h1><p className="axLandingSubtitle">{t('workspaceSubtitle')}</p><p className="axLandingBody">{t('newTaskBody')}</p><button className="axPrimary axLargeButton" onClick={() => setCreating(true)}><Icon name="plus"/>{t('newTask')}</button><div className="axWorkflow">{(['flowDefine','flowExplore','flowReview'] as const).map((key,index) => <div key={key}><span>0{index+1}</span><Icon name={(['target','branch','file'] as const)[index]!}/><h3>{t(key)}</h3><p>{t(`${key}Body`)}</p></div>)}</div></div>}</div>
    {creating && <Modal title={t('newTask')} wide close={() => {if(!busy)setCreating(false)}}><TaskWizard {...{t,busy}} defaultCwd={task?.cwd} close={() => setCreating(false)} create={async (input,run) => {const created=taskSchema.parse(await perform({action:'create',input:createTaskSchema.parse(input)}));navigation.selected=created.id;setSelected(created.id);setTask(created);setCreating(false);if(run){try{await perform({action:'start',taskId:created.id})}catch{/* Visible in the workspace; retain the newly created task. */}}}}/></Modal>}
  </div>
}
const tabs = [
  {id:'execution',label:'execution',icon:'branch',component:Execution}, {id:'graph',label:'graph',icon:'explore',component:GraphPanel},
  {id:'findings',label:'findings',icon:'shield',component:Findings}, {id:'resources',label:'resources',icon:'folder',component:Resources},
  {id:'questions',label:'assistant',icon:'chat',component:Questions}, {id:'report',label:'report',icon:'file',component:Report},
] as const
function TaskWorkspace(props:Omit<SectionProps,'openSession'> & {call:Call}) {
  const {task,t,busy,perform}=props
  const [tab,setTab]=useState<string>('execution'),[settings,setSettings]=useState(false),[cancel,setCancel]=useState(false),[session,setSession]=useState<string>()
  const goals=task.nodes.filter(node => node.kind === 'goal'),met=goals.filter(node => node.state === 'met').length
  const Active=tabs.find(item => item.id === tab)?.component
  const openSession=(id:string) => {setSession(id);setTab('sessions')}
  const act=(action:'start'|'pause'|'cancel') => {void perform({action,taskId:task.id}).then(() => setCancel(false)).catch(() => undefined)}
  const terminal=task.status === 'completed' || task.status === 'cancelled'
  return <><header className="axTaskHeader"><div><div className="axBreadcrumb">{t('workspaceTitle')}<Icon name="chevron" size={12}/>{t('title')}</div><div className="axTitleRow"><h1>{task.title}</h1><Status value={task.status} t={t}/></div></div><div className="axActions"><button className="axIconButton" aria-label={t('taskSettings')} title={t('taskSettings')} onClick={() => setSettings(true)}><Icon name="settings"/></button>{task.status === 'running' ? <button disabled={busy} onClick={() => act('pause')}><Icon name="pause"/>{t('pause')}</button> : <button className="axPrimary" disabled={busy || terminal} onClick={() => act('start')}><Icon name="play"/>{t(task.status === 'failed' ? 'retry' : 'start')}</button>}<button className="axIconButton" disabled={busy || terminal} aria-label={t('stopTask')} title={t('stopTask')} onClick={() => setCancel(true)}><Icon name="stop"/></button></div></header><div className="axTaskSummary"><div><Icon name="target"/><span>{t('completedGoals')} <strong>{met}<em> / {goals.length}</em></strong></span><div className="axProgress" role="progressbar" aria-label={t('progress')} aria-valuenow={met} aria-valuemin={0} aria-valuemax={Math.max(1,goals.length)}><i style={{width:`${goals.length ? met/goals.length*100 : 0}%`}}/></div></div><span>{t('round')} <strong>{task.round}</strong></span><span><Icon name="shield" size={14}/>{task.nodes.filter(node => node.kind === 'finding').length} {t('findings')}</span><span className="axLive"><i data-running={task.status === 'running'}/>{t('live')}</span></div>{task.error && <div className="axTaskError"><Icon name="alert"/><div><strong>{t('taskStartFailed')}</strong><p>{executionError(task.error)}</p><button onClick={() => {setSession(task.plannerSessionId);setTab('sessions')}}><Icon name="chat" size={14}/>{t('taskSessions')}</button></div></div>}
    <nav className="axTabs" role="tablist">{tabs.map(item => <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}><Icon name={item.icon as Glyph} size={15}/>{t(item.label)}{item.id === 'findings' && task.nodes.some(node => node.kind === 'finding') && <span className="axCount">{task.nodes.filter(node => node.kind === 'finding').length}</span>}</button>)}<button role="tab" aria-selected={tab === 'sessions'} onClick={() => setTab('sessions')}><Icon name="chat" size={15}/>{t('taskSessions')}</button></nav><section className="axTabContent" role="tabpanel">{Active ? <Active {...props} openSession={openSession}/> : <TaskSessions {...props} selected={session} select={setSession}/>}</section>
    {settings && <Modal title={t('taskSettings')} wide close={() => setSettings(false)}><TaskSettings {...props} openSession={openSession}/></Modal>}{cancel && <Modal title={t('stopTask')} close={() => setCancel(false)}><div className="axConfirmBody"><p>{t('stopHelp')}</p><div className="axActions"><button onClick={() => setCancel(false)}>{t('close')}</button><button className="axDanger" disabled={busy} onClick={() => act('cancel')}>{t('stopConfirm')}</button></div></div></Modal>}
  </>
}
