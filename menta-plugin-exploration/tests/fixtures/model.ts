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
  readOnlyDelayMs = 0
  nativeProbe = false
  nativeWorkflow: { name: string; args: object }[] = []
  readOnlyText = 'Read-only fixture answer from the recorded snapshot.'
  beforeRequest?: (options: GenerateOptions) => Promise<void>
  constructor(private readonly networkTarget?: string, private readonly evidencedFinding = false) { super() }
  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> { return { provider, id: model, name: model, inputModalities: ['text', 'image'] } }
  async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    await this.beforeRequest?.(options)
    options.signal?.throwIfAborted(); this.requests.push(options)
    if (!options.tools?.length) {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      const middle = Math.ceil(this.readOnlyText.length / 2)
      for (const text of [this.readOnlyText.slice(0, middle), this.readOnlyText.slice(middle)]) {
        yield { type: 'text-delta', index: 0, text }
        if (this.readOnlyDelayMs) await new Promise(resolve => setTimeout(resolve, this.readOnlyDelayMs))
        options.signal?.throwIfAborted()
      }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: this.readOnlyText } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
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
    if (input.intent && this.nativeWorkflow.length) {
      const tail = options.messages.slice(inputIndex + 1)
      const called = tail.flatMap(entry => entry.role === 'assistant' ? entry.content.flatMap(block => block.type === 'tool-call' ? [block.name] : []) : [])
      const completed = called.filter(name => this.nativeWorkflow.some(step => step.name === name)).length
      if (completed < this.nativeWorkflow.length) { yield* reply([this.nativeWorkflow[completed]!]); return }
      if (!called.includes('menta_record_fact')) { yield* reply([{ name: 'menta_record_fact', args: { title: `Observed ${input.intent.title}`, detail: 'Owned native workflow completed', evidenceIds: [], assetIds: [] } }]); return }
      if (!called.includes('menta_finish_intent')) { yield* reply([{ name: 'menta_finish_intent', args: { outcome: 'done', summary: 'Native workflow fixture' } }]); return }
      yield* reply([]); return
    }
    if (input.intent && this.nativeProbe) {
      const tail = options.messages.slice(inputIndex + 1)
      const called = tail.flatMap(entry => entry.role === 'assistant' ? entry.content.flatMap(block => block.type === 'tool-call' ? [block.name] : []) : [])
      if (!called.includes('bash')) { yield* reply([{ name: 'bash', args: {} }]); return }
      if (!called.includes('menta_capture_tool_result')) { yield* reply([{ name: 'menta_capture_tool_result', args: { name: 'Native approval fixture evidence' } }]); return }
      if (!called.includes('menta_record_fact')) {
        let evidenceId = ''
        for (const entry of tail.filter(item => item.role === 'tool' && !item.isError)) for (const block of entry.content) {
          if (block.type !== 'text') continue
          try { const value = JSON.parse(block.text); if (value.evidenceId) evidenceId = value.evidenceId } catch { /* Not the capture result. */ }
        }
        yield* reply([{ name: 'menta_record_fact', args: { title: `Native approval ${input.intent.id}`, detail: 'Verified inherited approval rejection', evidenceIds: [evidenceId], assetIds: [] } }]); return
      }
      if (!called.includes('menta_finish_intent')) { yield* reply([{ name: 'menta_finish_intent', args: { outcome: 'done', summary: 'Native approval fixture verified' } }]); return }
      yield* reply([]); return
    }
    if (input.intent && this.evidencedFinding && this.networkTarget) {
      const tail = options.messages.slice(inputIndex + 1)
      const called = tail.flatMap(entry => entry.role === 'assistant' ? entry.content.flatMap(block => block.type === 'tool-call' ? [block.name] : []) : [])
      if (called.includes('menta_finish_intent')) { yield* reply([]); return }
      if (called.includes('menta_report_finding') || called.includes('menta_record_retest')) { yield* reply([{ name: 'menta_finish_intent', args: { outcome: 'done', summary: 'Fixture evidence verified' } }]); return }
      if (!called.includes('menta_http_request')) { yield* reply([{ name: 'menta_http_request', args: { url: this.networkTarget, method: 'GET' } }]); return }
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
        ? [{ name: 'menta_record_retest', args: { outcome: 'not-reproduced', detail: 'Independent fixture response changed', evidenceIds: [evidence.evidenceId] } }]
        : [{ name: 'menta_report_finding', args: { title: `Fixture finding ${input.intent.id}`, detail: 'Confirmed owned fixture observation', severity: 'info', evidenceIds: [evidence.evidenceId], assetIds: [evidence.assetId] } }])
      return
    }
    const hasCalled = options.messages.slice(inputIndex + 1).some(entry => entry.role === 'assistant' && entry.content.some(block => block.type === 'tool-call'))
    if (hasCalled) {
      const finished = options.messages.slice(inputIndex + 1).some(entry => entry.role === 'assistant' && entry.content.some(block => block.type === 'tool-call' && block.name === 'menta_finish_intent'))
      yield* reply(input.intent && !finished ? [{ name: 'menta_finish_intent', args: { outcome: this.networkTarget ? 'blocked' : 'done', summary: 'Fixture execution result' } }] : []); return
    }
    if (input.intent) {
      yield* reply(this.networkTarget
        ? [{ name: 'menta_http_request', args: { url: this.networkTarget, method: 'GET' } }]
        : [{ name: 'menta_record_fact', args: { title: `Observed ${input.intent.title}`, detail: 'Deterministic tool fixture', evidenceIds: [], assetIds: [] } }]); return
    }
    const goal = input.snapshot.nodes.find(node => node.kind === 'goal' && node.state === 'open')!
    const unsettled = input.snapshot.nodes.some(node => node.kind === 'intent' && node.state !== 'done')
    const proofs = input.snapshot.nodes.filter(node => node.kind === 'fact' || node.kind === 'finding')
    if ((goal.title.startsWith('Retest:') || goal.title.startsWith('复测：'))) {
      const retestFact = proofs.find(node => node.kind === 'fact' && (node.title.startsWith('Retest ') || node.title.startsWith('复测')))
      yield* reply(retestFact && !unsettled ? [{ name: 'menta_prove_goal', args: { goalId: goal.id, evidenceNodes: [retestFact.id] } }] : []); return
    }
    yield* reply(proofs.length >= 2 && !unsettled
      ? [{ name: 'menta_prove_goal', args: { goalId: goal.id, evidenceNodes: proofs.map(node => node.id) } }]
      : [0, 1].map(index => ({ name: 'menta_add_intent', args: { title: `Fixture property ${index}`, parents: [goal.id], priority: 5 } })))
  }
}
