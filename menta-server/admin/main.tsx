import React, { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Policy, Resource, User } from '../src/types.ts'
import './style.css'
import { configuredModels } from '../src/model-config.ts'
import { ModelFields } from './model-fields.tsx'
import { BrandWave, MotionControl, ResourceDistribution } from './team-visuals.tsx'

type Row = Record<string, any>
let csrf = ''
async function api(path: string, method = 'GET', body?: unknown): Promise<any> {
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: { ...(body instanceof File ? {} : { 'content-type': 'application/json' }), 'x-menta-csrf': csrf },
    body: body instanceof File ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? '请求失败')
  return data
}
const names: Record<string, string> = { overview: '团队概览', users: '用户管理', groups: '用户组', plugin: '团队插件', skill: '团队 Skills', mcp: '团队 MCP', model: '团队模型', policies: '策略管理', audits: '操作审计', uploads: '会话与记忆', catalog: '我的团队资源' }
const descriptions: Record<string, string> = {
  overview: '成员、共享能力与审计记录，汇集在同一个团队空间',
  users: '管理团队成员的角色、状态与设备登录权限',
  groups: '按部门或项目组织成员，统一授予资源访问权限',
  plugin: '发布固定版本的插件包，成员可在 Menta 中下载并安装',
  skill: '维护团队工作方法，将可用的 Skills 下发给指定成员',
  mcp: '共享远程 MCP 服务，访问凭证由团队服务保管',
  model: '集中配置模型与访问凭证，成员通过团队代理调用',
  policies: '设置模型、插件及数据采集规则；用户组与成员规则只能收紧默认权限',
  audits: '查询登录、配置变更和资源调用，核查记录的连续性',
  uploads: '查看按团队策略上传的会话轨迹和记忆，访问内容也会留下审计记录',
  catalog: '只显示你获准使用的插件、Skills、MCP 与模型',
}
const roleNames: Record<string, string> = { owner: '所有者', admin: '管理员', auditor: '审计员', member: '成员' }
const kindNames: Record<string, string> = { plugin: '插件', skill: 'Skill', mcp: 'MCP', model: '模型' }
const fmt = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false })
const short = (s: string) => s.slice(0, 8)
function Mark() { return <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="9" stroke="currentColor" strokeWidth="1.5"/><path d="M9 22V11l7 8 7-8v11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function Icon({ id }: { id: string }) {
  const paths: Record<string, string> = { overview: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6z', users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M18 8a3 3 0 0 1 0 6M22 21v-2a4 4 0 0 0-3-4', groups: 'M3 4h7l2 3h9v13H3z', plugin: 'M9 3h6v5h5v6h-5v7H9v-7H4V8h5z', skill: 'M5 3h14v18l-7-4-7 4zM9 7h6M9 11h6', mcp: 'M8 3v5M16 3v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4', model: 'M12 3 3 8l9 5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5', policies: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6zM8 12l3 3 5-6', audits: 'M5 3h14v18H5zM9 7h6M9 11h6M9 15h4', uploads: 'M4 4h16v16H4zM8 12l4-4 4 4M12 8v9', catalog: 'M3 5h18v15H3zM3 9h18M9 9v11' }
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[id] ?? paths.overview}/></svg>
}
function Pill({ good, children }: { good?: boolean; children: ReactNode }) { return <span className={'status ' + (good === true ? 'good' : good === false ? 'bad' : '')}><i/>{children}</span> }
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label> }
function Empty({ children = '暂无记录' }: { children?: ReactNode }) { return <div className="empty"><span className="empty-mark">—</span>{children}</div> }
function Drawer({ title, children, onClose }: { title: string; children: ReactNode; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="drawer" onCancel={onClose}><div className="drawer-head"><h2>{title}</h2><button onClick={onClose} aria-label="关闭">关闭</button></div>{children}</dialog>
}
function Table({ headings, children }: { headings: string[]; children: ReactNode }) {
  return <div className="table-wrap"><table><thead><tr>{headings.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
function App() {
  const requestRevision = useRef(0)
  const [me, setMe] = useState<Row | null>(null), [ready, setReady] = useState(false), [page, setPage] = useState('overview')
  const [data, setData] = useState<any>(null), [users, setUsers] = useState<User[]>([]), [groups, setGroups] = useState<Row[]>([])
  const [query, setQuery] = useState(''), [filter, setFilter] = useState(''), [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<Row | null>(null), [detail, setDetail] = useState<Row | null>(null), [passwordOpen, setPasswordOpen] = useState(false)
  const [motionPaused, setMotionPaused] = useState(false)
  const admin = me && ['owner', 'admin'].includes(me.user.role), auditor = me && ['owner', 'admin', 'auditor'].includes(me.user.role)
  const resourcePage = ['plugin', 'skill', 'mcp', 'model'].includes(page)
  useEffect(() => { api('/auth/me').then(result => { csrf = result.csrf; setMe(result); setPage(['owner', 'admin', 'auditor'].includes(result.user.role) ? 'overview' : 'catalog') }).catch(() => {}).finally(() => setReady(true)) }, [])
  async function load(pageOffset = offset) {
    if (!me || me.user.mustChangePassword) return
    const revision = ++requestRevision.current
    setLoading(true); setError('')
    try {
      const endpoints: Record<string, string> = { overview: '/admin/overview', users: '/admin/users', groups: '/admin/groups', policies: '/admin/policies', catalog: '/catalog' }
      const path = resourcePage ? '/admin/resources' : endpoints[page] ?? '/admin/' + page + '?limit=30&offset=' + pageOffset + '&q=' + encodeURIComponent(query) + (page === 'audits' ? '&outcome=' : '&kind=') + filter
      const value = await api(path); if (revision !== requestRevision.current) return; setData(value)
      if (admin && (resourcePage || ['users', 'policies'].includes(page))) {
        const [u, g] = await Promise.all([api('/admin/users'), api('/admin/groups')]); if (revision === requestRevision.current) { setUsers(u); setGroups(g) }
      }
    } catch (e) { if (revision === requestRevision.current) setError((e as Error).message) } finally { if (revision === requestRevision.current) setLoading(false) }
  }
  useEffect(() => { setData(null); void load() }, [me, page, offset, filter])
  function nav(id: string) { ++requestRevision.current; setData(null); setEditing(null); setDetail(null); setPage(id); setQuery(''); setFilter(''); setOffset(0); setNotice(''); setError('') }
  async function act(fn: () => Promise<unknown>, message: string) {
    setError('')
    try { await fn(); setNotice(message); await load() } catch (e) { setError((e as Error).message) }
  }
  async function login(username: string, password: string) {
    const result = await api('/auth/login', 'POST', { username, password })
    ++requestRevision.current; csrf = result.csrf; const state = await api('/auth/me'); setMe(state); setData(null); setError(''); setNotice(''); setOffset(0); setFilter(''); setQuery('')
    setPage(['owner', 'admin', 'auditor'].includes(state.user.role) ? 'overview' : 'catalog')
  }
  if (!ready) return <div className="boot">正在连接 Menta 团队服务</div>
  if (!me) return <Login onLogin={login} motionPaused={motionPaused} toggleMotion={() => setMotionPaused(!motionPaused)}/>
  const filtered = Array.isArray(data) ? data.filter((r: Row) => (!resourcePage || r.kind === page)
    && (!query || [r.name, r.username, r.description, r.config?.packageName].filter(Boolean).join(' ').toLowerCase().includes(query.toLowerCase()))
    && (!filter || (r.active ?? r.enabled) === (filter === 'active'))) : []
  const pages = [{ label: '团队', items: [...(auditor ? ['overview'] : []), ...(admin ? ['users', 'groups'] : []), 'catalog'] },
    ...(admin ? [{ label: '共享能力', items: ['plugin', 'skill', 'mcp', 'model'] }] : []),
    ...(auditor ? [{ label: '管控与记录', items: [...(admin ? ['policies'] : []), 'audits', 'uploads'] }] : [])]
  return <div className="shell" data-motion={motionPaused ? 'paused' : 'running'}>
    <aside className="sidebar"><div className="brand"><Mark/><span>Menta<small>团队管理</small></span></div>
      <div className="organization"><span className="org-avatar">{me.organization.slice(0, 1)}</span><div><strong>{me.organization}</strong><small>团队工作空间</small></div></div>
      <nav aria-label="主导航">{pages.map(group => <div className="nav-group" key={group.label}><p>{group.label}</p>{group.items.map(id => <button key={id} className={page === id ? 'active' : ''} onClick={() => nav(id)} title={names[id]} aria-current={page === id ? 'page' : undefined}><Icon id={id}/>{names[id]}</button>)}</div>)}</nav>
      <div className="sidebar-foot"><div className="user-line"><span className="avatar">{me.user.name.slice(0, 1)}</span><div><strong>{me.user.name}</strong><small>{roleNames[me.user.role]}</small></div></div><div className="account-actions"><button onClick={() => setPasswordOpen(true)}>修改密码</button><button onClick={() => void api('/auth/logout', 'POST').then(() => { ++requestRevision.current; csrf = ''; setMe(null); setData(null); setError(''); setNotice('') }).catch(e => setError(e.message))}>退出登录</button></div></div>
    </aside>
    <div className={'workspace' + (loading ? ' refreshing' : '')}><header className="topbar"><span>团队工作空间<span className="breadcrumb-divider">/</span><strong>{names[page]}</strong></span><div className="workspace-tools"><MotionControl paused={motionPaused} onToggle={() => setMotionPaused(!motionPaused)}/><span className="workspace-label"><i/>已登录</span></div></header>
    <main><div className="page-heading"><div><h1>{names[page]}</h1><p>{descriptions[page]}</p></div><div className="actions">
      <button className="refresh-button" disabled={loading} onClick={() => void load()}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/></svg>{loading ? '刷新中' : '刷新'}</button>
      {(resourcePage || page === 'users' || page === 'groups') && <button className="primary" onClick={() => setEditing({})}>新增{resourcePage ? kindNames[page] : page === 'users' ? '成员' : '用户组'}</button>}
      {page === 'audits' && <button onClick={() => void act(async () => { const result = await api('/admin/audits/verify'); if (!result.valid) throw new Error('记录链校验失败，序号 ' + result.failedAt); setDetail({ title: '审计链校验', payload: result }) }, '记录链连续，摘要校验通过')}>校验记录链</button>}
    </div></div>
    {error && <div role="alert" className="message error">{error}<button onClick={() => setError('')}>关闭</button></div>}
    {notice && <div role="status" className="message">{notice}<button onClick={() => setNotice('')}>关闭</button></div>}
    {loading && !data && <div className="loading">正在读取团队数据…</div>}
    {page === 'overview' && data && <Overview data={data} navigate={nav}/>}
    {(resourcePage || ['users', 'groups', 'audits', 'uploads'].includes(page)) && <>
      <form className="toolbar" onSubmit={e => { e.preventDefault(); if (['audits', 'uploads'].includes(page)) { setOffset(0); void load(0) } }}>
        <input aria-label="搜索" placeholder={page === 'audits' ? '搜索操作或成员' : page === 'uploads' ? '搜索成员、标题或会话标识' : '搜索名称、用户名或说明'} value={query} onChange={e => setQuery(e.target.value)}/>
        {page !== 'groups' && <select aria-label="筛选" value={filter} onChange={e => { setFilter(e.target.value); setOffset(0) }}>
          <option value="">全部{page === 'uploads' ? '类型' : '状态'}</option>
          {page === 'uploads' ? <><option value="session">会话</option><option value="memory">记忆</option></> : page === 'audits' ? <><option value="success">成功</option><option value="denied">拒绝</option><option value="failure">失败</option><option value="started">已开始</option></> : <><option value="active">已启用</option><option value="inactive">已停用</option></>}
        </select>}
        {['audits', 'uploads'].includes(page) && <button type="submit">查询</button>}
        <span className="table-count">{Array.isArray(data) ? filtered.length : data?.total ?? 0} 条记录</span>
      </form>
      {resourcePage && <Table headings={['资源', '版本 / 配置', '授权范围', '状态', '更新时间', '操作']}>{filtered.map((r: Resource) => <tr key={r.id}>
        <td><strong>{r.name}</strong><small>{r.description || '暂无说明'}</small></td><td><code>{r.kind === 'plugin' ? r.config.packageName + '@' + r.config.version : r.kind === 'model' ? configuredModels(r.config).map(m => m.id).join(' · ') : r.kind === 'skill' ? r.config.slug as string : r.config.serverName as string}</code><small>{r.kind === 'model' ? String(r.config.providerName ?? '团队模型') + ' · ' + (r.config.protocol === 'anthropic' ? 'Messages' : 'OpenAI') + ' · ' : ''}修订 {r.version}{r.hasSecret ? ' · 凭证已配置' : ''}</small></td>
        <td><span className="scope">{r.grants.everyone ? '全体成员' : r.grants.users.length + ' 名成员 · ' + r.grants.groups.length + ' 个用户组'}</span>{(r.grants.denyUsers.length + r.grants.denyGroups.length > 0) && <small>含排除规则</small>}</td>
        <td><Pill good={r.enabled}>{r.enabled ? '已启用' : '已停用'}</Pill></td><td className="meta">{fmt(r.updatedAt)}</td>
        <td><div className="row-actions"><button onClick={() => setEditing(r)}>编辑</button>{r.kind === 'plugin' && <label className="link-button">上传包<input type="file" accept=".tgz" hidden onChange={e => { const file = e.target.files?.[0]; if (file) void act(() => api('/admin/resources/' + r.id + '/artifact', 'PUT', file), '安装包已发布'); e.target.value = '' }}/></label>}
          <button className="danger-link" onClick={() => { if (confirm('删除「' + r.name + '」？成员将无法继续使用。')) void act(() => api('/admin/resources/' + r.id, 'DELETE'), '资源已删除') }}>删除</button></div></td>
      </tr>)}</Table>}
      {page === 'users' && <Table headings={['成员', '角色', '用户组', '状态', '加入时间', '操作']}>{filtered.map((u: User) => <tr key={u.id}><td><strong>{u.name}</strong><small>{u.username}</small></td><td>{roleNames[u.role]}</td><td>{u.groups.map(id => groups.find(g => g.id === id)?.name).join('、') || '—'}</td><td><Pill good={u.active}>{u.active ? '已启用' : '已停用'}</Pill>{u.mustChangePassword && <small>首次登录需改密</small>}</td><td className="meta">{fmt(u.createdAt)}</td><td><div className="row-actions"><button onClick={() => setEditing(u)}>编辑</button><button onClick={() => { if (confirm('撤销「' + u.name + '」的全部登录会话？')) void act(() => api('/admin/users/' + u.id + '/revoke', 'POST'), '登录会话已撤销') }}>撤销登录</button></div></td></tr>)}</Table>}
      {page === 'groups' && <Table headings={['用户组', '说明', '操作']}>{filtered.map((g: Row) => <tr key={g.id}><td><strong>{g.name}</strong><small>{short(g.id)}</small></td><td>{g.description || '—'}</td><td><div className="row-actions"><button onClick={() => setEditing(g)}>编辑</button><button className="danger-link" onClick={() => { if (confirm('删除用户组后，其授权和策略将不再适用。确定删除？')) void act(() => api('/admin/groups/' + g.id, 'DELETE'), '用户组已删除') }}>删除</button></div></td></tr>)}</Table>}
      {page === 'audits' && data && <Table headings={['时间', '操作人', '操作', '目标', '结果', '操作']}>{data.items.map((r: Row) => <tr key={r.id}><td className="meta">{fmt(r.at)}<small>#{r.seq}</small></td><td>{r.actor_name}</td><td><code>{r.action}</code></td><td className="meta">{short(r.target)}<small>{r.ip}</small></td><td><Pill good={r.outcome === 'success' ? true : ['denied', 'failure'].includes(r.outcome) ? false : undefined}>{({ success: '成功', failure: '失败', denied: '拒绝', started: '已开始' } as Row)[r.outcome] ?? r.outcome}</Pill></td><td><button className="text-button" onClick={() => setDetail({ title: '操作详情 · #' + r.seq, payload: r })}>详情</button></td></tr>)}</Table>}
      {page === 'uploads' && data && <Table headings={['记录', '类型', '成员 / 设备', '最近上传', '保留至', '操作']}>{data.items.map((r: Row) => <tr key={r.id}><td><strong>{r.title}</strong><small>{r.external_id}</small></td><td>{r.kind === 'session' ? '会话轨迹' : '记忆'}</td><td><strong>{r.user_name ?? short(r.user_id)}</strong><small>{r.user_username} · 设备 {short(r.device_id)}</small></td><td className="meta">{fmt(r.updated_at)}</td><td className="meta">{fmt(r.expires_at)}</td><td><div className="row-actions"><button onClick={() => void act(async () => setDetail(await api('/admin/uploads/' + r.id)), '')}>查看轨迹</button>{admin && <button className="danger-link" onClick={() => { if (confirm('永久删除这条采集记录？')) void act(() => api('/admin/uploads/' + r.id, 'DELETE'), '记录已删除') }}>删除</button>}</div></td></tr>)}</Table>}
      {data && (Array.isArray(data) ? filtered.length === 0 : data.items?.length === 0) && <Empty>暂无符合条件的记录</Empty>}
      {data && ['audits', 'uploads'].includes(page) && <div className="pagination"><span>第 {Math.floor(offset / 30) + 1} 页 · 共 {data.total} 条</span><button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 30))}>上一页</button><button disabled={offset + 30 >= data.total} onClick={() => setOffset(offset + 30)}>下一页</button><button onClick={() => download(page + '.json', data.items)}>导出当前页</button></div>}
    </>}
    {page === 'policies' && data && <Policies data={data} users={users} groups={groups} onSave={(body) => act(() => api('/admin/policies', 'PUT', body), '策略已保存，客户端将在同步或下一次调用时应用')} onDelete={(type, id) => act(() => api('/admin/policies/' + type + '/' + id, 'DELETE'), '范围策略已移除')}/>}
    {page === 'catalog' && data && <Catalog data={data}/>}
    <footer className="page-footer"><span>Menta 团队工作空间</span><span>共享能力 · 权限 · 审计</span></footer>
    </main></div>
    {editing && <Drawer title={(editing.id ? '编辑' : '新增') + (resourcePage ? kindNames[page] : page === 'users' ? '成员' : '用户组')} onClose={() => setEditing(null)}>
      <Editor page={page} initial={editing} users={users} groups={groups} owner={me.user.role === 'owner'} onSave={async body => {
        const collection = resourcePage ? 'resources' : page
        await api('/admin/' + collection + (editing.id ? '/' + editing.id : ''), editing.id ? 'PATCH' : 'POST', body)
        setEditing(null); setNotice('已保存'); await load()
      }}/></Drawer>}
    {detail && <Drawer title={detail.title ?? '审计详情'} onClose={() => setDetail(null)}><div className="drawer-body">
      <div className="detail-tools"><span className="meta">{detail.updated_at ? '上传于 ' + fmt(detail.updated_at) : '审计记录'}</span><button onClick={() => download('menta-audit.json', detail)}>导出记录</button></div>
      {Array.isArray(detail.payload?.events) ? <div className="timeline">{detail.payload.events.map((event: Row, i: number) => <article key={i}><div className="timeline-point"/><small>#{event.seq ?? i} · {event.at ? fmt(event.at) : event.timestamp ? fmt(event.timestamp) : ''}</small><h3>{event.type ?? event.kind ?? '事件'}</h3><details><summary>查看内容</summary><pre>{JSON.stringify(event, null, 2)}</pre></details></article>)}</div> : <pre>{JSON.stringify(detail.payload ?? detail, null, 2)}</pre>}
    </div></Drawer>}
    {(passwordOpen || me.user.mustChangePassword) && <Drawer title={me.user.mustChangePassword ? '设置你的登录密码' : '修改密码'} onClose={() => { if (!me.user.mustChangePassword) setPasswordOpen(false) }}>
      <PasswordForm required={me.user.mustChangePassword} onSave={async body => { await api('/auth/password', 'POST', body); const state = await api('/auth/me'); setMe(state); setPasswordOpen(false); setNotice('密码已更新，其他设备的登录已撤销') }}/>
    </Drawer>}
  </div>
}
function download(name: string, value: unknown) { const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
function Login({ onLogin, motionPaused, toggleMotion }: { onLogin(username: string, password: string): Promise<void>; motionPaused: boolean; toggleMotion(): void }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [visible, setVisible] = useState(false)
  const usernameInput = useRef<HTMLInputElement>(null)
  return <div className="login-page" data-motion={motionPaused ? 'paused' : 'running'}>
    <section className="login-context"><BrandWave/><header className="login-brand"><Mark/><div><strong>Menta</strong><small>团队管理</small></div></header>
      <div className="login-story"><p className="login-caption">Menta Desktop<span>/</span>团队工作空间</p><h1>团队资源，<br/><span>有序共享。</span></h1><p>将插件、Skills、MCP 与模型共享给团队<br/>在同一处管理成员、权限与使用记录</p>
        <div className="login-directory"><span>成员与权限</span><span>团队资源</span><span>策略与审计</span></div>
      </div>
      <div className="login-context-foot"><div className="login-start-row"><div><strong>开始管理你的团队</strong><p>开通账户或重置密码，请联系团队管理员</p></div><button type="button" className="login-start" onClick={() => usernameInput.current?.focus()}>开始登录<span aria-hidden="true">→</span></button></div><MotionControl paused={motionPaused} onToggle={toggleMotion}/></div>
    </section>
    <div className="login-entry">
    <form className="login-card" aria-busy={busy} onSubmit={async e => { e.preventDefault(); const fd = new FormData(e.currentTarget); setBusy(true); setError(''); try { await onLogin(String(fd.get('username')), String(fd.get('password'))) } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }}>
      <div className="login-form-heading"><h2>登录管理台</h2><p>使用团队账户继续管理成员与资源</p></div>
      <Field label="用户名"><span className="login-input"><svg className="credential-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2z"/></svg><input ref={usernameInput} name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={32} placeholder="请输入用户名"/></span></Field>
      <Field label="密码"><span className="login-input login-password"><svg className="credential-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg><input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={256} placeholder="请输入密码"/><button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible} onClick={() => setVisible(!visible)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{visible && <path d="m3 3 18 18"/>}</svg></button></span></Field>
      {error && <div role="alert" className="login-error">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? '正在登录…' : '登录'}</button>
      <p className="login-help">账户由团队管理员分配与管理</p>
    </form></div></div>
}
function Overview({ data, navigate }: { data: Row; navigate(id: string): void }) {
  return <div className="overview-content"><div className="stats">{[['启用成员', data.members, '团队账户'], ['共享能力', data.resources, '已启用资源'], ['桌面登录', data.devices, '有效登录会话'], ['审计内容', data.collected, '会话与记忆记录']].map(([label, n, caption]) => <div key={label}><span>{label}</span><strong>{Number(n).toLocaleString('zh-CN')}</strong><small>{caption}</small></div>)}</div>
    <div className="overview-grid">
      <section className="panel resources-panel"><div className="panel-title"><div><h2>共享能力目录</h2><p>按类型查看已启用的团队资源</p></div><button className="text-button" onClick={() => navigate('catalog')}>查看目录 <span aria-hidden="true">↗</span></button></div><ResourceDistribution kinds={data.kinds}/><div className="resource-panel-foot"><span className="diagram-key"/>按成员与用户组授权<span>模型 / 插件 / Skills / MCP</span></div></section>
      <section className="panel policy-panel"><div className="panel-title"><div><h2>组织默认策略</h2><p>团队使用与采集规则</p></div><Icon id="policies"/></div><div className="policy-summary"><p><span>自定义模型</span><strong>{data.policy.allowCustomModels ? '允许' : '禁止'}</strong></p><p><span>会话采集</span><Pill good={data.policy.uploadSessions}>{data.policy.uploadSessions ? '开启' : '关闭'}</Pill></p><p><span>记忆采集</span><strong>{data.policy.uploadMemories ? '开启' : '关闭'}</strong></p><p><span>内容保留</span><strong>{data.policy.retentionDays}<small>天</small></strong></p></div></section>
      <section className="panel activity"><div className="panel-title"><div><h2>团队最近的变化</h2><p>最近 {data.recent.length} 条操作记录</p></div><button className="text-button" onClick={() => navigate('audits')}>查看全部记录 <span aria-hidden="true">↗</span></button></div>
        {data.recent.length ? <div className="activity-list">{data.recent.map((r: Row) => <div key={r.id} className="activity-row"><span className={'event-dot ' + (r.outcome === 'denied' || r.outcome === 'failure' ? 'denied' : '')}/><div className="activity-person"><strong>{r.actor_name}</strong><small>记录 #{r.seq}</small></div><div className="activity-event"><code>{r.action}</code><small>目标 {short(r.target)}</small></div><Pill good={r.outcome === 'success' ? true : ['denied', 'failure'].includes(r.outcome) ? false : undefined}>{({ success: '成功', failure: '失败', denied: '拒绝', started: '已开始' } as Row)[r.outcome] ?? r.outcome}</Pill><time>{fmt(r.at)}</time></div>)}</div> : <Empty/>}
      </section>
    </div></div>
}
const policyLabels: Record<string, [string, string]> = {
  allowCustomModels: ['允许自定义模型', '关闭后，Menta 的模型调用仅允许团队模型'],
  allowPersonalPlugins: ['允许个人插件', '关闭后，成员只能通过团队目录安装插件'],
  uploadSessions: ['上传会话轨迹', '采集对话、工具调用与执行事件，用于事后审计'],
  uploadMemories: ['上传记忆', '采集团队登录期间的记忆快照，用于事后审计'],
}
function Policies({ data, users, groups, onSave, onDelete }: { data: Row; users: User[]; groups: Row[]; onSave(body: Row): Promise<void>; onDelete(type: string, id: string): Promise<void> }) {
  const [scope, setScope] = useState('organization'), [id, setId] = useState(''), [value, setValue] = useState<Policy>(data.base), [busy, setBusy] = useState(false)
  useEffect(() => { setValue({ ...data.base, ...(data.overrides.find((r: Row) => r.subjectType === scope && r.subjectId === id)?.value ?? {}) }) }, [scope, id, data])
  return <><section className="panel policy-editor"><div className="policy-scope"><Field label="适用范围"><select value={scope} onChange={e => { setScope(e.target.value); setId('') }}><option value="organization">组织默认</option><option value="group">用户组</option><option value="user">指定成员</option></select></Field>{scope !== 'organization' && <Field label={scope === 'group' ? '用户组' : '成员'}><select value={id} onChange={e => setId(e.target.value)}><option value="">请选择</option>{(scope === 'group' ? groups : users).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}</div>
    {Object.entries(policyLabels).map(([key, [label, hint]]) => <label className="policy-row" key={key}><span><strong>{label}</strong><small>{hint}</small></span><input type="checkbox" role="switch" checked={value[key as keyof Policy] as boolean} onChange={e => setValue({ ...value, [key]: e.target.checked })}/></label>)}
    <div className="policy-row"><span><strong>内容保留天数</strong><small>到期删除已上传的会话和记忆；操作审计单独保留</small></span><input aria-label="内容保留天数" type="number" min="1" max="3650" value={value.retentionDays} onChange={e => setValue({ ...value, retentionDays: Number(e.target.value) })}/></div>
    <div className="policy-save"><span>多条规则同时适用时，权限取交集，采集要求取并集，保留期取最短值</span><button className="primary" disabled={busy || (scope !== 'organization' && !id)} onClick={async () => { setBusy(true); try { await onSave({ subjectType: scope, subjectId: id, value }) } finally { setBusy(false) } }}>保存策略</button></div>
  </section><h2 className="section-heading">已配置的范围策略</h2><Table headings={['适用范围', '对象', '操作']}>{data.overrides.map((r: Row) => <tr key={r.subjectType + r.subjectId}><td>{r.subjectType === 'group' ? '用户组' : '成员'}</td><td>{(r.subjectType === 'group' ? groups : users).find(u => u.id === r.subjectId)?.name ?? r.subjectId}</td><td><div className="row-actions"><button onClick={() => { setScope(r.subjectType); setId(r.subjectId) }}>编辑</button><button className="danger-link" onClick={() => { if (confirm('移除此范围策略后，成员将遵循其他适用规则。确定移除？')) void onDelete(r.subjectType, r.subjectId) }}>移除</button></div></td></tr>)}</Table>{!data.overrides.length && <Empty>尚未配置范围策略，所有成员遵循组织默认规则</Empty>}</>
}
function Catalog({ data }: { data: Row }) {
  return <><div className="collection-notice"><Icon id="policies"/><div><strong>{data.organization} · 当前适用策略</strong><p>自定义模型{data.policy.allowCustomModels ? '允许' : '禁止'} · 会话上传{data.policy.uploadSessions ? '开启' : '关闭'} · 记忆上传{data.policy.uploadMemories ? '开启' : '关闭'} · 内容保留 {data.policy.retentionDays} 天</p></div><span className="meta">同步于 {fmt(data.syncedAt)}</span></div>
    {['plugin', 'skill', 'mcp', 'model'].map(kind => <section key={kind} className="catalog-section"><h2>{names[kind]}<small>{data.resources.filter((r: Resource) => r.kind === kind).length} 项可用</small></h2><div className="catalog-grid">{data.resources.filter((r: Resource) => r.kind === kind).map((r: Row) => <article className="catalog-card" key={r.id}><div className="catalog-card-head"><Icon id={kind}/><span>{kindNames[kind]}</span><small>修订 {r.version}</small></div><h3>{r.name}</h3><p>{r.description || '团队共享资源'}</p><div className="catalog-card-foot"><span className="scope">来源 · {data.organization}</span>{kind === 'plugin' && r.artifact ? <a href={'/api/plugins/' + r.id + '/download'} download>下载安装包</a> : <span className="meta">在 Menta 中使用</span>}</div></article>)}</div>{!data.resources.some((r: Resource) => r.kind === kind) && <Empty>暂无获授权的{kindNames[kind]}</Empty>}</section>)}</>
}
function MultiSelect({ label, rows, value, onChange }: { label: string; rows: { id: string; name: string }[]; value: string[]; onChange(v: string[]): void }) {
  return <fieldset className="multi"><legend>{label}</legend>{rows.length ? rows.map(r => <label key={r.id}><input type="checkbox" checked={value.includes(r.id)} onChange={e => onChange(e.target.checked ? [...value, r.id] : value.filter(v => v !== r.id))}/>{r.name}</label>) : <small>暂无可选项</small>}</fieldset>
}
function Editor({ page, initial, users, groups, owner, onSave }: { page: string; initial: Row; users: User[]; groups: Row[]; owner: boolean; onSave(value: Row): Promise<void> }) {
  const [value, setValue] = useState<Row>(() => ({ name: '', description: '', role: 'member', active: true, groups: [], enabled: true, ...initial,
    kind: page, config: { ...(initial.config ?? {}) }, grants: initial.grants ?? { everyone: false, users: [], groups: [], denyUsers: [], denyGroups: [] } }))
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const change = (key: string, v: unknown) => setValue({ ...value, [key]: v })
  const config = (key: string, v: unknown) => change('config', { ...value.config, [key]: v })
  const grant = (key: string, v: unknown) => change('grants', { ...value.grants, [key]: v })
  return <form onSubmit={async e => { e.preventDefault(); setError(''); setBusy(true); try {
    const body = { ...value }; if (!body.password) delete body.password; if (!body.secret) delete body.secret
    await onSave(body)
  } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }}>
    <div className="drawer-body"><Field label={page === 'users' ? '显示名称' : '名称'}><input value={value.name} onChange={e => change('name', e.target.value)} required maxLength={200} autoFocus/></Field>
      {page === 'users' ? <><Field label="用户名" hint="3–32 位字母、数字、点、下划线或短横线，不区分大小写"><input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} required value={value.username ?? ''} onChange={e => change('username', e.target.value)}/></Field><div className="form-grid"><Field label="角色"><select value={value.role} onChange={e => change('role', e.target.value)}>{Object.entries(roleNames).filter(([r]) => owner || r !== 'owner').map(([r, name]) => <option key={r} value={r}>{name}</option>)}</select></Field><Field label="账户状态"><select value={String(value.active)} onChange={e => change('active', e.target.value === 'true')}><option value="true">已启用</option><option value="false">已停用</option></select></Field></div>
        <Field label={initial.id ? '重置密码（留空不修改）' : '初始密码'} hint="至少 12 位，成员首次登录必须修改"><input type="password" minLength={12} maxLength={256} required={!initial.id} autoComplete="new-password" value={value.password ?? ''} onChange={e => change('password', e.target.value)}/></Field>
        <MultiSelect label="所属用户组" rows={groups as any} value={value.groups} onChange={v => change('groups', v)}/></> : <Field label="说明"><textarea rows={3} value={value.description} onChange={e => change('description', e.target.value)} maxLength={4000}/></Field>}
      {['plugin', 'skill', 'mcp', 'model'].includes(page) && <>
        <h3 className="form-section">资源配置</h3>
        {page === 'plugin' && <><Field label="npm 包名称" hint="发布后上传与名称和版本一致的 .tgz 安装包"><input required value={value.config.packageName ?? ''} onChange={e => config('packageName', e.target.value)} placeholder="@team/plugin-name"/></Field><Field label="固定版本"><input required value={value.config.version ?? ''} onChange={e => config('version', e.target.value)} placeholder="1.0.0"/></Field></>}
        {page === 'skill' && <><Field label="Skill 标识"><input required value={value.config.slug ?? ''} onChange={e => config('slug', e.target.value)} placeholder="release-review"/></Field><Field label="Skill 内容"><textarea rows={12} className="code-input" required value={value.config.content ?? ''} onChange={e => config('content', e.target.value)} placeholder="填写团队工作方法和执行步骤"/></Field></>}
        {page === 'mcp' && <><Field label="服务标识"><input required value={value.config.serverName ?? ''} onChange={e => config('serverName', e.target.value)} placeholder="team-docs" maxLength={32}/></Field><Field label="Streamable HTTP 地址"><input type="url" required value={value.config.url ?? ''} onChange={e => config('url', e.target.value)} placeholder="https://mcp.company.com/mcp"/></Field></>}
        {page === 'model' && <ModelFields value={value} onChange={setValue} discover={body => api('/admin/models/discover', 'POST', body)}/>}
        {page === 'mcp' && <Field label={initial.hasSecret ? '更新访问密钥（留空不修改）' : '访问密钥'} hint="密钥加密保存在团队服务中，不会下发给成员"><input type="password" value={value.secret ?? ''} onChange={e => change('secret', e.target.value)} autoComplete="new-password"/></Field>}
        <label className="check-line"><input type="checkbox" checked={value.enabled} onChange={e => change('enabled', e.target.checked)}/>启用此资源</label>
        <h3 className="form-section">授权范围</h3><label className="check-line"><input type="checkbox" checked={value.grants.everyone} onChange={e => grant('everyone', e.target.checked)}/>全体成员可用</label>
        <MultiSelect label="允许的用户组" rows={groups as any} value={value.grants.groups} onChange={v => grant('groups', v)}/>
        <MultiSelect label="允许的成员" rows={users} value={value.grants.users} onChange={v => grant('users', v)}/>
        <details className="exclusions"><summary>排除规则（优先于允许规则）</summary><MultiSelect label="禁止的用户组" rows={groups as any} value={value.grants.denyGroups} onChange={v => grant('denyGroups', v)}/><MultiSelect label="禁止的成员" rows={users} value={value.grants.denyUsers} onChange={v => grant('denyUsers', v)}/></details>
      </>}
      {error && <div role="alert" className="inline-error">{error}</div>}
    </div><div className="drawer-footer"><span>修改会写入操作审计</span><button className="primary" disabled={busy}>{busy ? '保存中…' : '保存'}</button></div></form>
}
function PasswordForm({ onSave, required }: { onSave(body: Row): Promise<void>; required: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  return <form onSubmit={async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const fd = new FormData(e.currentTarget); setBusy(true); setError(''); try {
    if (fd.get('password') !== fd.get('confirm')) throw new Error('两次输入的密码不一致')
    await onSave({ currentPassword: fd.get('currentPassword'), password: fd.get('password') })
  } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }}><div className="drawer-body">{required && <p>初始密码需更改后才能访问团队资源</p>}<Field label="当前密码"><input name="currentPassword" type="password" required autoComplete="current-password"/></Field><Field label="新密码"><input name="password" type="password" minLength={12} maxLength={256} required autoComplete="new-password"/></Field><Field label="确认新密码"><input name="confirm" type="password" minLength={12} required autoComplete="new-password"/></Field>{error && <p className="inline-error" role="alert">{error}</p>}</div><div className="drawer-footer"><span>修改后其他设备需重新登录</span><button className="primary" disabled={busy}>更新密码</button></div></form>
}
createRoot(document.getElementById('root')!).render(<App/>)
