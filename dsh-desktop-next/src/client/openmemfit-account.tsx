/** Product account entry opens the enterprise identity surface; official settings remain independently available. */
import { useEffect, useState, type ComponentType } from 'react'
import { openTeam, teamRequest } from './team.tsx'
import type { TeamState } from '../team-contract.ts'
import type { Context } from '@deepseek-ai/cordis'
import { IconSettingsOutlineMedium, IconUserOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives'
import type { AccountMenuProps, AccountSectionInjected } from '@deepseek-ai/dsh-client-ui-settings-account/client'

export function OpenmemfitAccount({ Original: _Original, ...props }: AccountMenuProps & { Original: ComponentType<AccountMenuProps> }) {
  const [team, setTeam] = useState<TeamState>()
  useEffect(() => {
    void teamRequest().then(setTeam).catch(() => {})
    const changed = (event: Event) => setTeam((event as CustomEvent<TeamState>).detail)
    window.addEventListener('menta-team-state', changed)
    return () => window.removeEventListener('menta-team-state', changed)
  }, [])
  return <div className="openmemfitAccount">
    <button type="button" className="openmemfitLogin" aria-label={team?.signedIn ? '团队账户' : '登录团队'}
      onClick={openTeam}><IconUserOutlineMedium size={18}/>{props.wide && <span>{team?.signedIn ? team.user?.name : '登录团队'}</span>}</button>
    <button type="button" className="openmemfitSettingsButton" aria-label={props.t('settings')}
      title={props.t('settings')} onClick={props.openSettings}><IconSettingsOutlineMedium size={18}/></button>
  </div>
}

/** Capture the public launcher contribution's injected face, preserving the official account lifecycle. */
export function registerOpenmemfitAccount(ctx: Context): void {
  ctx.slots.inject('settings.launcher', () => {
    let dispose: (() => void) | undefined
    let stop: (() => void) | undefined
    const install = () => {
      if (dispose) return
      const original = ctx.slots.entriesOfSlot('settings.launcher').find(entry => entry.inject)
      if (!original?.inject) return
      stop?.()
      const Original = original.component as ComponentType<AccountMenuProps>
      dispose = ctx.slots.register({ name: 'settings.launcher', priority: -100, locale: 'settings.account',
        inject: () => original.inject!() as unknown as AccountSectionInjected,
      }, (props) => <OpenmemfitAccount {...props} Original={Original}/>)
    }
    stop = ctx.slots.subscribe('settings.launcher', install)
    install()
    return () => { stop?.(); dispose?.() }
  })
}

export const OPENMEMFIT_ACCOUNT_STYLES = `
.openmemfitAccount{display:flex;align-items:center;gap:8px;width:100%;min-width:0;padding:4px 0}
.openmemfitOfficialAccount{flex:1;min-width:0}
.openmemfitAccount[data-signed-out=true] .openmemfitOfficialAccount{flex:0;width:0}
.openmemfitAccount[data-signed-out=true] .openmemfitOfficialAccount button[data-signed-out=true]{display:none}
.openmemfitLogin,.openmemfitSettingsButton{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:9px;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;border-radius:8px;min-height:36px;padding:6px 8px;cursor:pointer;-webkit-app-region:no-drag}
.openmemfitLogin{flex:1;justify-content:flex-start;text-align:left;min-width:0}
.openmemfitSettingsButton{flex:0 0 36px;width:36px;color:var(--dsw-alias-label-secondary)}
.openmemfitLogin:hover,.openmemfitSettingsButton:hover{background:var(--dsw-alias-interactive-bg-hover)}
.openmemfitLogin:focus-visible,.openmemfitSettingsButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
`
