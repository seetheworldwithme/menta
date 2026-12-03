import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkIconResources, iconSourceDigest, LINUX_ICON_SIZES } from './export-app-icons.mjs'

const recordFor = directory => JSON.stringify({
  source: 'app-icon.png', sourceSha256: iconSourceDigest(join(directory, 'app-icon.png')),
  outputs: Object.fromEntries(readFileSyncNames(directory).map(name => [name, createHash('sha256').update(readFileSync(join(directory, name))).digest('hex')])),
})

function readFileSyncNames(directory) {
  const names = ['app-icon.png', 'app-icon-mac.png', 'app-icon.icns', 'app-icon.ico']
  if (existsSync(join(directory, 'icons'))) {
    for (const size of LINUX_ICON_SIZES) names.push(`icons/${size}x${size}.png`)
  }
  return names
}

test('resource checks reject edited artwork, edited exports and missing exports without Xcode', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-icons-'))
  const names = ['app-icon.png', 'app-icon-mac.png', 'app-icon.icns', 'app-icon.ico']
  for (const name of names) writeFileSync(join(directory, name), name)
  writeFileSync(join(directory, 'app-icon.resources.json'), recordFor(directory))
  try {
    assert.doesNotThrow(() => checkIconResources(directory))
    writeFileSync(join(directory, 'app-icon.png'), 'edited artwork')
    assert.throws(() => checkIconResources(directory), /resources are stale/)
    writeFileSync(join(directory, 'app-icon.png'), 'app-icon.png')
    writeFileSync(join(directory, 'app-icon.ico'), 'old icon')
    assert.throws(() => checkIconResources(directory), /resources are stale/)
    writeFileSync(join(directory, 'app-icon.ico'), 'app-icon.ico')
    rmSync(join(directory, 'app-icon.icns'))
    assert.throws(() => checkIconResources(directory), /resources are stale/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Linux resource checks require every hicolor size and reject other sizes that electron-builder would install', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-icons-'))
  mkdirSync(join(directory, 'icons'))
  const names = ['app-icon.png', 'app-icon-mac.png', 'app-icon.icns', 'app-icon.ico', ...LINUX_ICON_SIZES.map(size => `icons/${size}x${size}.png`)]
  for (const name of names) writeFileSync(join(directory, name), name)
  writeFileSync(join(directory, 'app-icon.resources.json'), recordFor(directory))
  try {
    assert.doesNotThrow(() => checkIconResources(directory, { linux: true }))
    writeFileSync(join(directory, 'icons/.DS_Store'), 'Finder metadata')
    assert.doesNotThrow(() => checkIconResources(directory, { linux: true }))
    writeFileSync(join(directory, 'icons/1024x1024.png'), 'a size the hicolor theme does not declare')
    assert.throws(() => checkIconResources(directory, { linux: true }), /resources are stale/)
    rmSync(join(directory, 'icons/1024x1024.png'))
    rmSync(join(directory, 'icons/22x22.png'))
    assert.throws(() => checkIconResources(directory, { linux: true }), /resources are stale/)
    // Channels without a Linux set keep their committed resources outside the record.
    assert.doesNotThrow(() => checkIconResources(directory))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
