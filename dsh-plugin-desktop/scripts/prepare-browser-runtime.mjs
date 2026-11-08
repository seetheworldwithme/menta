/** Download Playwright's pinned browser during packaging; installed applications remain offline-ready. */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserRuntimeExecutable } from '../src/browser-runtime.ts'

export function prepareBrowserRuntime(desktopRoot) {
  const require = createRequire(join(desktopRoot, 'package.json'))
  const plugin = createRequire(require.resolve('dsh-browser-playwright-codex/package.json'))
  const core = dirname(plugin.resolve('playwright-core/package.json'))
  const version = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version
  const targets = process.platform === 'darwin' ? ['arm64', 'x64'] : [process.arch]
  for (const arch of targets) {
    const root = join(desktopRoot, '.desktop-build', 'browser')
    const directory = join(root, `${process.platform}-${arch}`)
    const receiptPath = join(directory, 'openmemfit-browser.json')
    if (existsSync(receiptPath)) {
      const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'))
      const executable = browserRuntimeExecutable(root, process.platform, arch)
      if (receipt.playwrightVersion === version && receipt.sha256 === createHash('sha256').update(readFileSync(executable)).digest('hex')) {
        console.log(`Verified bundled Chromium ${version} (${arch})`)
        continue
      }
      throw new Error('Stale browser runtime: remove its preparation directory and retry')
    }
    mkdirSync(directory, { recursive: true })
    const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: directory,
      ...(process.platform === 'darwin' ? { PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: arch === 'arm64' ? 'mac15-arm64' : 'mac15' } : {}) }
    const install = spawnSync(process.execPath, [join(core, 'cli.js'), 'install', 'chromium', '--no-shell'], { env, stdio: 'inherit' })
    if (install.error || install.status !== 0) throw install.error ?? new Error('Chromium preparation failed')
    const query = spawnSync(process.execPath, ['-e', 'process.stdout.write(require(process.argv[1]).chromium.executablePath())', core], { env, encoding: 'utf8' })
    if (query.error || query.status !== 0) throw query.error ?? new Error('Chromium executable discovery failed')
    const executable = query.stdout.trim()
    if (!existsSync(executable)) throw new Error('Chromium executable missing after preparation')
    writeFileSync(receiptPath, JSON.stringify({ version: 1, playwrightVersion: version, platform: process.platform, arch,
      executable: relative(directory, executable), sha256: createHash('sha256').update(readFileSync(executable)).digest('hex') }, null, 2) + '\n')
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) prepareBrowserRuntime(resolve(process.argv[2] ?? '.'))
