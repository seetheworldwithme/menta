import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const root = resolve(import.meta.dirname, '..')
const variants = [
  ['dsh-plugin-desktop', 'Menta', 'menta'],
  ['dsh-plugin-desktop-beta', 'Menta Beta', 'menta-beta'],
  ['dsh-desktop-next', 'Menta Next', 'menta-next'],
]

for (const [directory, product, executable] of variants) {
  const require = createRequire(join(root, directory, 'package.json'))
  test(`${product}: native identity, installer names and privacy copy use the product brand`, () => {
    const manifest = JSON.parse(readFileSync(join(root, directory, 'package.json'), 'utf8'))
    const { build } = manifest
    assert.equal(build.productName, product)
    assert.match(build.appId, /^com\.megavector\.menta\.desktop(?:\.(?:beta|next))?$/)
    assert.equal(build.linux.executableName, executable)
    assert.equal(build.deb.packageName, executable)
    assert.equal(manifest.desktopName, `${executable}.desktop`)
    assert.doesNotMatch(JSON.stringify(build), /OpenMemfit|DSH[- ]Desktop|DSH-NEXT|dsh-desktop@deepseek/)
    for (const language of ['en', 'zh']) {
      const metadata = JSON.parse(readFileSync(join(root, directory, 'locale', `${language}.json`), 'utf8'))
      assert.equal(metadata.meta.title, product)
    }
  })

  test(`${product}: installed locale runtime brands templates and retains interpolated content`, () => {
    let module
    const localeEntry = require.resolve('@deepseek-ai/dsh-client-locale/client')
    runInNewContext(readFileSync(localeEntry, 'utf8'), {
      window: { __ModuleLoader__: { load(value) { module = value } } },
      navigator: { languages: ['en'], language: 'en' }, console,
    })
    const { LocaleRuntime } = module.factory(() => ({}))
    const locale = new LocaleRuntime({ emit() {} })
    locale.register('menta-brand-test', {
      en: { greeting: 'Open DSH Desktop for {title}', sentence: 'Restart DSH.', api: 'DSH_HOME @deepseek-ai/dsh dsh-plugin-desktop' },
      zh: { greeting: '打开 OpenMemfit，{title}', sentence: 'Restart DSH.', api: 'DSH_HOME @deepseek-ai/dsh dsh-plugin-desktop' },
    })
    const translate = locale.bind('menta-brand-test')
    const userTitle = 'My OpenMemfit / DSH Desktop / DeepSeek Harness project'
    assert.equal(translate('greeting', { title: userTitle }), `Open Menta for ${userTitle}`)
    assert.equal(translate('sentence'), 'Restart Menta.')
    assert.equal(translate('api'), 'DSH_HOME @deepseek-ai/dsh dsh-plugin-desktop')
    assert.equal(locale.resolveText('DeepSeek Harness'), 'Menta')
    locale.setLocale('zh')
    assert.equal(translate('greeting', { title: userTitle }), `打开 Menta，${userTitle}`)
    assert.equal(locale.resolveText({ en: 'DSH', zh: 'OpenMemfit' }), 'Menta')
  })

  test(`${product}: browser launch document, web app name and icons are branded before boot`, () => {
    const directory = dirname(require.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
    const html = readFileSync(join(directory, 'index.html'), 'utf8')
    assert.match(html, /<title>Menta<\/title>/)
    assert.match(html, /apple-mobile-web-app-title" content="Menta"/)
    const manifest = JSON.parse(readFileSync(join(directory, 'manifest.webmanifest'), 'utf8'))
    assert.equal(manifest.name, 'Menta')
    assert.equal(manifest.short_name, 'Menta')
    assert.equal(manifest.icons[0].src, 'favicon.svg')
  })
}

test('desktop-owned source contains no previous product display names', () => {
  const violations = []
  function visit(path) {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const file = join(path, entry.name)
      if (entry.isDirectory()) visit(file)
      else if (/\.(?:tsx?|html)$/u.test(entry.name)
        && /OpenMemfit|DSH Desktop|DSH NEXT|DSH-NEXT|DeepSeek Harness/u.test(readFileSync(file, 'utf8'))) violations.push(file)
    }
  }
  for (const [directory] of variants) visit(join(root, directory, 'src'))
  assert.deepEqual(violations, [])
})

test('the shipped exploration workbench uses Menta package, panel, service and tool identities', () => {
  const directory = join(root, 'menta-plugin-exploration')
  const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  assert.equal(manifest.name, 'menta-plugin-exploration')
  const host = readFileSync(join(directory, 'lib/index.js'), 'utf8')
  const client = readFileSync(join(directory, 'lib/client.js'), 'utf8')
  assert.doesNotMatch(host, /artex/i)
  assert.doesNotMatch(client, /artex/i)
  assert.match(host, /menta_workbench/)
  assert.match(host, /menta_exploration/)
  assert.match(host, /menta-exploration\/action/)
  assert.match(client, /menta-plugin-exploration/)
  for (const [folder] of variants.slice(1)) {
    const desktop = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'))
    assert.equal(desktop.dependencies[manifest.name], manifest.version)
    assert.ok(desktop.dsh.optionalBundles.includes(manifest.name))
  }
})
