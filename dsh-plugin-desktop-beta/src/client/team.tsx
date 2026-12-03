import { useEffect, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { Users, Package, BookOpen, Plug, Layers, RefreshCw, X, Eye, EyeOff, ArrowRight, Server, KeyRound } from 'lucide-react'
import { TEAM_ROUTE, type TeamState } from '../team-contract.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'

type TeamView = 'account' | 'resources'
export function openTeam(view: TeamView = 'resources') { window.dispatchEvent(new CustomEvent('menta-team-open', { detail: view })) }
export function publishTeamState(state: TeamState) { window.dispatchEvent(new CustomEvent('menta-team-state', { detail: state })) }
export async function teamRequest(body?: unknown): Promise<TeamState> {
  const response = await fetch(TEAM_ROUTE, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : null, cache: 'no-store' })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error ?? '无法连接团队服务')
  return value
}
export function useTeamState() {
  const [state, setState] = useState<TeamState>()
  useEffect(() => {
    let revision = 0, active = true
    const update = () => { const current = ++revision; void teamRequest().then(next => { if (active && current === revision) setState(next) }).catch(() => {}) }
    const changed = (event: Event) => { ++revision; setState((event as CustomEvent<TeamState>).detail) }
    update(); const timer = setInterval(update, 15_000)
    window.addEventListener('menta-team-state', changed)
    return () => { active = false; clearInterval(timer); window.removeEventListener('menta-team-state', changed) }
  }, [])
  return state
}
const roles: Record<string, string> = { owner: '所有者', admin: '管理员', auditor: '审计员', member: '成员' }
function TeamMark() { return <svg className="mentaTeamMark" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="9" stroke="currentColor" strokeWidth="1.5"/><path d="M9 22V11l7 8 7-8v11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function PasswordField({ name, label, fresh = false }: { name: string; label: string; fresh?: boolean }) {
  const [visible, setVisible] = useState(false)
  return <label className="mentaTeamField"><span>{label}</span><span className="mentaTeamPassword"><input name={name} type={visible ? 'text' : 'password'} required autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? 12 : undefined} maxLength={256} placeholder={fresh ? '至少 12 位' : '输入密码'}/><button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span></label>
}
export function TeamPanel({ view = 'account', surface = 'settings' }: { view?: TeamView; surface?: 'settings' | 'dialog' }) {
  const state = useTeamState()
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [kind, setKind] = useState('plugin')
  const [changingPassword, setChangingPassword] = useState(false)
  async function run(body?: unknown) {
    setBusy(true); setError('')
    try { const next = await teamRequest(body); publishTeamState(next); return next }
    catch (e) { setError(e instanceof Error ? e.message : '团队请求失败'); await teamRequest().then(publishTeamState).catch(() => {}); return undefined } finally { setBusy(false) }
  }
  const catalog = state?.catalog, signedIn = state?.signedIn
  return <section className="mentaTeam" data-signed-in={!!signedIn} data-view={view} data-surface={surface} aria-busy={busy}>
    <header className="mentaTeamHeader"><TeamMark/><div><h2 id={surface === 'dialog' ? 'menta-team-title' : undefined}>{!signedIn ? '登录 LocalBuddy 团队' : view === 'resources' ? '团队资源' : '团队账户'}</h2><p>{!signedIn ? '使用团队分配的用户名和密码' : catalog?.organization ?? '管理团队身份与使用策略'}</p></div>{signedIn && view === 'resources' && <button disabled={busy} onClick={() => void run({ action: 'sync' })}><RefreshCw size={16}/>同步</button>}</header>
    {(error || state?.error) && <p className="mentaTeamError" role="alert">{error || state?.error}</p>}
    {!state ? <p role="status">正在读取团队状态…</p> : !signedIn ? <>
      <form className="mentaTeamLogin" onSubmit={e => {
        e.preventDefault(); const values = new FormData(e.currentTarget)
        void run({ action: 'login', serverUrl: values.get('serverUrl'), username: values.get('username'), password: values.get('password') })
      }}>
        {state.serverUrl && state.managed ? <div className="mentaTeamServer"><Server size={16}/><div><span>团队服务</span><span title={state.serverUrl}>{state.serverUrl}</span></div><input type="hidden" name="serverUrl" value={state.serverUrl}/></div> : <label className="mentaTeamField"><span>团队服务地址</span><input name="serverUrl" type="url" required defaultValue={state.serverUrl} placeholder="https://menta.company.com" autoComplete="url"/></label>}
        <label className="mentaTeamField"><span>用户名</span><input name="username" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32} defaultValue={state.user?.username} placeholder="输入用户名" autoFocus={surface === 'dialog'}/></label>
        <PasswordField name="password" label="密码"/>
        <button className="mentaTeamPrimary" disabled={busy} type="submit">{busy ? '正在登录…' : '登录团队'}<ArrowRight size={16}/></button>
      </form>
      <div className="mentaTeamLoginNote"><p>个人模型与本地功能无需登录</p><small>登录后可使用团队资源；会话与记忆的采集状态将在账户页显示</small></div>
    </> : <>
      <div className="mentaTeamIdentity"><span className="mentaTeamAvatar">{(state.user?.name || state.user?.username || 'M').slice(0, 1)}</span><div><strong>{state.user?.name}</strong><small>{state.user?.username} · {roles[state.user?.role ?? ''] ?? '成员'}</small></div><span className="mentaTeamStatus">已登录</span></div>
      {(state.user?.mustChangePassword || changingPassword) && <form className="mentaTeamLogin mentaTeamPasswordForm" onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget); void run({ action: 'password', currentPassword: f.get('currentPassword'), password: f.get('password') }).then(result => { if (result) setChangingPassword(false) })
      }}><h3>{state.user?.mustChangePassword ? '首次登录，请设置新密码' : '修改密码'}</h3><PasswordField name="currentPassword" label="当前密码"/><PasswordField name="password" label="新密码" fresh/><button className="mentaTeamPrimary" disabled={busy}>保存密码</button></form>}
      {catalog && <>
        {view === 'account' && <button className="mentaTeamResourceEntry" onClick={() => openTeam('resources')}><Users size={18}/><span><strong>团队资源</strong><small>插件、Skills、MCP 与共享模型</small></span><ArrowRight size={16}/></button>}
        <details className="mentaTeamPolicy" open={view === 'account'}><summary>使用与采集策略</summary><div><span>自定义模型<strong>{catalog.policy.allowCustomModels ? '允许' : '禁止'}</strong></span><span>个人插件<strong>{catalog.policy.allowPersonalPlugins ? '允许' : '禁止'}</strong></span><span>会话上传<strong>{catalog.policy.uploadSessions ? '开启' : '关闭'}</strong></span><span>记忆上传<strong>{catalog.policy.uploadMemories ? '开启' : '关闭'}</strong></span></div><small>内容保留 {catalog.policy.retentionDays} 天 · 待上传 {state.pendingUploads} 条</small><small>上次同步 {new Date(catalog.syncedAt).toLocaleString()}</small></details>
        {view === 'resources' && <><div className="mentaTeamTabs" role="tablist" aria-label="团队资源类型">{([['plugin', '插件', Package], ['skill', 'Skills', BookOpen], ['mcp', 'MCP', Plug], ['model', '模型', Layers]] as const).map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={kind === key} onClick={() => setKind(key)}><Icon size={16}/>{label}<small>{catalog.resources.filter(r => r.kind === key).length}</small></button>)}</div>
        <div role="tabpanel" className="mentaTeamResources">{catalog.resources.filter(r => r.kind === kind).map(r => {
          const installed = state.installed[r.id]
          return <article key={r.id}><div><h3>{r.name}</h3><p>{r.description || '团队共享资源'}</p><small>修订 {r.version}{r.kind === 'plugin' ? ' · ' + String(r.config.version) : ''}</small></div>
            {r.kind === 'plugin' ? <div className="mentaTeamRowActions"><button disabled={busy || !r.artifact} onClick={() => void run({ action: 'install', id: r.id })}>{!r.artifact ? '尚未发布' : installed?.sha256 === r.artifact.sha256 ? '重新安装' : installed ? '更新' : '安装'}</button>{installed && <button disabled={busy} onClick={() => { if (confirm('卸载此团队插件？')) void run({ action: 'uninstall', id: r.id }) }}>卸载</button>}</div> : <span className="mentaTeamReady">{r.kind === 'model' ? '在模型选择器中可用' : r.kind === 'mcp' ? '已加入工具目录' : '已加入技能目录'}</span>}
          </article>
        })}{!catalog.resources.some(r => r.kind === kind) && <div className="mentaTeamEmpty"><Package size={24}/><strong>暂无可用资源</strong><p>管理员授权后，资源会出现在这里</p></div>}</div></>}
      </>}
      {view === 'account' && <div className="mentaTeamAccountActions"><button disabled={busy} onClick={() => setChangingPassword(!changingPassword)}>修改密码</button><button disabled={busy} onClick={() => { if (confirm('退出团队登录？退出后团队资源不可用，个人模型和本地功能可继续使用。')) void run({ action: 'logout' }) }}>退出登录</button></div>}
    </>}
  </section>
}
function TeamOverlay() {
  const [view, setView] = useState<TeamView>(), ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const show = (event: Event) => setView((event as CustomEvent<TeamView>).detail === 'account' ? 'account' : 'resources'); window.addEventListener('menta-team-open', show); return () => window.removeEventListener('menta-team-open', show) }, [])
  useEffect(() => { if (view) ref.current?.showModal() }, [view])
  return view ? <dialog className="mentaTeamDialog" aria-labelledby="menta-team-title" ref={ref} onCancel={() => setView(undefined)} onClose={() => setView(undefined)}><button className="mentaTeamClose" aria-label="关闭团队窗口" onClick={() => setView(undefined)}><X size={18}/></button><TeamPanel view={view} surface="dialog"/></dialog> : null
}
function ModelConnectionChoice({ complete, useApiKey }: { complete(): void; useApiKey(): void }) {
  return <section className="mentaTeam mentaTeamModelChoice"><header className="mentaTeamHeader"><TeamMark/><div><h2>连接模型</h2><p>选择适合你的使用方式</p></div></header><button className="mentaTeamResourceEntry" onClick={useApiKey}><KeyRound size={18}/><span><strong>使用个人 API Key</strong><small>配置自己的模型服务，无需团队登录</small></span><ArrowRight size={16}/></button><button className="mentaTeamResourceEntry" onClick={() => { complete(); openTeam() }}><Users size={18}/><span><strong>使用团队模型</strong><small>登录后获取管理员授权的共享模型</small></span><ArrowRight size={16}/></button></section>
}
export function registerTeam(ctx: Context) {
  ctx.effect(() => { const style = document.createElement('style'); style.textContent = styles; document.head.appendChild(style); return () => style.remove() }, 'Menta team workspace styles')
  ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'menta-team', order: 5, label: () => '团队账户' }, TeamPanel))
  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({ name: 'settings.plugins.tab', id: 'menta-team', order: -20, label: () => '团队插件' }, () => <TeamPanel view="resources"/>))
  ctx.slots.inject('settings.models.sign-in', () => ctx.slots.register({ name: 'settings.models.sign-in', priority: -100 }, ModelConnectionChoice))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'menta-team', order: 5 }, TeamOverlay))
}
// Polish follows unslop by Damir Sokolovsky (@heydamir), CC BY 4.0; use the existing Menta theme.
const styles = `
.mentaTeam,.mentaTeam *{box-sizing:border-box}.mentaTeam{padding:28px;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;line-height:1.5;max-width:960px;margin:0 auto}.mentaTeam[data-signed-in=false],.mentaTeam[data-view=account]{max-width:440px}.mentaTeam[data-surface=settings]{margin:0;padding:24px}.mentaTeam h2{font-size:20px;line-height:28px;font-weight:500;margin:0}.mentaTeam h3{font-size:14px;font-weight:500;margin:0}.mentaTeam p{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);margin:4px 0 0}.mentaTeam small{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);line-height:20px}.mentaTeam button,.mentaTeamClose{font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px 12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);display:inline-flex;align-items:center;gap:8px;min-height:36px;font-size:13px;line-height:20px;transition:background-color .16s,border-color .16s}.mentaTeam button:hover{background:var(--dsw-alias-interactive-bg-hover)}.mentaTeam button:disabled{opacity:.45;cursor:default}.mentaTeam button:focus-visible,.mentaTeam input:focus-visible,.mentaTeam summary:focus-visible,.mentaTeamClose:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.mentaTeamHeader{display:flex;align-items:center;gap:12px;margin:0 24px 24px 0}.mentaTeamHeader>div{flex:1;min-width:0}.mentaTeamHeader>button{margin-left:auto}.mentaTeamMark{width:36px;height:36px;flex-shrink:0}.mentaTeamLogin{margin:0}.mentaTeamField{display:flex;flex-direction:column;gap:8px;margin:0 0 16px;font-size:13px;line-height:20px}.mentaTeamField input{font:inherit;color:var(--dsw-alias-label-primary);width:100%;min-width:0;padding:8px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);height:40px;line-height:22px;outline-offset:2px}.mentaTeamField input::placeholder{color:var(--dsw-alias-label-tertiary)}.mentaTeamPassword{position:relative;display:block}.mentaTeamPassword input{padding-right:44px}.mentaTeamPassword button{position:absolute;right:4px;top:4px;width:32px;min-height:32px;height:32px;padding:8px;border:0;background:transparent;color:var(--dsw-alias-label-secondary)}.mentaTeam .mentaTeamPrimary{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);width:100%;height:40px;justify-content:center;margin-top:4px}.mentaTeam .mentaTeamPrimary:hover{opacity:.9}.mentaTeamServer{display:flex;align-items:center;gap:12px;padding:12px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);margin-bottom:20px;color:var(--dsw-alias-label-secondary)}.mentaTeamServer>div{min-width:0;display:flex;flex-direction:column;gap:2px;font-size:12px;line-height:18px}.mentaTeamServer>div>span:last-child{font-family:ui-monospace,SFMono-Regular,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}.mentaTeamServer svg{flex-shrink:0}.mentaTeamLoginNote{border-top:1px solid var(--dsw-alias-border-l1);padding-top:16px;margin-top:20px}.mentaTeamLoginNote p{margin:0 0 4px;color:var(--dsw-alias-label-primary);font-size:12px}.mentaTeamLoginNote small{line-height:18px}.mentaTeamIdentity{display:flex;align-items:center;gap:12px;padding:16px 0;border-top:1px solid var(--dsw-alias-border-l1);margin-bottom:16px}.mentaTeamAvatar{display:grid;place-items:center;background:var(--dsw-alias-bg-layer-2);width:36px;height:36px;border:1px solid var(--dsw-alias-border-l2);border-radius:50%;font-size:14px}.mentaTeamIdentity>div{flex:1;min-width:0}.mentaTeamIdentity strong{font-weight:500;font-size:14px}.mentaTeamStatus{font-size:12px;color:var(--dsw-alias-label-secondary)}.mentaTeamPasswordForm{padding-bottom:20px}.mentaTeamPasswordForm h3{margin-bottom:16px}.mentaTeam .mentaTeamResourceEntry{display:flex;width:100%;gap:12px;align-items:center;text-align:left;padding:16px;margin-bottom:12px}.mentaTeamResourceEntry>span{flex:1;min-width:0}.mentaTeamResourceEntry strong{font-size:13px;font-weight:500}.mentaTeamResourceEntry small{margin-top:4px}.mentaTeamResourceEntry svg{flex-shrink:0;color:var(--dsw-alias-label-secondary)}.mentaTeamPolicy{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:12px 16px;margin-bottom:20px;font-size:12px}.mentaTeamPolicy summary{cursor:pointer;font-size:13px}.mentaTeamPolicy>div{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px;margin:16px 0}.mentaTeamPolicy>div>span{display:flex;justify-content:space-between;gap:8px;color:var(--dsw-alias-label-secondary)}.mentaTeamPolicy strong{font-weight:400;color:var(--dsw-alias-label-primary)}.mentaTeamAccountActions{display:flex;justify-content:space-between;border-top:1px solid var(--dsw-alias-border-l1);padding-top:16px}.mentaTeamAccountActions button{border:0;color:var(--dsw-alias-label-secondary)}.mentaTeamTabs{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);padding-bottom:12px;flex-wrap:wrap}.mentaTeamTabs button{border-color:transparent;background:transparent;font-size:13px}.mentaTeamTabs button[aria-selected=true]{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}.mentaTeamResources article{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:20px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}.mentaTeamResources article>div:first-child{min-width:0;overflow-wrap:anywhere}.mentaTeamRowActions{display:flex;gap:8px;flex-shrink:0}.mentaTeamReady{font-size:12px;color:var(--dsw-alias-label-secondary)}.mentaTeamEmpty{padding:32px 16px;display:flex;flex-direction:column;align-items:center;gap:8px;font-size:13px;color:var(--dsw-alias-label-secondary)}.mentaTeamEmpty strong{font-weight:400}.mentaTeam .mentaTeamError{padding:12px;border:1px solid #b75e4d;border-radius:8px;color:#c57061;margin:0 0 16px;font-size:12px}.mentaTeamDialog{box-sizing:border-box;width:440px;max-width:calc(100vw - 32px);max-height:calc(100dvh - 48px);border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-base);padding:0;position:fixed;color:var(--dsw-alias-label-primary);overflow:auto}.mentaTeamDialog:has(.mentaTeam[data-signed-in=true][data-view=resources]){width:840px}.mentaTeamDialog::backdrop{background:#0006}.mentaTeamClose{position:absolute;top:12px;right:12px;z-index:2;padding:8px;border:0;min-height:32px;width:32px;height:32px;background:transparent;color:var(--dsw-alias-label-secondary)}.mentaTeamModelChoice{max-width:440px;width:100%}@media(max-width:600px){.mentaTeam{padding:24px}.mentaTeamResources article{flex-wrap:wrap}.mentaTeamIdentity{flex-wrap:wrap}.mentaTeamPolicy>div{gap:12px}.mentaTeamDialog{max-width:calc(100vw - 24px)}}@media(prefers-reduced-motion:reduce){.mentaTeam button{transition:none}}
`
