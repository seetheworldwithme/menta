import { useEffect, useRef, useState } from 'react'
import { modelProviders, modelAuth, type DiscoveredModel, type ModelProtocol } from '../src/model-config.ts'

type Row = Record<string, any>
export function ModelFields({ value, onChange, discover }: {
  value: Row; onChange(value: Row): void; discover(body: unknown): Promise<{ models: DiscoveredModel[] }>
}) {
  const c = value.config, protocol: ModelProtocol = c.protocol ?? 'openai'
  const preset = modelProviders.find(p => p.id === (c.provider ?? 'custom')) ?? modelProviders[0]
  const [models, setModels] = useState<DiscoveredModel[]>([]), [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState(''), [error, setError] = useState(''), [query, setQuery] = useState('')
  const revision = useRef(0)
  useEffect(() => {
    revision.current++; setModels([]); setNotice(''); setError(''); setLoading(false); setQuery('')
    return () => { revision.current++ }
  }, [c.baseUrl, protocol, c.authType, value.secret, value.id])
  const config = (patch: Row) => onChange({ ...value, config: { ...c, ...patch } })
  function chooseProvider(id: string) {
    const next = modelProviders.find(p => p.id === id)!
    const format = next[protocol] || id === 'custom' ? protocol : protocol === 'openai' ? 'anthropic' : 'openai'
    // A saved credential must never silently move to a different provider.
    onChange({ ...value, secret: '', config: { ...c, provider: id, providerName: id === 'custom' ? '' : next.name, protocol: format, authType: modelAuth(format, id), baseUrl: next[format], model: '' } })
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
      setModels(result.models); setNotice(result.models.length ? '已获取 ' + result.models.length + ' 个模型，请选择后保存。' : '接口未返回模型，可以手动填写模型标识。')
    } catch (e) { if (ticket === revision.current) setError((e as Error).message) }
    finally { if (ticket === revision.current) setLoading(false) }
  }
  function chooseModel(model: DiscoveredModel) {
    onChange({ ...value, name: value.name || model.name, config: { ...c, model: model.id,
      ...(model.contextWindow ? { contextWindow: model.contextWindow } : {}), ...(model.maxTokens ? { maxTokens: model.maxTokens } : {}) } })
  }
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
    <div className="model-discovery"><button type="button" disabled={loading || !c.baseUrl} onClick={() => void load()}>{loading ? '获取中…' : '从 API 获取模型'}</button><span>读取服务支持的模型列表</span></div>
    {notice && <p className="model-notice" role="status">{notice}</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {models.length > 0 && <div className="model-catalog"><input aria-label="搜索获取的模型" placeholder="搜索模型名称或 ID" value={query} onChange={e => setQuery(e.target.value)}/><div role="group" aria-label="API 模型列表">{matches.map(m => <button type="button" key={m.id} aria-pressed={c.model === m.id} onClick={() => chooseModel(m)}><span>{m.name}<small>{m.id}</small></span><span>{c.model === m.id ? '已选' : '选择'}</span></button>)}{!matches.length && <p>没有匹配的模型</p>}</div></div>}
    <label className="field"><span>模型标识</span><input required maxLength={200} value={c.model ?? ''} onChange={e => config({ model: e.target.value })} placeholder="从列表选择或手动输入模型 ID"/></label>
    <div className="form-grid"><label className="field"><span>上下文窗口</span><input type="number" min={4096} max={2000000} value={c.contextWindow ?? 65536} onChange={e => config({ contextWindow: Number(e.target.value) })}/></label><label className="field"><span>最大输出 Token</span><input type="number" min={256} max={131072} value={c.maxTokens ?? 8192} onChange={e => config({ maxTokens: Number(e.target.value) })}/></label></div>
  </>
}
