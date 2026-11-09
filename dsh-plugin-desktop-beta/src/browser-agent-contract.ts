/** Private Host/Main pipe protocol. Never exposed to visited pages or LAN clients. */
export const BROWSER_AGENT_METHODS = [
  'navigate',
  'snapshot',
  'click',
  'fill',
  'press',
  'scroll',
  'back',
  'forward',
  'wait',
  'waitForCondition',
  'tabs',
  'switchTab',
  'openTab',
  'closeTab',
  'screenshot',
  'pageData',
  'cookieJar',
  'siteTitles',
  'evaluate',
  'clickText',
  'clickAtRef',
  'clickAt',
  'hover',
  'hoverText',
  'resolveDialog',
  'cdp',
  'consoleMessages',
  'networkRequests',
  'close'
] as const
export type BrowserAgentMethod = (typeof BROWSER_AGENT_METHODS)[number]
export interface BrowserAgentRequest {
  type: 'browser-agent'
  requestId: number
  owner: string
  workspace: string
  method: BrowserAgentMethod
  allowedDomains?: string[]
  engine?: 'legacy' | 'aria'
  args: unknown[]
}
export interface BrowserAgentOpen {
  owner: string
  url: string
}
export function isBrowserAgentRequest(value: unknown): value is BrowserAgentRequest {
  if (!value || typeof value !== 'object') return false
  const v = value as Partial<BrowserAgentRequest>
  return (
    v.type === 'browser-agent' &&
    Number.isSafeInteger(v.requestId) &&
    Number(v.requestId) > 0 &&
    typeof v.owner === 'string' &&
    v.owner.length > 0 &&
    v.owner.length < 4096 &&
    typeof v.workspace === 'string' &&
    v.workspace.length > 0 &&
    v.workspace.length < 8192 &&
    (v.engine === undefined || v.engine === 'legacy' || v.engine === 'aria') &&
    (v.allowedDomains === undefined ||
      (Array.isArray(v.allowedDomains) &&
        v.allowedDomains.length <= 1000 &&
        v.allowedDomains.every((domain) => typeof domain === 'string' && domain.length <= 253))) &&
    BROWSER_AGENT_METHODS.includes(v.method as BrowserAgentMethod) &&
    Array.isArray(v.args)
  )
}
