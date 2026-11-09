import { afterEach, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { registerAgentBrowser } from '../src/client/browser-agent.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reconciles the first asynchronous native guest with its authoritative task tab', async () => {
  vi.useFakeTimers()
  let receive!: (request: object) => void
  let dispose!: () => void
  let inventory: object[] = []
  let views: EventTarget[] = []
  let mutate!: () => void
  const view = Object.assign(new EventTarget(), {
    isConnected: true,
    getAttribute: () => 'issued-lease',
    closest: (selector: string) =>
      selector === '[data-sidebar-right-tab]'
        ? { dataset: { sidebarRightTab: 'tab-one' } }
        : selector === '[data-sidebar-right-session]'
          ? { dataset: { sidebarRightSession: 'task-one' } }
          : null
  })
  vi.stubGlobal('document', { body: {}, querySelectorAll: () => views })
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        mutate = callback
      }
      observe() {}
      disconnect() {}
    }
  )
  vi.stubGlobal('window', {})
  const sync = vi.fn(async () => {})
  const open = vi.fn()
  Object.defineProperty(window, 'desktopNext', {
    configurable: true,
    value: {
      syncBrowserTabs: sync,
      onBrowserOpen: (callback: typeof receive) => {
        receive = callback
        return () => {}
      }
    }
  })
  const sidebarRight = { openTabs: { getSnapshot: () => inventory, subscribe: () => () => {} }, openTabIn: open }
  const context = {
    inject: (_keys: unknown, callback: (inner: object) => void) =>
      callback({
        sidebarRight,
        effect: (run: () => () => void) => {
          dispose = run()
        }
      })
  } as unknown as Context
  registerAgentBrowser(context)
  receive({ action: 'open', owner: 'task-one', url: 'https://fixture.test/' })
  expect(open).toHaveBeenCalledWith('task-one', 'browser', { params: { url: 'https://fixture.test/' } })
  // Native attachment and the public store adoption can complete in separate turns.
  views = [view]
  mutate()
  await Promise.resolve()
  inventory = [
    { sessionId: 'other-task', tabId: 'tab-one', kind: 'browser' },
    { sessionId: 'task-one', tabId: 'tab-one', kind: 'browser' }
  ]
  view.dispatchEvent(new Event('dom-ready'))
  expect(sync).toHaveBeenLastCalledWith([
    expect.objectContaining({ lease: 'issued-lease', owner: 'task-one', tabId: 'tab-one' })
  ])
  dispose()
  expect(vi.getTimerCount()).toBe(0)
  expect(sync).toHaveBeenLastCalledWith([])
})
