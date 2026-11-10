import { expect, it } from 'vitest'
import { createAssistantMessage, createToolResultMessage, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { parseTeamMessages, teamMessagesBody } from '../src/host/team-messages.ts'
import { TeamModelAdapter, teamProvider } from '../src/host/team-model.ts'
import type { TeamClient } from '../src/host/team-client.ts'
import type { TeamResource } from '../src/team-contract.ts'

const events = [
  { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 2 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '检查工具' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed-thinking' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '正在查询' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'call-1', name: 'lookup', input: {} } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"id":' } },
  { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '1}' } },
  { type: 'content_block_stop', index: 2 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 8 } },
  { type: 'message_stop' },
]
function response(input: unknown[]) {
  const bytes = new TextEncoder().encode(input.map(e => 'event: test\r\ndata: ' + JSON.stringify(e) + '\r\n\r\n').join(''))
  return new Response(new ReadableStream({ start(controller) { for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7)); controller.close() } }))
}
async function collect(input: unknown[]) { const chunks: StreamChunk[] = []; for await (const c of parseTeamMessages(response(input))) chunks.push(c); return chunks }
it('streams Messages text, thinking and tool arguments, preserving signatures for the next tool turn', async () => {
  const chunks = await collect(events), finish = chunks.at(-1)!
  expect(finish).toMatchObject({ type: 'finish', reason: { kind: 'tool-calls' } })
  expect(chunks.at(-2)).toEqual({ type: 'usage', usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 } })
  if (finish.type !== 'finish') throw new Error('no finish')
  const content = chunks.flatMap(c => c.type === 'block-end' ? [c.block] : [])
  expect(content[2]).toMatchObject({ type: 'tool-call', name: 'lookup', arguments: '{"id":1}' })
  const assistant = createAssistantMessage({ content, source: { provider: 'menta-team', model: 'm1', replayState: finish.replayState } })
  const tool = createToolResultMessage({ callId: 'call-1' as any, content: [{ type: 'text', text: 'found' }], isError: false })
  const body = teamMessagesBody({ provider: 'menta-team', model: 'm1', system: '规则', messages: [assistant, tool], tools: [{ name: 'lookup', description: '查找', parameters: { type: 'object' } }] })
  expect(body.system).toBe('规则'); expect(body.tools?.[0]).toHaveProperty('input_schema')
  expect(body.messages[0]?.content[0]).toEqual({ type: 'thinking', thinking: '检查工具', signature: 'signed-thinking' })
  expect(body.messages[1]?.content).toEqual([{ type: 'tool_result', tool_use_id: 'call-1', content: 'found' }])
  const switched = teamMessagesBody({ provider: 'menta-team', model: 'm2', messages: [assistant] })
  expect(switched.messages[0]?.content.some(b => b.type === 'thinking')).toBe(false)
})
it('rejects truncated, failed and malformed native streams rather than completing them', async () => {
  await expect(collect(events.slice(0, -1))).rejects.toThrow('提前中断')
  await expect(collect([...events.slice(0, 3), { type: 'error', error: { message: 'secret' } }])).rejects.toThrow('模型服务返回错误')
  await expect(collect([...events.slice(0, 3), ...events.slice(-2)])).rejects.toThrow('提前中断')
  await expect(collect([{ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'x' } }])).rejects.toThrow('顺序无效')
})
it('groups authorized resources by supplier while keeping the legacy route callable', async () => {
  const resource = (id: string, providerName: string): TeamResource => ({ id, name: id, description: '', enabled: true, version: 1, kind: 'model', config: { providerName, contextWindow: 65536, maxTokens: 8192 } })
  const a = resource('a', '智谱'), b = resource('b', '智谱'), c = resource('c', 'Kimi')
  const client = { signedIn: true, catalog: { resources: [a, b, c] } } as unknown as TeamClient
  const adapter = new TeamModelAdapter(client)
  expect(teamProvider(a)).toBe(teamProvider(b)); expect(teamProvider(a)).not.toBe(teamProvider(c))
  expect(adapter.providerInfo(teamProvider(a)).name).toBe('智谱')
  expect((await adapter.listModels(teamProvider(a))).map(m => m.id)).toEqual(['a', 'b'])
  expect(await adapter.listModels('menta-team')).toEqual([])
  expect((await adapter.resolveModel('menta-team', 'a')).id).toBe('a')
  await expect(adapter.resolveModel(teamProvider(c), 'a')).rejects.toThrow('不可用')
})
it('lists and routes each model under one connection by its real ID, preserving legacy session selection', async () => {
  const r: TeamResource = { id: 'connection', name: '智谱 Coding', description: '', enabled: true, version: 1, kind: 'model', config: {
    providerName: '智谱 Coding', model: 'glm-5.3', models: [
      { id: 'glm-5.3', contextWindow: 1000000, maxTokens: 128000 }, { id: 'glm-5.3-flash', contextWindow: 128000, maxTokens: 32000 },
    ],
  } }
  const calls: any[] = []
  const client = { signedIn: true, catalog: { resources: [r] }, refresh: async () => client.catalog,
    request: async (path: string, init: RequestInit) => { calls.push({ path, body: JSON.parse(String(init.body)) }); return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n') } }
  const adapter = new TeamModelAdapter(client as unknown as TeamClient), provider = teamProvider(r)
  const models = await adapter.listModels(provider)
  expect(models.map(m => m.name)).toEqual(['glm-5.3', 'glm-5.3-flash'])
  expect(new Set(models.map(m => m.id)).size).toBe(2)
  expect(await adapter.resolveModel(provider, models[1]!.id)).toMatchObject({ name: 'glm-5.3-flash', context: { contextWindow: 128000 }, defaultMaxTokens: 32000 })
  expect(await adapter.resolveModel('menta-team', r.id)).toMatchObject({ name: 'glm-5.3', defaultMaxTokens: 128000 })
  for (const model of models) {
    for await (const chunk of adapter.stream({ provider, model: model.id, messages: [] })) void chunk
  }
  expect(calls.map(c => c.path)).toEqual(['/api/models/connection/v1/chat/completions', '/api/models/connection/v1/chat/completions'])
  expect(calls.map(c => c.body.model)).toEqual(['glm-5.3', 'glm-5.3-flash'])
  r.config.models = (r.config.models as any[]).slice(0, 1)
  await expect(adapter.resolveModel(provider, models[1]!.id)).rejects.toThrow('不可用')
  await expect(adapter.stream({ provider, model: models[1]!.id, messages: [] })[Symbol.asyncIterator]().next()).rejects.toThrow('无权')
})
