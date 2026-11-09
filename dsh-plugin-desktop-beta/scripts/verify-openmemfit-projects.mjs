/** Actual frontend/Host project creation with an isolated folder-picker bridge and disposable directories. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { DesktopHostProcess } from '../lib/host-process.js'
import { desktopKeybindings } from '../lib/keybindings.js'
import { NextProfiles } from '../lib/profiles.js'
import { authenticateWebHost, serveWebDocument } from '../lib/web-document.js'
import { browserRuntimeExecutable } from '../../dsh-plugin-desktop/src/browser-runtime.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const webRoot = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'openmemfit-projects-')))
const folder = join(home, 'source-folder'), other = join(home, 'other-folder')
mkdirSync(folder); mkdirSync(other)
writeFileSync(join(folder, 'keep.txt'), 'source files remain unchanged')
const profiles = new NextProfiles(home)
profiles.ensure('desktop')
profiles.setFeatures('desktop', { market: false, remoteControl: false })
writeFileSync(join(profiles.directory('desktop'), 'onboarding.json'), '{"done":true}')
const makeHost = () => new DesktopHostProcess(process.execPath, root, profiles.directory('desktop'), undefined,
  { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }, undefined, undefined, undefined, join(root, 'lib/host.js'))
let host = makeHost(), browser, page
const screenshots = join(root, '.desktop-next/verification/projects')
mkdirSync(screenshots, { recursive: true })
const shortcuts = desktopKeybindings(home, 'macos', () => {})
const errors = [], requests = []
let pickCount = 0, nextFolder = null, pickerFailure = false
try {
  const ready = await host.start(), origin = new URL(ready.url).origin
  const cookie = await authenticateWebHost(ready.url), separator = cookie.indexOf('=')
  const document = await (await serveWebDocument(new Request('dsh-app://app/'), webRoot)).text()
  const executablePath = browserRuntimeExecutable(join(root, '.desktop-build/browser'))
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'zh-CN', colorScheme: 'dark' })
  await context.grantPermissions(['local-network-access'], { origin })
  await context.addCookies([{ url: origin, name: cookie.slice(0, separator), value: cookie.slice(separator + 1) }])
  await context.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: document }))
  await context.exposeFunction('__boot', async () => ({ injections: await host.collectInjections(), streamBaseUrl: origin }))
  await context.exposeFunction('__shortcuts', definitions => { shortcuts.setDefinitions(definitions); return shortcuts.readCurrent() })
  await context.exposeFunction('__pickFolder', () => { pickCount++; if (pickerFailure) throw new Error('fixture picker unavailable'); return nextFolder })
  await context.addInitScript(() => {
    globalThis.dshDesktop = { protocolVersion: 1, keyboard: { subscribe: () => () => {}, closeWindow: async () => {} }, shortcuts: { get: definitions => globalThis.__shortcuts(definitions), subscribe: () => () => {}, recording: async () => {} } }
    globalThis.dshDesktopBoot = { ready: () => globalThis.__boot(), failed: async message => console.error('BOOT', message) }
    globalThis.__DSH_DIRECTORY_PICKER__ = { pick: () => globalThis.__pickFolder() }
    const mark = () => document.documentElement.dataset.platform = 'darwin'
    if (document.documentElement) mark(); else document.addEventListener('DOMContentLoaded', mark, { once: true })
  })
  page = await context.newPage(); page.setDefaultTimeout(20_000)
  page.on('console', message => { if (message.type() === 'error') console.error('BROWSER', message.text()) })
  page.on('pageerror', error => errors.push(error.stack ?? error.message))
  page.on('request', request => { if (/\/api\/workspace\/(create|rename|delete)$/.test(new URL(request.url()).pathname)) requests.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() }) })
  await page.goto(origin)
  const trigger = page.getByRole('button', { name: '添加工作区', exact: true })
  const dialog = page.getByRole('dialog', { name: '创建项目', exact: true })
  const open = async () => { await trigger.click(); await dialog.waitFor() }
  const create = () => dialog.getByRole('button', { name: '创建项目', exact: true })
  await open()
  assert.equal(pickCount, 0, 'Opening Create Project must not open the native picker immediately')
  assert.equal(await create().isDisabled(), true)
  assert.equal(await dialog.getByLabel('设备', { exact: true }).inputValue(), 'local')
  assert.equal(await dialog.getByLabel('项目名称', { exact: true }).evaluate(element => element === document.activeElement), true)
  await dialog.evaluate(async element => { await Promise.all(element.getAnimations({ subtree: true }).filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))) })
  await page.screenshot({ animations: 'disabled', path: join(screenshots, 'create-project-dark.png') })
  await dialog.getByLabel('项目名称', { exact: true }).fill('保留输入')
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).click()
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).waitFor({ state: 'visible' })
  assert.equal(await dialog.getByLabel('项目名称', { exact: true }).inputValue(), '保留输入')
  assert.equal(await create().isDisabled(), true)
  assert.equal(requests.length, 0, 'Choosing or cancelling a folder must not register anything')
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await open()
  pickerFailure = true
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).click()
  await dialog.getByRole('alert').waitFor()
  pickerFailure = false; nextFolder = folder
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).click()
  await dialog.getByText(folder, { exact: true }).waitFor()
  assert.equal(await dialog.getByLabel('项目名称', { exact: true }).inputValue(), 'source-folder')
  await dialog.getByLabel('项目名称', { exact: true }).fill('参考图项目')
  await page.screenshot({ animations: 'disabled', path: join(screenshots, 'create-project-selected.png') })
  const renameReply = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace/rename')
  await create().click()
  const renamed = await (await renameReply).json()
  assert.equal(renamed.result.ok, true)
  const workspace = renamed.result.value.workspace
  assert.equal(workspace.title, '参考图项目')
  assert.equal(workspace.path, folder)
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('参考图项目', { exact: true }).first().waitFor()
  assert.equal(readFileSync(join(folder, 'keep.txt'), 'utf8'), 'source files remain unchanged')
  // An already registered folder never changes its existing title.
  const renameCount = requests.filter(row => row.path.endsWith('/rename')).length
  await open()
  await dialog.getByLabel('项目名称', { exact: true }).fill('不要覆盖')
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).click()
  await dialog.getByText(folder, { exact: true }).waitFor()
  await create().click()
  await dialog.getByRole('alert').filter({ hasText: '已属于项目' }).waitFor()
  assert.equal(requests.filter(row => row.path.endsWith('/rename')).length, renameCount)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  // A title conflict removes only the new empty registration and retains the form for retry.
  nextFolder = other
  await open()
  await dialog.getByLabel('项目名称', { exact: true }).fill('参考图项目')
  await dialog.getByRole('button', { name: '选择文件夹', exact: true }).click()
  await dialog.getByText(other, { exact: true }).waitFor()
  const deleted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/workspace/delete')
  await create().click(); await deleted
  await dialog.getByRole('alert').waitFor()
  await dialog.getByLabel('项目名称', { exact: true }).fill('第二个项目')
  await create().click()
  await dialog.waitFor({ state: 'hidden' })
  await open()
  await page.setViewportSize({ width: 390, height: 540 })
  const box = await dialog.boundingBox()
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 540)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({ animations: 'disabled', path: join(screenshots, 'create-project-narrow.png') })
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  await browser.close(); browser = undefined; page = undefined
  await host.stop(true); host = makeHost()
  const restarted = await host.start(), restartedOrigin = new URL(restarted.url).origin
  const restartedCookie = await authenticateWebHost(restarted.url)
  const response = await fetch(restartedOrigin + '/api/workspace/rename', { method: 'POST', headers: { cookie: restartedCookie, origin: restartedOrigin, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: crypto.randomUUID(), method: 'workspace/rename', payload: { args: { request: { workspaceId: workspace.workspaceId, title: workspace.title } } } }) })
  const durable = await response.json()
  assert.equal(durable.result.ok, true)
  assert.equal(durable.result.value.workspace.path, folder)
  console.log('Create Project passed: reference layout, native chooser cancellation/retry, confirmed named creation, duplicate protection, rollback, small screen and restart persistence.')
} catch (error) {
  if (page) { console.error((await page.locator('body').innerText()).slice(0, 8000)); await page.screenshot({ animations: 'disabled', path: join(screenshots, 'failure.png') }).catch(() => {}) }
  console.error(errors)
  throw error
} finally {
  await browser?.close(); await host.stop()
  rmSync(home, { recursive: true, force: true })
}
