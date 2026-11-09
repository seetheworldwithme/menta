import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { browserRuntimeExecutable, verifyBrowserRuntime } from '../../dsh-plugin-desktop/src/browser-runtime.ts'

it('rejects missing, escaped and modified browser executables before packaging', () => {
  const root = mkdtempSync(join(tmpdir(), 'openmemfit-browser-receipt-'))
  try {
    expect(() => verifyBrowserRuntime(root, 'darwin', ['arm64'])).toThrow('Missing bundled browser')
    const directory = join(root, 'darwin-arm64')
    mkdirSync(directory)
    const receipt = { version: 1, platform: 'darwin', arch: 'arm64', executable: 'browser', sha256: createHash('sha256').update('fixture').digest('hex') }
    const save = () => writeFileSync(join(directory, 'openmemfit-browser.json'), JSON.stringify(receipt))
    save(); writeFileSync(join(directory, 'browser'), 'fixture')
    expect(browserRuntimeExecutable(root, 'darwin', 'arm64')).toBe(join(directory, 'browser'))
    expect(() => verifyBrowserRuntime(root, 'darwin', ['arm64'])).not.toThrow()
    writeFileSync(join(directory, 'browser'), 'tampered')
    expect(() => verifyBrowserRuntime(root, 'darwin', ['arm64'])).toThrow('checksum')
    receipt.executable = '../outside'; save(); writeFileSync(join(root, 'outside'), 'fixture')
    expect(() => browserRuntimeExecutable(root, 'darwin', 'arm64')).toThrow('Invalid')
    receipt.executable = 'link'; save(); symlinkSync(join(root, 'outside'), join(directory, 'link'))
    expect(() => browserRuntimeExecutable(root, 'darwin', 'arm64')).toThrow('escapes')
  } finally { rmSync(root, { recursive: true, force: true }) }
})
