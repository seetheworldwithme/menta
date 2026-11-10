import { useEffect, useRef, useState } from 'react'
import { configuredModels, DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_TOKENS, MAX_MODEL_TOKENS, modelProviders, modelAuth, type ConfiguredModel, type DiscoveredModel, type ModelProtocol } from '../src/model-config.ts'

type Row = Record<string, any>
export function ModelFields({ value, onChange, discover }: {
  value: Row; onChange(value: Row): void; discover(body: unknown): Promise<{ models: DiscoveredModel[] }>
}) {
  const c = value.config, protocol: ModelProtocol = c.protocol ?? 'openai'
  const preset = modelProviders.find(p => p.id === (c.provider ?? 'custom')) ?? modelProviders[0]
  const selected = configuredModels(c)
  const [models, setModels] = useState<DiscoveredModel[]>([]), [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState(''), [error, setError] = useState(''), [query, setQuery] = useState(''), [manual, setManual] = useState('')
  const revision = useRef(0)
  useEffect(() => {
    revision.current++; setModels([]); setNotice(''); setError(''); setLoading(false); setQuery('')
    return () => { revision.current++ }
  }, [c.baseUrl, protocol, c.authType, value.secret, value.id])
  const config = (patch: Row) => onChange({ ...value, config: { ...c, ...patch } })
  function selection(next: ConfiguredModel[]) {
    const primary = next.find(m => m.id === c.model) ?? next[0]
    onChange({ ...value, name: value.name || preset.name, config: { ...c, models: next, model: primary?.id ?? '',
      contextWindow: primary?.contextWindow, maxTokens: primary?.maxTokens } })
  }
  function chooseProvider(id: string) {
    const next = modelProviders.find(p => p.id === id)!
    const format = next[protocol] || id === 'custom' ? protocol : protocol === 'openai' ? 'anthropic' : 'openai'
    onChange({ ...value, secret: '', config: { ...c, provider: id, providerName: id === 'custom' ? '' : next.name, protocol: format, authType: modelAuth(format, id), baseUrl: next[format], model: '', models: [] } })
  }
  function chooseProtocol(format: ModelProtocol) {
    const oldPreset = preset?.[protocol]
    config({ protocol: format, authType: modelAuth(format, preset?.id ?? 'custom'), ...(oldPreset && c.baseUrl === oldPreset && preset?.[format] ? { baseUrl: preset[format] } : {}) })
  }
  async function load() {
    const ticket = ++revision.current; setLoading(true); setError(''); setNotice(''); setModels([])
    try {
      const result = await discover({ config: c, ...(value.secret ? { secret: value.secret } : {}), ...(value.id ? { resourceId: value.id } : {}) })
      if (ticket !== revision.current) return
      setModels(result.models); setNotice(result.models.length ? '已获取 ' + result.models.length + ' 个模型，可多选，保存后成员即可使用。' : '接口未返回模型，可以手动添加模型 ID。')
    } catch (e) { if (ticket === revision.current) setError((e as Error).message) }
    finally { if (ticket === revision.current) setLoading(false) }
  }
  function add(model: DiscoveredModel) {
    if (selected.some(m => m.id === model.id)) return
    const contextWindow = model.contextWindow ?? DEFAULT_CONTEXT_WINDOW
    selection([...selected, { ...model, contextWindow, maxTokens: Math.min(model.maxTokens ?? DEFAULT_MAX_TOKENS, contextWindow) }])
    setManual('')
  }
  const update = (id: string, patch: Partial<ConfiguredModel>) => selection(selected.map(m => m.id === id ? { ...m, ...patch } : m))
  const matches = models.filter(m => (m.id + ' ' + m.name).toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="form-grid">
      <label className="field"><span>模型厂商</span><select value={c.provider ?? 'custom'} onChange={e => chooseProvider(e.target.value)}>{modelProviders.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="field"><span>API 格式</span><select value={protocol} onChange={e => chooseProtocol(e.target.value as ModelProtocol)}><option value="openai">OpenAI Chat Completions</option><option value="anthropic">Anthropic Messages</option></select></label>
    </div>
    <label className="field"><span>认证方式</span><select value={c.authType ?? modelAuth(protocol, c.provider ?? 'custom')} onChange={e => config({ authType: e.target.value })}><option value="bearer">Authorization: Bearer</option><option value="api-key">x-api-key</option></select></label>
    <label className="field"><span>供应商显示名称</span><input maxLength={100} required value={c.providerName ?? '团队模型'} onChange={e => config({ providerName: e.target.value })} placeholder="例如：智谱、aibalance"/><small>客户端按此名称分组；同一供应商的模型使用相同名称。</small></label>
    <label className="field"><span>API 基础地址</span><input type="url" required value={c.baseUrl ?? ''} onChange={e => config({ baseUrl: e.target.value })} placeholder={protocol === 'anthropic' ? 'https://api.company.com/anthropic/v1' : 'https://api.company.com/v1'}/><small>{protocol === 'anthropic' ? '请求使用 /messages；可粘贴 Anthropic base URL 或完整接口地址。' : '请求使用 /chat/completions；可粘贴基础地址或完整接口地址。'} 不同地域或 Coding Plan 请使用对应地址。</small></label>
    <label className="field"><span>{value.hasSecret ? '更新访问密钥（留空不修改）' : '访问密钥'}</span><input type="password" autoComplete="new-password" value={value.secret ?? ''} onChange={e => onChange({ ...value, secret: e.target.value })}/><small>密钥加密保存在团队服务中，不会下发给成员。获取列表时可使用当前已保存的密钥。</small></label>
    <div className="model-discovery"><button type="button" disabled={loading || !c.baseUrl} onClick={() => void load()}>{loading ? '获取中…' : '从 API 获取模型'}</button><span>读取模型列表及接口提供的容量信息</span></div>
    {notice && <p className="model-notice" role="status">{notice}</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {models.length > 0 && <div className="model-catalog"><input aria-label="搜索获取的模型" placeholder="搜索模型名称或 ID（可多选）" value={query} onChange={e => setQuery(e.target.value)}/><div role="group" aria-label="API 模型列表">{matches.map(m => {
      const checked = selected.some(s => s.id === m.id)
      return <button type="button" key={m.id} aria-pressed={checked} onClick={() => checked ? selection(selected.filter(s => s.id !== m.id)) : add(m)}><span>{m.id}<small>{m.name !== m.id ? m.name + ' · ' : ''}{m.contextWindow ? '上下文 ' + m.contextWindow.toLocaleString() : '上下文未提供'} · {m.maxTokens ? '最大输出 ' + m.maxTokens.toLocaleString() : '输出上限未提供'}</small></span><span>{checked ? '✓ 已选' : '选择'}</span></button>
    })}{!matches.length && <p>没有匹配的模型</p>}</div></div>}
    <div className="model-manual"><label className="field"><span>手动添加模型 ID</span><input maxLength={200} value={manual} onChange={e => setManual(e.target.value)} placeholder="例如：glm-5.3-flash" onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (manual.trim()) add(models.find(m => m.id === manual.trim()) ?? { id: manual.trim(), name: manual.trim() }) } }}/></label><button type="button" disabled={!manual.trim() || selected.some(m => m.id === manual.trim())} onClick={() => add(models.find(m => m.id === manual.trim()) ?? { id: manual.trim(), name: manual.trim() })}>添加</button></div>
    <div className="model-selected-heading">已选模型 · {selected.length}<small>每个模型独立保存容量，客户端显示模型 ID。</small></div>
    {!selected.length && <p className="model-notice">请从列表选择或手动添加至少一个模型。</p>}
    {selected.map(m => {
      const metadata = models.find(item => item.id === m.id)
      return <section className="model-selected" key={m.id} aria-label={'模型配置 ' + m.id}><div className="model-selected-title"><strong>{m.id}</strong><button type="button" aria-label={'移除 ' + m.id} onClick={() => selection(selected.filter(s => s.id !== m.id))}>移除</button></div>
        <div className="form-grid"><label className="field"><span>上下文窗口</span><input aria-label={'上下文窗口 ' + m.id} type="number" required min={4096} max={MAX_MODEL_TOKENS} value={m.contextWindow} onChange={e => update(m.id, { contextWindow: Number(e.target.value) })}/></label><label className="field"><span>最大输出 Token</span><input aria-label={'最大输出 Token ' + m.id} type="number" required min={256} max={m.contextWindow} value={m.maxTokens} onChange={e => update(m.id, { maxTokens: Number(e.target.value) })}/></label></div>
        {metadata && (metadata.contextWindow || metadata.maxTokens) && <button type="button" className="model-apply-limits" onClick={() => update(m.id, { ...(metadata.contextWindow ? { contextWindow: metadata.contextWindow } : {}), maxTokens: Math.min(metadata.maxTokens ?? m.maxTokens, metadata.contextWindow ?? m.contextWindow) })}>应用 API 容量</button>}
      </section>
    })}
    <p className="model-notice">新选模型优先使用 API 容量；未提供时默认上下文 128,000、最大输出 32,000 Token。已保存的设置不会被刷新覆盖，可按实际服务限制调整。</p>
  </>
}
