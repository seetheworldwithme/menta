/** Verify the pinned official source and both locally prepared macOS helpers without executing either. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const directory = resolve(root, 'vendor/menta')
const receipt = JSON.parse(readFileSync(resolve(directory, 'cua-native.provenance.json'), 'utf8'))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(sha(readFileSync(resolve(directory, receipt.sourceArchive))), receipt.sourceSha256)
assert.equal(sha(readFileSync(resolve(directory, receipt.artifact))), receipt.sha256)
assert.equal(sha(readFileSync(resolve(root, receipt.brandingPatch))), receipt.brandingPatchSha256)
const archive = gunzipSync(readFileSync(resolve(directory, receipt.artifact)))
const files = new Map()
for (let offset = 0; offset + 512 <= archive.length;) {
  const header = archive.subarray(offset, offset + 512)
  const name = header.subarray(0, 100).toString().replace(/\0.*$/s, '')
  if (!name) break
  const prefix = header.subarray(345, 500).toString().replace(/\0.*$/s, '')
  const path = (prefix ? `${prefix}/${name}` : name).replace(/^package\//, '')
  const size = parseInt(header.subarray(124, 136).toString().trim().replace(/\0.*$/s, '') || '0', 8)
  assert.ok(Number.isSafeInteger(size) && size >= 0 && offset + 512 + size <= archive.length)
  assert.ok(!path.split('/').includes('..') && !path.startsWith('/'))
  assert.ok(header[156] === 0 || header[156] === 48)
  assert.ok(!files.has(path))
  files.set(path, archive.subarray(offset + 512, offset + 512 + size))
  offset += 512 + Math.ceil(size / 512) * 512
}
assert.equal(files.size, Object.keys(receipt.files).length)
for (const [file, expected] of Object.entries(receipt.files)) assert.equal(sha(files.get(file)), expected, file)
for (const arch of ['arm64', 'x64']) {
  const current = JSON.parse(files.get(`native/bin/darwin-${arch}/current.json`))
  assert.ok(/^[a-f0-9]{64}$/.test(current.bundle))
  assert.ok(files.has(`native/bin/darwin-${arch}/${current.bundle}/Menta Computer Use.app/Contents/MacOS/dsh-cua-native`))
}
const resolutions = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).resolutions
assert.equal(resolutions[`${receipt.package}@npm:${receipt.version}`], `file:vendor/menta/${receipt.artifact}`)
console.log(`Menta native helper verified: ${receipt.version}, arm64 + x64, ${files.size} files`)
