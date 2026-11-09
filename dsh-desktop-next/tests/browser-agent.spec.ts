import { expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { BrowserProvider } from 'dsh-browser-playwright-codex'
import { installElectronBrowserProvider } from '../src/host/browser-agent.ts'
import { isBrowserAgentRequest, type BrowserAgentRequest } from '../src/browser-agent-contract.ts'
function fixture(send: (value: object) => Promise<void>) {
  let provider!: BrowserProvider
  let alive = true
  const ctx = {
    sessions: { get: () => (alive ? { header: { cwd: '/isolated/workspace' } } : undefined) },
    inject: (_keys: unknown, callback: (ctx: unknown) => void) => {
      callback({
        effect: (install: () => void) => install(),
        browser: {
          registerProvider: (value: BrowserProvider) => {
            provider = value
            return () => {}
          }
        }
      })
      return { dispose: () => {} }
    }
  } as unknown as Context
  const bridge = installElectronBrowserProvider(ctx, send)
  return {
    bridge,
    get provider() {
      return provider
    },
    forget: () => {
      alive = false
    }
  }
}
it('binds operations to the live task workspace and decodes binary/Map replies', async () => {
  const sent: BrowserAgentRequest[] = []
  const f = fixture(async (value) => {
    expect(isBrowserAgentRequest(value)).toBe(true)
    const request = value as BrowserAgentRequest
    sent.push(request)
    queueMicrotask(() =>
      f.bridge.receive({
        type: 'browser-agent-result',
        requestId: request.requestId,
        value:
          request.method === 'screenshot'
            ? Buffer.from('fixture image').toString('base64')
            : request.method === 'siteTitles'
              ? [['example.test', 'Fixture']]
              : { url: 'https://example.test/', nodes: [] }
      })
    )
  })
  const session = await f.provider.acquire('task-one')
  await session.navigate('https://example.test/', 'load')
  expect(sent[0]).toMatchObject({ owner: 'task-one', workspace: 'cwd:/isolated/workspace', method: 'navigate' })
  expect(session.visitedHosts()).toEqual(['example.test'])
  expect(Buffer.from((await session.screenshot(undefined)).bytes).toString()).toBe('fixture image')
  expect((await session.siteTitles()).get('example.test')).toBe('Fixture')
  f.forget()
  await expect(session.snapshot()).rejects.toThrow('no longer exists')
  f.bridge.dispose()
})
it('propagates cancellation over the pipe and rejects pending requests on shutdown', async () => {
  const sent: object[] = []
  const f = fixture(async (value) => {
    sent.push(value)
  })
  const session = await f.provider.acquire('one'),
    abort = new AbortController()
  const action = session.navigate('https://example.test/', 'load', abort.signal)
  abort.abort(new Error('fixture cancellation'))
  await expect(action).rejects.toThrow('fixture cancellation')
  expect(sent).toContainEqual({ type: 'browser-agent-cancel', requestId: 1 })
  const next = session.snapshot()
  f.bridge.dispose()
  await expect(next).rejects.toThrow('disconnected')
})
it('keeps JavaScript and raw CDP closed by default without sending a request', async () => {
  const sent: object[] = []
  const f = fixture(async (value) => {
    sent.push(value)
  })
  const session = await f.provider.acquire('one')
  await expect(session.evaluate('document.cookie')).rejects.toMatchObject({ code: 'EVALUATE_DISABLED' })
  await expect(session.cdp('Network.getCookies', {})).rejects.toMatchObject({ code: 'CDP_DISABLED' })
  expect(sent).toEqual([])
  f.bridge.dispose()
})
it('accepts only the private browser operation envelope', () => {
  expect(
    isBrowserAgentRequest({
      type: 'browser-agent',
      requestId: 1,
      owner: 'one',
      workspace: 'cwd:/one',
      method: 'snapshot',
      args: []
    })
  ).toBe(true)
  for (const replacement of [
    { method: 'Browser.close' },
    { owner: '' },
    { requestId: NaN },
    { args: {} },
    { type: 'permission' }
  ])
    expect(
      isBrowserAgentRequest({
        type: 'browser-agent',
        requestId: 1,
        owner: 'one',
        workspace: 'cwd:/one',
        method: 'snapshot',
        args: [],
        ...replacement
      })
    ).toBe(false)
})
