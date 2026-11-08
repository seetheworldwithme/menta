/** Check actual rendered geometry with Desktop's platform marker, which ordinary Web smokes omit. */
import assert from 'node:assert/strict'
import { join } from 'node:path'

export async function verifySettingsLayout(page, screenshots) {
  const original = await page.evaluate(() => ({ platform: document.documentElement.getAttribute('data-platform'), fullscreen: document.documentElement.getAttribute('data-fullscreen') }))
  const viewport = page.viewportSize()
  const settings = page.locator('[data-shortcut-modal="settings"]')
  const measure = () => settings.evaluate(panel => {
    const title = panel.querySelector('.dcu-settings-nav-header-top').getBoundingClientRect()
    const search = panel.querySelector('.dcu-settings-search-wrapper').getBoundingClientRect()
    const group = panel.querySelector('.dcu-settings-nav-group-header').getBoundingClientRect()
    const nav = panel.querySelector('nav').getBoundingClientRect()
    return { titleTop: title.top, titleBottom: title.bottom, searchBottom: search.bottom, groupTop: group.top, navTop: nav.top }
  })
  try {
    for (const platform of ['darwin', 'win32', 'linux']) {
      await page.evaluate(platform => {
        document.documentElement.dataset.platform = platform
        document.documentElement.removeAttribute('data-fullscreen')
      }, platform)
      const bounds = await measure()
      if (platform === 'darwin') assert.ok(bounds.titleTop >= 40, `Settings title must clear macOS controls: ${JSON.stringify(bounds)}`)
      assert.ok(bounds.groupTop - bounds.searchBottom <= 28, `Search and first navigation group must stay compact: ${JSON.stringify({ platform, ...bounds })}`)
      assert.ok(bounds.groupTop >= bounds.searchBottom, 'Navigation must not overlap search')
      await page.screenshot({ path: join(screenshots, `settings-layout-${platform}.png`) })
    }
    await page.evaluate(() => {
      document.documentElement.dataset.platform = 'darwin'
      document.documentElement.setAttribute('data-fullscreen', '')
    })
    assert.ok((await measure()).titleTop < 40, 'Fullscreen must release the native-controls clearance')
    await page.setViewportSize({ width: 700, height: 640 })
    await page.evaluate(() => document.documentElement.removeAttribute('data-fullscreen'))
    const compact = await settings.locator('.dcu-settings-back-btn').boundingBox()
    assert.ok(compact.y >= 40, 'The narrow settings back button must also clear native controls')
    await page.screenshot({ path: join(screenshots, 'settings-layout-narrow-mac.png') })
    console.log('Settings geometry passed: macOS control clearance, compact search/menu spacing, fullscreen and narrow window.')
  } finally {
    await page.setViewportSize(viewport)
    await page.evaluate(original => {
      for (const [attribute, value] of [['data-platform', original.platform], ['data-fullscreen', original.fullscreen]]) {
        if (value === null) document.documentElement.removeAttribute(attribute)
        else document.documentElement.setAttribute(attribute, value)
      }
    }, original)
  }
}
