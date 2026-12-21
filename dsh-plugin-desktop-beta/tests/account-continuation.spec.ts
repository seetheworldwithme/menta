import { afterEach, expect, it, vi } from 'vitest'
import { registerDesktopOnboarding } from '../src/client/onboarding.tsx'

const hooks = vi.hoisted(() => ({ values: [] as unknown[], setters: [] as ReturnType<typeof vi.fn>[], effects: [] as (() => unknown)[] }))
// Vitest aliases these shared peers to Next's installed copies.
vi.mock('react', async importOriginal => ({
  ...await importOriginal<typeof import('react')>(),
  useState: () => {
    const setter = vi.fn()
    hooks.setters.push(setter)
    return [hooks.values.shift(), setter]
  },
  useEffect: (effect: () => unknown) => { hooks.effects.push(effect) },
}))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({ Button: 'button', Toast: 'official-toast' }))
afterEach(() => { vi.unstubAllGlobals() })

function fixture(required = false, overrides = {}) {
  const snapshot = { profile: 'work', required, accountPending: false, edition: 'desktop', restartPending: false, input: { platform: 'darwin' }, ...overrides }
  hooks.values = [snapshot, '', 0, false]; hooks.setters = []; hooks.effects = []
  const bridge = {
    read: vi.fn(async (): Promise<typeof snapshot | null> => snapshot), finish: vi.fn(async () => {}),
    dismissAccount: vi.fn(async () => {}), applyPending: vi.fn(async () => {}),
  }
  vi.stubGlobal('window', { dshDesktopSetup: bridge })
  let Component: (props: any) => any = () => null
  const ctx = { slots: {
    inject: (_name: string, callback: () => void) => callback(),
    register: (_options: unknown, component: typeof Component) => { Component = component },
  } }
  const content = vi.fn((..._args: any[]) => 'Original wizard')
  registerDesktopOnboarding(ctx as any, content)
  const openLogin = vi.fn(), renderNext = vi.fn(), renderLoading = vi.fn(() => 'Loading')
  const props = { bridge, content, zh: true,
    openLogin, renderNext, renderLoading, renderNavigation: vi.fn(), renderSurface: (value: unknown) => value }
  const result = Component(props)
  const renderWithSnapshot = (value: unknown) => {
    hooks.values = [value, '', 0, false]
    return Component(props)
  }
  return { bridge, content, openLogin, result, snapshot, renderNext, renderWithSnapshot }
}

it('finishes Desktop setup without launching the official account flow', async () => {
  const view = fixture()
  view.bridge.read.mockResolvedValue(null)
  hooks.effects[0]!()
  await vi.waitFor(() => expect(hooks.setters[0]).toHaveBeenCalledWith(null))
  expect(view.renderWithSnapshot(null)).toBeNull()
  expect(view.renderNext).not.toHaveBeenCalled()
})

it('honors explicitly skipped Desktop setup without the official account flow', async () => {
  const view = fixture(true)
  view.bridge.read.mockResolvedValue({ ...view.snapshot, required: false, accountPending: false })
  await view.content.mock.calls[0]![2]('work')
  expect(view.bridge.finish).toHaveBeenCalledWith('work', undefined)
  expect(hooks.setters[0]).toHaveBeenCalledWith(null)
  view.renderWithSnapshot(null)
  expect(view.renderNext).not.toHaveBeenCalled()
})

it('ignores a legacy account continuation without showing team sign-in or official login', async () => {
  const view = fixture(false, { accountPending: true })
  view.bridge.read.mockResolvedValue(view.snapshot)
  hooks.effects[0]!()
  await vi.waitFor(() => expect(hooks.setters[0]).toHaveBeenCalledWith(null))
  expect(view.renderWithSnapshot(null)).toBeNull()
  expect(view.openLogin).not.toHaveBeenCalled()
})

it('does not interrupt the original Desktop wizard', () => {
  const view = fixture(true)
  hooks.effects[0]!()
  expect(view.content).toHaveBeenCalledOnce()
  expect(view.openLogin).not.toHaveBeenCalled()
})

it('continues Desktop setup in the same renderer without applying or restarting', async () => {
  const view = fixture(true)
  const next = { ...view.snapshot, required: false, restartPending: true }
  view.bridge.read.mockResolvedValue(next)
  await view.content.mock.calls[0]![2]('work', { market: 'disabled' })
  expect(view.bridge.finish).toHaveBeenCalledWith('work', { market: 'disabled' })
  expect(hooks.setters[0]).toHaveBeenCalledWith(next)
  expect(view.bridge.applyPending).not.toHaveBeenCalled()
})

it('retries reading after a successful save without submitting the wizard again', async () => {
  const view = fixture(true)
  view.bridge.read.mockRejectedValue(new Error('read failed'))
  await expect(view.content.mock.calls[0]![2]('work', {})).resolves.toBeUndefined()
  expect(hooks.setters[1]).toHaveBeenCalledWith('Error: read failed')
  expect(view.bridge.finish).toHaveBeenCalledOnce()
})

it('keeps Next waiting for its existing Host restart', async () => {
  const view = fixture(true, { edition: 'next' })
  await view.content.mock.calls[0]![2]('work', {})
  expect(hooks.setters[0]).toHaveBeenCalledWith(undefined)
  expect(view.bridge.read).not.toHaveBeenCalled()
})

it('applies saved settings only when the user explicitly requests the final restart', async () => {
  const view = fixture(false, { accountPending: false, restartPending: true })
  expect(view.renderNext).not.toHaveBeenCalled()
  expect(view.bridge.applyPending).not.toHaveBeenCalled()
  expect(view.result.props.children.type).toBe('official-toast')
  view.result.props.children.props.actions[0].onClick()
  await vi.waitFor(() => expect(view.bridge.applyPending).toHaveBeenCalledExactlyOnceWith('work'))
})

it('dismisses the official toast without restarting or discarding saved settings', () => {
  const view = fixture(false, { accountPending: false, restartPending: true })
  view.result.props.children.props.onDone()
  expect(hooks.setters[0]).toHaveBeenCalledWith(null)
  expect(view.bridge.applyPending).not.toHaveBeenCalled()
  expect(view.bridge.finish).not.toHaveBeenCalled()
})
