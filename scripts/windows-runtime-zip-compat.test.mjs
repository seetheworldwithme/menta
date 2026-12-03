import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import extractRuntimeZip from './windows-runtime-zip-compat.mjs'

const { zipSync } = createRequire(new URL('../dsh-plugin-desktop-beta/package.json', import.meta.url))('fflate')

test('runtime ZIP workaround fully extracts entries larger than stream buffers and keeps wheel validation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'localbuddy-zip-compat-'))
  try {
    const bytes = randomBytes(1024 * 1024)
    const archive = join(root, 'runtime.zip')
    await writeFile(archive, zipSync({ 'node/LICENSE': bytes, 'empty.txt': new Uint8Array() }))
    const visited = []
    await extractRuntimeZip(archive, { dir: join(root, 'output'), onEntry: entry => visited.push(entry.fileName) })
    assert.ok((await readFile(join(root, 'output/node/LICENSE'))).equals(bytes))
    assert.deepEqual(visited, ['node/LICENSE', 'empty.txt'])
    await assert.rejects(extractRuntimeZip(archive, { dir: join(root, 'invalid'), onEntry() { throw new Error('unsupported wheel layout') } }), /unsupported wheel layout/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('runtime ZIP workaround rejects path traversal and malformed archives', async () => {
  const root = await mkdtemp(join(tmpdir(), 'localbuddy-zip-paths-'))
  try {
    const archive = join(root, 'runtime.zip')
    for (const name of ['../escape.txt', '/absolute.txt', 'C:/absolute.txt', 'nested\\escape.txt']) {
      await writeFile(archive, zipSync({ [name]: new Uint8Array([42]) }))
      await assert.rejects(extractRuntimeZip(archive, { dir: join(root, 'output') }), /Unsafe runtime ZIP path/)
    }
    await writeFile(archive, 'not a ZIP archive')
    await assert.rejects(extractRuntimeZip(archive, { dir: join(root, 'output') }))
  } finally { await rm(root, { recursive: true, force: true }) }
})
