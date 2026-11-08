/** Restore the route back to Chat while the product's compact header hides View tabs. */
import type { Context } from '@deepseek-ai/cordis'
import type { PropsStore } from '@deepseek-ai/dsh-client-store'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConversationStore, ConversationSessionHeaderInjected } from '@deepseek-ai/dsh-client-ui-conversation/client'

type CloseDetailsProps = PropsStore<ConversationStore>
  & Pick<ConversationSessionHeaderInjected, 'selectView'> & PropsLocale<'openmemfit'>

function CloseToolDetails({ useStore, actions, selectView, t }: CloseDetailsProps) {
  const view = useStore(state => state.view)
  if (view !== 'trajectory') return null
  const label = t('language') === 'zh' ? '关闭详情，返回会话' : 'Close details and return to chat'
  return <button type="button" className="openmemfitCloseDetails" aria-label={label} title={label}
    onClick={() => { actions.completeViewRequest(); selectView('chat') }}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>
    <span>{t('language') === 'zh' ? '关闭详情' : 'Close details'}</span>
  </button>
}

/** Borrow the official header's public store and navigation callback, scoped to the same Session. */
export function registerToolDetailsClose(ctx: Context): void {
  ctx.slots.inject('conversation.session.header.utilities', () => {
    let dispose: (() => void) | undefined
    const install = () => {
      if (dispose) return
      const header = ctx.slots.entriesOfSlot('conversation.session.header').find(entry => entry.store && entry.inject)
      if (!header?.store || !header.inject) return
      const inject = header.inject as unknown as (sessionId: string, actions: CloseDetailsProps['actions']) => ConversationSessionHeaderInjected
      dispose = ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'openmemfit-close-tool-details', order: 100,
        locale: 'openmemfit', store: header.store as ConversationStore,
        inject: (sessionId, actions) => ({ selectView: inject(sessionId, actions).selectView }),
      }, CloseToolDetails)
    }
    const stop = ctx.slots.subscribe('conversation.session.header', install)
    install()
    return () => { stop(); dispose?.() }
  })
}

export const OPENMEMFIT_TOOL_DETAILS_STYLES = `
.openmemfitCloseDetails{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;min-height:28px;padding:4px 7px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer;-webkit-app-region:no-drag}
.openmemfitCloseDetails:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.openmemfitCloseDetails:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
@media(max-width:640px){.openmemfitCloseDetails span{display:none}.openmemfitCloseDetails{width:28px;padding:4px}}
`
