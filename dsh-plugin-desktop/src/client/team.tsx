import { useEffect, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { Users, Package, BookOpen, Plug, Layers, RefreshCw, X } from 'lucide-react'
import { TEAM_ROUTE, type TeamState } from '../team-contract.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'

export function openTeam() { window.dispatchEvent(new Event('menta-team-open')) }
export async function teamRequest(body?: unknown): Promise<TeamState> {
  const response = await fetch(TEAM_ROUTE, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : null, cache: 'no-store' })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error ?? '无法连接团队服务')
  return value
}
function TeamPanel() {
  const [state, setState] = useState<TeamState>(), [error, setError] = useState(''), [busy, setBusy] = useState(false), [kind, setKind] = useState('plugin')
  const [changingPassword, setChangingPassword] = useState(false)
  async function run(body?: unknown) {
    setBusy(true); setError('')
    try { const next = await teamRequest(body); setState(next); window.dispatchEvent(new CustomEvent('menta-team-state', { detail: next })); return next }
    catch (e) { setError(e instanceof Error ? e.message : '团队请求失败'); await teamRequest().then(setState).catch(() => {}); return undefined } finally { setBusy(false) }
  }
  useEffect(() => { void run(); const timer = setInterval(() => { if (!busy) void teamRequest().then(setState).catch(() => {}) }, 15_000); return () => clearInterval(timer) }, [])
  const catalog = state?.catalog
  return <section className="mentaTeam"><header className="mentaTeamHeader"><div><h2>团队工作空间</h2><p>共享能力与使用策略来自你的团队</p></div>{state?.signedIn && <button disabled={busy} onClick={() => void run({ action: 'sync' })}><RefreshCw size={16}/>同步</button>}</header>
    {(error || state?.error) && <p className="mentaTeamError" role="alert">{error || state?.error}</p>}
    {!state ? <p>正在读取团队状态…</p> : !state.signedIn ? <form className="mentaTeamLogin" onSubmit={e => {
      e.preventDefault(); const values = new FormData(e.currentTarget)
      void run({ action: 'login', serverUrl: values.get('serverUrl'), email: values.get('email'), password: values.get('password') })
    }}><label>团队服务地址<input name="serverUrl" type="url" required defaultValue={state.serverUrl} placeholder="https://menta.company.com" readOnly={state.managed && !!state.serverUrl}/></label>
      <label>邮箱<input name="email" type="email" required autoComplete="username" defaultValue={state.user?.email}/></label><label>密码<input name="password" type="password" required autoComplete="current-password"/></label>
      <button className="mentaTeamPrimary" disabled={busy}>{busy ? '正在登录…' : '登录团队'}</button><p>登录后此 Profile 受团队策略管理。管理员可要求上传会话轨迹或记忆；采集状态会在此处持续显示。</p>
      {state.managed && <p>此 Profile 已加入团队，退出登录后需重新登录才能继续使用受管功能</p>}
    </form> : <>
      <div className="mentaTeamIdentity"><Users size={20}/><div><strong>{catalog?.organization ?? '团队账户'}</strong><small>{state.user?.name} · {state.user?.email}</small></div><button onClick={() => setChangingPassword(!changingPassword)}>修改密码</button><button disabled={busy} onClick={() => { if (confirm('退出团队登录？此 Profile 的团队策略绑定会保留。')) void run({ action: 'logout' }) }}>退出</button></div>
      {(state.user?.mustChangePassword || changingPassword) && <form className="mentaTeamLogin" onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget); void run({ action: 'password', currentPassword: f.get('currentPassword'), password: f.get('password') }).then(result => { if (result) setChangingPassword(false) })
      }}><h3>修改登录密码</h3><label>当前密码<input name="currentPassword" type="password" autoComplete="current-password" required/></label><label>新密码<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required/></label><button disabled={busy}>保存新密码</button></form>}
      {catalog && <><div className="mentaTeamPolicy"><strong>当前适用策略</strong><div><span>自定义模型 · {catalog.policy.allowCustomModels ? '允许' : '禁止'}</span><span>个人插件 · {catalog.policy.allowPersonalPlugins ? '允许' : '禁止'}</span><span>会话上传 · {catalog.policy.uploadSessions ? '开启' : '关闭'}</span><span>记忆上传 · {catalog.policy.uploadMemories ? '开启' : '关闭'}</span><span>内容保留 · {catalog.policy.retentionDays} 天</span></div><small>待上传 {state.pendingUploads} 条 · 上次同步 {new Date(catalog.syncedAt).toLocaleString()}</small></div>
        <div className="mentaTeamTabs" role="tablist" aria-label="团队资源类型">{([['plugin', '团队插件', Package], ['skill', '团队 Skills', BookOpen], ['mcp', '团队 MCP', Plug], ['model', '团队模型', Layers]] as const).map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={kind === key} onClick={() => setKind(key)}><Icon size={16}/>{label}<small>{catalog.resources.filter(r => r.kind === key).length}</small></button>)}</div>
        <div role="tabpanel" className="mentaTeamResources">{catalog.resources.filter(r => r.kind === kind).map(r => {
          const installed = state.installed[r.id]
          return <article key={r.id}><div><h3>{r.name}</h3><p>{r.description || '团队共享资源'}</p><small>来源 · {catalog.organization} · 修订 {r.version}{r.kind === 'plugin' ? ' · ' + String(r.config.version) : ''}</small></div>
            {r.kind === 'plugin' ? <div className="mentaTeamRowActions"><button disabled={busy || !r.artifact} onClick={() => void run({ action: 'install', id: r.id })}>{!r.artifact ? '尚未发布' : installed?.sha256 === r.artifact.sha256 ? '重新安装' : installed ? '更新' : '安装'}</button>{installed && <button disabled={busy} onClick={() => { if (confirm('卸载此团队插件？')) void run({ action: 'uninstall', id: r.id }) }}>卸载</button>}</div> : <span className="mentaTeamReady">{r.kind === 'model' ? '在模型选择器中可用' : r.kind === 'mcp' ? '已下发至工具目录' : '已下发至技能目录'}</span>}
          </article>
        })}{!catalog.resources.some(r => r.kind === kind) && <div className="mentaTeamEmpty">暂无获授权的资源，请联系团队管理员</div>}</div>
      </>}
    </>}
  </section>
}
function TeamOverlay() {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const show = () => setOpen(true); window.addEventListener('menta-team-open', show); return () => window.removeEventListener('menta-team-open', show) }, [])
  useEffect(() => { if (open) ref.current?.showModal() }, [open])
  return open ? <dialog className="mentaTeamDialog" ref={ref} onCancel={() => setOpen(false)}><button className="mentaTeamClose" aria-label="关闭团队工作空间" onClick={() => setOpen(false)}><X size={18}/></button><TeamPanel/></dialog> : null
}
export function registerTeam(ctx: Context) {
  ctx.effect(() => { const style = document.createElement('style'); style.textContent = styles; document.head.appendChild(style); return () => style.remove() }, 'Menta team workspace styles')
  ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'menta-team', order: 5, label: () => '团队工作空间' }, TeamPanel))
  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({ name: 'settings.plugins.tab', id: 'menta-team', order: -20, label: () => '团队插件' }, TeamPanel))
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({ name: 'sidebar.footer.action', id: 'menta-team', order: -20, label: () => '团队资源' }, () => <button className="mentaTeamLauncher" onClick={openTeam} title="团队资源"><Users size={18}/><span>团队资源</span></button>))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'menta-team', order: 5 }, TeamOverlay))
}
const styles = `
.mentaTeam{padding:32px;color:var(--dsw-alias-label-primary);font-size:14px;max-width:1040px;margin:auto}.mentaTeam h2{font-size:24px;font-weight:500;margin:0}.mentaTeam h3{font-size:14px;font-weight:500;margin:0}.mentaTeam p{font-size:13px;line-height:1.7;color:var(--dsw-alias-label-secondary);margin:8px 0}.mentaTeam small{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:20px}.mentaTeam button,.mentaTeamLauncher,.mentaTeamClose{font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);display:inline-flex;align-items:center;gap:8px;min-height:36px}.mentaTeam button:hover,.mentaTeamLauncher:hover{background:var(--dsw-alias-bg-layer-2)}.mentaTeam button:disabled{opacity:.45;cursor:default}.mentaTeam button:focus-visible,.mentaTeam input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.mentaTeamHeader{display:flex;align-items:center;justify-content:space-between;gap:24px;margin-bottom:24px}.mentaTeamLogin{max-width:440px;margin:24px 0}.mentaTeamLogin label{display:flex;flex-direction:column;gap:8px;margin-bottom:20px;font-size:13px}.mentaTeamLogin input{font:inherit;color:var(--dsw-alias-label-primary);padding:8px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);height:40px}.mentaTeam .mentaTeamPrimary{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);padding:8px 24px}.mentaTeamIdentity{display:flex;align-items:center;gap:16px;padding:20px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;margin:24px 0}.mentaTeamIdentity>div{flex:1}.mentaTeamIdentity small{margin-top:4px}.mentaTeamPolicy{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:20px;margin-bottom:24px}.mentaTeamPolicy strong{font-weight:500}.mentaTeamPolicy>div{display:flex;flex-wrap:wrap;gap:12px 24px;font-size:13px;margin:16px 0}.mentaTeamTabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:12px;flex-wrap:wrap}.mentaTeamTabs button{border-color:transparent;background:transparent;font-size:13px}.mentaTeamTabs button[aria-selected=true]{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}.mentaTeamResources article{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:24px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}.mentaTeamRowActions{display:flex;gap:8px;flex-shrink:0}.mentaTeamReady{font-size:12px;color:var(--dsw-alias-label-secondary);flex-shrink:0}.mentaTeamEmpty{padding:40px;text-align:center;font-size:13px;color:var(--dsw-alias-label-secondary)}.mentaTeam .mentaTeamError{padding:12px 16px;border:1px solid #b75e4d;border-radius:8px;color:#b75e4d}.mentaTeamDialog{width:1000px;max-width:calc(100vw - 48px);max-height:calc(100vh - 80px);border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-base);padding:16px 0;position:relative}.mentaTeamDialog::backdrop{background:#0006}.mentaTeamClose{position:sticky;top:0;float:right;margin-right:16px;z-index:2;padding:8px}.mentaTeamLauncher{border:0;background:transparent;width:100%;font-size:13px;justify-content:flex-start;-webkit-app-region:no-drag}@media(max-width:760px){.mentaTeam{padding:20px}.mentaTeamIdentity,.mentaTeamResources article{flex-wrap:wrap}.mentaTeamTabs{gap:8px}.mentaTeamDialog{max-width:calc(100vw - 24px)}}
`
