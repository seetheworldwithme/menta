/** Verify the executable UI artifact, its source snapshot and every published file without loading plugin code. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const directory = resolve(root, 'vendor/menta')
const provenance = JSON.parse(readFileSync(resolve(directory, 'codex-ui.provenance.json'), 'utf8'))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(sha(readFileSync(resolve(directory, provenance.artifact))), provenance.sha256, 'UI artifact checksum')
if (provenance.sourceArchive) assert.equal(sha(readFileSync(resolve(directory, provenance.sourceArchive))), provenance.sourceSha256, 'UI source snapshot checksum')
if (provenance.patch) assert.equal(sha(readFileSync(resolve(root, provenance.patch))), provenance.patchSha256, 'UI product patch checksum')
const bytes = gunzipSync(readFileSync(resolve(directory, provenance.artifact)))
const files = new Map()
for (let offset = 0; offset + 512 <= bytes.length;) {
  const header = bytes.subarray(offset, offset + 512)
  const name = header.subarray(0, 100).toString().replace(/\0.*$/s, '')
  if (!name) break
  const prefix = header.subarray(345, 500).toString().replace(/\0.*$/s, '')
  const path = prefix ? `${prefix}/${name}` : name
  const size = parseInt(header.subarray(124, 136).toString().replace(/\0.*$/s, '').trim() || '0', 8)
  assert.ok(Number.isSafeInteger(size) && size >= 0, 'valid tar entry length')
  assert.ok(path.startsWith('package/') && !path.split('/').includes('..'), 'package-local archive paths')
  assert.ok(!files.has(path), `duplicate archive entry: ${path}`)
  assert.ok(header[156] === 0 || header[156] === 48, 'only regular files in the UI artifact')
  files.set(path, bytes.subarray(offset + 512, offset + 512 + size))
  offset += 512 + Math.ceil(size / 512) * 512
}
assert.equal(files.size, Object.keys(provenance.files).length)
for (const [file, expected] of Object.entries(provenance.files)) assert.equal(sha(files.get(`package/${file}`)), expected, file)
for (const [target, source] of Object.entries(provenance.assetOverrides ?? {})) {
  assert.equal(sha(files.get(`package/${target}`)), sha(readFileSync(resolve(root, source))), `product asset: ${target}`)
}
const manifest = JSON.parse(files.get('package/package.json').toString())
assert.equal(manifest.version, provenance.version)
assert.equal(manifest.license, 'Apache-2.0')
for (const directory of ['dsh-plugin-desktop', 'dsh-plugin-desktop-beta', 'dsh-desktop-next']) {
  const desktop = JSON.parse(readFileSync(resolve(root, directory, 'package.json'), 'utf8'))
  assert.equal(desktop.dependencies[manifest.name], `file:../vendor/menta/${provenance.artifact}`)
  for (const name of [manifest.name, '@michengai/dsh-skills-manager', '@michengai/dsh-archive-manager']) {
    assert.ok(desktop.dsh.optionalBundles.includes(name), `${directory}: ${name} must be available to the official manager`)
  }
}
console.log(`Menta UI verified: ${provenance.version}, ${files.size} files`)
