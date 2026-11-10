/** Shared Menta account launcher; identity/actions belong to each product. */
import type { ComponentType } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { IconSettingsOutlineMedium, IconUserOutlineMedium, Menu } from '@deepseek-ai/dsh-client-ui-primitives'
import { Users, UserRound, LogOut, ChevronUp } from 'lucide-react'
import type { AccountMenuProps, AccountSectionInjected } from '@deepseek-ai/dsh-client-ui-settings-account/client'
export type { AccountMenuProps } from '@deepseek-ai/dsh-client-ui-settings-account/client'
export function MentaAccountLauncher({ props, name, username, signedIn, open, setOpen, busy, error, select }: {
  props: AccountMenuProps; name:string; username:string; signedIn:boolean; open:boolean; setOpen(value:boolean):void; busy:boolean; error:string; select(id:string):void | Promise<void>
}) {
  return <div className="openmemfitAccount">
    <Menu open={open && signedIn} side="top" align="start" portal minWidthFromAnchor className="mentaAccountMenuAnchor" listClassName="mentaAccountMenu" onClose={() => setOpen(false)}
      anchor={<button type="button" className="openmemfitLogin" aria-label={signedIn ? name + '，账户菜单' : '登录团队'} aria-haspopup={signedIn ? 'menu' : undefined} aria-expanded={signedIn ? open : undefined}
        onClick={() => signedIn ? setOpen(!open) : void select('account')}>{signedIn ? <span className="mentaAccountAvatar" aria-hidden="true">{name.slice(0, 1)}</span> : <IconUserOutlineMedium size={18}/>} {props.wide && <><span className="mentaAccountName">{signedIn ? name : '登录团队'}</span>{signedIn && <ChevronUp size={14}/>}</>}</button>}
      items={[{ type: 'label', id: 'identity', text: username }, { id: 'resources', label: '团队资源', icon: <Users size={16}/>, disabled: busy }, { id: 'account', label: '账户与策略', icon: <UserRound size={16}/>, disabled: busy }, ...(error ? [{ type: 'label' as const, id: 'error', text: error }] : [])]}
      footer={[{ id: 'logout', label: busy ? '正在退出…' : '退出登录', icon: <LogOut size={16}/>, disabled: busy }]} onSelect={id => void select(id)}/>
    <button type="button" className="openmemfitSettingsButton" data-menta-settings-trigger aria-label={props.t('settings')}
      title={props.t('settings')} onClick={props.openSettings}><IconSettingsOutlineMedium size={18}/></button>
  </div>
}

export function registerAccountLauncher(ctx: Context, Component: ComponentType<AccountMenuProps>): void {
  ctx.slots.inject('settings.launcher', () => {
    let dispose: (() => void) | undefined
    let stop: (() => void) | undefined
    const install = () => {
      if (dispose) return
      const original = ctx.slots.entriesOfSlot('settings.launcher').find(entry => entry.inject)
      if (!original?.inject) return
      stop?.()
      dispose = ctx.slots.register({ name: 'settings.launcher', priority: -100, locale: 'settings.account',
        inject: () => original.inject!() as unknown as AccountSectionInjected,
      }, props => <Component {...props}/>)
    }
    stop = ctx.slots.subscribe('settings.launcher', install)
    install()
    return () => { stop?.(); dispose?.() }
  })
}

export const OPENMEMFIT_ACCOUNT_STYLES = `
.openmemfitAccount{display:flex;align-items:center;gap:8px;width:100%;min-width:0;padding:4px 0}
.mentaAccountMenuAnchor{display:flex;flex:1;min-width:0}.mentaAccountMenu{min-width:224px;max-width:280px}.mentaAccountAvatar{width:24px;height:24px;flex-shrink:0;display:grid;place-items:center;border-radius:50%;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);font-size:12px}.mentaAccountName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.openmemfitOfficialAccount{flex:1;min-width:0}
.openmemfitAccount[data-signed-out=true] .openmemfitOfficialAccount{flex:0;width:0}
.openmemfitAccount[data-signed-out=true] .openmemfitOfficialAccount button[data-signed-out=true]{display:none}
.openmemfitLogin,.openmemfitSettingsButton{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:9px;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;border-radius:8px;min-height:36px;padding:6px 8px;cursor:pointer;-webkit-app-region:no-drag}
.openmemfitLogin{flex:1;justify-content:flex-start;text-align:left;min-width:0}
.openmemfitSettingsButton{flex:0 0 36px;width:36px;color:var(--dsw-alias-label-secondary)}
.openmemfitLogin:hover,.openmemfitSettingsButton:hover{background:var(--dsw-alias-interactive-bg-hover)}
.openmemfitLogin:focus-visible,.openmemfitSettingsButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
`
