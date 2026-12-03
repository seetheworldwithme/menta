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
      assert.equal(await page.title(), 'LocalBuddy')
      const text = await page.locator('body').innerText()
      assert.match(text, /LocalBuddy/)
      assert.doesNotMatch(text, /OpenMemfit|DeepSeek Harness|(?<![\w@/.-])DSH(?![\w/-]|\.[\w])/)
    }
    await page.goto(origin)
    await page.locator('.openmemfitAccount').getByRole('button', { name: '登录团队', exact: true }).waitFor()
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
    assert.equal(await settings.locator('nav').getByRole('button', { name: 'Codex UI', exact: true }).count(), 0)
    await settings.locator('nav').getByRole('button', { name: language === 'zh' ? '关于 LocalBuddy' : 'About LocalBuddy', exact: true }).click()
    await page.locator('.mentaProductInfo').waitFor()
    const product = page.locator('.mentaProductInfo')
    assert.match(await product.innerText(), language === 'zh' ? /面向团队的 AI 智能体工作台/ : /AI agent workspace for teams/)
    assert.equal(await product.locator('a[href*="github.com"]').count(), 0)
    assert.equal(await product.locator('button').filter({ hasText: /GitHub|检查更新|Check for updates/ }).count(), 0)
    await page.screenshot({ path: join(screenshots, `about-${language}.png`) })
    await product.locator('summary').filter({ hasText: language === 'zh' ? '界面偏好' : 'Interface preferences' }).click()
    await product.locator('.dcu-theme-settings').waitFor()
    await product.locator('.dcu-composer-settings').waitFor()
    await product.locator('summary').filter({ hasText: language === 'zh' ? '第三方软件声明' : 'Third-party software notices' }).click()
    assert.match(await product.innerText(), /DeepSeek Harness · MichengAI\/dsh-codex-ui/)
    await settings.locator('nav').getByRole('button', { name: language === 'zh' ? '外观' : 'Appearance', exact: true }).click()
    await branded()
    await settings.getByRole('button', { name: language === 'zh' ? '关闭' : 'Close', exact: true }).click()
    await workbench.click()
    await page.locator('.axApp').waitFor()
    await page.getByText(language === 'zh' ? '暂无任务。新建研判后可开始探索。' : 'No tasks yet. Create a task to start exploring.', { exact: true }).waitFor()
    assert.equal(await page.locator('.axErrorBanner').count(), 0, 'Workbench reads the real Host without an error')
    await page.screenshot({ path: join(screenshots, `workbench-${language}.png`) })
    assert.deepEqual(errors, [])
    await context.close()
  }
  await verifyNativePresentation(browser)
  console.log('Menta rendered branding passed: Chinese/English, light/dark, home, settings, product information, preferences, attribution, workbench, native onboarding and local recovery diagnostics; no model requests.')
} finally {
  await browser?.close()
  await host.stop().catch(() => {})
  rmSync(home, { recursive: true, force: true })
}

/** Exercise the built native pages without opening Electron or touching user profiles. */
async function verifyNativePresentation(browser) {
  for (const locale of ['zh', 'en']) {
    const context = await browser.newContext({ viewport: { width: 1180, height: 800 }, reducedMotion: 'reduce' })
    const commands = [], errors = []
    await context.exposeFunction('__nativeCommand', command => { commands.push(command) })
    await context.addInitScript(() => {
      window.desktopNext = {
        state: async () => ({ selected: 'desktop', profiles: ['desktop'], unavailableProfiles: [],
          features: { market: false, remoteControl: false }, preferences: { browserAccess: false, networkExposure: 'loopback' },
          phase: 'starting', busy: false, failure: '', safeMode: false, onboarding: true, onboardingComputerUse: false,
          home: '/temporary/menta', logs: '', platform: 'darwin' }),
        command: value => globalThis.__nativeCommand(value),
      }
    })
    await context.route('http://menta-native.test/**', async route => {
      const response = await serveWebDocument(new Request(route.request().url()), join(directory, 'lib/native-ui'), false)
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
    })
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`http://menta-native.test/?locale=${locale}&platform=darwin&frame=true#onboarding`)
    for (let step = 0; step < 6; step++) {
      const slide = page.locator(`[data-page="${step}"]`)
      await slide.waitFor()
      assert.doesNotMatch(await slide.innerText(), /DSH|社区|community|Agents Anywhere|更多可能|Keep going/i)
      assert.equal(await slide.locator('img').count(), 0, 'No upstream promotional device screenshots')
      if ([0, 1, 2].includes(step)) await page.screenshot({ path: join(screenshots, `onboarding-${step}-${locale}.png`) })
      if (step < 5) await page.getByRole('button', { name: locale === 'zh' ? '下一步' : 'Continue', exact: true }).click()
      else await page.getByRole('button', { name: locale === 'zh' ? '完成并开始' : 'Finish and start', exact: true }).click()
    }
    assert.deepEqual(commands, [{ type: 'onboarding-complete', profile: 'desktop', browserAccess: false,
      networkExposure: 'loopback', computerUse: false, features: { market: false, dshMarket: false, remoteControl: false } }])
    await page.goto(`http://menta-native.test/?locale=${locale}&platform=darwin&frame=true#recovery`)
    await page.locator('[data-recovery-support-action]').click()
    assert.equal(await page.getByRole('tab', { name: locale === 'zh' ? '诊断' : 'Diagnostics', exact: true }).getAttribute('aria-selected'), 'true')
    assert.equal(await page.locator('a[href*="github.com"]').count(), 0)
    assert.equal(commands.length, 1, 'Viewing diagnostics does not upload data or run a native command')
    await page.screenshot({ path: join(screenshots, `recovery-${locale}.png`) })
    assert.deepEqual(errors, [])
    await context.close()
  }
}
