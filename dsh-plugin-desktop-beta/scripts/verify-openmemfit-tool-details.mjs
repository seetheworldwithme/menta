/** Actual tool inspection and return navigation against the official frontend and an isolated Host. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { zstdCompressSync } from 'node:zlib'
import { DesktopHostProcess } from '../lib/host-process.js'
import { desktopKeybindings } from '../lib/keybindings.js'
import { NextProfiles } from '../lib/profiles.js'
import { authenticateWebHost, serveWebDocument } from '../lib/web-document.js'
import { browserRuntimeExecutable } from '../../dsh-plugin-desktop/src/browser-runtime.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const webRoot = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'openmemfit-tool-details-')))
const fixtureCwd = join(home, 'source-folder')
mkdirSync(fixtureCwd)
const fixtureId = 'session-details-return-fixture'
const logDirectory = join(home, 'sessions', `--${fixtureCwd.replace(/[\\/:]+/g, '-').replace(/^-+/, '').slice(0, 251)}--`, fixtureId)
mkdirSync(logDirectory, { recursive: true })
const fixture = readFileSync(join(root, '../deepseek-harness/snapshots/session/todo-write/session.v4.jsonl'), 'utf8')
  .replace(/\{\{cwd\}\}/g, fixtureCwd).replace(/\{\{session:1\}\}/g, fixtureId).replace(/\{\{message:(\d+)\}\}/g, 'fixture-message-$1')
const log = fixture.trimEnd() + '\n' + JSON.stringify({ type: 'session/title', data: { title: '工具详情返回测试', messageSeqs: [], source: { kind: 'user' } } }) + '\n'
// Persistence expects an independent header frame before event frames.
writeFileSync(join(logDirectory, 'session.v4.jsonl.zstd'), Buffer.concat(log.trimEnd().split('\n').map((line, index) => {
  const row = JSON.parse(line)
  if (index > 0) { row.seq = index - 1; row.time = 1785987077399 + index * 100 }
  if (row.type === 'request/header') delete row.data.header.tools
  return zstdCompressSync(Buffer.from(JSON.stringify(row) + '\n'))
})))
const profiles = new NextProfiles(home)
profiles.ensure('desktop')
profiles.setFeatures('desktop', { market: false, remoteControl: false })
writeFileSync(join(profiles.directory('desktop'), 'onboarding.json'), '{"done":true}')
const host = new DesktopHostProcess(process.execPath, root, profiles.directory('desktop'), undefined,
  { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }, undefined, undefined, undefined, join(root, 'lib/host.js'))
let browser, page
const screenshots = join(root, '.desktop-next/verification/tool-details')
mkdirSync(screenshots, { recursive: true })
const shortcuts = desktopKeybindings(home, 'macos', () => {})
const errors = []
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
  await context.addInitScript(() => {
    globalThis.dshDesktop = { protocolVersion: 1, keyboard: { subscribe: () => () => {}, closeWindow: async () => {} }, shortcuts: { get: definitions => globalThis.__shortcuts(definitions), subscribe: () => () => {}, recording: async () => {} } }
    globalThis.dshDesktopBoot = { ready: () => globalThis.__boot(), failed: async message => console.error('BOOT', message) }
    const mark = () => document.documentElement.dataset.platform = 'darwin'
    if (document.documentElement) mark(); else document.addEventListener('DOMContentLoaded', mark, { once: true })
  })
  page = await context.newPage(); page.setDefaultTimeout(20_000)
  page.on('console', message => { if (message.type() === 'error') console.error('BROWSER', message.text()) })
  page.on('pageerror', error => errors.push(error.stack ?? error.message))
  const create = await context.request.post(origin + '/api/workspace/create', { headers: { origin }, data: { type: 'client-request', rpcId: crypto.randomUUID(), method: 'workspace/create', payload: { args: { request: { path: fixtureCwd } } } } })
  assert.equal((await create.json()).result.ok, true)
  await page.goto(origin)
  const session = page.getByText('未命名', { exact: true })
  await session.waitFor()
  await session.click()
  await page.getByText('DONE', { exact: true }).waitFor()
  const close = page.getByRole('button', { name: '关闭详情，返回会话', exact: true })
  assert.equal(await close.count(), 0, 'Chat does not show a details-close button')
  const editor = page.locator('[contenteditable="true"]').first()
  await editor.fill('保留的未发送草稿')
  const openDetails = async () => {
    const plan = page.getByRole('button', { name: '更新了计划', exact: true })
    if (!await plan.isVisible()) await page.getByRole('button', { name: /已完成，用时/ }).click()
    const row = page.getByRole('button', { name: /^更新任务清单/ })
    if (!await row.isVisible()) await plan.click()
    const inspect = page.getByRole('button', { name: '查看', exact: true }).first()
    if (!await inspect.isVisible()) await row.click()
    await inspect.click()
  }
  await openDetails()
  await page.getByRole('toolbar', { name: '轨迹工具栏' }).waitFor()
  await close.waitFor()
  await page.screenshot({ path: join(screenshots, 'details-close.png'), animations: 'disabled' })
  await close.click()
  await page.getByRole('toolbar', { name: '轨迹工具栏' }).waitFor({ state: 'hidden' })
  await page.getByText('DONE', { exact: true }).waitFor()
  assert.equal(await close.count(), 0)
  assert.equal(await editor.innerText(), '保留的未发送草稿')
  await editor.fill('返回后继续编辑')
  assert.equal(await editor.innerText(), '返回后继续编辑')
  await page.screenshot({ path: join(screenshots, 'returned-to-chat.png'), animations: 'disabled' })
  await openDetails(); await close.waitFor()
  await page.setViewportSize({ width: 560, height: 720 })
  const bounds = await close.boundingBox()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 560 && bounds.width >= 28)
  await close.focus(); await page.keyboard.press('Enter')
  await page.getByRole('toolbar', { name: '轨迹工具栏' }).waitFor({ state: 'hidden' })
  assert.equal(await editor.innerText(), '返回后继续编辑')
  assert.deepEqual(errors, [])
  console.log('Tool details return passed: actual tool-card inspection, visible close, same-session Chat, preserved draft, continued editing, narrow window and keyboard activation.')
} catch (error) {
  if (page) { console.error((await page.locator('body').innerText()).slice(0, 6000)); await page.screenshot({ path: join(screenshots, 'failure.png') }).catch(() => {}) }
  console.error(errors)
  throw error
} finally {
  await browser?.close(); await host.stop()
  rmSync(home, { recursive: true, force: true })
}
