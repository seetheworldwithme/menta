import { describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { newTask, addIntent } from '../src/domain/model.ts'
import { MemoryTaskStore } from '../src/domain/store.ts'
import { ExplorationWorkbench } from '../src/workbench.ts'
import { requestEvidence } from '../src/runtime/http.ts'
import { selectWorkerTools } from '../src/runtime/capabilities.ts'

describe('execution capabilities', () => {
  it('selects only available Worker tools without exposing administration or delegation', () => {
    expect(selectWorkerTools(['bash', 'browser_navigate', 'menta_workbench', 'subagent', 'schedule', 'read'])).toEqual(['bash', 'browser_navigate', 'read'])
    expect(selectWorkerTools(['bash', 'read'], [])).toEqual([])
    expect(selectWorkerTools(['bash', 'read'], ['read', 'schedule'])).toEqual(['read'])
  })
  it('executes authenticated JSON requests with stored request/response evidence and explicit origin boundaries', async () => {
    const seen: { method?: string; authorization?: string; body: string; url?: string }[] = []
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk)
      seen.push({ method: request.method, authorization: request.headers.authorization, body: Buffer.concat(chunks).toString(), url: request.url })
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      if (request.url === '/login' && request.method === 'POST') response.end(JSON.stringify({ token: 'owned-fixture-token' }))
      else if (request.url === '/redirect') { response.statusCode = 302; response.setHeader('Location', 'http://127.0.0.1:1/outside'); response.end() }
      else if (request.headers.authorization !== 'Bearer owned-fixture-token') { response.statusCode = 401; response.end('{}') }
      else response.end(JSON.stringify({ accepted: true, body: Buffer.concat(chunks).toString() }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('Missing port')
    const origin = `http://127.0.0.1:${address.port}`
    const store = new MemoryTaskStore(), task = newTask({ title: 'Owned HTTP flow', description: 'Verify tools against a local fixture', goals: ['Verify authenticated requests'], cwd: process.cwd(), scope: [origin] })
    task.status = 'running'; task.epoch = 1
    const intent = addIntent(task, 'Verify flow', [task.nodes[0]!.id]); intent.state = 'running'
    await store.put(task)
    const workbench = new ExplorationWorkbench(store, { plan: async () => {}, work: async () => {}, summarize: async () => '', question: async () => '', close: async () => {} }, { workerConcurrency: 1, maxPlannerRounds: 5, runTimeoutMs: 10000, questionTimeoutMs: 1000, maxAttachmentBytes: 1048576, coldRounds: 2, minDigestNodes: 2 })
    const config = { maxAgentSteps: 10, requireNetworkApproval: false, maxResponseBytes: 4096, requestTimeoutMs: 1000 }
    const send = (input: Parameters<typeof requestEvidence>[3]) => requestEvidence(workbench, task, intent, input, 'owned fixture', new AbortController().signal, config)
    try {
      const login = JSON.parse(await send({ url: `${origin}/login`, method: 'POST', headers: [{ name: 'Content-Type', value: 'application/json' }], body: '{"username":"fixture"}' }))
      expect(JSON.parse(login.body).token).toBe('owned-fixture-token')
      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        const answer = JSON.parse(await send({ url: `${origin}/owned-object`, method, headers: [{ name: 'Authorization', value: 'Bearer owned-fixture-token' }, { name: 'Content-Type', value: 'application/json' }], body: '{"quantity":0}' }))
        expect(answer.status).toBe(200)
        const packet = JSON.parse(Buffer.from(store.get(task.id).evidence.find(item => item.id === answer.evidenceId)!.content, 'base64').toString())
        expect(packet.requestHeaders).toContainEqual(['authorization', 'Bearer owned-fixture-token'])
        expect(Buffer.from(packet.requestBodyBase64, 'base64').toString()).toBe('{"quantity":0}')
      }
      expect(JSON.parse(await send({ url: `${origin}/redirect`, method: 'GET' })).status).toBe(302)
      await expect(send({ url: 'http://127.0.0.1:1/outside', method: 'GET' })).rejects.toMatchObject({ code: 'OUT_OF_SCOPE' })
      await expect(send({ url: `${origin}/owned-object`, method: 'GET', body: 'invalid' })).rejects.toMatchObject({ code: 'INVALID_BODY' })
      expect(seen).toHaveLength(5)
      expect(seen.map(row => row.method)).toEqual(['POST', 'PUT', 'PATCH', 'DELETE', 'GET'])
      await store.change(task.id, draft => { draft.epoch++ })
      await expect(send({ url: origin, method: 'GET' })).rejects.toMatchObject({ code: 'STALE_RUN' })
    } finally { await workbench.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
  })
})
