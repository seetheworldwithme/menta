import { afterEach, expect, it, vi } from 'vitest'
import { HOST_LICENSE_WATCH_GRACE_MS, main } from '../src/host/index.ts'

const hostProcess = process as unknown as { noAsar?: boolean }

afterEach(() => {
  delete hostProcess.noAsar
  vi.unstubAllEnvs()
})

it('reads user workspaces physically before the Host validates its launch', async () => {
  delete hostProcess.noAsar
  vi.stubEnv('DSH_HOME', '')

  await expect(main()).rejects.toThrow('Next Host requires runtime, profile, home and IPC')

  expect(hostProcess.noAsar).toBe(true)
})

it.each(['invalid', '0'])('rejects an invalid or expired product deadline before loading any plugins (%s)', async deadline => {
  const argv = process.argv
  const send = process.send
  process.argv = ['node', 'host.js', '/runtime', '/profile']
  process.send = (() => true) as typeof process.send
  vi.stubEnv('DSH_HOME', '/home')
  vi.stubEnv('DSH_DESKTOP_LICENSE_EXPIRES_AT', deadline)
  try { await expect(main()).rejects.toThrow('activation-required') }
  finally { process.argv = argv; if (send) process.send = send; else delete process.send }
})

it('gives Main a grace window before Host self-terminates on running expiry', () => {
  expect(HOST_LICENSE_WATCH_GRACE_MS).toBeGreaterThanOrEqual(2_000)
})
