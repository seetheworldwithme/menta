/** Explicit native Electron integration, isolated from the running application and user profiles. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { DesktopBrowserGuests } from '../lib/browser-guests.js'
import { ElectronAgentBrowser } from '../lib/browser-agent.js'
const home = mkdtempSync(join(tmpdir(), 'openmemfit-native-agent-'))
app.setPath('userData', home)
const root = new URL('..', import.meta.url).pathname
const evidence = join(root, '.desktop-next/verification/electron-browser')
mkdirSync(evidence, { recursive: true })
const received = []
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.setHeader('x-frame-options', 'DENY')
  if (req.url === '/result') {
    let text = ''
    for await (const b of req) text += b
    received.push(text)
    res.end('<title>Result</title><h1>Received</h1>')
    return
  }
  res.setHeader('set-cookie', 'fixture-login=retained; Path=/; Max-Age=3600; SameSite=Lax')
  res.end(
    `<title>Agent browser fixture</title><form action="/result" method="post"><label>Message<input name="message" id="message"></label><label>Password<input type="password" autocomplete="current-password"></label><button>Submit</button></form><button type="button" onclick="alert('Fixture dialog')">Dialog</button><p style="margin-top:900px">Bottom</p>`
  )
})
let window,
  seq = 0,
  code = 0
const deadline = setTimeout(() => {
  console.error('Native browser smoke deadline')
  app.exit(1)
}, 60000)
async function verify() {
  try {
    await app.whenReady()
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const origin = `http://127.0.0.1:${server.address().port}`
    const guests = new DesktopBrowserGuests(() => ['http://127.0.0.1:1'], false)
    window = new BrowserWindow({
      show: false,
      width: 1000,
      height: 800,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: true }
    })
    guests.bind(window, () => () => {})
    await window.loadURL('about:blank')
    let tabs = []
    const sync = () => guests.bindAgentTabs(window.webContents, tabs)
    const broker = new ElectronAgentBrowser(guests, (request) => {
      if (request.action === 'focus') return
      if (request.action === 'close') {
        const tab = tabs.find((t) => t.tabId === request.tabId)
        if (tab) {
          tabs = tabs.filter((t) => t !== tab)
          sync()
          void guests.release(window.webContents, tab.lease).catch(console.error)
        }
        return
      }
      void (async () => {
        const reservation = guests.acquire(window.webContents, `cwd:/fixture/${request.owner}`)
        const attached = new Promise((r) => window.webContents.once('did-attach-webview', (_e, guest) => r(guest)))
        await window.webContents.executeJavaScript(
          `(()=>{const e=document.createElement('webview');e.setAttribute('name',${JSON.stringify(reservation.lease)});e.setAttribute('src',${JSON.stringify('about:blank#' + reservation.lease)});e.setAttribute('partition',${JSON.stringify(reservation.partition)});e.style='display:block;width:800px;height:600px';document.body.append(e)})()`
        )
        const guest = await attached
        for (let i = 0; i < 300 && (!guest.getURL().startsWith('about:blank#') || guest.isLoading()); i++)
          await new Promise((r) => setTimeout(r, 20))
        await guest.loadURL(request.url)
        tabs.push({ lease: reservation.lease, owner: request.owner, tabId: reservation.lease })
        sync()
      })().catch((error) => {
        console.error(error)
        app.exit(1)
      })
    })
    const call = (method, args = [], owner = 'one') =>
      broker.execute({
        type: 'browser-agent',
        requestId: ++seq,
        owner,
        workspace: `cwd:/fixture/${owner}`,
        method,
        args
      })
    const flatten = (snap) => {
      const nodes = []
      const visit = (list) => {
        for (const n of list) {
          nodes.push(n)
          visit(n.children)
        }
      }
      visit(snap.nodes)
      return nodes
    }
    const first = await call('navigate', [origin + '/first', 'load'])
    const aria = await broker.execute({
      type: 'browser-agent',
      requestId: ++seq,
      owner: 'one',
      workspace: 'cwd:/fixture/one',
      method: 'snapshot',
      args: [],
      engine: 'aria'
    })
    assert.ok(flatten(aria).some((n) => n.role === 'textbox' && n.ref))
    const nodes = flatten(first),
      input = nodes.find((n) => n.role === 'textbox' && n.name === 'Message'),
      button = nodes.find((n) => n.role === 'button')
    assert.ok(input?.ref && button?.ref)
    await call('fill', [input.ref, 'shared-electron-browser'])
    await call('press', [input.ref, 'End'])
    await call('press', [input.ref, 'X'])
    const before = guests.agentPages('one', 'cwd:/fixture/one')[0].guest
    assert.equal(await before.executeJavaScript('document.querySelector("input").value'), 'shared-electron-browserX')
    await call('fill', [input.ref, 'shared-electron-browser'])
    const password = flatten(await call('snapshot')).find((n) => n.role === 'textbox' && n.name === 'Password')
    assert.ok(password?.ref)
    await assert.rejects(
      () => call('fill', [password.ref, 'not-a-real-secret']),
      (error) => error.code === 'CREDENTIAL_FIELD'
    )
    await call('click', [button.ref])
    assert.deepEqual(received, ['message=shared-electron-browser'])
    await assert.rejects(
      () => call('fill', [input.ref, 'stale']),
      (error) => error.code === 'REF_NOT_FOUND'
    )
    await call('back')
    await call('waitForCondition', [{ text: 'Message' }])
    const dialogNode = flatten(await call('snapshot')).find((n) => n.name === 'Dialog' && n.role === 'button')
    assert.ok(dialogNode?.ref)
    const dialog = await call('click', [dialogNode.ref])
    assert.match(dialog.dialogNote, /Fixture dialog/)
    await call('resolveDialog', [false])
    const image = await call('screenshot', [{ fullPage: true }])
    const png = Buffer.from(image, 'base64')
    assert.ok(png.length > 1000)
    writeFileSync(join(evidence, 'page.png'), png)
    await call('openTab', [origin + '/second', 'load'])
    assert.equal((await call('tabs')).length, 2)
    await call('switchTab', [0])
    await call('scroll', ['down', 500])
    await call('forward')
    assert.equal((await call('tabs'))[0].url, origin + '/result')
    await call('closeTab', [1])
    await new Promise((r) => setTimeout(r, 100))
    assert.equal((await call('tabs')).length, 1)
    const other = await call('navigate', [origin + '/other', 'load'], 'two')
    assert.equal(other.title, 'Agent browser fixture')
    const firstCookie = await call('cookieJar')
    assert.ok(firstCookie.some((c) => c.name === 'fixture-login'))
    assert.ok(firstCookie.every((c) => !Object.hasOwn(c, 'value')))
    assert.notEqual(
      guests.agentPages('one', 'cwd:/fixture/one')[0].guest.session,
      guests.agentPages('two', 'cwd:/fixture/two')[0].guest.session
    )
    await assert.rejects(
      () => call('navigate', ['file:///etc/passwd', 'load']),
      (error) => error.code === 'URL_NOT_ALLOWED'
    )
    writeFileSync(
      join(evidence, 'native-result.json'),
      JSON.stringify(
        {
          status: 'passed',
          electron: process.versions.electron,
          externalChromium: false,
          checks: [
            'navigate',
            'production devTools policy',
            'ARIA snapshots',
            'park and answer dialogs',
            'same Sidebar guest',
            'snapshot refs',
            'semantic fill, keyboard and independent POST',
            'credential refusal',
            'stale ref refusal',
            'history',
            'full-page screenshot',
            'tabs and close',
            'workspace isolation',
            'cookie-value redaction',
            'URL policy'
          ]
        },
        null,
        2
      ) + '\n'
    )
    console.log('Electron Agent Browser native smoke passed')
  } catch (error) {
    console.error(error)
    code = 1
  } finally {
    clearTimeout(deadline)
    window?.destroy()
    await new Promise((r) => server.close(r))
    rmSync(home, { recursive: true, force: true })
    app.exit(code)
  }
}
void verify()
