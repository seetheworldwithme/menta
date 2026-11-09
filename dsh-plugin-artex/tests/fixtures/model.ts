import { LlmAdapter, ToolCallId, type GenerateOptions, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { z } from 'zod'

const fixtureNode = z.object({ id: z.string(), kind: z.string(), state: z.string(), title: z.string(), retestOf: z.string().optional() }).passthrough()
const snapshotInput = z.object({ snapshot: z.object({ nodes: z.array(fixtureNode) }).passthrough(), intent: fixtureNode.optional() })
function reply(calls: { name: string; args: object }[], text = 'Fixture execution persisted.'): StreamChunk[] {
  const chunks: StreamChunk[] = []
  if (!calls.length) return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]
  calls.forEach((call, index) => {
    const id = ToolCallId(crypto.randomUUID())
    chunks.push({ type: 'block-start', index, blockType: 'tool-call' },
      { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: JSON.stringify(call.args) } })
  })
  chunks.push({ type: 'finish', reason: { kind: 'tool-calls' } }); return chunks
}
export class FixtureModel extends LlmAdapter {
  requests: GenerateOptions[] = []
  beforeRequest?: (options: GenerateOptions) => Promise<void>
  constructor(private readonly networkTarget?: string, private readonly evidencedFinding = false) { super() }
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> { return { provider, id: model, name: model } }
  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    await this.beforeRequest?.(options)
    options.signal?.throwIfAborted(); this.requests.push(options)
    if (!options.tools?.length) { yield* reply([], 'Read-only fixture answer from the recorded snapshot.'); return }
    let input: z.infer<typeof snapshotInput> | undefined
    let inputIndex = -1
    for (const [index, entry] of options.messages.entries()) {
      if (entry.role !== 'user') continue
      for (const block of entry.content) {
        if (block.type !== 'text') continue
        try { const parsed = snapshotInput.safeParse(JSON.parse(block.text)); if (parsed.success) { input = parsed.data; inputIndex = index } }
        catch { /* Other user messages are not fixture snapshots. */ }
      }
    }
    if (!input) throw new Error('Fixture received no exploration snapshot')
    if (input.intent && this.evidencedFinding && this.networkTarget) {
      const tail = options.messages.slice(inputIndex + 1)
      const called = tail.flatMap(entry => entry.role === 'assistant' ? entry.content.flatMap(block => block.type === 'tool-call' ? [block.name] : []) : [])
      if (called.includes('artex_report_finding') || called.includes('artex_record_retest')) { yield* reply([]); return }
      if (!called.includes('artex_http_request')) { yield* reply([{ name: 'artex_http_request', args: { url: this.networkTarget, method: 'GET' } }]); return }
      let evidence: { evidenceId: string; assetId: string } | undefined
      for (const entry of tail.filter(item => item.role === 'tool' && !item.isError)) for (const block of entry.content) {
        if (block.type !== 'text') continue
        try {
          const parsed = z.object({ evidenceId: z.string(), assetId: z.string() }).safeParse(JSON.parse(block.text))
          if (parsed.success) evidence = parsed.data
        } catch { /* Other results are not HTTP evidence. */ }
      }
      if (!evidence) { yield* reply([]); return }
      yield* reply(input.intent.retestOf
        ? [{ name: 'artex_record_retest', args: { outcome: 'not-reproduced', detail: 'Independent fixture response changed', evidenceIds: [evidence.evidenceId] } }]
        : [{ name: 'artex_report_finding', args: { title: `Fixture finding ${input.intent.id}`, detail: 'Confirmed owned fixture observation', severity: 'info', evidenceIds: [evidence.evidenceId], assetIds: [evidence.assetId] } }])
      return
    }
    const hasCalled = options.messages.slice(inputIndex + 1).some(entry => entry.role === 'assistant' && entry.content.some(block => block.type === 'tool-call'))
    if (hasCalled) { yield* reply([]); return }
    if (input.intent) {
      yield* reply(this.networkTarget
        ? [{ name: 'artex_http_request', args: { url: this.networkTarget, method: 'GET' } }]
        : [{ name: 'artex_record_fact', args: { title: `Observed ${input.intent.title}`, detail: 'Deterministic tool fixture', evidenceIds: [], assetIds: [] } }]); return
    }
    const goal = input.snapshot.nodes.find(node => node.kind === 'goal' && node.state === 'open')!
    const proofs = input.snapshot.nodes.filter(node => node.kind === 'fact' || node.kind === 'finding')
    if (goal.title.startsWith('Retest:')) {
      const retestFact = proofs.find(node => node.kind === 'fact' && node.title.startsWith('Retest '))
      yield* reply(retestFact ? [{ name: 'artex_prove_goal', args: { goalId: goal.id, evidenceNodes: [retestFact.id] } }] : []); return
    }
    yield* reply(proofs.length >= 2
      ? [{ name: 'artex_prove_goal', args: { goalId: goal.id, evidenceNodes: proofs.map(node => node.id) } }]
      : [0, 1].map(index => ({ name: 'artex_add_intent', args: { title: `Fixture property ${index}`, parents: [goal.id], priority: 5 } })))
  }
}
