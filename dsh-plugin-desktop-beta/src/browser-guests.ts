/** Main-process ownership and fixed isolation policy for Sidebar webview guests. */
import { readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { app, session, type BrowserWindow, type Session, type WebContents } from 'electron'
import type { DesktopBrowserLeaseId, DesktopBrowserOpenRequest, DesktopBrowserReservation } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import { IPC } from './ipc.ts'

interface GuestLease {
  readonly owner: WebContents
  readonly partition: string
  pendingDialog?: { type: string; message: string }
  workspace: string
  tab?: { owner: string; tabId: string; active?: boolean }
  attached: boolean
  guest?: WebContents
  releaseInput?: () => void
}

/** Owns workspace storage partitions independently from individual tab guests. */
export class DesktopBrowserGuests {
  private readonly partitions = new Map<string, string>()
  private readonly leases = new Map<DesktopBrowserLeaseId, GuestLease>()

  /** @param hostOrigins - current authenticated Menta Host origins, which guests cannot request. */
  constructor(private readonly hostOrigins: () => readonly string[], private readonly developmentTools = !app.isPackaged) {}
  private readonly networkPolicies = new Map<string, (url: URL) => boolean>()
  restrictWorkspace(workspace: string, permitted: (url: URL) => boolean): void { this.networkPolicies.set(workspace, permitted) }
  pendingDialog(id: string): {type:string;message:string} | undefined { return this.leases.get(id as DesktopBrowserLeaseId)?.pendingDialog }

  /**
   * Reserve one guest in a workspace's persistent partition.
   * @param owner - authenticated primary application WebContents.
   * @param workspace - workspace identity received over IPC.
   * @returns opaque lease and the partition approved for it.
   */
  acquire(owner: WebContents, workspace: unknown): DesktopBrowserReservation {
    if (typeof workspace !== 'string' || workspace.length === 0 || workspace.length > 4096) {
      throw new Error('desktop browser: a workspace storage identity is required')
    }
    let partition = this.partitions.get(workspace)
    if (partition === undefined) {
      partition = `persist:openmemfit-browser-${createHash('sha256').update(workspace).digest('hex').slice(0,32)}`
      this.configureSession(session.fromPartition(partition), workspace)
      this.partitions.set(workspace, partition)
    }
    const lease = randomUUID() as DesktopBrowserLeaseId
    this.leases.set(lease, { owner, partition, workspace, attached: false })
    return { lease, partition }
  }

  async browserData(clear = false): Promise<{ domains: string[]; cookies: number }> {
    const names = new Set(this.partitions.values())
    const directory = join(app.getPath('userData'), 'Partitions')
    if (existsSync(directory)) for (const name of readdirSync(directory)) {
      if (/^openmemfit-browser-[a-f0-9]{32}$/.test(name)) names.add(`persist:${name}`)
    }
    const cookies = []
    for (const name of names) {
      const store = session.fromPartition(name)
      if (clear) { await store.clearStorageData(); await store.clearCache() }
      else cookies.push(...await store.cookies.get({}))
    }
    return { domains: [...new Set(cookies.map(c => c.domain).filter((domain): domain is string => typeof domain === 'string'))].sort(), cookies: cookies.length }
  }

  /** Bind only issued leases from the authenticated app to its authoritative Sidebar tab roster. */
  bindAgentTabs(owner: WebContents, tabs: readonly { lease: string; owner: string; tabId: string; active?: boolean }[]): void {
    for (const lease of this.leases.values()) if (lease.owner === owner) delete lease.tab
    for (const tab of tabs) {
      const lease = this.leases.get(tab.lease as DesktopBrowserLeaseId)
      if (lease?.owner === owner) lease.tab = { owner: tab.owner, tabId: tab.tabId, active: tab.active }
    }
  }
  agentPages(owner: string, workspace: string): { guest: WebContents; lease: string; tabId: string; active?: boolean }[] {
    return [...this.leases].flatMap(([id, lease]) => lease.tab?.owner === owner && lease.workspace === workspace && lease.guest && !lease.guest.isDestroyed()
      ? [{ guest: lease.guest, lease: id, tabId: lease.tab.tabId, active: lease.tab.active }] : [])
  }
  async focusAgentPage(id: string): Promise<void> {
    const lease = this.leases.get(id as DesktopBrowserLeaseId)
    if (!lease?.guest || lease.owner.isDestroyed()) throw new Error('Browser tab is closed')
    await lease.owner.executeJavaScript(`document.querySelector(${JSON.stringify(`webview[name="${id}"]`)})?.focus()`)
    lease.guest.focus()
  }
  canNavigate(url: string): boolean { return this.allowedNavigation(url) }

  /**
   * Release only a lease issued to this application window; workspace storage survives.
   * @param owner - authenticated IPC sender.
   * @param id - lease received over IPC.
   */
  async release(owner: WebContents, id: unknown): Promise<void> {
    if (typeof id !== 'string') throw new Error('desktop browser: invalid guest lease')
    const key = id as DesktopBrowserLeaseId
    const lease = this.leases.get(key)
    if (lease === undefined) return
    if (lease.owner !== owner) throw new Error('desktop browser: guest belongs to another window')
    lease.releaseInput?.()
    this.leases.delete(key)
    const guest = lease.guest
    if (guest !== undefined && !guest.isDestroyed()) {
      const destroyed = new Promise<void>((resolve) => { guest.once('destroyed', resolve) })
      guest.close({ waitForBeforeUnload: false })
      await destroyed
    }
  }

  /**
   * Install attachment checks before the application document can create a webview.
   * @param window - primary application window.
   * @param attachInput - attaches native keys to an approved guest and returns its disposer.
   */
  bind(window: BrowserWindow, attachInput: (guest: WebContents, name: DesktopBrowserLeaseId) => () => void): void {
    const owner = window.webContents
    owner.on('will-attach-webview', (event, preferences, params) => {
      const id = typeof params.src === 'string' && params.src.startsWith('about:blank#')
        ? params.src.slice('about:blank#'.length) : ''
      const lease = this.leases.get(id as DesktopBrowserLeaseId)
      if (lease === undefined || lease.owner !== owner || lease.attached || params.partition !== lease.partition) {
        event.preventDefault()
        return
      }
      lease.attached = true
      // Keep Electron's allowpopups dispatch flag; the guest handler still denies native windows.
      for (const key of Object.keys(preferences)) {
        if (key !== 'disablePopups') Reflect.deleteProperty(preferences, key)
      }
      Object.assign(preferences, {
        partition: lease.partition,
        nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
        contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false,
        webviewTag: false, plugins: false, navigateOnDragDrop: false, disableDialogs: false,
        devTools: this.developmentTools,
      })
      params.httpreferrer = ''
    })
    owner.on('did-attach-webview', (_event, guest) => {
      let attachedLease: DesktopBrowserLeaseId | undefined
      // The first document is an inert about:blank carrying the approved lease.
      // Bind on the main-process event before the renderer can navigate the ready guest.
      guest.once('dom-ready', () => {
        const url = guest.getURL()
        const id = (url.startsWith('about:blank#') ? url.slice('about:blank#'.length) : '') as DesktopBrowserLeaseId
        const lease = this.leases.get(id)
        if (lease === undefined || lease.owner !== owner || lease.guest !== undefined) {
          guest.close({ waitForBeforeUnload: false })
          return
        }
        lease.guest = guest
        guest.debugger.on('message', (_event, method, params: {type?: string;message?: string}) => {
          if (method === 'Page.javascriptDialogOpening') lease.pendingDialog = { type: String(params.type), message: String(params.message).slice(0,2000) }
          if (method === 'Page.javascriptDialogClosed') delete lease.pendingDialog
        })
        try { guest.debugger.attach('1.3'); void guest.debugger.sendCommand('Page.enable').catch(() => {}) } catch { /* The action boundary reports an unavailable debugger. */ }
        attachedLease = id
        lease.releaseInput = attachInput(guest, id)
        guest.once('destroyed', () => { lease.releaseInput?.(); this.leases.delete(id) })
      })
      guest.setWindowOpenHandler(({ url, postBody }) => {
        const lease = attachedLease === undefined ? undefined : this.leases.get(attachedLease)
        if (attachedLease !== undefined && lease?.guest === guest && lease.owner === owner && !owner.isDestroyed()
          && postBody === undefined && this.allowedNavigation(url)) {
          const request: DesktopBrowserOpenRequest = { lease: attachedLease, url: new URL(url).href }
          owner.send(IPC.browserOpenRequested, request)
        }
        return { action: 'deny' }
      })
      guest.on('will-frame-navigate', (event) => {
        if (event.isMainFrame && !this.allowedNavigation(event.url)) event.preventDefault()
      })
      guest.on('will-redirect', (event, url, _inPlace, mainFrame) => {
        if (mainFrame && !this.allowedNavigation(url)) event.preventDefault()
      })
      guest.on('will-attach-webview', (event) => { event.preventDefault() })
      guest.on('login', (event, _details, _authInfo, callback) => { event.preventDefault(); callback() })
    })
    const releaseAll = (): void => {
      for (const [id, lease] of this.leases) {
        if (lease.owner === owner) void this.release(owner, id).catch((error: unknown) => { console.error(error) })
      }
    }
    owner.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) releaseAll()
    })
    owner.on('render-process-gone', releaseAll)
    owner.once('destroyed', releaseAll)
  }

  private configureSession(browserSession: Session, workspace: string): void {
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => { callback(false) })
    browserSession.setPermissionCheckHandler(() => false)
    browserSession.setDevicePermissionHandler(() => false)
    browserSession.setDisplayMediaRequestHandler((_request, callback) => { callback({}) })
    browserSession.on('will-download', (event) => { event.preventDefault() })
    browserSession.webRequest.onBeforeRequest((details, callback) => {
      const url = new URL(details.url)
      const network = ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)
      callback({ cancel: network
        ? url.username !== '' || url.password !== '' || this.isApplicationHost(url) || this.networkPolicies.get(workspace)?.(url) === false
        : !['about:', 'data:', 'blob:'].includes(url.protocol) })
    })
  }

  private allowedNavigation(value: string): boolean {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && url.username === '' && url.password === ''
      && !this.isApplicationHost(url)
  }

  private isApplicationHost(url: URL): boolean {
    // Next may expose the same Host generation on several origins (loopback plus LAN HTTPS),
    // so every currently published Host origin is withheld from guests, not just one.
    return this.hostOrigins().some((value) => {
      if (!URL.canParse(value)) return false
      const host = new URL(value)
      return url.port === host.port
        && (url.hostname === host.hostname || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    })
  }
}
