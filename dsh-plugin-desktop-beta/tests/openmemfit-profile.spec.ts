import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { composeEntries } from '@deepseek-ai/dsh-app-boot'
import { loadNextProfile, NEXT_PACKAGE, NextProfiles, readNextProfilePatches } from '../src/profiles.ts'
import { NextUpdates } from '../src/updates.ts'
import { updateAction, updateLabel } from '../src/update-state.ts'

it('composes the complete shipped UI in a fresh Profile without installing or rewriting its plugin manifest', () => {
  const home = mkdtempSync(join(tmpdir(), 'openmemfit-clean-profile-'))
  try {
    const manager = new NextProfiles(home)
    const dir = manager.ensure('desktop')
    const before = readFileSync(join(dir, 'package.json'), 'utf8')
    const profile = loadNextProfile(dir, home)
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(before)
    const require = createRequire(NEXT_PACKAGE)
    for (const name of ['@michengai/dsh-codex-ui', '@michengai/dsh-skills-manager', '@michengai/dsh-archive-manager']) {
      const layers = profile.layers.filter(layer => layer.packageName === name)
      expect(layers, name).toHaveLength(1)
      expect(join(layers[0]!.packageDir, 'package.json')).toBe(require.resolve(`${name}/package.json`))
    }
    const rows = composeEntries([readNextProfilePatches(dir, home, [])])
    expect(rows.find(row => row.id === 'ui-brand-official')?.disabled).toBe(true)
    expect(rows.find(row => row.id === 'codex-ui-sidebar')?.disabled).not.toBe(true)
    expect(rows.find(row => row.id === 'ui-theme')?.config).toMatchObject({ codeFontSize: 12 })
  } finally { rmSync(home, { recursive: true, force: true }) }
})

it('an OpenMemfit preview never queries or downloads a DSH Desktop release', async () => {
  const request = vi.fn()
  const home = mkdtempSync(join(tmpdir(), 'openmemfit-no-vendor-update-'))
  try {
    const updates = new NextUpdates({ enabled: false, version: '2.0.22-beta.1', platform: 'darwin', packaged: true, userData: home,
      request, artifactRequest: vi.fn(), changed() {}, log() {}, prepare: vi.fn(), install: vi.fn() })
    updates.start()
    await updates.check()
    await updates.download()
    expect(request).not.toHaveBeenCalled()
    expect(updateAction(updates.snapshot())).toBeUndefined()
    expect(updateLabel(updates.snapshot(), 'zh')).toContain('OpenMemfit')
    updates.dispose()
  } finally { rmSync(home, { recursive: true, force: true }) }
})
