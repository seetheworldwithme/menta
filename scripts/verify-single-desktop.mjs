/** Guard the single LocalBuddy product boundary; legacy modules are source-only. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const json = file => JSON.parse(readFileSync(resolve(root, file), 'utf8'))
const workspace = json('package.json')
const beta = json('dsh-plugin-desktop-beta/package.json')
const shared = json('dsh-plugin-desktop/package.json')
const upstream = json('upstream.json')
assert.deepEqual(Object.keys(upstream.channels), ['beta'])
assert.equal(upstream.activeChannel, 'beta')
assert.equal(beta.build.productName, 'LocalBuddy')
assert.equal(shared.private, true)
for (const field of ['main', 'bin', 'exports', 'dsh', 'build']) {
  assert.equal(shared[field], undefined, `shared modules must not declare ${field}`)
}
for (const name of ['dev', 'start', 'build', 'package:dir', 'dist:mac', 'dist:win', 'dist:linux']) {
  assert.match(workspace.scripts[name], /workspace dsh-plugin-desktop-beta /, `${name} must target Beta`)
  assert.equal(shared.scripts[name], undefined, `shared modules must not expose ${name}`)
}
assert.doesNotMatch(JSON.stringify(workspace.scripts), /dsh-desktop-next|desktop-variants|test-beta-variant/)
assert.ok(!workspace.workspaces.includes('dsh-desktop-next'))
assert.equal(execFileSync('git', ['ls-files', '--', 'dsh-desktop-next'], { cwd: root, encoding: 'utf8' }).trim(), '')
for (const path of ['src/main.ts', 'src/client/index.ts', 'tsdown.config.ts', 'vite.client.config.ts', 'cordis.patch.yml']) {
  assert.ok(!existsSync(resolve(root, 'dsh-plugin-desktop', path)), `retired Stable entry remains: ${path}`)
}
for (const path of ['src/main.ts', 'src/client/index.ts', 'src/client/model-picker.tsx', 'vite.client.config.ts']) {
  assert.ok(existsSync(resolve(root, 'dsh-plugin-desktop-beta', path)), `missing Beta entry: ${path}`)
}
console.log('verify-single-desktop: LocalBuddy is the only runnable and packageable desktop product')
