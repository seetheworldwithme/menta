import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { loadProfileDirectory, composeEntries } from '@deepseek-ai/dsh-app-boot'

test('Web composes the shipped Menta interface and managers using the same corrected UI as Beta', () => {
  const anchor = fileURLToPath(new URL('../package.json', import.meta.url))
  const require = createRequire(anchor)
  const template = JSON.parse(readFileSync(new URL('../runtime-profile.json', import.meta.url), 'utf8'))
  const desktop = JSON.parse(readFileSync(new URL('../../dsh-plugin-desktop-beta/package.json', import.meta.url), 'utf8'))
  const web = JSON.parse(readFileSync(anchor, 'utf8'))
  assert.equal(web.dependencies['@michengai/dsh-codex-ui'], desktop.dependencies['@michengai/dsh-codex-ui'])
  const dir = mkdtempSync(join(tmpdir(), 'menta-web-presentation-'))
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify(template))
    mkdirSync(join(dir, 'node_modules'))
    symlinkSync(resolve(anchor, '..'), join(dir, 'node_modules/menta-web'), 'junction')
    const profile = loadProfileDirectory('menta-web', dir, anchor)
    assert.deepEqual(profile.skippedBundles, [])
    const rows = composeEntries(profile.layers.map(layer => layer.patches))
    for (const id of ['codex-ui', 'codex-ui-sidebar', 'codex-ui-composer', 'codex-ui-settings-skin', 'skills-manager', 'menta-web-team']) {
      const row = rows.find(row => row.id === id)
      assert.ok(row, id + ' must be present')
      assert.notEqual(row.disabled, true, id + ' must be enabled')
    }
    assert.equal(rows.find(row => row.id === 'ui-brand-official')?.disabled, true)
    assert.equal(rows.find(row => row.id === 'ui-theme')?.config?.codeFontSize, 12)
    const ui = profile.layers.find(layer => layer.packageName === '@michengai/dsh-codex-ui')!
    assert.equal(resolve(ui.packageDir, 'package.json'), require.resolve('@michengai/dsh-codex-ui/package.json'))
  } finally { rmSync(dir, { recursive:true, force:true }) }
})
