/** Two real Electron lifetimes, one disposable workspace store; never reads user profiles. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

async function parent() {
  const home = mkdtempSync(join(tmpdir(), 'openmemfit-persistence-'))
  const server = createServer((_request, response) => {
    response.end('<title>Persistence fixture</title>Local fixture')
  })
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${server.address().port}`
    const electron = (await import('electron')).default
    for (const phase of ['write', 'read', 'cleared'])
      await new Promise((resolve, reject) => {
        const child = spawn(electron, [fileURLToPath(import.meta.url), phase, home, origin], {
          stdio: 'inherit',
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
        })
        const timer = setTimeout(() => {
          child.kill('SIGTERM')
          reject(new Error('Persistence process timed out'))
        }, 30000)
        child.on('error', reject)
        child.on('exit', (code) => {
          clearTimeout(timer)
          code === 0 ? resolve() : reject(new Error(`Persistence ${phase} failed (${code})`))
        })
      })
    writeFileSync(
      new URL('../.desktop-next/verification/electron-browser/persistence-result.json', import.meta.url),
      JSON.stringify(
        {
          status: 'passed',
          checks: [
            'persistent cookie across restart',
            'localStorage across restart',
            'clear all workspace site storage',
            'cleared state survives restart'
          ]
        },
        null,
        2
      ) + '\n'
    )
    console.log('Electron browser persistence passed in three independent processes')
  } finally {
    await new Promise((resolve) => server.close(resolve))
    rmSync(home, { recursive: true, force: true })
  }
}
async function child() {
  const { app, BrowserWindow } = await import('electron')
  const { DesktopBrowserGuests } = await import('../lib/browser-guests.js')
  const [, , phase, home, origin] = process.argv
  app.setPath('userData', home)
  let window,
    store,
    code = 0
  try {
    await app.whenReady()
    const guests = new DesktopBrowserGuests(() => [], false)
    window = new BrowserWindow({
      show: false,
      webPreferences: { webviewTag: true, sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    guests.bind(window, () => () => {})
    await window.loadURL('about:blank')
    const reservation = guests.acquire(window.webContents, 'cwd:/persistence-fixture')
    const attached = new Promise((resolve) =>
      window.webContents.once('did-attach-webview', (_event, guest) => resolve(guest))
    )
    await window.webContents.executeJavaScript(
      `(()=>{const e=document.createElement('webview');e.name=${JSON.stringify(reservation.lease)};e.src=${JSON.stringify('about:blank#' + reservation.lease)};e.partition=${JSON.stringify(reservation.partition)};document.body.append(e)})()`
    )
    const guest = await attached
    for (let i = 0; i < 200 && (!guest.getURL().startsWith('about:blank#') || guest.isLoading()); i++)
      await new Promise((resolve) => setTimeout(resolve, 20))
    await guest.loadURL(origin)
    store = guest.session
    if (phase === 'write') {
      await store.cookies.set({
        url: origin,
        name: 'fixture-persistent-login',
        value: 'disposable-fixture',
        expirationDate: Date.now() / 1000 + 3600
      })
      await guest.executeJavaScript("localStorage.setItem('fixture-saved','present')")
    } else if (phase === 'read') {
      assert.ok((await store.cookies.get({ url: origin })).some((cookie) => cookie.name === 'fixture-persistent-login'))
      assert.equal(await guest.executeJavaScript("localStorage.getItem('fixture-saved')"), 'present')
      assert.equal((await guests.browserData()).cookies, 1)
      await guests.browserData(true)
      assert.equal((await store.cookies.get({})).length, 0)
      assert.equal(await guest.executeJavaScript("localStorage.getItem('fixture-saved')"), null)
    } else {
      assert.equal((await store.cookies.get({})).length, 0)
      assert.equal(await guest.executeJavaScript("localStorage.getItem('fixture-saved')"), null)
    }
    await store.cookies.flushStore()
    store.flushStorageData()
  } catch (error) {
    console.error(error)
    code = 1
  } finally {
    window?.destroy()
    app.exit(code)
  }
}
if (process.versions.electron) void child()
else await parent()
