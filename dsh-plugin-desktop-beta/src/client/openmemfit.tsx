/** Desktop capabilities around the shared Menta presentation. */
import type { Context } from '@deepseek-ai/cordis'
import { MENTA_PRESENTATION_STYLES, registerMentaPresentation } from './presentation.tsx'
import { registerTeam } from './team.tsx'
import { registerBrowserSettings } from './browser-settings.tsx'
import { OPENMEMFIT_ACCOUNT_STYLES, registerOpenmemfitAccount } from './openmemfit-account.tsx'
import { OPENMEMFIT_PROJECT_STYLES } from './project-create.tsx'
import { ComputerUseSettings } from './computer-use.tsx'
export { readInterfaceFontSize } from './presentation.tsx'
export const OPENMEMFIT_STYLES = MENTA_PRESENTATION_STYLES + OPENMEMFIT_ACCOUNT_STYLES + OPENMEMFIT_PROJECT_STYLES
export function registerOpenmemfit(ctx: Context): void {
  registerTeam(ctx)
  registerOpenmemfitAccount(ctx)
  registerBrowserSettings(ctx)
  registerMentaPresentation(ctx, OPENMEMFIT_ACCOUNT_STYLES + OPENMEMFIT_PROJECT_STYLES)
  ctx.inject(['slots', 'locale', 'remote', 'remote.pluginManager'], ctx => {
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'openmemfit-computer-use', order: 35,
      label: () => ctx.locale.bind('openmemfit')('language') === 'zh' ? '电脑控制' : 'Computer control', inject: () => ({ ctx }) },
      ({ ctx }) => <section className="openmemfitAppearance"><h2>{ctx.locale.bind('openmemfit')('language') === 'zh' ? '电脑控制' : 'Computer control'}</h2>
        <ComputerUseSettings context={ctx} zh={ctx.locale.bind('openmemfit')('language') === 'zh'} mode="actions" product/>
        <ComputerUseSettings context={ctx} zh={ctx.locale.bind('openmemfit')('language') === 'zh'} mode="page" product/>
      </section>))
  })
}
