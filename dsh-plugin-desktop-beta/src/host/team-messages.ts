import { LlmError, type ContentBlock, type GenerateOptions, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'

type NativeBlock = Record<string, any>
const replayFormat = 'menta-messages-v1'
/** Keep native thinking/signature blocks when replaying the same authorized route. */
export function teamMessagesBody(options: GenerateOptions) {
  const system: string[] = options.system ? [options.system] : []
  const messages: { role: string; content: NativeBlock[] }[] = []
  for (const message of options.messages) {
    if (message.content.some(b => b.type === 'image' && !b.offloaded)) throw new LlmError('此团队模型通道仅支持文本输入', 'UNSUPPORTED_MODALITY')
    const text = message.content.filter(b => b.type === 'text').map(b => b.text).join('\n')
    if (message.role === 'system' || message.role === 'developer') { if (text) system.push(text); continue }
    let content: NativeBlock[]
    if (message.role === 'tool') content = [{ type: 'tool_result', tool_use_id: message.toolCallId, content: text, ...(message.isError ? { is_error: true } : {}) }]
    else {
      const replay = message.role === 'assistant' ? message.source.replayState as { response?: { format?: string }; blocks?: NativeBlock[] } | undefined : undefined
      const native = message.role === 'assistant' && message.source.provider === options.provider && message.source.model === options.model && replay?.response?.format === replayFormat && replay.blocks?.length === message.content.length ? replay.blocks : undefined
      content = message.content.flatMap((block, index): NativeBlock[] => {
        const saved = native?.[index]
        if (block.type === 'reasoning') return saved && ((saved.type === 'thinking' && saved.thinking === block.text) || saved.type === 'redacted_thinking') ? [saved] : []
        if (block.type === 'text') return block.text ? [{ type: 'text', text: block.text }] : []
        if (block.type === 'tool-call') {
          let input: unknown
          try { input = JSON.parse(block.arguments) } catch { throw new LlmError('模型工具参数不是有效 JSON', 'INVALID_TOOL_ARGUMENTS') }
          return [{ type: 'tool_use', id: block.id, name: block.name, input }]
        }
        return []
      })
    }
    if (!content.length) continue
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const previous = messages.at(-1)
    if (previous?.role === role) previous.content.push(...content)
    else messages.push({ role, content })
  }
  return { model: options.model, messages, stream: true, max_tokens: options.maxTokens,
    ...(system.length ? { system: system.join('\n\n') } : {}), temperature: options.temperature,
    ...(options.stop?.length ? { stop_sequences: options.stop } : {}),
    ...(options.tools?.length ? { tools: options.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}) }
}

/** Read complete SSE frames; reject truncation, errors and unfinished tool blocks. */
export async function* parseTeamMessages(response: Response): AsyncIterable<StreamChunk> {
  if (!response.body) throw new Error('模型没有返回响应流')
  const reader = response.body.getReader(), decoder = new TextDecoder()
  const blocks = new Map<number, { native: NativeBlock; args: string; closed: boolean }>()
  let pending = '', finished = false, stop = '', inputTokens = 0, outputTokens = 0
  function content(b: { native: NativeBlock; args: string }): ContentBlock {
    if (b.native.type === 'text') return { type: 'text', text: b.native.text }
    if (b.native.type === 'thinking') return { type: 'reasoning', text: b.native.thinking }
    if (b.native.type === 'redacted_thinking') return { type: 'reasoning', text: '[已隐藏思考内容]' }
    if (!b.native.id || !b.native.name) throw new Error('模型工具调用不完整')
    const args = b.args || JSON.stringify(b.native.input ?? {})
    try { b.native.input = JSON.parse(args) } catch { throw new Error('模型工具参数不完整') }
    return { type: 'tool-call', id: b.native.id as ToolCallId, name: b.native.name, arguments: args }
  }
  function* event(data: string): Generator<StreamChunk> {
    const e = JSON.parse(data)
    if (e.type === 'error' || e.error) throw new Error('模型服务返回错误')
    if (e.type === 'message_start') inputTokens = Number(e.message?.usage?.input_tokens ?? 0) + Number(e.message?.usage?.cache_read_input_tokens ?? 0) + Number(e.message?.usage?.cache_creation_input_tokens ?? 0)
    if (e.type === 'content_block_start') {
      const b = e.content_block
      if (!Number.isSafeInteger(e.index) || e.index !== blocks.size || !['text', 'thinking', 'redacted_thinking', 'tool_use'].includes(b?.type)) throw new Error('模型返回不支持的内容块')
      blocks.set(e.index, { native: { ...b }, args: '', closed: false })
      yield { type: 'block-start', index: e.index, blockType: b.type === 'tool_use' ? 'tool-call' : b.type === 'text' ? 'text' : 'reasoning' }
      if (b.type === 'text' && b.text) yield { type: 'text-delta', index: e.index, text: b.text }
      if (b.type === 'thinking' && b.thinking) yield { type: 'reasoning-delta', index: e.index, text: b.thinking }
      if (b.type === 'redacted_thinking') yield { type: 'reasoning-delta', index: e.index, text: '[已隐藏思考内容]' }
      if (b.type === 'tool_use') yield { type: 'tool-call-delta', index: e.index, id: b.id as ToolCallId, name: b.name, argumentsDelta: '' }
    }
    if (e.type === 'content_block_delta') {
      const b = blocks.get(e.index); if (!b || b.closed) throw new Error('模型内容块顺序无效')
      const d = e.delta
      if (d.type === 'text_delta') { b.native.text += d.text; yield { type: 'text-delta', index: e.index, text: d.text } }
      else if (d.type === 'thinking_delta') { b.native.thinking += d.thinking; yield { type: 'reasoning-delta', index: e.index, text: d.thinking } }
      else if (d.type === 'signature_delta') b.native.signature = (b.native.signature ?? '') + d.signature
      else if (d.type === 'input_json_delta') { b.args += d.partial_json; yield { type: 'tool-call-delta', index: e.index, id: b.native.id as ToolCallId, argumentsDelta: d.partial_json } }
      else throw new Error('模型返回不支持的内容增量')
    }
    if (e.type === 'content_block_stop') {
      const b = blocks.get(e.index); if (!b || b.closed) throw new Error('模型内容块顺序无效')
      b.closed = true; yield { type: 'block-end', index: e.index, block: content(b) }
    }
    if (e.type === 'message_delta') { stop = e.delta?.stop_reason ?? stop; outputTokens = Number(e.usage?.output_tokens ?? outputTokens) }
    if (e.type === 'message_stop') finished = true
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
    if (!finished || [...blocks.values()].some(b => !b.closed)) throw new Error('模型响应流提前中断')
    if (!['end_turn', 'stop_sequence', 'tool_use', 'max_tokens'].includes(stop)) throw new Error('模型响应未正常完成')
    yield { type: 'usage', usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens } }
    yield { type: 'finish', reason: { kind: stop === 'tool_use' ? 'tool-calls' : stop === 'max_tokens' ? 'max-tokens' : 'stop' },
      replayState: { response: { format: replayFormat }, blocks: [...blocks.values()].map(b => b.native) } }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
}
