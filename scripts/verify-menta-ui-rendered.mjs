/** Real Host + published frontend, disposable data, no model calls or Electron launch. */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const repository = resolve(import.meta.dirname, '..')
const directory = join(repository, 'dsh-plugin-desktop-beta')
const require = createRequire(join(directory, 'package.json'))
const { chromium } = require('playwright')
const { DesktopHostProcess } = await import(pathToFileURL(join(directory, 'lib/host-process.js')))
const { NextProfiles } = await import(pathToFileURL(join(directory, 'lib/profiles.js')))
const { authenticateWebHost, serveWebDocument } = await import(pathToFileURL(join(directory, 'lib/web-document.js')))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'menta-branding-')))
const screenshots = join(directory, '.desktop-next/verification/branding')
mkdirSync(screenshots, { recursive: true })
const profiles = new NextProfiles(home)
profiles.ensure('desktop')
profiles.setFeatures('desktop', { market: false, remoteControl: false })
writeFileSync(join(profiles.directory('desktop'), 'onboarding.json'), '{"done":true}')
const host = new DesktopHostProcess(process.execPath, directory, profiles.directory('desktop'), undefined,
  { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' }, undefined, undefined, undefined, join(directory, 'lib/host.js'))
let browser
try {
  const ready = await host.start()
  const origin = new URL(ready.url).origin
  const cookie = await authenticateWebHost(ready.url), separator = cookie.indexOf('=')
  const web = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
  const document = await (await serveWebDocument(new Request('dsh-app://app/'), web)).text()
  browser = await chromium.launch({ headless: true })
  for (const language of ['zh', 'en']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: language === 'zh' ? 'zh-CN' : 'en-US' })
    await context.grantPermissions(['local-network-access'], { origin })
    await context.addCookies([{ url: origin, name: cookie.slice(0, separator), value: cookie.slice(separator + 1) }])
    await context.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: document }))
    await context.exposeFunction('__boot', async () => ({ injections: await host.collectInjections(), streamBaseUrl: origin }))
    await context.addInitScript(() => {
      globalThis.dshDesktop = { protocolVersion: 1 }
      globalThis.dshDesktopBoot = { ready: () => globalThis.__boot(), failed: message => console.error(message) }
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const branded = async () => {
      assert.equal(await page.title(), 'Menta')
      const text = await page.locator('body').innerText()
      assert.match(text, /Menta/)
      assert.doesNotMatch(text, /OpenMemfit|DeepSeek Harness|(?<![\w@/.-])DSH(?![\w/-]|\.[\w])/)
    }
    await page.goto(origin)
    await page.locator('.openmemfitAccount').getByRole('button', { name: language === 'zh' ? '登录' : 'Sign in', exact: true }).waitFor()
    const workbench = page.getByRole('button', { name: language === 'zh' ? '探索工作台' : 'Exploration workbench', exact: true })
    await workbench.waitFor()
    const market = page.getByRole('button', { name: language === 'zh' ? '插件市场' : 'Plugin marketplace', exact: true })
    const [marketBounds, workbenchBounds] = await Promise.all([market.boundingBox(), workbench.boundingBox()])
    assert.ok(marketBounds && workbenchBounds && workbenchBounds.y > marketBounds.y && workbenchBounds.y - marketBounds.y < 70, 'Shipped workbench follows Plugin marketplace')
    await branded()
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme })
      await page.screenshot({ path: join(screenshots, `home-${language}-${colorScheme}.png`) })
    }
    await page.emulateMedia({ colorScheme: 'light' })
    if (process.argv.includes('--update-docs')) copyFileSync(join(screenshots, `home-${language}-light.png`), join(repository, 'assets', `menta-home-${language}.png`))
    await page.locator('.openmemfitSettingsButton').click()
    const settings = page.locator('[data-shortcut-modal="settings"]')
    await settings.waitFor()
    await branded()
    await page.screenshot({ path: join(screenshots, `settings-${language}.png`) })
    await settings.locator('nav').getByRole('button', { name: language === 'zh' ? '外观' : 'Appearance', exact: true }).click()
    await branded()
    await settings.getByRole('button', { name: language === 'zh' ? '关闭' : 'Close', exact: true }).click()
    await workbench.click()
    await page.locator('.axApp').waitFor()
    await page.getByText(language === 'zh' ? '暂无任务。新建任务后可开始探索。' : 'No tasks yet. Create a task to start exploring.', { exact: true }).waitFor()
    assert.equal(await page.locator('.axErrorBanner').count(), 0, 'Workbench reads the real Host without an error')
    await page.screenshot({ path: join(screenshots, `workbench-${language}.png`) })
    assert.deepEqual(errors, [])
    await context.close()
  }
  console.log('Menta rendered branding passed: Chinese/English, light/dark, home, settings, appearance and shipped workbench; no model requests.')
} finally {
  await browser?.close()
  await host.stop().catch(() => {})
  rmSync(home, { recursive: true, force: true })
}
