import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { Script } from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => readFile(new URL(path, new URL('../', import.meta.url)), 'utf8')
const manifest = JSON.parse(await read('package.json'))
assert.equal(manifest.name, 'menta-plugin-exploration')
assert.equal(manifest.engines.dsh, '0.2.2-rc.1')
assert.ok(!Object.keys(manifest.dependencies ?? {}).some(name => name.startsWith('@deepseek-ai/dsh-')), 'Menta runtime packages must resolve from the Host, never a private installed dependency tree')
const host = await import('menta-plugin-exploration')
assert.equal(typeof host.apply, 'function')
assert.ok(host.inject.includes('sessions'))
const client = await read('lib/client.js')
new Script(client)
assert.match(client, /window\.__ModuleLoader__\.load/)
assert.match(client, /id: "menta-plugin-exploration"/)
assert.doesNotMatch(client, /require\(["'](?:node:|electron)/)
for (const match of client.matchAll(/require\(["'](@deepseek-ai\/[^"']+)["']\)/g)) {
  assert.equal(match[1], '@deepseek-ai/dsh-client-ui-primitives', 'Only shared UI primitives may be imported at runtime')
}
for (const locale of ['zh', 'en']) {
  const resources = JSON.parse(await read(`locale/${locale}.json`))
  assert.ok(resources.meta.title && resources.meta.description)
}
assert.match(await read('icon.svg'), /^<svg /)
// Launch the active root Yarn release through Node; Windows cannot exec a Corepack .cmd shim.
const yarnEntry = process.env.COREPACK_ROOT ? join(process.env.COREPACK_ROOT, 'dist', 'yarn.js') : process.env.npm_execpath
assert.ok(yarnEntry && /\.[cm]?js$/u.test(yarnEntry), 'Run package verification through the root Yarn release')
const packed = execFileSync(process.execPath, [yarnEntry, 'pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' })
const files = packed.trim().split('\n').map(line => JSON.parse(line)).flatMap(item => item.location ? [item.location] : [])
const expected = ['package.json', 'lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'LICENSE', 'README.md', 'docs/2026-11-09-workbench-review.md']
assert.deepEqual([...files].sort(), expected.sort(), 'Only declared production artifacts may enter the bundle')
console.log(`verify-package: ${files.length} distribution files; Host/Client entries and resources verified`)
