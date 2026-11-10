/** Product account entry opens the enterprise identity surface; official settings remain independently available. */
import { useState, type ComponentType } from 'react'
import { openTeam, teamRequest, publishTeamState, useTeamState } from './team.tsx'
import type { Context } from '@deepseek-ai/cordis'
import { MentaAccountLauncher, registerAccountLauncher } from './account-presentation.tsx'
export { OPENMEMFIT_ACCOUNT_STYLES } from './account-presentation.tsx'
import type { AccountMenuProps } from '@deepseek-ai/dsh-client-ui-settings-account/client'

export function OpenmemfitAccount({ Original: _Original, ...props }: AccountMenuProps & { Original: ComponentType<AccountMenuProps> }) {
  const team = useTeamState()
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const name = team?.user?.name || team?.user?.username || '团队账户'
  async function select(id: string) {
    if (id === 'logout') {
      setBusy(true); setError('')
      try { publishTeamState(await teamRequest({ action: 'logout' })); setOpen(false) }
      catch (e) { setError(e instanceof Error ? e.message : '退出失败'); void teamRequest().then(publishTeamState).catch(() => {}) }
      finally { setBusy(false) }
    } else { setOpen(false); openTeam(id === 'resources' ? 'resources' : 'account') }
  }
  return <MentaAccountLauncher props={props} name={name} username={team?.user?.username ?? ''} signedIn={!!team?.signedIn} open={open} setOpen={setOpen} busy={busy} error={error} select={select}/>
}

/** Capture the public launcher contribution's injected face, preserving the official account lifecycle. */
export function registerOpenmemfitAccount(ctx: Context): void {
  registerAccountLauncher(ctx, props => <OpenmemfitAccount {...props} Original={() => null}/>)
}
