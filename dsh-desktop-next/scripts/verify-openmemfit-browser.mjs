/** Verify independent page effects through the actual bundled plugin and browser, without a model. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { browserRuntimeExecutable } from '../../dsh-plugin-desktop/src/browser-runtime.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const plugin = dirname(require.resolve('dsh-browser-playwright-codex/package.json'))
const home = mkdtempSync(join(tmpdir(), 'openmemfit-browser-'))
const executablePath = browserRuntimeExecutable(join(root, '.desktop-build/browser'))
assert.ok(executablePath)
process.env.OPENMEMFIT_BROWSER_EXECUTABLE = executablePath
process.env.OPENMEMFIT_BROWSER_PROFILE = home
const { PlaywrightProvider } = await import(pathToFileURL(join(plugin, 'lib/provider.js')))
const { Config } = await import(pathToFileURL(join(plugin, 'lib/config.js')))
let received
const server = createServer(async (request, response) => {
  if (request.method === 'POST') {
    let body = ''; for await (const chunk of request) body += chunk
    received = body; response.end('ok'); return
  }
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end('<title>OpenMemfit local fixture</title><label>消息<input id="message"></label><button onclick="fetch(\'/result\',{method:\'POST\',body:document.querySelector(\'input\').value})">提交</button>')
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const { renderBrowserBlock } = await import(pathToFileURL(join(plugin, 'lib/gates-patch.js')))
const generated = require('yaml').parse(renderBrowserBlock(false, false, true))[0].config.playwright
const resolved = Config(generated)
assert.equal(resolved.launch.executablePath, executablePath, 'Settings rewrites must retain the installed browser')
assert.equal(resolved.launch.profileDir, home, 'Settings rewrites must retain the app-owned profile')
assert.equal(Config({ launch: { executablePath: '/custom/browser' } }).launch.executablePath, '/custom/browser')
resolved.launch.headless = true
const provider = new PlaywrightProvider(resolved)
try {
  const session = await provider.acquire('fixture')
  const snapshot = await session.navigate(`http://127.0.0.1:${server.address().port}/`, 'domcontentloaded')
  const nodes = []
  const visit = list => { for (const node of list) { nodes.push(node); visit(node.children ?? []) } }
  visit(snapshot.nodes)
  const field = nodes.find(node => node.role === 'textbox'), button = nodes.find(node => node.role === 'button')
  assert.ok(field?.ref && button?.ref)
  await session.fill(field.ref, 'OpenMemfit browser roundtrip')
  await session.click(button.ref)
  for (let i = 0; i < 100 && received === undefined; i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(received, 'OpenMemfit browser roundtrip')
  console.log('Bundled browser passed: plugin navigation, reference snapshot, fill, click and independent server receipt.')
} finally {
  await provider.dispose()
  await new Promise(resolve => server.close(resolve))
  rmSync(home, { recursive: true, force: true })
}
