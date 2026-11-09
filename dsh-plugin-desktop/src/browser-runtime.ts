/** Resolve the release-owned Chromium without downloading executable code at application launch. */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export interface BrowserRuntimeReceipt {
  version: 1
  playwrightVersion: string
  platform: string
  arch: string
  executable: string
  sha256: string
}

export function browserRuntimeExecutable(root: string, platform: string = process.platform, arch: string = process.arch): string | undefined {
  const directory = join(root, `${platform}-${arch}`)
  const receiptPath = join(directory, 'openmemfit-browser.json')
  if (!existsSync(receiptPath)) return undefined
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as BrowserRuntimeReceipt
  const executable = resolve(directory, receipt.executable)
  const rel = relative(directory, executable)
  if (receipt.version !== 1 || receipt.platform !== platform || receipt.arch !== arch || !rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(executable)) {
    throw new Error('Invalid bundled browser runtime receipt')
  }
  const physical = relative(realpathSync(directory), realpathSync(executable))
  if (physical.startsWith('..') || isAbsolute(physical)) throw new Error('Bundled browser executable escapes its runtime')
  return executable
}

/** Packaging must reject incomplete or changed executable payloads before creating the installer. */
export function verifyBrowserRuntime(root: string, platform: NodeJS.Platform, archs: readonly string[]): void {
  for (const arch of archs) {
    const executable = browserRuntimeExecutable(root, platform, arch)
    if (!executable) throw new Error(`Missing bundled browser for ${platform}-${arch}`)
    const receipt = JSON.parse(readFileSync(join(root, `${platform}-${arch}`, 'openmemfit-browser.json'), 'utf8')) as BrowserRuntimeReceipt
    if (createHash('sha256').update(readFileSync(executable)).digest('hex') !== receipt.sha256) throw new Error('Bundled browser executable checksum differs')
  }
}

export function installedBrowserExecutable(installAnchor: string): string | undefined {
  const archive = installAnchor.replaceAll('\\', '/').includes('/app.asar/')
  const root = archive ? join(dirname(dirname(installAnchor)), 'browser') : join(dirname(installAnchor), '.desktop-build', 'browser')
  const executable = browserRuntimeExecutable(root)
  if (archive && !executable) throw new Error('The installed browser runtime is missing')
  return executable
}
