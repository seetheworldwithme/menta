/** Agent operations on the very same leased guests displayed by the Sidebar Browser. */
import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'
import { SNAPSHOT_SCRIPT, BrowserError, isHostAllowed, type BrowserSnapshot } from 'dsh-browser-playwright-codex'
import type { DesktopBrowserGuests } from './browser-guests.ts'
import type { BrowserAgentRequest, BrowserAgentOpen } from './browser-agent-contract.ts'

class DialogBlocked extends Error {}
type Page = { guest: WebContents; lease: string; tabId: string; active?: boolean; signal?: AbortSignal }
type Entry = {
  page: number
  at: number
  level?: string
  text?: string
  source?: string
  url?: string
  status?: number | null
  method?: string
  kind?: string
  failure?: string
  ms?: number
}
type State = {
  index: number
  refs: Set<string>
  url: string
  pending?: { type: string; message: string }
  console: Entry[]
  network: Entry[]
  droppedConsole: number
  droppedNetwork: number
  requests: Set<string>
  networkAt: number
  engine: 'legacy' | 'aria'
  uiLease?: string
}
export class ElectronAgentBrowser {
  private readonly states = new Map<string, State>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly armed = new WeakSet<WebContents>()
  constructor(
    private readonly guests: DesktopBrowserGuests,
    private readonly present: (
      request: BrowserAgentOpen & { action: 'open' | 'close' | 'focus'; tabId?: string }
    ) => void
  ) {}

  async execute(request: BrowserAgentRequest, signal = AbortSignal.timeout(70_000)): Promise<unknown> {
    const domains = request.allowedDomains ?? []
    this.guests.restrictWorkspace(request.workspace, (url) => isHostAllowed(url.hostname, domains))
    const previous = this.queues.get(request.workspace) ?? Promise.resolve()
    const run = previous
      .catch(() => {})
      .then(() => {
        signal.throwIfAborted()
        return this.run(request, signal).catch((error) => {
          if (!(error instanceof DialogBlocked)) throw error
          const pages = this.pages(request),
            page = pages[this.state(request.owner).index]
          if (!page) throw error
          return this.snapshot(page, this.state(request.owner))
        })
      })
    this.queues.set(request.workspace, run)
    try {
      return await run
    } finally {
      if (this.queues.get(request.workspace) === run) this.queues.delete(request.workspace)
    }
  }
  private state(owner: string): State {
    let s = this.states.get(owner)
    if (!s) {
      s = {
        index: 0,
        refs: new Set(),
        url: '',
        console: [],
        network: [],
        droppedConsole: 0,
        droppedNetwork: 0,
        requests: new Set(),
        networkAt: 0,
        engine: 'legacy'
      }
      this.states.set(owner, s)
    }
    return s
  }
  private pages(r: BrowserAgentRequest): Page[] {
    return this.guests.agentPages(r.owner, r.workspace)
  }
  private arm(guest: WebContents, s: State): void {
    if (this.armed.has(guest)) return
    this.armed.add(guest)
    guest.on('console-message', (event) => {
      s.console.push({
        page: guest.id,
        at: Date.now(),
        level: String(event.level),
        text: event.message.slice(0, 4000),
        source: event.sourceId
      })
      if (s.console.length > 200) {
        s.console.shift()
        s.droppedConsole++
      }
    })
    const requests = new Map<string, Entry>()
    guest.debugger.on('message', (_event, method, params: Record<string, unknown>) => {
      if (method === 'Page.javascriptDialogOpening')
        s.pending = { type: String(params.type), message: String(params.message).slice(0, 2000) }
      if (method === 'Page.javascriptDialogClosed') delete s.pending
      if (!method.startsWith('Network.')) return
      s.networkAt = Date.now()
      const id = String(params.requestId),
        key = `${guest.id}:${id}`
      if (method === 'Network.requestWillBeSent') {
        s.requests.add(key)
        const request = params.request as { url: string; method: string }
        const entry: Entry = {
          page: guest.id,
          at: Date.now(),
          url: request.url,
          method: request.method,
          kind: String(params.type),
          status: null
        }
        requests.set(id, entry)
        s.network.push(entry)
        if (s.network.length > 200) {
          s.network.shift()
          s.droppedNetwork++
        }
        if (requests.size > 200) requests.delete(requests.keys().next().value!)
      }
      if (method === 'Network.responseReceived') {
        const entry = requests.get(id),
          response = params.response as { status: number }
        if (entry) entry.status = response.status
      }
      if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        s.requests.delete(key)
        const entry = requests.get(id)
        if (entry) {
          entry.ms = Date.now() - entry.at
          if (method === 'Network.loadingFailed') entry.failure = String(params.errorText)
        }
        requests.delete(id)
      }
    })
    guest.once('destroyed', () => {
      for (const id of requests.keys()) s.requests.delete(`${guest.id}:${id}`)
    })
  }
  private async cdp<T = Record<string, unknown>>(p: Page, method: string, params: object = {}): Promise<T> {
    if (p.guest.isDestroyed()) throw new BrowserError('SESSION_CLOSED', 'The browser tab was closed')
    p.signal?.throwIfAborted()
    if (!p.guest.debugger.isAttached()) p.guest.debugger.attach('1.3')
    const signal = AbortSignal.any([...(p.signal ? [p.signal] : []), AbortSignal.timeout(30_000)])
    const command = p.guest.debugger.sendCommand(method, params)
    command.catch(() => {})
    let stop: (() => void) | undefined
    try {
      return (await Promise.race([
        command,
        new Promise<never>((_resolve, reject) => {
          const abort = () => {
            if (method === 'Runtime.evaluate')
              void p.guest.debugger.sendCommand('Runtime.terminateExecution').catch(() => {})
            reject(signal.reason)
          }
          const dialog = (_event: unknown, event: string) => {
            if (
              event === 'Page.javascriptDialogOpening' &&
              (method.startsWith('Input.') || method === 'Runtime.evaluate')
            )
              reject(new DialogBlocked())
          }
          signal.addEventListener('abort', abort, { once: true })
          p.guest.debugger.on('message', dialog)
          stop = () => {
            signal.removeEventListener('abort', abort)
            p.guest.debugger.removeListener('message', dialog)
          }
          if (signal.aborted) abort()
        })
      ])) as T
    } finally {
      stop?.()
    }
  }
  private async evaluate<T>(p: Page, expression: string): Promise<T> {
    const reply = await this.cdp<{ result: { value: T }; exceptionDetails?: { text: string } }>(p, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    })
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.text)
    return reply.result.value
  }
  private async page(
    r: BrowserAgentRequest,
    signal: AbortSignal,
    url?: string,
    force = false,
    explicitSelection = false
  ): Promise<Page> {
    let pages = this.pages(r)
    if (force || !pages.length) {
      if (!url) throw new BrowserError('SESSION_CLOSED', 'Open a page with browser_navigate first')
      this.validateUrl(url)
      const before = new Set(pages.map((p) => p.lease))
      this.present({ action: 'open', owner: r.owner, url })
      const deadline = Date.now() + 15_000
      while (true) {
        signal.throwIfAborted()
        pages = this.pages(r)
        const opened = pages.find((p) => !before.has(p.lease))
        if (opened) {
          this.state(r.owner).index = pages.indexOf(opened)
          break
        }
        if (Date.now() > deadline) throw new Error('Open this task in the desktop window to use its browser')
        await delay(30, undefined, { signal })
      }
    }
    const s = this.state(r.owner),
      visible = pages.findIndex((page) => page.active)
    if (!explicitSelection && visible >= 0 && pages[visible]!.lease !== s.uiLease) s.index = visible
    const p = pages[Math.min(s.index, pages.length - 1)]!
    s.uiLease = p.lease
    p.signal = signal
    this.arm(p.guest, s)
    if (!this.guests.pendingDialog(p.lease)) {
      await this.cdp(p, 'Page.enable')
      await this.cdp(p, 'Network.enable')
    }
    return p
  }
  private validateUrl(value: string): void {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !this.guests.canNavigate(value))
      throw new BrowserError('URL_NOT_ALLOWED', 'This browser cannot open that URL')
  }
  private async snapshot(p: Page, s: State, interactiveOnly = false): Promise<BrowserSnapshot> {
    s.pending = this.guests.pendingDialog(p.lease)
    if (s.pending)
      return {
        url: p.guest.getURL(),
        title: p.guest.getTitle(),
        nodes: [],
        totalRefs: 0,
        truncated: false,
        dialogNote: `${s.pending.type}: ${s.pending.message}`
      }
    await this.evaluate(p, SNAPSHOT_SCRIPT)
    let snap = await this.evaluate<BrowserSnapshot>(
      p,
      `window.__dshSnapshot(${JSON.stringify({ maxNodes: 2000, maxNameLength: 300, maxTextLength: 2000, interactiveOnly })})`
    )
    if (s.engine === 'aria')
      try {
        snap = await this.ariaSnapshot(p, snap, interactiveOnly)
      } catch {
        snap = { ...snap, engineNote: 'Accessibility capture unavailable; using semantic DOM snapshot' }
      }
    s.refs.clear()
    const visit = (nodes: BrowserSnapshot['nodes']) => {
      for (const node of nodes) {
        if (node.ref) s.refs.add(node.ref)
        visit(node.children)
      }
    }
    visit(snap.nodes)
    s.url = p.guest.getURL()
    return { ...snap, url: s.url, title: p.guest.getTitle() }
  }
  private async ariaSnapshot(p: Page, fallback: BrowserSnapshot, interactiveOnly: boolean): Promise<BrowserSnapshot> {
    type Ax = {
      nodeId: string
      ignored?: boolean
      role?: { value: string }
      name?: { value: string }
      childIds?: string[]
      backendDOMNodeId?: number
      properties?: { name: string; value: { value: unknown } }[]
    }
    const { nodes } = await this.cdp<{ nodes: Ax[] }>(p, 'Accessibility.getFullAXTree')
    const byId = new Map(nodes.map((n) => [n.nodeId, n])),
      seen = new Set<string>()
    let count = 0,
      refs = 0,
      truncated = false
    const visit = async (id: string): Promise<BrowserSnapshot['nodes']> => {
      if (seen.has(id)) return []
      seen.add(id)
      if (++count > 2000) {
        truncated = true
        return []
      }
      const n = byId.get(id)
      if (!n) return []
      const role = n.role?.value ?? 'generic'
      if (role === 'InlineTextBox') return []
      const children: BrowserSnapshot['nodes'][number][] = []
      for (const child of n.childIds ?? []) children.push(...(await visit(child)))
      if (n.ignored || role === 'generic' || role === 'none') return children
      let ref: string | undefined
      if (
        n.backendDOMNodeId &&
        [
          'button',
          'link',
          'textbox',
          'combobox',
          'checkbox',
          'radio',
          'spinbutton',
          'slider',
          'menuitem',
          'switch',
          'option',
          'searchbox'
        ].includes(role)
      ) {
        try {
          const resolved = await this.cdp<{ object: { objectId?: string } }>(p, 'DOM.resolveNode', {
            backendNodeId: n.backendDOMNodeId,
            objectGroup: 'openmemfit-ax'
          })
          if (resolved.object.objectId) {
            const value = await this.cdp<{ result: { value?: string } }>(p, 'Runtime.callFunctionOn', {
              objectId: resolved.object.objectId,
              functionDeclaration: 'function(){return this.getAttribute("data-dsh-ref")}',
              returnByValue: true
            })
            ref = value.result.value || undefined
          }
        } catch {
          /* A detached node has no actionable reference. */
        }
      }
      if (interactiveOnly && !ref) return children
      if (ref) refs++
      const flags = Object.fromEntries((n.properties ?? []).map((v) => [v.name, v.value.value]))
      return [
        {
          role: role === 'RootWebArea' ? 'document' : role === 'StaticText' ? 'text' : role,
          name: n.name?.value ?? '',
          children,
          ...(ref ? { ref } : {}),
          ...(typeof flags.disabled === 'boolean' ? { disabled: flags.disabled } : {}),
          ...(typeof flags.checked === 'boolean' ? { checked: flags.checked } : {}),
          ...(typeof flags.selected === 'boolean' ? { selected: flags.selected } : {})
        }
      ]
    }
    try {
      return { ...fallback, nodes: nodes[0] ? await visit(nodes[0].nodeId) : [], totalRefs: refs, truncated }
    } finally {
      await this.cdp(p, 'Runtime.releaseObjectGroup', { objectGroup: 'openmemfit-ax' }).catch(() => {})
    }
  }
  private ref(s: State, p: Page, value: unknown): string {
    if (typeof value !== 'string' || !/^e\d+$/u.test(value) || !s.refs.has(value) || s.url !== p.guest.getURL())
      throw new BrowserError('REF_NOT_FOUND', 'Take a fresh browser snapshot before using this reference')
    return `[data-dsh-ref="${value}"]`
  }
  private async point(p: Page, selector: string): Promise<{ x: number; y: number }> {
    const result = await this.evaluate<{ x: number; y: number; href?: string; error?: string }>(
      p,
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||!e.isConnected)return {error:'Element is gone'};e.scrollIntoView({block:'center',inline:'nearest'});const b=e.getBoundingClientRect();if(!b.width||!b.height||getComputedStyle(e).visibility==='hidden'||e.disabled)return {error:'Element is not actionable'};const x=b.x+b.width/2,y=b.y+b.height/2;const hit=document.elementFromPoint(x,y);if(hit!==e&&!e.contains(hit))return {error:'Element is covered'};return {x,y,href:e.closest('a[href]')?.href}})()`
    )
    if (result.error) throw new Error(result.error)
    if (result.href) this.validateUrl(result.href)
    return result
  }
  private async click(p: Page, x: number, y: number): Promise<void> {
    if (![x, y].every(Number.isFinite) || x < 0 || y < 0) throw new Error('Invalid browser coordinates')
    await this.cdp(p, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await this.cdp(p, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
  private async settled(p: Page, signal: AbortSignal): Promise<void> {
    // Wait for click-triggered navigation to start, then only for a bounded document load.
    await delay(80, undefined, { signal })
    const end = Date.now() + 30_000
    while (p.guest.isLoadingMainFrame() && !this.guests.pendingDialog(p.lease) && Date.now() < end)
      await delay(30, undefined, { signal })
    signal.throwIfAborted()
    if (p.guest.isLoadingMainFrame() && !this.guests.pendingDialog(p.lease))
      throw new Error('Browser navigation timed out')
  }
  private async run(r: BrowserAgentRequest, signal: AbortSignal): Promise<unknown> {
    const [a, b, c] = r.args.map((v) => (v === null ? undefined : v)),
      s = this.state(r.owner),
      method = r.method
    s.engine = r.engine === 'aria' ? 'aria' : 'legacy'
    if (method === 'close') {
      this.states.delete(r.owner)
      return
    }
    if (method === 'wait') {
      await delay(Math.min(60_000, Math.max(0, Number(a))), undefined, { signal })
      return
    }
    if (method === 'tabs')
      return this.pages(r).map((p, index) => ({
        index,
        url: p.guest.getURL(),
        title: p.guest.getTitle(),
        active: p.active ?? index === s.index
      }))
    if (method === 'cookieJar') {
      const p = this.pages(r)[0]
      if (!p) return []
      return (await p.guest.session.cookies.get({})).map(({ name, domain, expirationDate, httpOnly, secure }) => ({
        name,
        domain: domain ?? '',
        expires: expirationDate ?? -1,
        httpOnly,
        secure
      }))
    }
    if (method === 'siteTitles')
      return this.pages(r).flatMap((p) => {
        try {
          return [[new URL(p.guest.getURL()).hostname, p.guest.getTitle()]]
        } catch {
          return []
        }
      })
    if (method === 'consoleMessages' || method === 'networkRequests') {
      const page = this.pages(r)[s.index],
        opts = (a ?? {}) as { level?: string; limit?: number; urlContains?: string; failedOnly?: boolean }
      const all = method === 'consoleMessages' ? s.console : s.network
      const filter = (entry: Entry) =>
        method === 'consoleMessages'
          ? !opts.level || opts.level === 'all' || entry.level === opts.level
          : (!opts.urlContains || entry.url?.includes(opts.urlContains)) &&
            (!opts.failedOnly || !!entry.failure || (entry.status ?? 0) >= 400)
      const own = all.filter((entry) => entry.page === page?.guest.id && filter(entry)),
        limit = Math.max(1, Math.min(200, opts.limit ?? 50))
      return {
        url: page?.guest.getURL() ?? null,
        total: own.length,
        returned: Math.min(own.length, limit),
        entries: own.slice(-limit),
        otherPages: all.filter((entry) => entry.page !== page?.guest.id && filter(entry)).length,
        dropped: method === 'consoleMessages' ? s.droppedConsole : s.droppedNetwork
      }
    }
    if (method === 'switchTab') {
      if (!Number.isInteger(a) || Number(a) < 0 || !this.pages(r)[Number(a)])
        throw new Error('Browser tab does not exist')
      s.index = Number(a)
      const target = this.pages(r)[s.index]!
      this.present({ action: 'focus', owner: r.owner, tabId: target.tabId, url: target.guest.getURL() })
      await delay(50, undefined, { signal })
    }
    const p = await this.page(
      r,
      signal,
      method === 'navigate' || method === 'openTab' ? String(a) : undefined,
      method === 'openTab',
      method === 'switchTab'
    )
    s.pending = this.guests.pendingDialog(p.lease)
    if (s.pending && method !== 'resolveDialog' && method !== 'snapshot') return this.snapshot(p, s)
    if (method === 'navigate' || method === 'openTab') {
      const url = String(a)
      this.validateUrl(url)
      if (p.guest.getURL() !== url) {
        const stop = () => p.guest.stop()
        signal.addEventListener('abort', stop, { once: true })
        try {
          await this.cdp(p, 'Page.navigate', { url })
        } finally {
          signal.removeEventListener('abort', stop)
        }
      }
    } else if (method === 'closeTab') {
      const pages = this.pages(r),
        target = pages[Number(a)]
      if (!target) throw new Error('Browser tab does not exist')
      if (pages.length === 1) await target.guest.loadURL('about:blank')
      else this.present({ action: 'close', owner: r.owner, tabId: target.tabId, url: target.guest.getURL() })
      s.index = 0
      return
    } else if (method === 'back' || method === 'forward') {
      if (method === 'back' && p.guest.navigationHistory.canGoBack()) p.guest.navigationHistory.goBack()
      if (method === 'forward' && p.guest.navigationHistory.canGoForward()) p.guest.navigationHistory.goForward()
    } else if (method === 'click' || method === 'clickAtRef' || method === 'hover') {
      const point = await this.point(p, this.ref(s, p, a))
      if (method === 'hover') await this.cdp(p, 'Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
      else await this.click(p, point.x, point.y)
    } else if (method === 'clickAt') await this.click(p, Number(a), Number(b))
    else if (method === 'clickText' || method === 'hoverText') {
      const selector = await this.evaluate<string | null>(
        p,
        `(()=>{const list=[...document.querySelectorAll('a,button,[role="button"],[role="link"]')].filter(e=>(e.innerText||e.getAttribute('aria-label')||'').trim()===${JSON.stringify(String(a))});if(list.length!==1)return null;const ref=list[0].getAttribute('data-dsh-ref');return ref?'[data-dsh-ref="'+ref+'"]':null})()`
      )
      if (!selector) throw new Error('Text target is missing or ambiguous; use a snapshot reference')
      const point = await this.point(p, selector)
      if (method === 'hoverText') await this.cdp(p, 'Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
      else await this.click(p, point.x, point.y)
    } else if (method === 'fill') {
      const selector = this.ref(s, p, a)
      await this.point(p, selector)
      const outcome = await this.evaluate<string>(
        p,
        `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return 'REF_NOT_FOUND';const autocomplete=(e.autocomplete||'').toLowerCase();if(e.type==='password'||/(?:^|\\s)(?:one-time-code|cc-number|cc-csc|cc-exp|cc-exp-month|cc-exp-year|current-password|new-password)(?:\\s|$)/.test(autocomplete))return 'CREDENTIAL_FIELD';if(e.disabled||e.readOnly)return 'NOT_EDITABLE';const value=${JSON.stringify(String(b))};if(e instanceof HTMLSelectElement){e.value=value;}else if(e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement){if(['file','hidden','checkbox','radio'].includes(e.type))return 'NOT_EDITABLE';Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,value);}else if(e.isContentEditable)e.textContent=value;else return 'NOT_EDITABLE';e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));e.dispatchEvent(new Event('change',{bubbles:true}));return (e.isContentEditable?e.textContent:e.value)===value?'OK':'VALUE_NOT_SET'})()`
      )
      if (outcome !== 'OK')
        throw new BrowserError(
          outcome as ConstructorParameters<typeof BrowserError>[0],
          outcome === 'CREDENTIAL_FIELD'
            ? 'Enter passwords, verification codes and card details manually in the browser'
            : 'The browser field could not be filled'
        )
    } else if (method === 'press') {
      const selector = this.ref(s, p, a)
      await this.point(p, selector)
      const secret = await this.evaluate<boolean>(
        p,
        `(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e.type==='password'||/(?:^|\\s)(?:one-time-code|cc-number|cc-csc|cc-exp|cc-exp-month|cc-exp-year|current-password|new-password)(?:\\s|$)/.test(e.autocomplete||'')})()`
      )
      if (secret) throw new BrowserError('CREDENTIAL_FIELD', 'Enter credentials manually in the browser')
      await this.guests.focusAgentPage(p.lease)
      await this.cdp(p, 'Emulation.setFocusEmulationEnabled', { enabled: true })
      await this.evaluate(p, `document.querySelector(${JSON.stringify(selector)}).focus()`)
      const pieces = String(b).split('+'),
        key = pieces.pop()!,
        bits: Record<string, number> = {
          Alt: 1,
          Control: 2,
          Meta: 4,
          Shift: 8,
          ControlOrMeta: process.platform === 'darwin' ? 4 : 2
        }
      const modifiers = pieces.reduce((n, v) => n | (bits[v] ?? 0), 0)
      const keyCode =
        (
          {
            Enter: 13,
            Tab: 9,
            Escape: 27,
            Backspace: 8,
            Delete: 46,
            ArrowUp: 38,
            ArrowDown: 40,
            ArrowLeft: 37,
            ArrowRight: 39,
            Home: 36,
            End: 35,
            PageUp: 33,
            PageDown: 34,
            Space: 32
          } as Record<string, number>
        )[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : undefined)
      if (keyCode === undefined || pieces.some((v) => bits[v] === undefined)) throw new Error('Unsupported browser key')
      const text =
        key === 'Enter' ? '\r' : key === 'Space' ? ' ' : key.length === 1 && !(modifiers & 6) ? key : undefined
      await this.cdp(p, 'Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        modifiers,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
        ...(text ? { text, unmodifiedText: text } : {})
      })
      await this.cdp(p, 'Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        modifiers,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode
      })
    } else if (method === 'scroll') {
      const selector = c === undefined ? null : this.ref(s, p, c)
      const amount = Math.max(0, Math.min(10000, Number(b))) * (a === 'up' ? -1 : 1)
      await this.evaluate(
        p,
        `(${selector ? `document.querySelector(${JSON.stringify(selector)})` : 'window'}).scrollBy(0,${amount})`
      )
    } else if (method === 'screenshot') {
      const opts = a as { fullPage?: boolean; ref?: string } | undefined
      let clip: object | undefined
      if (opts?.ref) {
        const selector = this.ref(s, p, opts.ref)
        await this.point(p, selector)
        clip = await this.evaluate(
          p,
          `(()=>{const b=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height,scale:1}})()`
        )
      } else if (opts?.fullPage) {
        const layout = await this.cdp<{ cssContentSize: { width: number; height: number } }>(p, 'Page.getLayoutMetrics')
        const { width, height } = layout.cssContentSize
        if (width * height > 40_000_000)
          throw new Error('Page is too large for one screenshot; capture the viewport instead')
        clip = { x: 0, y: 0, width, height, scale: 1 }
      }
      const image = await this.cdp<{ data: string }>(p, 'Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: !!clip,
        ...(clip ? { clip } : {})
      })
      return image.data
    } else if (method === 'pageData') {
      await this.evaluate(p, SNAPSHOT_SCRIPT)
      return this.evaluate(p, 'window.__dshPageData({maxTextChars:30000,maxLinks:300,maxInputs:150})')
    } else if (method === 'evaluate') return this.evaluate(p, String(a))
    else if (method === 'cdp') {
      if (
        !/^(?:DOM\.(?:getDocument|querySelector|querySelectorAll|getBoxModel|describeNode)|Accessibility\.getFullAXTree|Page\.(?:getLayoutMetrics|captureScreenshot)|Input\.(?:dispatchMouseEvent|dispatchKeyEvent|insertText))$/u.test(
          String(a)
        )
      )
        throw new Error('This CDP method is unavailable')
      return this.cdp(p, String(a), (b ?? {}) as object)
    } else if (method === 'resolveDialog') {
      if (!s.pending) throw new Error('No browser dialog is pending')
      await this.cdp(p, 'Page.handleJavaScriptDialog', {
        accept: a === true,
        promptText: typeof b === 'string' ? b : undefined
      })
      delete s.pending
    } else if (method === 'waitForCondition') {
      const condition = a as {
        ms?: number
        selector?: string
        text?: string
        networkIdle?: boolean
        timeoutMs?: number
      }
      const started = Date.now(),
        end = started + Math.min(60000, condition.timeoutMs ?? 15000)
      if (condition.ms !== undefined) await delay(Math.min(condition.ms, 60000), undefined, { signal })
      else
        while (true) {
          signal.throwIfAborted()
          const yes = condition.selector
            ? await this.evaluate(
                p,
                `(()=>{const e=document.querySelector(${JSON.stringify(condition.selector)});if(!e)return false;const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(e).visibility!=='hidden'})()`
              )
            : condition.text
              ? await this.evaluate(p, `document.body.innerText.includes(${JSON.stringify(condition.text)})`)
              : !p.guest.isLoading() && s.requests.size === 0 && Date.now() - s.networkAt >= 500
          if (yes) break
          if (Date.now() > end) throw new Error('Browser wait timed out')
          await delay(100, undefined, { signal })
        }
      return { waitedFor: condition.selector ?? condition.text ?? 'Page ready', elapsedMs: Date.now() - started }
    }
    await this.settled(p, signal)
    return this.snapshot(p, s, method === 'snapshot' && !!(a as { interactiveOnly?: boolean })?.interactiveOnly)
  }
}
