import { LlmAdapter, LlmError, attributionHeaders, type ContentBlock, type GenerateOptions, type LlmModelInfo, type LlmResolvedModelInfo, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { TeamClient } from './team-client.ts'
import type { TeamResource } from '../team-contract.ts'
import { createHash } from 'node:crypto'
import { parseTeamMessages, teamMessagesBody } from './team-messages.ts'
export const TEAM_PROVIDER = 'menta-team'
export function teamProvider(resource: TeamResource): string {
  const name = String(resource.config.providerName ?? '团队模型')
  return name === '团队模型' ? TEAM_PROVIDER : TEAM_PROVIDER + '-' + createHash('sha256').update(name).digest('hex').slice(0, 24)
}
export const isTeamProvider = (provider: string) => provider === TEAM_PROVIDER || provider.startsWith(TEAM_PROVIDER + '-')
interface TeamModel { id: string; contextWindow: number; maxTokens: number }
export function teamModels(resource: TeamResource): TeamModel[] {
  if (Array.isArray(resource.config.models)) return resource.config.models as TeamModel[]
  return [{ id: String(resource.config.model ?? resource.id), contextWindow: Number(resource.config.contextWindow ?? 128000), maxTokens: Number(resource.config.maxTokens ?? 32000) }]
}
export function teamModelKey(resource: TeamResource, model: TeamModel): string {
  // Old servers did not expose the upstream model identifier.
  return model.id === resource.config.model || (!resource.config.model && !Array.isArray(resource.config.models))
    ? resource.id : resource.id + ':' + encodeURIComponent(model.id)
}
function findTeamModel(resources: TeamResource[], provider: string, key: string) {
  for (const resource of resources) {
    if (resource.kind !== 'model' || (provider !== TEAM_PROVIDER && teamProvider(resource) !== provider)) continue
    const models = teamModels(resource)
    const model = key === resource.id ? models.find(m => m.id === resource.config.model) ?? models[0]
      : models.find(m => teamModelKey(resource, m) === key || resource.id + ':' + encodeURIComponent(m.id) === key)
    if (model) return { resource, model }
  }
  return undefined
}
/** Native wire adapters. Provider credentials remain on the independently deployed server. */
export class TeamModelAdapter extends LlmAdapter {
  private client: TeamClient
  constructor(client: TeamClient) { super(); this.client = client }
  override providerInfo(provider: string) {
    const resource = this.client.catalog?.resources.find(r => r.kind === 'model' && teamProvider(r) === provider)
    return { id: provider, name: String(resource?.config.providerName ?? '团队模型') }
  }
  override async listModels(provider: string): Promise<LlmModelInfo[]> {
    return (this.client.catalog?.resources ?? []).filter(r => r.kind === 'model' && teamProvider(r) === provider)
      .flatMap(r => teamModels(r).map(m => ({ provider, id: teamModelKey(r, m), name: m.id === r.id ? r.name : m.id, description: r.name + (r.description ? ' · ' + r.description : ''), inputModalities: ['text'] as const })))
  }
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    const found = findTeamModel(this.client.catalog?.resources ?? [], provider, model)
    if (!found) throw new LlmError(this.client.signedIn ? '团队模型不可用，请同步团队资源' : '请先登录团队账户后使用团队模型', 'TEAM_MODEL_UNAVAILABLE')
    return { provider, id: model, name: found.model.id === found.resource.id ? found.resource.name : found.model.id, inputModalities: ['text'],
      context: { contextWindow: found.model.contextWindow }, defaultMaxTokens: found.model.maxTokens }
  }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const catalog = await this.client.refresh()
    const found = findTeamModel(catalog.resources, options.provider, options.model)
    if (!found) throw new LlmError('无权使用此团队模型', 'TEAM_MODEL_UNAVAILABLE')
    const { resource, model } = found
    if (resource.config.protocol === 'anthropic') {
      const response = await this.client.request('/api/models/' + encodeURIComponent(resource.id) + '/v1/messages', {
        method: 'POST', headers: { 'content-type': 'application/json', ...attributionHeaders() }, signal: options.signal ?? AbortSignal.timeout(10 * 60_000),
        body: JSON.stringify({ ...teamMessagesBody(options), model: model.id }),
      })
      yield* parseTeamMessages(response); return
    }
    const messages: Record<string, unknown>[] = []
    if (options.system) messages.push({ role: 'system', content: options.system })
    for (const message of options.messages) {
      const text = message.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
      const reasoning = message.content.filter(b => b.type === 'reasoning').map(b => b.text).join('\n')
      const calls = message.content.filter(b => b.type === 'tool-call').map(b => ({ id: b.id, type: 'function', function: { name: b.name, arguments: b.arguments } }))
      if (message.content.some(b => b.type === 'image' && !b.offloaded)) throw new LlmError('此团队模型通道仅支持文本输入', 'UNSUPPORTED_MODALITY')
      messages.push({ role: message.role === 'developer' ? 'system' : message.role, content: text || (calls.length ? null : ''),
        ...(calls.length ? { tool_calls: calls } : {}), ...(reasoning && message.role === 'assistant' ? { reasoning_content: reasoning } : {}), ...(message.role === 'tool' ? { tool_call_id: message.toolCallId } : {}) })
    }
    const response = await this.client.request('/api/models/' + encodeURIComponent(resource.id) + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', ...attributionHeaders() },
      signal: options.signal ?? AbortSignal.timeout(10 * 60_000),
      body: JSON.stringify({ model: model.id, messages, stream: true, stream_options: { include_usage: true },
        max_tokens: options.maxTokens, temperature: options.temperature, stop: options.stop,
        ...(options.tools?.length ? { tools: options.tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}) }),
    })
    yield* parseTeamStream(response)
  }
}
/** Parse SSE across arbitrary UTF-8 and CRLF chunk boundaries; a truncated stream never becomes success. */
export async function* parseTeamStream(response: Response): AsyncIterable<StreamChunk> {
  if (!response.body) throw new Error('模型没有返回响应流')
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let pending = '', finished = false, reason = 'stop', nextIndex = 0
  const textBlocks = new Map<string, { index: number; text: string }>()
  const tools = new Map<number, { index: number; id: string; name: string; arguments: string }>()
  let usage: { inputTokens: number; outputTokens: number; totalTokens?: number } | undefined
  async function* event(data: string): AsyncIterable<StreamChunk> {
    if (data === '[DONE]') { finished = true; return }
    const payload = JSON.parse(data) as any
    if (payload.error) throw new Error('模型服务返回错误')
    if (payload.usage) usage = { inputTokens: Number(payload.usage.prompt_tokens ?? 0), outputTokens: Number(payload.usage.completion_tokens ?? 0), ...(payload.usage.total_tokens !== undefined ? { totalTokens: Number(payload.usage.total_tokens) } : {}) }
    const choice = payload.choices?.[0]
    if (!choice) return
    if (choice.finish_reason) reason = choice.finish_reason
    const delta = choice.delta ?? {}
    for (const [key, kind] of [['reasoning_content', 'reasoning'], ['content', 'text']] as const) {
      if (!delta[key]) continue
      let block = textBlocks.get(kind)
      if (!block) { block = { index: nextIndex++, text: '' }; textBlocks.set(kind, block); yield { type: 'block-start', index: block.index, blockType: kind } }
      block.text += delta[key]
      yield { type: kind === 'text' ? 'text-delta' : 'reasoning-delta', index: block.index, text: delta[key] }
    }
    for (const part of delta.tool_calls ?? []) {
      let call = tools.get(part.index)
      if (!call) {
        if (!part.id) throw new Error('模型工具调用缺少 ID')
        call = { index: nextIndex++, id: part.id, name: '', arguments: '' }; tools.set(part.index, call)
        yield { type: 'block-start', index: call.index, blockType: 'tool-call' }
      }
      call.name += part.function?.name ?? ''; call.arguments += part.function?.arguments ?? ''
      yield { type: 'tool-call-delta', index: call.index, id: call.id as ToolCallId, ...(part.function?.name ? { name: part.function.name } : {}), argumentsDelta: part.function?.arguments ?? '' }
    }
  }
  try {
    while (!finished) {
      const { done, value } = await reader.read()
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true })
      if (pending.length > 8 * 1024 * 1024) throw new Error('模型响应片段过大')
      let boundary: RegExpExecArray | null
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const frame = pending.slice(0, boundary.index); pending = pending.slice(boundary.index + boundary[0].length)
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
        if (data) yield* event(data)
        if (finished) break
      }
      if (done) break
    }
    if (!finished) throw new Error('模型响应流提前中断')
    const endings: { index: number; block: ContentBlock }[] = []
    for (const [kind, b] of textBlocks) endings.push({ index: b.index, block: { type: kind as 'text' | 'reasoning', text: b.text } })
    for (const b of tools.values()) {
      if (!b.name || !b.id) throw new Error('模型工具调用不完整')
      endings.push({ index: b.index, block: { type: 'tool-call', id: b.id as ToolCallId, name: b.name, arguments: b.arguments } })
    }
    for (const b of endings.sort((a, b) => a.index - b.index)) yield { type: 'block-end', ...b }
    if (usage) yield { type: 'usage', usage }
    if (!['stop', 'tool_calls', 'length'].includes(reason)) throw new Error('模型响应未正常完成：' + reason)
    yield { type: 'finish', reason: { kind: reason === 'tool_calls' ? 'tool-calls' : reason === 'length' ? 'max-tokens' : 'stop' } }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}
