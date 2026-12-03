import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { checkIconResources, iconSourceDigest, LINUX_ICON_SIZES } from './export-app-icons.mjs'

function assertArtworkUpright(actual, expected, size) {
  let uprightError = 0, invertedError = 0
  for (let y = 0; y < size; y++) for (let x = 0; x < size * 4; x++) {
    const index = y * size * 4 + x
    uprightError += Math.abs(actual[index] - expected[index])
    invertedError += Math.abs(actual[index] - expected[(size - 1 - y) * size * 4 + x])
  }
  // libvips/SIMD rounding can differ by a few bytes between Windows and Linux.
  // Keep a tight average error bound and require the upright match to win decisively.
  assert.ok(uprightError / actual.length < 1 && uprightError * 10 < invertedError,
    `${size}px Windows icon has incorrect artwork or orientation (upright=${uprightError}, inverted=${invertedError})`)
}

test('committed Windows DIB frames keep the source artwork upright', async () => {
  const sharp = createRequire(new URL('../dsh-plugin-desktop/package.json', import.meta.url))('sharp')
  const source = new URL('../dsh-plugin-desktop-beta/build/app-icon.png', import.meta.url)
  const ico = readFileSync(new URL('../dsh-plugin-desktop-beta/build/app-icon.ico', import.meta.url))
  for (let index = 0; index < ico.readUInt16LE(4); index++) {
    const entry = 6 + index * 16
    const size = ico[entry] || 256
    if (size === 256) continue // PNG frames do not have DIB's bottom-up row order.
    const offset = ico.readUInt32LE(entry + 12)
    assert.equal(ico.readInt32LE(offset + 8), size * 2)
    let image = sharp(readFileSync(source)).resize({ width: size, height: size, fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .toColourspace('srgb').ensureAlpha()
    if (size <= 96) image = image.sharpen({ sigma: size <= 32 ? 0.5 : 0.35 })
    const expected = await image.raw({ depth: 'uchar' }).toBuffer()
    const actual = Buffer.alloc(size * size * 4)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const pixel = offset + 40 + ((size - 1 - y) * size + x) * 4
      const output = (y * size + x) * 4
      actual[output] = ico[pixel + 2]
      actual[output + 1] = ico[pixel + 1]
      actual[output + 2] = ico[pixel]
      actual[output + 3] = ico[pixel + 3]
    }
    assertArtworkUpright(actual, expected, size)
    const inverted = Buffer.alloc(actual.length)
    for (let y = 0; y < size; y++) actual.copy(inverted, (size - 1 - y) * size * 4, y * size * 4, (y + 1) * size * 4)
    assert.throws(() => assertArtworkUpright(inverted, expected, size), /incorrect artwork or orientation/)
  }
})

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
