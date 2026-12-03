/** Menta presentation over the official Harness services and declared slots. */
import { registerProviderModelPicker } from './model-picker.tsx'
import { useCallback, useSyncExternalStore } from 'react'
import { LOCALBUDDY_MARK_DARK, LOCALBUDDY_MARK_LIGHT } from './assets/localbuddy-marks.ts'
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

export const MENTA_PRESENTATION_STYLES = `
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

/** The LocalBuddy mascot silhouette traced from the committed line-art logo, for chrome that recolors with text. */
const LOCALBUDDY_MARK_PATH = 'M191,21L204,31L215,47L224,81L257,93L285,111L296,123L294,126L268,120L307,143L334,176L338,187L336,189L319,183L339,201L355,222L355,246L344,242L355,253L355,363L194,363L183,283L176,252L168,233L138,235L104,259L81,262L51,252L34,232L30,216L30,201L34,190L70,153L78,139L81,122L107,94L92,94L103,75L98,49L104,26L111,23L120,40L132,53L152,52L175,59L183,32L190,22Z'

function BrandGlyph({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 384 384" fill="none" aria-hidden="true">
    <path d={LOCALBUDDY_MARK_PATH} fill="currentColor" fillRule="evenodd" />
  </svg>
}

/** True once the resolved interface theme is dark: an explicit dark choice wins, an explicit light choice loses, everything else follows the system. */
function useDarkSurface(ctx: Context): boolean {
  const subscribe = useCallback((changed: () => void) => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onMedia = () => changed()
    media.addEventListener('change', onMedia)
    const off = ctx.on('theme/change', changed)
    return () => { media.removeEventListener('change', onMedia); off() }
  }, [ctx])
  const preference = useSyncExternalStore(subscribe, () => ctx.theme.getTheme().preference)
  const systemDark = useSyncExternalStore(subscribe, () => window.matchMedia('(prefers-color-scheme: dark)').matches)
  return preference === 'dark' || (preference !== 'light' && systemDark)
}

/** The LocalBuddy logo artwork: the black line drawing on light surfaces and the white line drawing on dark ones. */
function BrandMark({ ctx, size = 24 }: { ctx: Context; size?: number }) {
  const dark = useDarkSurface(ctx)
  return <img src={dark ? LOCALBUDDY_MARK_DARK : LOCALBUDDY_MARK_LIGHT} width={size} height={size} alt="" aria-hidden="true" draggable={false} style={{ display: 'block' }} />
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

/** Shared product presentation for Beta and Web; no Electron bridge required. */
export function registerMentaPresentation(ctx: Context, additionalStyles = ''): void {
  registerProviderModelPicker(ctx)
  registerToolDetailsClose(ctx)
  ctx.inject(['theme', 'slots', 'locale'], ctx => {
    ctx.effect(() => ctx.locale.register('openmemfit', { zh: { language: 'zh', appearance: '外观' }, en: { language: 'en', appearance: 'Appearance' } }), 'Menta labels')
    ctx.effect(() => ctx.theme.overrideTokens('openmemfit', {
      '--dsw-alias-bg-base': { light: '#ffffff', dark: '#191919' },
      '--dsw-alias-bg-layer-1': { light: '#f8f8f8', dark: '#202020' },
      '--dsw-alias-bg-layer-2': { light: '#f3f3f3', dark: '#242424' },
      '--dsw-specific-sidebar-fill': { light: '#f3f3f3', dark: '#202020' },
      '--dsw-alias-brand-primary': { light: '#242424', dark: '#ededed' },
      '--dsw-alias-label-primary': { light: '#242424', dark: '#ededed' },
      '--dsw-alias-label-secondary': { light: '#737373', dark: '#a3a3a3' },
    }), 'Menta light and dark surfaces')
    ctx.effect(() => {
      const root = document.documentElement
      root.setAttribute('data-openmemfit', '')
      root.style.setProperty('--openmemfit-ui-size', `${readInterfaceFontSize(window.localStorage)}px`)
      const style = document.createElement('style')
      style.id = 'openmemfit-presentation'
      style.textContent = MENTA_PRESENTATION_STYLES + additionalStyles
      document.head.appendChild(style)
      return () => { style.remove(); root.removeAttribute('data-openmemfit'); root.style.removeProperty('--openmemfit-ui-size') }
    }, 'Menta interface presentation')
    // LocalBuddy 品牌：马头标志随明暗主题切换黑白线稿，旁边是 LocalBuddy 字标，替换上游官方名称与鲸鱼标志。
    ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark' }, ({ size }: { size?: number }) => <BrandMark ctx={ctx} size={size} />))
    ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name' }, () => <span className="openmemfitWordmark">LocalBuddy</span>))
    ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark', priority: -100 }, () => <BrandMark ctx={ctx} size={64} />))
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
  })
}
