import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { privateDirectory } from '../src/private-files.ts'
import { dataDirectoryChange, dataDirectoryLocationFile, dataDirectoryLocationRoot, defaultDataDirectory, LEGACY_DATA_DIRECTORY_NAME, migrateLegacyDataDirectory, readDataDirectory, rememberDataDirectory, sameDirectory, validateDataDirectory } from '../src/data-directory.ts'
import { NextProfiles } from '../src/profiles.ts'

const homes: string[] = []
function home() { const path = mkdtempSync(join(tmpdir(), 'next-data-directory-')); homes.push(path); return path }
afterEach(() => homes.splice(0).forEach(path => rmSync(path, { recursive: true, force: true })))

it('prefers the in-app choice over MENTA_BETA_HOME, which applies only without one, over the shared default', () => {
  const user = home(), locationRoot = home(), variable = home(), selected = home()
  const shared = join(user, '.ai_agent')
  expect(defaultDataDirectory(user)).toBe(shared)
  expect(readDataDirectory(locationRoot, undefined, user)).toEqual({ home: shared, source: 'default', fallback: shared })
  expect(readDataDirectory(locationRoot, variable, user)).toEqual({ home: variable, source: 'environment', fallback: variable })
  writeFileSync(dataDirectoryLocationFile(locationRoot), JSON.stringify({ home: selected }))
  expect(readDataDirectory(locationRoot, variable, user)).toEqual({ home: selected, source: 'desktop', fallback: variable })
  expect(readDataDirectory(locationRoot, undefined, user)).toEqual({ home: selected, source: 'desktop', fallback: shared })
})

it('keeps the choice in one fixed place: a choice file inside the variable directory is no longer read', () => {
  const locationRoot = home(), variable = home(), selected = home()
  expect(dataDirectoryLocationRoot(true, () => join(locationRoot, 'appData'), variable)).toBe(join(locationRoot, 'appData', 'Menta Beta', 'home'))
  expect(dataDirectoryLocationRoot(false, () => { throw new Error('Development keeps its anchor beside the package') }, variable)).toBe(join(variable, '.menta', 'home'))
  writeFileSync(join(variable, 'desktop-next-location.json'), JSON.stringify({ home: selected }))
  expect(readDataDirectory(locationRoot, variable)).toEqual({ home: variable, source: 'environment', fallback: variable })
})

it('reports a malformed choice for recovery and falls back without losing how the fallback was chosen', () => {
  const locationRoot = home(), variable = home()
  writeFileSync(dataDirectoryLocationFile(locationRoot), '{broken')
  expect(readDataDirectory(locationRoot, variable)).toMatchObject({ home: variable, source: 'environment', fallback: variable, error: expect.any(String) })
  writeFileSync(dataDirectoryLocationFile(locationRoot), JSON.stringify({ home: 'relative' }))
  expect(readDataDirectory(locationRoot, variable)).toMatchObject({ home: variable, error: expect.stringContaining('Invalid') })
})

it('flags a launch that leaves the last directory while it still holds Next data or is unreachable', () => {
  const locationRoot = home(), previous = home(), current = home()
  rememberDataDirectory(locationRoot, previous)
  // An empty last directory holds nothing to lose, so there is nothing to ask.
  expect(dataDirectoryChange(locationRoot, current)).toBeUndefined()
  new NextProfiles(previous).ensure('desktop')
  expect(dataDirectoryChange(locationRoot, current)).toEqual({ previous, reachable: true })
  expect(dataDirectoryChange(locationRoot, previous)).toBeUndefined()
  // A recorded directory that is gone now, such as one on a disconnected drive, is still worth asking about.
  rmSync(previous, { recursive: true })
  expect(dataDirectoryChange(locationRoot, current)).toEqual({ previous, reachable: false })
  rememberDataDirectory(locationRoot, current)
  expect(dataDirectoryChange(locationRoot, current)).toBeUndefined()
})

it('answers with the former rule until a launch is recorded, so an upgrade cannot switch directories silently', () => {
  const locationRoot = home(), variable = home(), chosen = home(), former = home()
  // The variable used to move the choice into its own directory.
  writeFileSync(join(variable, 'desktop-next-location.json'), JSON.stringify({ home: former }))
  new NextProfiles(former).ensure('desktop')
  writeFileSync(dataDirectoryLocationFile(locationRoot), JSON.stringify({ home: chosen }))
  const { home: resolved } = readDataDirectory(locationRoot, variable)
  expect(resolved).toBe(chosen)
  expect(dataDirectoryChange(locationRoot, resolved, variable)).toEqual({ previous: former, reachable: true })
  // An unrecorded former directory that cannot be reached is not reported.
  rmSync(former, { recursive: true })
  expect(dataDirectoryChange(locationRoot, resolved, variable)).toBeUndefined()
  // Without the variable, the former rule read the same fixed choice.
  expect(dataDirectoryChange(locationRoot, chosen)).toBeUndefined()
})

it('compares directories through links', () => {
  const directory = home(), other = home()
  expect(sameDirectory(directory, join(directory, '.'))).toBe(true)
  expect(sameDirectory(directory, other)).toBe(false)
  symlinkSync(directory, join(other, 'link'), 'junction')
  expect(sameDirectory(join(other, 'link'), directory)).toBe(true)
})

it('accepts empty or Next directories, rejecting unrelated and nested data directories', () => {
  const original = home(), target = home()
  expect(validateDataDirectory(target, original, original)).toBe(target)
  writeFileSync(join(target, 'unrelated.txt'), 'keep')
  expect(() => validateDataDirectory(target, original, original)).toThrow('empty directory')
  expect(() => validateDataDirectory(join(original, 'nested'), original, original)).toThrow('outside')
  new NextProfiles(target).ensure('desktop')
  expect(validateDataDirectory(target, original, original)).toBe(target)
  expect(validateDataDirectory(original, target, original)).toBe(original)
})

it('renames the legacy default (.localbuddy or .menta-desktop-beta) to .ai_agent once, rewriting records that point at it', () => {
  const user = home(), locationRoot = home(), legacy = join(user, LEGACY_DATA_DIRECTORY_NAME)
  privateDirectory(legacy)
  writeFileSync(join(legacy, 'desktop-next.json'), '{}')
  const choice = dataDirectoryLocationFile(locationRoot), last = join(locationRoot, 'desktop-next-last-home.json')
  writeFileSync(choice, JSON.stringify({ home: legacy }))
  writeFileSync(last, JSON.stringify({ home: legacy }))
  const migration = migrateLegacyDataDirectory(locationRoot, user)
  expect(migration.moved).toBe(true)
  expect(migration.error).toBeUndefined()
  expect(migration.to).toBe(join(user, '.ai_agent'))
  expect(migration.rewritten).toHaveLength(2)
  expect(JSON.parse(readFileSync(choice, 'utf8')).home).toBe(migration.to)
  expect(JSON.parse(readFileSync(last, 'utf8')).home).toBe(migration.to)
  // The renamed directory keeps its contents; the legacy name is gone and migration does not run again.
  expect(migrateLegacyDataDirectory(locationRoot, user).moved).toBe(false)

  // Older `.menta-desktop-beta` also migrates when `.ai_agent` and `.localbuddy` are absent.
  const olderUser = home(), olderLocation = home(), olderLegacy = join(olderUser, '.menta-desktop-beta')
  privateDirectory(olderLegacy)
  writeFileSync(join(olderLegacy, 'desktop-next.json'), '{}')
  const olderMigration = migrateLegacyDataDirectory(olderLocation, olderUser)
  expect(olderMigration.moved).toBe(true)
  expect(olderMigration.from).toBe(olderLegacy)
  expect(olderMigration.to).toBe(join(olderUser, '.ai_agent'))
})

it('leaves the legacy directory alone when the new default already exists or is absent', () => {
  const user = home(), locationRoot = home()
  const legacy = join(user, LEGACY_DATA_DIRECTORY_NAME), existing = join(user, '.ai_agent')
  privateDirectory(legacy)
  writeFileSync(join(legacy, 'desktop-next.json'), '{}')
  privateDirectory(existing)
  const untouched = migrateLegacyDataDirectory(locationRoot, user)
  expect(untouched.moved).toBe(false)
  expect(untouched.error).toBeUndefined()
  expect(readFileSync(join(legacy, 'desktop-next.json'), 'utf8')).toBe('{}')
  const absent = migrateLegacyDataDirectory(locationRoot, home())
  expect(absent.moved).toBe(false)
  expect(absent.error).toBeUndefined()
})

it('does not rewrite records that point at a directory other than the legacy default', () => {
  const user = home(), locationRoot = home(), chosen = home(), legacy = join(user, LEGACY_DATA_DIRECTORY_NAME)
  privateDirectory(legacy)
  writeFileSync(join(legacy, 'desktop-next.json'), '{}')
  const choice = dataDirectoryLocationFile(locationRoot)
  writeFileSync(choice, JSON.stringify({ home: chosen }))
  const migration = migrateLegacyDataDirectory(locationRoot, user)
  expect(migration.moved).toBe(true)
  expect(migration.rewritten).toEqual([])
  expect(JSON.parse(readFileSync(choice, 'utf8')).home).toBe(chosen)
})
