import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    const manifest = JSON.parse(before)
    expect(manifest.dsh.openmemfitBundles).toBe(2)
    const profile = loadNextProfile(dir, home)
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(before)
    const require = createRequire(NEXT_PACKAGE)
    for (const name of ['@michengai/dsh-codex-ui', '@michengai/dsh-skills-manager', '@michengai/dsh-archive-manager', 'dsh-browser-playwright-codex', '@fooxe/dsh-memory', '@guowenzhang/dsh-mcp-manager', 'dsh-usage-guard']) {
      expect(manifest.dsh.profile.bundles).toContain(name)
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

it('migrates the first preview once and preserves a disabled bundle through startup and HMR reads', () => {
  const home = mkdtempSync(join(tmpdir(), 'openmemfit-selection-'))
  try {
    const manager = new NextProfiles(home)
    const dir = manager.ensure('desktop')
    const file = join(dir, 'package.json')
    const read = () => JSON.parse(readFileSync(file, 'utf8'))
    const legacy = read()
    delete legacy.dsh.openmemfitBundles
    legacy.dsh.profile.bundles = legacy.dsh.profile.bundles.filter((name: string) => !name.startsWith('@michengai/'))
    writeFileSync(file, JSON.stringify(legacy))
    manager.ensure('desktop')
    expect(read().dsh.profile.bundles).toContain('@michengai/dsh-archive-manager')
    const disabled = read()
    disabled.dsh.profile.bundles = disabled.dsh.profile.bundles.filter((name: string) => name !== '@michengai/dsh-archive-manager')
    writeFileSync(file, JSON.stringify(disabled))
    const saved = readFileSync(file, 'utf8')
    const profile = loadNextProfile(dir, home)
    expect(readFileSync(file, 'utf8')).toBe(saved)
    expect(profile.layers.some(layer => layer.packageName === '@michengai/dsh-archive-manager')).toBe(false)
    expect(profile.layers.some(layer => layer.packageName === '@michengai/dsh-codex-ui')).toBe(true)
    // The manager calls this path when it applies a toggle without restarting the Host.
    expect(JSON.stringify(readNextProfilePatches(dir, home, []))).not.toContain('dsh-archive-manager')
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

it('upgrades preview two without re-enabling an Archive bundle the user disabled', () => {
  const home = mkdtempSync(join(tmpdir(), 'openmemfit-capability-upgrade-'))
  try {
    const manager = new NextProfiles(home)
    const dir = manager.ensure('desktop')
    const file = join(dir, 'package.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    manifest.dsh.openmemfitBundles = 1
    manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter((name: string) => name !== '@michengai/dsh-archive-manager' && !['dsh-browser-playwright-codex', '@fooxe/dsh-memory', '@guowenzhang/dsh-mcp-manager', 'dsh-usage-guard'].includes(name))
    writeFileSync(file, JSON.stringify(manifest))
    manager.ensure('desktop')
    const upgraded = JSON.parse(readFileSync(file, 'utf8'))
    expect(upgraded.dsh.openmemfitBundles).toBe(2)
    expect(upgraded.dsh.profile.bundles).not.toContain('@michengai/dsh-archive-manager')
    for (const name of ['dsh-browser-playwright-codex', '@fooxe/dsh-memory', '@guowenzhang/dsh-mcp-manager', 'dsh-usage-guard']) expect(upgraded.dsh.profile.bundles).toContain(name)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
