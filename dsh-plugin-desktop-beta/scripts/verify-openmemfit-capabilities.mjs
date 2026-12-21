/** Actual Loader and official frontend, with an isolated home and no model requests. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { zstdCompressSync } from 'node:zlib'
import { DesktopHostProcess } from '../lib/host-process.js'
import { NextProfiles } from '../lib/profiles.js'
import { authenticateWebHost, serveWebDocument } from '../lib/web-document.js'
import { browserRuntimeExecutable } from '../../dsh-plugin-desktop/src/browser-runtime.ts'
import { verifySettingsLayout } from './verify-openmemfit-settings-layout.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const webRoot = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'openmemfit-capabilities-')))
const profiles = new NextProfiles(home)
profiles.ensure('desktop')
profiles.setFeatures('desktop', { market: false, remoteControl: false })
writeFileSync(join(profiles.directory('desktop'), 'onboarding.json'), '{"done":true}')
// Canonical compressed history fixture: no real model requests or production metrics.
const logDirectory = join(home, 'sessions', '--fixture--', 'session-capability-fixture')
mkdirSync(logDirectory, { recursive: true })
const events = [
  { type: 'session', version: 4, id: 'session-capability-fixture' },
  { type: 'request/header', seq: 1, time: Date.now(), data: { header: { config: { provider: 'fixture', model: 'local-test' } } } },
  { type: 'assistant/message', seq: 2, time: Date.now(), data: { turn: 't', step: 1, usage: { inputTokens: 123, outputTokens: 45 } } },
]
writeFileSync(join(logDirectory, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(events.map(e => JSON.stringify(e)).join('\n') + '\n')))
const mcpFixture = join(home, 'mcp-fixture.cjs')
writeFileSync(mcpFixture, `const rl=require('node:readline').createInterface({input:process.stdin});rl.on('line',line=>{const q=JSON.parse(line);if(q.id===undefined)return;let result={};if(q.method==='initialize')result={protocolVersion:q.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'openmemfit-fixture',version:'1.0'}};if(q.method==='tools/list')result={tools:[{name:'echo',description:'Local test echo',inputSchema:{type:'object',properties:{}}}]};process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n')});`)
const createHost = () => new DesktopHostProcess(process.execPath, root, profiles.directory('desktop'), undefined,
  { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }, undefined, undefined, undefined, join(root, 'lib/host.js'))
let host = createHost()
const screenshots = join(root, '.desktop-next/verification/capabilities')
mkdirSync(screenshots, { recursive: true })
const errors = []
let browser, page
try {
  const ready = await host.start()
  const origin = new URL(ready.url).origin
  const cookie = await authenticateWebHost(ready.url), separator = cookie.indexOf('=')
  const document = await (await serveWebDocument(new Request('dsh-app://app/'), webRoot)).text()
  const executablePath = browserRuntimeExecutable(join(root, '.desktop-build/browser'))
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' })
  await context.grantPermissions(['local-network-access'], { origin })
  await context.addCookies([{ url: origin, name: cookie.slice(0, separator), value: cookie.slice(separator + 1) }])
  await context.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: document }))
  await context.exposeFunction('__boot', async () => ({ injections: await host.collectInjections(), streamBaseUrl: origin }))
  await context.addInitScript(() => {
    globalThis.dshDesktop = { protocolVersion: 1 }
    globalThis.dshDesktopBoot = { ready: () => globalThis.__boot(), failed: message => console.error(message) }
  })
  page = await context.newPage(); page.setDefaultTimeout(30_000)
  page.on('console', message => { if (message.type() === 'error') { console.error('BROWSER', message.text()); if (message.text().includes('slot entry crashed')) errors.push(message.text()) } })
  page.on('pageerror', error => errors.push(error.stack ?? error.message))
  await page.goto(origin)
  await page.locator('button[data-dcu-panel-id="plugins"]').waitFor()
  assert.equal(await page.locator('.openmemfitAccount').count(), 0, 'No team account launcher in the sidebar footer')
  assert.equal(await page.getByText('登录团队', { exact: true }).count(), 0, 'No team login entry')
  await page.screenshot({ path: join(screenshots, 'signed-out.png') })
  const labelledSettings = page.getByRole('button', { name: /^(设置|Settings)$/ })
  if (await labelledSettings.count() > 0) await labelledSettings.first().click()
  else {
    await page.locator('[data-slot="settings.launcher"] button').first().click()
    await page.getByRole('menu').getByRole('menuitem').first().click()
  }
  const settings = page.locator('[data-shortcut-modal="settings"]')
  await settings.waitFor()
  await verifySettingsLayout(page, screenshots)
  for (const [name, id] of [['浏览器控制', 'browser'], ['电脑控制', 'computer'], ['记忆', 'memory'], ['MCP 管理', 'mcp'], ['使用统计', 'usage']]) {
    await settings.locator('nav').getByRole('button', { name, exact: true }).click()
    await settings.getByRole('heading', { name: ({ browser: '浏览器', computer: '电脑控制', memory: '记忆', mcp: 'MCP', usage: '使用统计' })[id], exact: true }).waitFor()
    await page.waitForTimeout(300)
    assert.ok((await settings.innerText()).includes(name), `${name} settings must render`)
    await page.screenshot({ path: join(screenshots, `${id}.png`) })
  }
  const headers = { origin }
  const api = async (path, method = 'GET', data) => {
    const response = await context.request.fetch(origin + path, { method, headers, ...(data === undefined ? {} : { data }) })
    assert.equal(response.ok(), true, `${path}: ${await response.text()}`)
    return response.json()
  }
  const browserGates = await context.request.post(origin + '/api/browser-playwright/gates', {
    headers: { ...headers, 'x-dsh-plugin': 'browser-toggle' },
    data: { allowEvaluate: false, allowCdp: false, diagnostics: true },
  })
  assert.equal(browserGates.ok(), true)
  const saved = await api('/dsh-memory/api/v1/save', 'POST', { scope: 'user', title: '测试记忆', content: 'Use the local fixture for capability verification.', tags: ['fixture'] })
  assert.equal(saved.ok, true)
  const list = await api('/dsh-memory/api/v1/list')
  assert.ok(JSON.stringify(list).includes('测试记忆'))
  const read = await api('/dsh-memory/api/v1/read', 'POST', { scope: 'user', id: saved.id })
  assert.match(read.content, /local fixture/)
  const usage = await api('/usage-stats/summary')
  assert.equal(usage.totals.tokens, 168)
  assert.equal(usage.totals.requests, 1)
  const config = await api('/usage-stats/config')
  assert.equal(config.guard.dailyTokens, null)
  const rpc = async (namespace, method, args) => {
    const reply = await api(`/api/${namespace}/${method}`, 'POST', { type: 'client-request', rpcId: crypto.randomUUID(), method: `${namespace}/${method}`, payload: { args } })
    assert.equal(reply.result.ok, true, JSON.stringify(reply))
    return reply.result.value
  }
  const mcp = request => rpc('mcpUiManager', request.method, { request: request.value ?? {} })
  await mcp({ method: 'listMcps' })
  const spec = { type: 'stdio', command: process.execPath, args: [mcpFixture] }
  const tools = await mcp({ method: 'listMcpTools', value: { serverName: 'local-fixture', spec } })
  assert.equal(tools.tools[0].name, 'echo')
  const added = await mcp({ method: 'addMcp', value: { target: { scope: 'global' }, serverName: 'local-fixture', spec } })
  await mcp({ method: 'disableMcp', value: { target: { scope: 'global' }, entryId: added.entryId, disabled: true } })
  assert.ok(JSON.stringify(await mcp({ method: 'listMcps' })).includes('local-fixture'))
  await settings.locator('nav').getByRole('button', { name: '电脑控制', exact: true }).click()
  const control = settings.getByRole('switch', { name: /启用.*电脑控制/ })
  await control.waitFor()
  await control.and(settings.locator(':not([disabled])')).waitFor()
  assert.equal(await control.isEnabled(), true)
  await control.click()
  await control.and(settings.locator('[aria-checked="true"]')).waitFor()
  assert.equal(await control.isChecked(), true)
  await control.and(settings.locator(':not([disabled])')).waitFor()
  await control.click()
  await control.and(settings.locator('[aria-checked="false"]')).waitFor()
  assert.equal(await control.isChecked(), false)
  await settings.getByRole('button', { name: '关闭', exact: true }).click()
  assert.equal(await page.getByRole('dialog', { name: '开始使用', exact: true }).count(), 0, 'No team login dialog')
  assert.equal(await page.getByText('登录团队', { exact: true }).count(), 0)
  await page.screenshot({ path: join(screenshots, 'signed-out-after-settings.png') })
  assert.deepEqual(errors, [])
  await browser.close(); browser = undefined; page = undefined
  await host.stop(true)
  host = createHost()
  const restarted = await host.start()
  const restartedOrigin = new URL(restarted.url).origin
  const restartedCookie = await authenticateWebHost(restarted.url)
  const persisted = async path => {
    const response = await fetch(restartedOrigin + path, { headers: { cookie: restartedCookie, origin: restartedOrigin } })
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.equal((await persisted('/usage-stats/summary')).totals.tokens, 168)
  assert.ok(JSON.stringify(await persisted('/dsh-memory/api/v1/list')).includes('测试记忆'))
  assert.equal((await persisted('/api/desktop-next/computer-use')).commandMode, true)
  assert.deepEqual(errors, [])
  console.log('Menta: no team account launcher, official settings trigger, five bundled capability pages and browser runtime passed.')
} catch (error) {
  if (page) {
    console.error((await page.locator('body').innerText()).slice(0, 12_000))
    await page.screenshot({ path: join(screenshots, 'failure.png') }).catch(() => {})
  }
  console.error(errors)
  throw error
} finally {
  await browser?.close()
  await host.stop()
  rmSync(home, { recursive: true, force: true })
}
