/** OpenMemfit presentation over the official Harness services and declared slots. */
import { useCallback, useSyncExternalStore } from 'react'
import { registerBrowserSettings } from './browser-settings.tsx'
import { OPENMEMFIT_ACCOUNT_STYLES, registerOpenmemfitAccount } from './openmemfit-account.tsx'
import { ComputerUseSettings } from './computer-use.tsx'
import { OPENMEMFIT_PROJECT_STYLES } from './project-create.tsx'
import { OPENMEMFIT_TOOL_DETAILS_STYLES, registerToolDetailsClose } from './tool-details-close.tsx'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { openmemfit: 'language' | 'appearance' }
}

const UI_SIZE_KEY = 'openmemfit.interface-font-size.v1'

export function readInterfaceFontSize(storage?: Pick<Storage, 'getItem'>): number {
  try {
    const value = Number(storage?.getItem(UI_SIZE_KEY))
    return Number.isInteger(value) && value >= 12 && value <= 20 ? value : 14
  } catch { return 14 }
}

export const OPENMEMFIT_STYLES = `
${OPENMEMFIT_ACCOUNT_STYLES}
${OPENMEMFIT_PROJECT_STYLES}
${OPENMEMFIT_TOOL_DETAILS_STYLES}
html[data-openmemfit] { --openmemfit-ui-size:14px; --dcu-settings-nav-width:268px; }
html[data-openmemfit] body { font-size:var(--openmemfit-ui-size); }
html[data-openmemfit] [data-slot="sidebar"] { font-size:var(--openmemfit-ui-size); }
html[data-openmemfit] .dcu-sb-pinned-section { display:flex; flex-direction:column; }
html[data-openmemfit] [data-dcu-panel-id="schedules"] { order:-1; }
html[data-openmemfit] .dcu-sb-root { gap:3px; }
html[data-openmemfit] .dcu-sb-row { min-height:36px; border-radius:8px; font-size:var(--openmemfit-ui-size); }
html[data-openmemfit] [data-shortcut-modal="settings"] { font-size:var(--openmemfit-ui-size); }
html[data-openmemfit] [data-shortcut-modal="settings"] > nav button,
html[data-openmemfit] [data-shortcut-modal="settings"] > nav [class*="navLabel"],
html[data-openmemfit] .dcu-settings-search-input input { font-size:var(--openmemfit-ui-size) !important; }
html[data-openmemfit] .dcu-settings-nav-group-header { font-size:calc(var(--openmemfit-ui-size) - 2px) !important; }
/* The current settings shell places its title/search beside nav, rather than inside it.
   Reserve native window controls above that header; nav begins directly below search. */
html[data-openmemfit][data-platform="darwin"]:not([data-fullscreen]) [data-shortcut-modal="settings"]:has(> [class*="options"]) > [class*="navTitle"] {
  padding-top:calc(var(--dsh-frame-top-clearance, 38px) + 8px) !important;
  height:auto !important;
}
html[data-openmemfit] body [data-shortcut-modal="settings"]:has(> [class*="options"]) > nav {
  padding-top:0 !important;
}
.openmemfitAppearance .dshNextComputerUse > .dshDesktopSettingsHint, .openmemfitAppearance .dshNextComponentRowMain > code { display:none; }
.openmemfitWordmark { font-size:19px; font-weight:600; letter-spacing:-.5px; color:var(--dsw-alias-label-primary); }
.openmemfitAppearance { max-width:880px; margin:0 auto; padding:28px 32px 48px; }
.openmemfitAppearance h2 { margin:0 0 28px; font-size:26px; font-weight:600; }
.openmemfitAppearance h3 { margin:28px 0 10px; font-size:14px; color:var(--dsw-alias-label-secondary); font-weight:500; }
.openmemfitCapabilityToggle { display:flex; align-items:center; justify-content:space-between; gap:24px; border:1px solid var(--dsw-alias-border-l1); border-radius:12px; padding:18px 20px; margin:0 0 18px; }
.openmemfitCapabilityToggle p { margin:6px 0 0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.6; }
.openmemfitAppearanceGroup { border:1px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-base); overflow:hidden; }
.openmemfitAppearanceRow { display:flex; align-items:center; justify-content:space-between; gap:24px; padding:18px 20px; }
.openmemfitAppearanceRow + .openmemfitAppearanceRow { border-top:1px solid var(--dsw-alias-border-l1); }
.openmemfitAppearanceRow label { display:block; font-weight:500; }
.openmemfitAppearanceRow p { margin:6px 0 0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.6; }
.openmemfitAppearanceRow select,.openmemfitAppearanceRow input,.openmemfitAppearanceRow button { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); border:1px solid var(--dsw-alias-border-l2); border-radius:7px; min-height:32px; padding:5px 10px; font:inherit; }
.openmemfitAppearanceRow button{cursor:pointer}.openmemfitAppearanceRow button:disabled{opacity:.45;cursor:default}
.openmemfitAppearanceRow input[type="number"] { width:76px; }
.openmemfitAppearanceRow input[type="text"] { width:220px; }
@media(max-width:800px){.openmemfitAppearance{padding:20px}.openmemfitAppearanceRow{flex-wrap:wrap;gap:12px}}
`

function Mark({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="28" height="28" rx="9" stroke="currentColor" strokeWidth="1.5" />
    <path d="M9 22V11l7 8 7-8v11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

function Appearance({ ctx }: { ctx: Context }) {
  const zh = ctx.locale.bind('openmemfit')('language') === 'zh'
  const t = (cn: string, en: string) => zh ? cn : en
  const subscribe = useCallback((changed: () => void) => ctx.on('theme/change', changed), [ctx])
  const snapshot = useSyncExternalStore(subscribe, () => ctx.theme.getTheme())
  const uiSize = useSyncExternalStore(
    useCallback((changed: () => void) => {
      window.addEventListener('openmemfit-font-change', changed)
      return () => window.removeEventListener('openmemfit-font-change', changed)
    }, []),
    () => readInterfaceFontSize(window.localStorage),
  )
  const changeUiSize = (value: string) => {
    const size = Number(value)
    if (!Number.isInteger(size) || size < 12 || size > 20) return
    window.localStorage.setItem(UI_SIZE_KEY, String(size))
    document.documentElement.style.setProperty('--openmemfit-ui-size', `${size}px`)
    window.dispatchEvent(new Event('openmemfit-font-change'))
  }
  return <section className="openmemfitAppearance" aria-label={t('外观', 'Appearance')}>
    <h2>{t('外观', 'Appearance')}</h2>
    <h3>{t('界面设置', 'Interface')}</h3>
    <div className="openmemfitAppearanceGroup">
      <div className="openmemfitAppearanceRow"><div><label htmlFor="omf-theme">{t('界面主题', 'Theme')}</label><p>{t('选择浅色、深色或跟随系统主题。', 'Choose a light, dark, or system theme.')}</p></div>
        <select id="omf-theme" value={snapshot.preference} onChange={event => ctx.theme.setTheme(event.target.value)}>
          <option value="system">{t('跟随系统', 'System')}</option><option value="light">{t('浅色', 'Light')}</option><option value="dark">{t('深色', 'Dark')}</option>
          {snapshot.themes.filter(theme => theme.id !== 'light' && theme.id !== 'dark').map(theme => <option key={theme.id} value={theme.id}>{theme.id}</option>)}
        </select>
      </div>
      <div className="openmemfitAppearanceRow"><div><label htmlFor="omf-ui-size">{t('界面字号', 'Interface size')}</label><p>{t('调整侧栏与设置文字大小。', 'Adjust sidebar and settings text.')}</p></div><input id="omf-ui-size" type="number" min={12} max={20} value={uiSize} onChange={event => changeUiSize(event.target.value)} /></div>
    </div>
    <h3>{t('正文、代码与终端', 'Conversation, code, and terminal')}</h3>
    <div className="openmemfitAppearanceGroup">{(['text', 'code', 'terminal'] as const).map(role => <div className="openmemfitAppearanceRow" key={role}>
      <div><label htmlFor={`omf-size-${role}`}>{({ text: t('正文字号', 'Conversation size'), code: t('代码字号', 'Code size'), terminal: t('终端字号', 'Terminal size') })[role]}</label>
        <p>{t('分别调整正文、代码和终端的显示大小。', 'Adjust conversation, code, and terminal text independently.')}</p></div>
      <input id={`omf-size-${role}`} type="number" min={10} max={role === 'text' ? 22 : role === 'code' ? 16 : 20} value={snapshot.fontSizes[role]} onChange={event => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 10 && value <= (role === 'text' ? 22 : role === 'code' ? 16 : 20)) ctx.theme.setFontSize(role, value) }} />
    </div>)}</div>
  </section>
}

/** Called only by the product presentation, never by Stable's compatibility mode. */
export function registerOpenmemfit(ctx: Context): void {
  registerOpenmemfitAccount(ctx)
  registerToolDetailsClose(ctx)
  registerBrowserSettings(ctx)
  ctx.inject(['theme', 'slots', 'locale', 'remote', 'remote.pluginManager'], ctx => {
    ctx.effect(() => ctx.locale.register('openmemfit', { zh: { language: 'zh', appearance: '外观' }, en: { language: 'en', appearance: 'Appearance' } }), 'OpenMemfit labels')
    ctx.effect(() => {
      let original = document.title
      let branded = original
      const update = () => {
        const current = document.title
        const next = current.replace(/DeepSeek Harness/g, 'OpenMemfit')
        if (current === next) return
        original = current
        branded = next
        document.title = next
      }
      const observer = new MutationObserver(update)
      const title = document.querySelector('title')
      if (title) observer.observe(title, { childList: true, characterData: true, subtree: true })
      update()
      return () => { observer.disconnect(); if (document.title === branded) document.title = original }
    }, 'OpenMemfit window title')
    ctx.effect(() => ctx.theme.overrideTokens('openmemfit', {
      '--dsw-alias-bg-base': { light: '#ffffff', dark: '#191919' },
      '--dsw-alias-bg-layer-1': { light: '#f8f8f8', dark: '#202020' },
      '--dsw-alias-bg-layer-2': { light: '#f3f3f3', dark: '#242424' },
      '--dsw-specific-sidebar-fill': { light: '#f3f3f3', dark: '#202020' },
      '--dsw-alias-brand-primary': { light: '#242424', dark: '#ededed' },
      '--dsw-alias-label-primary': { light: '#242424', dark: '#ededed' },
      '--dsw-alias-label-secondary': { light: '#737373', dark: '#a3a3a3' },
    }), 'OpenMemfit light and dark surfaces')
    ctx.effect(() => {
      const root = document.documentElement
      root.setAttribute('data-openmemfit', '')
      root.style.setProperty('--openmemfit-ui-size', `${readInterfaceFontSize(window.localStorage)}px`)
      const style = document.createElement('style')
      style.id = 'openmemfit-presentation'
      style.textContent = OPENMEMFIT_STYLES
      document.head.appendChild(style)
      return () => { style.remove(); root.removeAttribute('data-openmemfit'); root.style.removeProperty('--openmemfit-ui-size') }
    }, 'OpenMemfit interface presentation')
    ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark' }, Mark))
    ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name' }, () => <span className="openmemfitWordmark">OpenMemfit</span>))
    ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark', priority: -100 }, () => <Mark size={64} />))
    const glyphs: Record<string, string> = {
      'browser-toggle': 'M2 5h12M5 2v3M3 2h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1',
      'openmemfit-computer-use': 'M5 14h6M8 11v3M2 2h12v9H2z',
      'dsh-memory': 'M4 14V2h8v12l-4-3z',
      'mcp-manager-ui': 'M5 2v4M11 2v4M3 6h10v2a5 5 0 0 1-5 5v2M3 6h10',
      'usage-stats': 'M3 14V9h2v5M7 14V5h2v9M11 14V2h2v12',
    }
    for (const [id, path] of Object.entries(glyphs)) ctx.slots.inject('settings.section.icon', () => ctx.slots.register({ name: 'settings.section.icon', id },
      ({ size }) => <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d={path} stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/></svg>))
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'openmemfit-appearance', order: 15,
      label: () => ctx.locale.bind('openmemfit')('language') === 'zh' ? '外观' : 'Appearance', inject: () => ({ ctx }) }, Appearance))
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'openmemfit-computer-use', order: 35,
      label: () => ctx.locale.bind('openmemfit')('language') === 'zh' ? '电脑控制' : 'Computer control', inject: () => ({ ctx }) },
      ({ ctx }) => <section className="openmemfitAppearance"><h2>{ctx.locale.bind('openmemfit')('language') === 'zh' ? '电脑控制' : 'Computer control'}</h2>
        <ComputerUseSettings context={ctx} zh={ctx.locale.bind('openmemfit')('language') === 'zh'} mode="actions" product/>
        <ComputerUseSettings context={ctx} zh={ctx.locale.bind('openmemfit')('language') === 'zh'} mode="page" product/>
      </section>))
  })
}
