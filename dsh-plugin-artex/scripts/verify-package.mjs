import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { Script } from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFile(new URL(path, new URL('../', import.meta.url)), 'utf8')
const manifest = JSON.parse(await read('package.json'))
assert.equal(manifest.name, 'dsh-plugin-artex')
assert.equal(manifest.engines.dsh, '0.2.2-rc.1')
assert.ok(!Object.keys(manifest.dependencies ?? {}).some(name => name.startsWith('@deepseek-ai/dsh-')), 'DSH runtime packages must resolve from the Host, never a private installed dependency tree')
const host = await import('dsh-plugin-artex')
assert.equal(typeof host.apply, 'function')
assert.ok(host.inject.includes('sessions'))
const client = await read('lib/client.js')
new Script(client)
assert.match(client, /window\.__ModuleLoader__\.load/)
assert.match(client, /id: "dsh-plugin-artex"/)
assert.doesNotMatch(client, /require\(["'](?:node:|electron|@deepseek-ai\/dsh-client-)/)
for (const locale of ['zh', 'en']) {
  const resources = JSON.parse(await read(`locale/${locale}.json`))
  assert.ok(resources.meta.title && resources.meta.description)
}
assert.match(await read('icon.svg'), /^<svg /)
const packed = execFileSync('corepack', ['yarn', 'pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' })
const files = packed.trim().split('\n').map(line => JSON.parse(line)).flatMap(item => item.location ? [item.location] : [])
const expected = ['package.json', 'lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'LICENSE', 'README.md']
assert.deepEqual([...files].sort(), expected.sort(), 'Only declared production artifacts may enter the bundle')
console.log(`verify-package: ${files.length} distribution files; Host/Client entries and resources verified`)
