/** Protect push-to-installer behavior and the release/PR boundaries of the real workflow. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(new URL('../dsh-plugin-desktop-beta/package.json', import.meta.url))
const { parseDocument } = require('yaml')
const document = parseDocument(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'), { uniqueKeys: true })
assert.deepEqual(document.errors, [], 'workflow YAML must parse without duplicate keys')
const workflow = document.toJS()
const windows = workflow.jobs['desktop-windows']
const step = name => {
  const found = windows.steps.find(entry => entry.name === name)
  assert.ok(found, `missing Windows step: ${name}`)
  return found
}

test('every branch push and manual run can build an installer, including documentation-only pushes', () => {
  assert.deepEqual(workflow.on.push.branches, ['**'])
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'))
  assert.deepEqual(workflow.on.pull_request.branches, ['main', 'master'])
  assert.equal(windows.if, "github.event_name != 'pull_request' || needs.changes.outputs.product == 'true'")
  assert.deepEqual(windows.needs, ['changes', 'check'])
  assert.equal(workflow.jobs.check.steps.find(entry => entry.run === 'yarn check')?.if, "needs.changes.outputs.product == 'true'")
})

test('Windows runs with x64 Node, pinned submodules, immutable dependencies and bounded runtime', () => {
  assert.equal(windows['runs-on'], 'windows-latest')
  assert.equal(windows['timeout-minutes'], 90)
  const setup = windows.steps.find(entry => entry.uses?.startsWith('actions/setup-node@'))
  assert.equal(setup.with.architecture, 'x64')
  const checkout = windows.steps.find(entry => entry.uses?.startsWith('actions/checkout@'))
  assert.equal(checkout.with.submodules, 'recursive')
  assert.equal(checkout.with['persist-credentials'], false)
  assert.ok(windows.steps.some(entry => entry.run === 'yarn install --immutable'))
  assert.deepEqual(workflow.permissions, { contents: 'read' })
})

test('installation artifacts are built only after tests and read-only release freshness checks', () => {
  const tests = step('Test Windows installer workflow and license renewal')
  assert.equal(tests.shell, 'bash', 'a failed first command must fail the step on Windows')
  assert.match(tests.run, /corepack yarn test:windows-ci/u)
  assert.match(tests.run, /node --test dsh-plugin-desktop-beta\/tests\/license\.node\.test\.ts/u)
  const freshness = step('Verify committed Market and Agents Anywhere release freshness')
  assert.equal(freshness.shell, 'bash', 'a failed freshness command must not be hidden by the next one')
  assert.equal(freshness.if, "github.event_name != 'pull_request'")
  assert.match(freshness.run, /corepack yarn market:check/u)
  assert.match(freshness.run, /corepack yarn aa:prepare-release --verify-release/u)
  const installer = step('Build Windows installer')
  assert.equal(installer.run, 'yarn workspace dsh-plugin-desktop-beta dist:win')
  assert.equal(installer.env.DSH_PACKAGE_CHECK_ALREADY_RAN, '1')
  assert.ok(windows.steps.indexOf(tests) < windows.steps.indexOf(freshness))
  assert.ok(windows.steps.indexOf(freshness) < windows.steps.indexOf(installer))
  const preflight = windows.steps.find(entry => entry.run === 'yarn workspace dsh-plugin-desktop-beta check:win-package:platform')
  assert.ok(preflight && windows.steps.indexOf(preflight) < windows.steps.indexOf(installer))
  assert.equal(installer.env.DSH_WINDOWS_PACKAGE_COMPRESSION, "${{ github.event_name == 'pull_request' && 'store' || 'normal' }}")
})

test('pushes upload only the x64 installer and expose a download link without publishing releases', () => {
  const upload = step('Upload Windows installer artifact')
  assert.equal(upload.if, "github.event_name == 'push' || github.event_name == 'workflow_dispatch'")
  assert.equal(upload.with.path, 'dsh-plugin-desktop-beta/dist/LocalBuddy-*-x64-Setup.exe')
  assert.equal(upload.with['if-no-files-found'], 'error')
  assert.equal(upload.with['retention-days'], 14)
  assert.match(upload.with.name, /windows-x64-installer-/u)
  const summary = step('Show Windows installer download')
  assert.equal(summary.if, upload.if)
  assert.equal(summary.env.INSTALLER_ARTIFACT_URL, '${{ steps.windows-installer.outputs.artifact-url }}')
  assert.match(summary.run, /GITHUB_STEP_SUMMARY/u)
  assert.match(summary.run, /unsigned/u)
  const installer = step('Build Windows installer')
  assert.ok(windows.steps.indexOf(upload) > windows.steps.indexOf(installer))
  assert.ok(!windows.steps.some(entry => /(?:gh release|softprops\/action-gh-release|\.localbuddy-license-keys)/u.test(JSON.stringify(entry))))
})

test('Electron and native runtime download caches are retained for later pushes', () => {
  const restore = step('Restore primary runtime and Electron Builder downloads')
  const save = step('Save primary runtime and Electron Builder downloads')
  assert.equal(save.with.path, restore.with.path)
  for (const path of ['.desktop-build/downloads', 'electron/Cache', 'electron-builder/Cache']) assert.ok(restore.with.path.includes(path))
  assert.match(save.if, /github\.event_name != 'pull_request'/u)
  assert.match(workflow.concurrency.group, /github\.ref/u)
  assert.equal(workflow.concurrency['cancel-in-progress'], true)
})
