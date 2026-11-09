/** The shipped browser tools acquire Electron sessions over the existing private child pipe. */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-session'
import { BrowserError, type BrowserProvider, type BrowserSession } from 'dsh-browser-playwright-codex'
import { getGates, getEffectiveEngine } from 'dsh-browser-playwright-codex/runtime-state'
import { BROWSER_AGENT_METHODS, type BrowserAgentMethod, type BrowserAgentRequest } from '../browser-agent-contract.ts'

export function installElectronBrowserProvider(
  ctx: Context,
  send: (value: object) => Promise<void>
): { receive(value: unknown): boolean; dispose(): void } {
  let seq = 0,
    dead = false
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  const request = async (
    owner: string,
    method: BrowserAgentMethod,
    args: unknown[],
    signal?: AbortSignal
  ): Promise<unknown> => {
    if (dead) throw new Error('Desktop browser connection is closed')
    if (method === 'evaluate' && !getGates()?.allowEvaluate)
      throw new BrowserError('EVALUATE_DISABLED', 'Page JavaScript is disabled')
    if (method === 'cdp' && !getGates()?.allowCdp) throw new BrowserError('CDP_DISABLED', 'Raw CDP is disabled')
    const session = ctx.sessions.get(owner as SessionId)
    if (!session) throw new Error('The task no longer exists')
    const requestId = ++seq
    const workspace = session.header.cwd ? `cwd:${session.header.cwd}` : `session:${owner}`
    const payload: BrowserAgentRequest = {
      type: 'browser-agent',
      requestId,
      owner,
      workspace,
      method,
      args,
      engine: getEffectiveEngine(),
      allowedDomains: JSON.parse(process.env.OPENMEMFIT_BROWSER_ALLOWED_DOMAINS ?? '[]') as string[]
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    try {
      return await new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject })
        abort = () => {
          reject(signal?.reason ?? new Error('Browser operation aborted'))
          void send({ type: 'browser-agent-cancel', requestId }).catch(() => {})
        }
        signal?.addEventListener('abort', abort, { once: true })
        if (signal?.aborted) {
          abort()
          return
        }
        timer = setTimeout(() => {
          reject(new Error('Desktop browser timed out'))
          void send({ type: 'browser-agent-cancel', requestId }).catch(() => {})
        }, 75_000)
        void send(payload).catch(reject)
      })
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener('abort', abort)
      pending.delete(requestId)
    }
  }
  const sessions = new Map<string, BrowserSession>()
  const provider: BrowserProvider = {
    id: 'electron',
    available: () => !dead,
    async acquire(owner) {
      let session = sessions.get(owner)
      if (!session) {
        let hosts: string[] = []
        session = new Proxy(
          { owner },
          {
            get(target, key) {
              if (key === 'owner') return target.owner
              if (key === 'visitedHosts') return () => hosts
              if (key === 'then') return undefined
              if (!BROWSER_AGENT_METHODS.includes(key as BrowserAgentMethod)) return undefined
              return async (...incoming: unknown[]) => {
                const signal = incoming.find((value) => value instanceof AbortSignal) as AbortSignal | undefined
                signal?.throwIfAborted()
                const args = incoming.filter((value) => !(value instanceof AbortSignal))
                const result = await request(owner, key as BrowserAgentMethod, args, signal)
                signal?.throwIfAborted()
                if (key === 'siteTitles') return new Map(result as [string, string][])
                if (key === 'screenshot') return { mime: 'image/png', bytes: Buffer.from(result as string, 'base64') }
                if (result && typeof result === 'object' && 'url' in result && typeof result.url === 'string') {
                  try {
                    hosts = [...new Set([...hosts, new URL(result.url).hostname])]
                  } catch {
                    /* about:blank */
                  }
                }
                return result
              }
            }
          }
        ) as BrowserSession
        sessions.set(owner, session)
      }
      return session
    },
    async disposeOwner(owner) {
      sessions.delete(owner)
      await request(owner, 'close', []).catch(() => {})
    },
    async dispose() {
      for (const owner of sessions.keys()) await request(owner, 'close', []).catch(() => {})
      sessions.clear()
    }
  }
  const injection = ctx.inject(['browser', 'sessions'], (inner) =>
    inner.effect(() => inner.browser.registerProvider(provider))
  )
  return {
    receive(value) {
      if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'browser-agent-result')
        return false
      const v = value as { requestId?: number; value?: unknown; error?: { code?: string; message?: string } }
      const waiter = v.requestId === undefined ? undefined : pending.get(v.requestId)
      if (v.error)
        waiter?.reject(
          new BrowserError(
            (v.error.code ?? 'SESSION_CLOSED') as ConstructorParameters<typeof BrowserError>[0],
            v.error.message ?? 'Desktop browser operation failed'
          )
        )
      else waiter?.resolve(v.value)
      return true
    },
    dispose() {
      dead = true
      void injection.dispose()
      for (const p of pending.values()) p.reject(new Error('Desktop browser disconnected'))
      pending.clear()
    }
  }
}
