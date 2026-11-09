import { useState } from 'react'
import { createTaskSchema } from '../domain/model.ts'
import type { CreateTask } from '../domain/model.ts'
import type { T } from './locales.ts'
import { Icon } from './ui.tsx'
export const lines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)
export function TaskWizard({ t, busy, create, close, defaultCwd = '' }: { t: T; busy: boolean; create(input: CreateTask, start: boolean): Promise<void>; close(): void; defaultCwd?: string }) {
  const [step, setStep] = useState(0)
  const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [goals, setGoals] = useState('')
  const [cwd, setCwd] = useState(defaultCwd), [scope, setScope] = useState(''), [error, setError] = useState('')
  const [run, setRun] = useState(true), [nativeToolsEnabled, setNativeToolsEnabled] = useState(true)
  const input = { title: title.trim(), description: description.trim(), goals: lines(goals), cwd: cwd.trim(), scope: lines(scope), nativeToolsEnabled }
  const ready = step === 0 ? input.title.length > 0 && input.description.length > 0 && input.goals.length > 0 : input.cwd.startsWith('/') || /^[A-Za-z]:[\\/]/.test(input.cwd)
  const next = () => {
    setError('')
    if (step === 1) {
      try { for (const origin of input.scope) { const url = new URL(origin); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error(t('scopeNote')) } createTaskSchema.parse(input) }
      catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); return }
    }
    setStep(value => value + 1)
  }
  return <div className="axWizard"><div className="axWizardSteps">{(['brief', 'boundary', 'review'] as const).map((key, index) => <div key={key} data-active={index === step} data-done={index < step}><span>{index < step ? <Icon name="check" size={12}/> : index + 1}</span>{t(key)}</div>)}</div>
    <form onSubmit={event => { event.preventDefault(); if (step < 2) next(); else { setError(''); void create(input, run).catch(caught => setError(caught instanceof Error ? caught.message : String(caught))) } }}>
      <div className="axWizardBody">{step === 0 ? <><h2>{t('wizardBriefTitle')}</h2><p className="axMuted">{t('wizardBriefBody')}</p><label>{t('name')}<input autoFocus required maxLength={200} placeholder={t('namePlaceholder')} value={title} onChange={event => setTitle(event.target.value)}/></label><label>{t('description')}<textarea required placeholder={t('descriptionPlaceholder')} value={description} onChange={event => setDescription(event.target.value)}/></label><label>{t('goals')}<textarea required placeholder={t('goalsPlaceholder')} value={goals} onChange={event => setGoals(event.target.value)}/><small>{t('goalHelp')}</small></label></> : step === 1 ? <><h2>{t('wizardBoundaryTitle')}</h2><p className="axMuted">{t('wizardBoundaryBody')}</p><label>{t('cwd')}<div className="axInputIcon"><Icon name="folder"/><input required placeholder={t('cwdPlaceholder')} value={cwd} onChange={event => setCwd(event.target.value)}/></div></label><label>{t('scope')}<textarea placeholder={'https://example.com\nhttps://api.example.com:8443'} value={scope} onChange={event => setScope(event.target.value)}/><small>{t('scopeNote')}</small></label><label className="axCheck"><input type="checkbox" checked={nativeToolsEnabled} onChange={event => setNativeToolsEnabled(event.target.checked)}/><span>{t('nativeTools')}<small>{t('nativeToolsHelp')}</small></span></label>{nativeToolsEnabled && <p className="axMuted">{t('nativeScopeHelp')}</p>}<div className="axInfo"><Icon name="shield"/><div><strong>{t('approvalTitle')}</strong><p>{t('approvalHelp')}</p></div></div></> : <><h2>{t('wizardReviewTitle')}</h2><p className="axMuted">{t('wizardReviewBody')}</p><div className="axReview"><h3>{input.title}</h3><p>{input.description}</p><ul>{input.goals.map((goal, index) => <li key={index}><Icon name="target"/>{goal}</li>)}</ul><dl><dt>{t('cwd')}</dt><dd><code>{input.cwd}</code></dd><dt>{t('scope')}</dt><dd>{input.scope.length ? input.scope.map(origin => <code className="axOrigin" key={origin}>{origin}</code>) : t('noNetwork')}</dd><dt>{t('nativeTools')}</dt><dd>{t(nativeToolsEnabled ? 'nativeToolsHelp' : 'nativeDisabled')}</dd></dl></div><label className="axCheck"><input type="checkbox" checked={run} onChange={event => setRun(event.target.checked)}/><span>{t('runAfterCreate')}<small>{t('usesDefaultModel')}</small></span></label></>}
      {error && <div className="axError" role="alert"><Icon name="alert"/><span>{error}</span></div>}</div>
      <footer className="axWizardFooter"><button type="button" disabled={busy} onClick={step ? () => { setStep(value => value - 1); setError('') } : close}>{t(step ? 'previous' : 'cancel')}</button><span>{step + 1} / 3</span><button className="axPrimary" disabled={busy || !ready} type="submit">{busy ? t('saving') : step < 2 ? t('next') : t(run ? 'createAndStart' : 'create')}<Icon name={step < 2 ? 'chevron' : 'play'}/></button></footer>
    </form></div>
}
