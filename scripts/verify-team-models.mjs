/** Disposable team server + real Desktop Host and browser; no live provider keys or inference. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Database } from '../menta-server/src/database.ts'
import { TeamService } from '../menta-server/src/service.ts'
import { createTeamServer } from '../menta-server/src/server.ts'
import { DesktopHostProcess } from '../dsh-plugin-desktop-beta/lib/host-process.js'
import { NextProfiles } from '../dsh-plugin-desktop-beta/lib/profiles.js'
import { authenticateWebHost, serveWebDocument } from '../dsh-plugin-desktop-beta/lib/web-document.js'
const root = resolve(import.meta.dirname, '..'), directory = join(root, 'dsh-plugin-desktop-beta')
const require = createRequire(join(directory, 'package.json')), { chromium } = require('playwright')
const home = realpathSync(mkdtempSync(join(tmpdir(), 'menta-models-ui-'))), shots = join(root, 'output/playwright/team-models')
mkdirSync(shots, { recursive: true })
const db = new Database(':memory:'), password = 'Smoke-Model-Password-2026', service = new TeamService(db, 'bc'.repeat(32), { allowHttp: true })
let backend
const upstream = createServer((req, res) => {
  assert.equal(req.url, '/v1/models'); assert.equal(req.headers.authorization, 'Bearer fixture-key')
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify({ data: [{ id: 'glm-5.3', name: 'GLM 5.3', context_window: 1048576, max_output_tokens: 393216 }, { id: 'glm-5.3-flash', name: 'GLM Flash' }] }))
})
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', r))
let host, browser, page
try {
  const reservation = createServer(); await listen(reservation); const port = reservation.address().port; await new Promise(r => reservation.close(r))
  backend = createTeamServer(service, { publicUrl: 'http://127.0.0.1:' + port, staticDir: join(root, 'menta-server/dist') })
  await new Promise(r => backend.listen(port, '127.0.0.1', r)); await listen(upstream)
  const serverUrl = 'http://127.0.0.1:' + backend.address().port, upstreamUrl = 'http://127.0.0.1:' + upstream.address().port
  await service.bootstrap('owner', password, '测试管理员', '模型配置验证')
  const principal = service.authenticate((await service.login({ username: 'owner', password, kind: 'desktop' }, '')).token)
  service.savePolicy(principal, { value: { allowCustomModels: true, allowPersonalPlugins: true, uploadSessions: false } }, '')
  for (const [providerName, model] of [['DeepSeek', 'deepseek-one'], ['DeepSeek', 'deepseek-two'], ['智谱', 'glm-test'], ['Kimi', 'kimi-test']]) {
    await service.saveResource(principal, undefined, { kind: 'model', name: model, grants: { everyone: true }, config: { providerName, baseUrl: upstreamUrl + '/v1', model } }, '')
  }
  browser = await chromium.launch({ headless: true })
  const admin = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' })
  page = await admin.newPage()
  await page.goto(serverUrl)
  await page.getByLabel('用户名', { exact: true }).fill('owner'); await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '团队模型', exact: true }).click()
  await page.getByRole('button', { name: /新增/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('模型厂商').selectOption('zhipu')
  assert.equal(await dialog.getByLabel('供应商显示名称').inputValue(), '智谱')
  await dialog.getByLabel('供应商显示名称').fill('智谱 Coding')
  await dialog.getByLabel('名称', { exact: true }).fill('智谱 Coding')
  await dialog.getByLabel('API 基础地址').fill(upstreamUrl + '/v1')
  await dialog.getByLabel('访问密钥').fill('fixture-key')
  await dialog.getByRole('button', { name: '从 API 获取模型' }).click()
  await dialog.getByRole('button', { name: /^glm-5\.3(?!-flash)/ }).click()
  await dialog.getByRole('button', { name: /^glm-5.3-flash/ }).click()
  assert.equal(await dialog.getByRole('button', { pressed: true }).count(), 2)
  assert.equal(await dialog.getByLabel('上下文窗口 glm-5.3', { exact: true }).inputValue(), '1048576')
  assert.equal(await dialog.getByLabel('最大输出 Token glm-5.3', { exact: true }).inputValue(), '393216')
  assert.equal(await dialog.getByLabel('上下文窗口 glm-5.3-flash', { exact: true }).inputValue(), '128000')
  assert.equal(await dialog.getByLabel('最大输出 Token glm-5.3-flash', { exact: true }).inputValue(), '32000')
  await dialog.getByLabel('上下文窗口 glm-5.3', { exact: true }).fill('1000000')
  await dialog.getByLabel('最大输出 Token glm-5.3', { exact: true }).fill('32000')
  await dialog.getByRole('button', { name: '从 API 获取模型' }).click()
  await dialog.getByRole('button', { name: /^glm-5.3-flash/ }).waitFor()
  assert.equal(await dialog.getByLabel('上下文窗口 glm-5.3', { exact: true }).inputValue(), '1000000')
  assert.equal(await dialog.getByLabel('最大输出 Token glm-5.3', { exact: true }).inputValue(), '32000')
  await page.screenshot({ path: join(shots, 'admin-discovery.png') })
  await dialog.getByLabel('全体成员可用').check()
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  const saved = service.resources().find(r => r.name === '智谱 Coding')
  assert.deepEqual(saved.config.models.map(m => m.id), ['glm-5.3', 'glm-5.3-flash'])
  await page.locator('tr').filter({ hasText: '智谱 Coding' }).getByRole('button', { name: '编辑', exact: true }).click()
  assert.equal(await dialog.getByLabel('上下文窗口 glm-5.3', { exact: true }).inputValue(), '1000000')
  assert.equal(await dialog.getByLabel('上下文窗口 glm-5.3-flash', { exact: true }).inputValue(), '128000')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await admin.close()

  const profiles = new NextProfiles(home); profiles.ensure('desktop'); profiles.setFeatures('desktop', { market: false, remoteControl: false })
  profiles.finishOnboarding('desktop'); profiles.dismissAccountSetup('desktop')
  const workspace = join(home, 'model-selection-workspace'); mkdirSync(workspace)
  host = new DesktopHostProcess(process.execPath, directory, profiles.directory('desktop'), undefined,
    { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }, undefined, undefined, undefined, join(directory, 'lib/host.js'))
  const ready = await host.start(), origin = new URL(ready.url).origin, cookie = await authenticateWebHost(ready.url), separator = cookie.indexOf('=')
  const login = await fetch(origin + '/api/menta-team', { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login', serverUrl, username: 'owner', password }) })
  assert.equal(login.status, 200); assert.equal((await login.json()).signedIn, true)
  const web = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
  const document = await (await serveWebDocument(new Request('dsh-app://app/'), web)).text()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' })
  await context.grantPermissions(['local-network-access'], { origin })
  await context.addCookies([{ url: origin, name: cookie.slice(0, separator), value: cookie.slice(separator + 1) }])
  await context.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: document }))
  await context.exposeFunction('__boot', async () => ({ injections: await host.collectInjections(), streamBaseUrl: origin }))
  await context.addInitScript(path => {
    globalThis.dshDesktop = { protocolVersion: 1 }
    globalThis.dshDesktopBoot = { ready: () => globalThis.__boot(), failed: message => console.error(message) }
    globalThis.__DSH_DIRECTORY_PICKER__ = { pick: async () => path }
  }, workspace)
  page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
  await page.goto(origin)
  const workspacePicker = page.getByRole('button', { name: /^(选择工作区|Select workspace)$/ })
  await workspacePicker.waitFor({ timeout: 60_000 })
  const welcome = page.getByRole('button', { name: /^(继续|Continue)$/ })
  if (await welcome.isVisible()) await welcome.click()
  // Model selection belongs to a session. Adopt a fixture workspace instead of relying on
  // a machine's existing default workspace to create the initial blank session.
  await workspacePicker.click()
  const createProject = page.getByRole('dialog', { name: /^(创建项目|Create project)$/ })
  const addWorkspace = page.getByRole('menuitem', { name: /添加工作区|Add workspace/ })
  await createProject.or(addWorkspace).waitFor()
  if (await addWorkspace.isVisible()) await addWorkspace.click()
  await createProject.getByRole('button', { name: /^(选择文件夹|Choose folder)$/ }).click()
  await createProject.getByLabel(/^(项目名称|Project name)$/).fill('Model selection fixture')
  await createProject.getByRole('button', { name: /^(创建项目|Create project)$/ }).click()
  await createProject.waitFor({ state: 'hidden' })
  await page.locator('.mentaModelTrigger').waitFor({ timeout: 60_000 })
  await page.locator('.mentaModelTrigger').click()
  const picker = page.locator('.mentaModelPicker')
  await picker.locator('.mentaModelProviders button').filter({ hasText: 'DeepSeek' }).click()
  assert.equal(await picker.locator('.mentaModelOptions button').count(), 2)
  assert.equal(await picker.locator('.mentaModelOptions').getByText('glm-test').count(), 0)
  await page.screenshot({ path: join(shots, 'client-providers.png') })
  await picker.getByRole('button', { name: 'deepseek-one', exact: true }).click()
  await picker.waitFor({ state: 'hidden' })
  assert.match(await page.locator('.mentaModelTrigger').innerText(), /deepseek-one/)
  await page.locator('.mentaModelTrigger').click()
  await picker.locator('.mentaModelProviders').getByRole('button', { name: '智谱 团队', exact: true }).click()
  assert.equal(await picker.locator('.mentaModelOptions button').count(), 1)
  await picker.getByRole('button', { name: 'glm-test', exact: true }).click()
  await picker.waitFor({ state: 'hidden' })
  assert.match(await page.locator('.mentaModelTrigger').innerText(), /glm-test/)
  await page.locator('.mentaModelTrigger').click()
  await picker.locator('.mentaModelProviders button').filter({ hasText: '智谱 Coding' }).click()
  assert.equal(await picker.locator('.mentaModelOptions button').count(), 2)
  for (const id of ['glm-5.3', 'glm-5.3-flash']) {
    await picker.getByRole('button', { name: id, exact: true }).click()
    await picker.waitFor({ state: 'hidden' })
    assert.match(await page.locator('.mentaModelTrigger').innerText(), new RegExp(id.replaceAll('.', '\\.')))
    assert.equal(await page.locator('.mentaModelTrigger .mentaTeamIcon').count(), 1)
    assert.equal(await page.locator('.mentaModelTrigger .mentaTeamIcon').evaluate(el => getComputedStyle(el).color), 'rgb(59, 130, 246)')
    await page.locator('.mentaModelTrigger').click()
    assert.equal(await picker.getByRole('button', { name: id, exact: true }).getAttribute('aria-pressed'), 'true')
  }
  await page.screenshot({ path: join(shots, 'client-multiple-models.png') })
  await page.keyboard.press('Escape'); await picker.waitFor({ state: 'hidden' })
  await page.reload(); await page.locator('.mentaModelTrigger').waitFor()
  assert.match(await page.locator('.mentaModelTrigger').innerText(), /glm-5.3-flash/)
  await page.locator('.mentaModelTrigger').click()
  await page.keyboard.press('Escape'); await picker.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.mentaModelTrigger').evaluate(el => el === document.activeElement), true)
  assert.deepEqual(errors, [])
  await context.close()
  console.log('team-models UI passed: multi-model discovery/save/reopen, API/default/manual capacities, real IDs, team icon, persisted model switching, Escape/focus; screenshots: output/playwright/team-models')
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: join(shots, 'failure.png') }).catch(() => {})
    const body = await page.locator('body').innerText().catch(() => '')
    writeFileSync(join(shots, 'failure.txt'), body); console.error('Model smoke UI at failure:', body.slice(0, 6000))
  }
  throw error
} finally {
  await browser?.close(); await host?.stop().catch(() => {})
  await new Promise(r => backend.close(r)); await new Promise(r => upstream.close(r)); db.close(); rmSync(home, { recursive: true, force: true })
}
