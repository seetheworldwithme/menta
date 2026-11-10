/** Product-owned provider-first selector over the official per-session directory. */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { useAnchoredPosition } from '@deepseek-ai/dsh-client-ui-primitives'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { 'menta-models': 'language' }
}

function ModelIcon({ team = false }: { team?: boolean }) {
  return <svg className={team ? 'mentaTeamIcon' : undefined} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    {team ? <><circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2"/></> : <path d="m12 3 9 5v9l-9 5-9-5V8Zm0 10v9M3 8l9 5 9-5M7 5l10 6v5"/>}
  </svg>
}
type Props = ModelSelectInjected & Pick<PropsRuntime<'conversation.input.model'>, 'locked'> & { zh: boolean; resolveText(text: LocalizedText): string }
export function ProviderModelPicker({ locked, available, directory, load, select, resolveText, zh }: Props) {
  const state = useSyncExternalStore(fn => directory.subscribe(fn), () => directory.getSnapshot())
  const [open, setOpen] = useState(false), [provider, setProvider] = useState<string | null>(null), [query, setQuery] = useState(''), [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), id = useId()
  const t = (cn: string, en: string) => zh ? cn : en
  const badge = (model: unknown) => (model as { badge?: { text: LocalizedText } }).badge
  const currentTeam = state.current?.provider.startsWith('menta-team') ?? false
  const currentGroup = state.groups.find(g => g.id === state.current?.provider && g.models.some(m => m.id === state.current?.model))
    ?? (currentTeam ? state.groups.find(g => g.id.startsWith('menta-team') && g.models.some(m => m.id === state.current?.model)) : undefined)
  const currentModel = currentGroup?.models.find(m => m.id === state.current?.model)
  const group = state.groups.find(g => g.id === provider)
  const busy = state.status === 'selecting', disabled = locked || busy
  const models = group?.models.filter(m => (m.name + ' ' + m.id).toLocaleLowerCase().includes(query.toLocaleLowerCase())) ?? []
  const position = useAnchoredPosition({ open: open && available, anchorRef: trigger, panelRef: panel, side: 'top', align: 'end', gap: 8, margin: 12 })
  const close = (focus = false) => { setOpen(false); if (focus) trigger.current?.focus() }
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!panel.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) close() }
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true) }
  }, [open])
  useEffect(() => { if (locked || !available) setOpen(false) }, [locked, available])
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLButtonElement>('.mentaModelProviders button[aria-pressed="true"], .mentaModelProviders button')?.focus()
  }, [open])
  async function choose(model: typeof models[number], effort?: string) {
    if (!group || disabled) return
    setError('')
    try {
      const result = await select({ provider: group.id, model: model.id, ...(effort ? { reasoningEffort: effort } : {}) })
      if (result?.ok) close(true)
      else setError(result && !result.ok ? result.error.message : t('当前会话无法选择模型', 'Model selection is unavailable'))
    } catch { setError(t('模型切换失败，请重试', 'Could not switch models. Try again.')) }
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
    const target = event.target as HTMLElement
    if (target.matches('input,select')) return
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const selector = event.key === 'ArrowRight' ? '.mentaModelOptions button' : '.mentaModelProviders button[aria-pressed="true"]'
      panel.current?.querySelector<HTMLButtonElement>(selector)?.focus(); event.preventDefault(); return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const list = target.closest('[data-picker-list]')
    const buttons = Array.from(list?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    const index = buttons.indexOf(target as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus(); event.preventDefault()
  }
  if (!available) return null
  return <><button ref={trigger} className="mentaModelTrigger" type="button" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => {
    if (open) { close(); return }
    setProvider(currentGroup?.id ?? null); setQuery(''); setError(''); setOpen(true); load()
  }}>{currentTeam && <ModelIcon team/>}{currentModel?.name ?? state.current?.model ?? t('选择模型', 'Select model')}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
    {open && createPortal(<div id={id} ref={panel} role="dialog" aria-label={t('选择供应商和模型', 'Select provider and model')} className="mentaModelPicker" style={position ?? { visibility: 'hidden' }} onKeyDown={keyboard} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== trigger.current) close()
    }}>
      <div className="mentaModelProviders" data-picker-list><div className="mentaModelHeading">{t('供应商', 'Providers')}</div><div className="mentaModelScroll">
        {state.groups.map(g => <button type="button" key={g.id} disabled={busy} aria-pressed={group?.id === g.id} onClick={() => { setProvider(g.id); setQuery(''); setError('') }}>
          <ModelIcon team={g.id.startsWith('menta-team')}/>
          <span>{g.name}</span><small>{g.id.startsWith('menta-team') ? t('团队', 'Team') : g.id.endsWith('-account') ? t('个人', 'Personal') : 'API'}</small><i aria-hidden="true">{currentGroup?.id === g.id ? '✓' : '›'}</i>
        </button>)}
        {!state.groups.length && <p>{state.status === 'loading' ? t('加载中…', 'Loading…') : t('暂无可用供应商', 'No providers available')}</p>}
      </div><button type="button" className="mentaModelRefresh" disabled={busy || state.status === 'loading'} onClick={load}>{state.status === 'loading' ? t('加载中…', 'Loading…') : t('刷新模型', 'Refresh models')}</button></div>
      <div className="mentaModelDetail"><div className="mentaModelHeading">{group?.name ?? t('请选择供应商', 'Choose a provider')}{group && <small>{group.models.length} {t('个模型', 'models')}</small>}</div>
        {group && <input className="mentaModelSearch" aria-label={t('搜索此供应商的模型', 'Search this provider’s models')} placeholder={t('搜索模型', 'Search models')} value={query} onChange={e => setQuery(e.target.value)}/>}
        <div className="mentaModelOptions mentaModelScroll" data-picker-list>
          {models.map(model => <button type="button" key={model.id} disabled={disabled} aria-pressed={currentGroup?.id === group?.id && state.current?.model === model.id} onClick={() => void choose(model, currentGroup?.id === group?.id && state.current?.model === model.id ? state.current.reasoningEffort : model.reasoning?.defaultEffort)}>
            {group?.id.startsWith('menta-team') && <ModelIcon team/>}<span>{model.name}{badge(model) && <small>{resolveText(badge(model)!.text)}</small>}</span><i aria-hidden="true">{currentGroup?.id === group?.id && state.current?.model === model.id ? '✓' : ''}</i>
          </button>)}
          {!models.length && <p>{group ? t('没有匹配的模型', 'No matching models') : t('选择左侧供应商后查看模型', 'Select a provider to see its models')}</p>}
        </div>
        {group?.id === currentGroup?.id && currentModel?.reasoning && <label className="mentaModelEffort"><span>{t('思考强度', 'Reasoning effort')}</span><select aria-label={t('思考强度', 'Reasoning effort')} disabled={disabled} value={state.current?.reasoningEffort ?? currentModel.reasoning.defaultEffort ?? ''} onChange={e => void choose(currentModel, e.target.value)}><option value="">{t('供应商默认', 'Provider default')}</option>{currentModel.reasoning.efforts.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}
        {(error || state.error) && <p role="alert" className="mentaModelError">{error || state.error}</p>}
        {state.routable === false && !currentModel && <p className="mentaModelError">{t('原模型当前不可用，请重新选择', 'The saved model is unavailable. Choose another model.')}</p>}
        {state.failures.map(f => <p className="mentaModelError" key={f.id}>{f.name}：{f.message}</p>)}
      </div>
    </div>, document.body)}
  </>
}

export function registerProviderModelPicker(ctx: Context) {
  ctx.inject(['slots', 'modelDirectories', 'sessions', 'locale'], scope => {
    scope.effect(() => scope.locale.register('menta-models', { zh: { language: 'zh' }, en: { language: 'en' } }), 'Menta model picker language')
    scope.effect(() => {
      const style = document.createElement('style'); style.textContent = MODEL_PICKER_STYLES; document.head.append(style)
      return () => style.remove()
    }, 'Menta provider-first model picker')
    scope.slots.inject('conversation.input.model', () => scope.slots.register({ name: 'conversation.input.model', priority: -100,
      inject: sessionId => {
        const directory = scope.modelDirectories.directoryFor(sessionId), available = (scope.sessions as unknown as ISessions).subagentAddress(sessionId) === undefined
        return { available, directory: directory.store, load: () => { if (available) void directory.load().catch(() => {}) },
          select: selection => available ? directory.select(selection) : Promise.resolve(undefined), resolveText: text => scope.locale.resolveText(text),
          zh: scope.locale.bind('menta-models')('language') === 'zh' } satisfies Omit<Props, 'locked'>
      },
    }, ProviderModelPicker))
  })
}

export const MODEL_PICKER_STYLES = `
.mentaModelTrigger>svg{width:16px;height:16px;flex-shrink:0}.mentaModelPicker .mentaTeamIcon,.mentaModelTrigger .mentaTeamIcon{color:#3b82f6}

.mentaModelTrigger{display:inline-flex;align-items:center;gap:8px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:0;border-radius:8px;padding:6px 10px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer}
.mentaModelTrigger:hover{background:var(--dsw-alias-interactive-bg-hover)}.mentaModelTrigger:disabled{opacity:.5;cursor:default}
.mentaModelPicker,.mentaModelPicker *{box-sizing:border-box}.mentaModelPicker{position:fixed;z-index:1000;display:grid;grid-template-columns:minmax(150px,220px) minmax(200px,300px);width:540px;max-width:min(calc(100vw - 24px),var(--dsh-anchored-max-width,540px));max-height:min(480px,var(--dsh-anchored-max-height,480px));overflow:auto;gap:0;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-shadow:0 4px 16px #0002;font-size:14px}
.mentaModelProviders,.mentaModelDetail{display:flex;flex-direction:column;min-width:0;min-height:0}.mentaModelProviders{border-right:1px solid var(--dsw-alias-border-l1)}.mentaModelHeading{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:46px;padding:12px 14px;font-size:12px;color:var(--dsw-alias-label-secondary)}.mentaModelHeading small{font-size:11px;white-space:nowrap}.mentaModelScroll{overflow:auto;min-height:80px;padding:4px 6px;flex:1}.mentaModelPicker button{display:flex;width:100%;align-items:center;gap:8px;border:0;border-radius:7px;padding:10px 8px;text-align:left;background:transparent;color:inherit;font:inherit;cursor:pointer}.mentaModelPicker button>span{min-width:0;overflow-wrap:anywhere}.mentaModelPicker button>svg{width:19px;height:19px;flex-shrink:0}.mentaModelPicker button>small,.mentaModelPicker button span>small{border-radius:5px;background:var(--dsw-alias-bg-layer-1);padding:2px 4px;color:var(--dsw-alias-label-secondary);font-size:10px;white-space:nowrap}.mentaModelPicker button span>small{margin-left:8px}.mentaModelPicker i{margin-left:auto;font-style:normal;color:var(--dsw-alias-label-secondary)}.mentaModelPicker button:hover,.mentaModelPicker button[aria-pressed=true]{background:var(--dsw-alias-bg-layer-1)}.mentaModelPicker button:disabled{opacity:.5;cursor:default}.mentaModelPicker button:focus-visible,.mentaModelPicker input:focus-visible,.mentaModelPicker select:focus-visible,.mentaModelTrigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}.mentaModelPicker p{margin:10px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}.mentaModelPicker .mentaModelRefresh{border-radius:0;border-top:1px solid var(--dsw-alias-border-l1);padding:12px 14px;font-size:12px}.mentaModelSearch{margin:0 12px 6px;width:calc(100% - 24px);padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;font:inherit;font-size:12px;color:inherit;background:var(--dsw-alias-bg-base)}.mentaModelEffort{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px}.mentaModelEffort select{font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;padding:4px;background:var(--dsw-alias-bg-base)}.mentaModelPicker .mentaModelError{color:#b45d4e}
@media(max-width:480px){.mentaModelPicker{grid-template-columns:minmax(120px,42%) minmax(0,58%)}.mentaModelPicker button{font-size:12px;gap:5px}.mentaModelPicker button>svg{display:none}.mentaModelEffort{flex-wrap:wrap}}
`
