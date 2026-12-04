import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { composeEntries } from '@deepseek-ai/dsh-app-boot'
import { MENTA_EXPLORATION_PACKAGE, loadNextProfile, NEXT_PACKAGE, NextProfiles, readNextProfilePatches } from '../src/profiles.ts'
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
    for (const name of ['@michengai/dsh-codex-ui', '@michengai/dsh-skills-manager', '@michengai/dsh-archive-manager', 'dsh-browser-playwright-codex', '@fooxe/dsh-memory', '@guowenzhang/dsh-mcp-manager', 'dsh-usage-guard', MENTA_EXPLORATION_PACKAGE]) {
      expect(manifest.dsh.profile.bundles).toContain(name)
      const layers = profile.layers.filter(layer => layer.packageName === name)
      expect(layers, name).toHaveLength(1)
      expect(realpathSync(join(layers[0]!.packageDir, 'package.json'))).toBe(realpathSync(require.resolve(`${name}/package.json`)))
    }
    const rows = composeEntries([readNextProfilePatches(dir, home, [])])
    expect(rows.find(row => row.id === 'ui-brand-official')?.disabled).toBe(true)
    expect(rows.find(row => row.id === 'codex-ui-sidebar')?.disabled).not.toBe(true)
    expect(rows.find(row => row.id === 'ui-theme')?.config).toMatchObject({ codeFontSize: 12 })
    expect(rows.find(row => row.id === 'menta-exploration')?.name).toBe(MENTA_EXPLORATION_PACKAGE)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

it('restores the shipped workbench to an existing LocalBuddy Profile once and respects later removal', () => {
  const home = mkdtempSync(join(tmpdir(), 'menta-workbench-default-'))
  try {
    const manager = new NextProfiles(home)
    const dir = manager.ensure('desktop')
    const file = join(dir, 'package.json')
    const before = JSON.parse(readFileSync(file, 'utf8'))
    delete before.dsh.mentaWorkbench
    before.dsh.profile.bundles = before.dsh.profile.bundles.filter((name: string) => name !== MENTA_EXPLORATION_PACKAGE)
    before.custom = 'preserved'
    writeFileSync(file, JSON.stringify(before))
    manager.ensure('desktop')
    const restored = JSON.parse(readFileSync(file, 'utf8'))
    expect(restored.custom).toBe('preserved')
    expect(restored.dsh.profile.bundles.filter((name: string) => name === MENTA_EXPLORATION_PACKAGE)).toHaveLength(1)
    restored.dsh.profile.bundles = restored.dsh.profile.bundles.filter((name: string) => name !== MENTA_EXPLORATION_PACKAGE)
    writeFileSync(file, JSON.stringify(restored))
    const removed = readFileSync(file, 'utf8')
    manager.ensure('desktop')
    expect(readFileSync(file, 'utf8')).toBe(removed)
    expect(loadNextProfile(dir, home).layers.some(layer => layer.packageName === MENTA_EXPLORATION_PACKAGE)).toBe(false)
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

it('an LocalBuddy preview never queries or downloads a LocalBuddy release', async () => {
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
    expect(updateLabel(updates.snapshot(), 'zh')).toContain('LocalBuddy')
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

it('ships the knowledge base once and respects later removal', () => {
  const home = mkdtempSync(join(tmpdir(), 'menta-knowledge-base-'))
  try {
    const manager = new NextProfiles(home)
    const dir = manager.ensure('desktop')
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dsh.knowledgeBundle).toBe(1)
    expect(loadNextProfile(dir, home).layers.some(layer => layer.packageName === 'dsh-knowledge-base')).toBe(true)
    // The bundle's own patch resolves into concrete plugin rows: Host tools plus the Web console.
    const knowledgeRows = composeEntries([readNextProfilePatches(dir, home, [])]).filter(row => row.name === 'dsh-knowledge-base' || row.name === 'dsh-knowledge-base/web')
    expect(knowledgeRows.map(row => row.id)).toEqual(['knowledge-base', 'knowledge-base-web'])
    // An explicit removal by the official manager stays authoritative on later launches.
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter((name: string) => name !== 'dsh-knowledge-base')
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
    const removed = readFileSync(join(dir, 'package.json'), 'utf8')
    manager.ensure('desktop')
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(removed)
    expect(loadNextProfile(dir, home).layers.some(layer => layer.packageName === 'dsh-knowledge-base')).toBe(false)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
