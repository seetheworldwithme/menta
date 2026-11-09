/** Product settings for the Electron backend, using the plugin's real enablement endpoint. */
import { useEffect, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '../desktop-contract.ts'
export function registerBrowserSettings(ctx: Context): void {
  if (!window.desktopNext?.browserData) return
  ctx.inject(['sidebarRight'], ctx => ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'browser-toggle',
        priority: -100,
        order: 30,
        label: () => (ctx.locale.bind('openmemfit')('language') === 'zh' ? '浏览器控制' : 'Browser control'),
        inject: () => ({ ctx })
      },
      BrowserSettings
    )
  ))
}
function BrowserSettings({ ctx, close }: { ctx: Context; close: () => void }) {
  const zh = ctx.locale.bind('openmemfit')('language') === 'zh',
    t = (cn: string, en: string) => (zh ? cn : en)
  const [enabled, setEnabled] = useState<boolean>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [domains, setDomains] = useState<string[]>([]),
    [engine, setEngine] = useState('legacy'),
    [gates, setGates] = useState({ allowEvaluate: false, allowCdp: false, diagnostics: false })
  const load = async () => {
    const response = await fetch('/api/browser-playwright/state', { headers: { 'x-dsh-plugin': 'browser-toggle' } })
    if (!response.ok) throw new Error('Browser settings unavailable')
    const value = (await response.json()) as {
      enabled: boolean
      engine?: string
      allowEvaluate?: boolean
      allowCdp?: boolean
      diagnostics?: boolean
    }
    setEnabled(value.enabled)
    setEngine(value.engine ?? 'legacy')
    setGates({ allowEvaluate: !!value.allowEvaluate, allowCdp: !!value.allowCdp, diagnostics: !!value.diagnostics })
    const data = await window.desktopNext!.browserData!('state')
    setDomains(data.domains)
  }
  useEffect(() => {
    let alive = true
    void load().catch((e) => {
      if (alive) setError(String(e))
    })
    return () => {
      alive = false
    }
  }, [])
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="openmemfitAppearance">
      <h2>{t('浏览器', 'Browser')}</h2>
      <div className="openmemfitCapabilityToggle">
        <div>
          <strong>{t('浏览器控制', 'Browser control')}</strong>
          <p>
            {t(
              '任务与右侧浏览器共用页面，可随时查看和手动操作。',
              'Tasks use the browser in the right sidebar. You can watch and interact with the same page.'
            )}
          </p>
        </div>
        <input
          type="checkbox"
          role="switch"
          aria-label={t('启用浏览器控制', 'Enable browser control')}
          checked={enabled === true}
          disabled={enabled === undefined || busy}
          onChange={(e) => {
            const next = e.target.checked
            void run(async () => {
              const response = await fetch('/api/browser-playwright/toggle', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-dsh-plugin': 'browser-toggle' },
                body: JSON.stringify({ enabled: next })
              })
              if (!response.ok) throw new Error('Could not save browser settings')
              setEnabled(next)
            })
          }}
        />
      </div>
      <div className="openmemfitAppearanceGroup">
        <div className="openmemfitAppearanceRow">
          <div>
            <label htmlFor="omf-browser-engine">{t('页面读取', 'Page reading')}</label>
            <p>{t('选择语义或无障碍快照。', 'Choose semantic or accessibility snapshots.')}</p>
          </div>
          <select
            id="omf-browser-engine"
            disabled={busy}
            value={engine}
            onChange={(e) => {
              const next = e.target.value
              void run(async () => {
                const response = await fetch('/api/browser-playwright/engine', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', 'x-dsh-plugin': 'browser-toggle' },
                  body: JSON.stringify({ engine: next })
                })
                if (!response.ok) throw new Error('Could not save page reader')
                setEngine(next)
              })
            }}
          >
            <option value="legacy">{t('语义快照', 'Semantic snapshot')}</option>
            <option value="aria">{t('无障碍快照', 'Accessibility snapshot')}</option>
          </select>
        </div>
      </div>
      <h3>{t('页面与登录状态', 'Pages and sign-in state')}</h3>
      <div className="openmemfitAppearanceGroup">
        <div className="openmemfitAppearanceRow">
          <div>
            <label>{t('工作区浏览器', 'Workspace browser')}</label>
            <p>
              {t(
                '同一工作区共用网站登录，不同工作区分别保存。',
                'Website sign-ins are shared within each workspace and stored separately between workspaces.'
              )}
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() => {
              try {
                ctx.sidebarRight.openTab('browser')
                close()
              } catch (e) {
                setError(String(e))
              }
            }}
          >
            {t('打开浏览器', 'Open browser')}
          </button>
        </div>
        <div className="openmemfitAppearanceRow">
          <div>
            <label>{t('已保存的网站', 'Saved websites')}</label>
            <p>{domains.length ? domains.join('、') : t('暂无网站 Cookie 记录', 'No saved website cookies')}</p>
          </div>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await load()
              })
            }
          >
            {t('刷新', 'Refresh')}
          </button>
        </div>
        <div className="openmemfitAppearanceRow">
          <div>
            <label>{t('登录与缓存', 'Sign-ins and cache')}</label>
            <p>
              {t(
                '清除所有工作区浏览器的网站登录、本地存储和缓存。',
                'Clear website sign-ins, local storage and cache in every workspace browser.'
              )}
            </p>
          </div>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const data = await window.desktopNext!.browserData!('clear')
                setDomains(data.domains)
              })
            }
          >
            {t('清除数据', 'Clear data')}
          </button>
        </div>
      </div>
      <details>
        <summary>{t('高级设置', 'Advanced settings')}</summary>
        <div className="openmemfitAppearanceGroup">
          {(['allowEvaluate', 'allowCdp', 'diagnostics'] as const).map((key) => (
            <div className="openmemfitAppearanceRow" key={key}>
              <label htmlFor={'omf-browser-' + key}>
                {
                  {
                    allowEvaluate: t('页面 JavaScript', 'Page JavaScript'),
                    allowCdp: t('CDP 检查和输入操作', 'CDP inspection and input'),
                    diagnostics: t('控制台与网络诊断', 'Console and network diagnostics')
                  }[key]
                }
              </label>
              <input
                id={'omf-browser-' + key}
                type="checkbox"
                checked={gates[key]}
                disabled={busy}
                onChange={(e) => {
                  const next = { ...gates, [key]: e.target.checked }
                  void run(async () => {
                    const response = await fetch('/api/browser-playwright/gates', {
                      method: 'POST',
                      headers: { 'content-type': 'application/json', 'x-dsh-plugin': 'browser-toggle' },
                      body: JSON.stringify(next)
                    })
                    if (!response.ok) throw new Error('Could not save browser capabilities')
                    setGates(next)
                  })
                }}
              />
            </div>
          ))}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
