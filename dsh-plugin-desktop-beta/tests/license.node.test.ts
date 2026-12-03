import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DesktopLicense, DAY, deviceCode, verifyLicense } from '../src/license.ts'

const keys = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
const mac = '10:20:30:40:50:60'
function token(device: string, startsAt: number, expiresAt: number, privateKey = keys.privateKey): string {
  const payload = Buffer.from(JSON.stringify({ version: 1, product: 'localbuddy', id: 'test-grant', device, startsAt, expiresAt }))
  return `LB1.${payload.toString('base64url')}.${sign(null, payload, privateKey).toString('base64url')}`
}
function fixture(run: (f: { license: DesktopLicense; file: string; options: ConstructorParameters<typeof DesktopLicense>[0]; setTime(value: number): void; setMacs(value: string[]): void; initial: number }) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'localbuddy-license-')), file = join(directory, 'activation.dat')
  const initial = Date.UTC(2026, 11, 3)
  let now = initial, macs = [mac]
  const options = { file, publicKey: keys.publicKey, encrypt: (value: string) => Buffer.from(value).toString('base64'), decrypt: (value: string) => Buffer.from(value, 'base64').toString(), now: () => now, macs: () => macs }
  try { run({ license: new DesktopLicense(options), file, options, setTime: value => { now = value }, setMacs: value => { macs = value }, initial }) }
  finally { rmSync(directory, { recursive: true, force: true }) }
}
test('trial lasts exactly 30 days and survives restarts', () => fixture(({ license, options, initial, setTime }) => {
  assert.equal(license.snapshot().status, 'trial')
  assert.equal(license.snapshot().remainingDays, 30)
  setTime(initial + 29 * DAY)
  assert.equal(new DesktopLicense(options).snapshot().remainingDays, 1)
  setTime(initial + 30 * DAY)
  assert.equal(license.snapshot().allowed, false)
  assert.throws(() => license.assertAllowed(), /activation-required/)
}))
test('signed license unlocks expired trial, persists, renews and expires at the boundary', () => fixture(({ license, options, initial, setTime }) => {
  setTime(initial + 31 * DAY)
  const grant = token(deviceCode(mac), initial + 31 * DAY, initial + 38 * DAY)
  license.activate(grant)
  assert.equal(license.snapshot().remainingDays, 7)
  assert.equal(new DesktopLicense(options).snapshot().status, 'active')
  assert.throws(() => license.activate(grant), /shorter-license/)
  license.activate(token(deviceCode(mac), initial, initial + 68 * DAY))
  assert.equal(license.snapshot().expiresAt, initial + 68 * DAY)
  setTime(initial + 68 * DAY)
  assert.equal(license.snapshot().status, 'expired')
}))
test('rejects wrong devices, future licenses, expired licenses, tampering and other signing keys', () => fixture(({ license, initial }) => {
  assert.throws(() => license.activate(token(deviceCode('11:22:33:44:55:66'), initial, initial + 90 * DAY)), /device-mismatch/)
  assert.throws(() => license.activate(token(deviceCode(mac), initial + DAY, initial + 90 * DAY)), /not-started/)
  assert.throws(() => license.activate(token(deviceCode(mac), initial - DAY, initial)), /expired-license/)
  const grant = token(deviceCode(mac), initial, initial + 90 * DAY)
  assert.throws(() => license.activate(grant.replace('LB1.', 'LB2.')), /invalid-license/)
  const [prefix, payload, signature] = grant.split('.')
  const edited = Buffer.from(Buffer.from(payload!, 'base64url').toString().replace('localbuddy', 'other')).toString('base64url')
  assert.throws(() => verifyLicense(`${prefix}.${edited}.${signature}`, keys.publicKey), /invalid-license/)
  const otherKey = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  assert.throws(() => license.activate(token(deviceCode(mac), initial, initial + 90 * DAY, otherKey)), /invalid-license/)
}))
test('a changed adapter order preserves binding; losing the bound adapter blocks access', () => fixture(({ license, setMacs }) => {
  setMacs(['00:11:22:33:44:55', mac])
  assert.equal(license.snapshot().allowed, true)
  setMacs(['00:11:22:33:44:55'])
  assert.equal(license.snapshot().status, 'device-mismatch')
  setMacs([])
  assert.equal(license.snapshot().status, 'no-device')
}))
test('clock rollback blocks access across restart and within a process', () => fixture(({ license, options, initial, setTime }) => {
  setTime(initial + 5 * DAY); license.snapshot()
  setTime(initial + DAY)
  assert.equal(license.snapshot().status, 'clock-error')
  assert.equal(new DesktopLicense(options).snapshot().status, 'clock-error')
  setTime(initial + 5 * DAY)
  assert.equal(license.snapshot().allowed, true)
}))
test('corrupt or unreadable storage fails closed and a new signed license can recover it without a new trial', () => fixture(({ file, options, initial }) => {
  writeFileSync(file, 'invalid')
  const license = new DesktopLicense(options)
  assert.equal(license.snapshot().status, 'storage-error')
  license.activate(token(deviceCode(mac), initial, initial + 90 * DAY))
  assert.equal(license.snapshot().status, 'active')
  assert.equal(JSON.parse(Buffer.from(readFileSync(file, 'utf8'), 'base64').toString()).trialStartedAt, 0)
  const broken = new DesktopLicense({ ...options, encrypt: () => { throw new Error('keychain unavailable') } })
  assert.equal(broken.snapshot().allowed, false)
}))
test('owner tool generates keys once and signs the requested number of days', () => {
  const directory = mkdtempSync(join(tmpdir(), 'localbuddy-issuer-'))
  try {
    const script = join(directory, 'dsh-plugin-desktop-beta/scripts/license.mjs')
    mkdirSync(join(directory, 'dsh-plugin-desktop-beta/scripts'), { recursive: true })
    mkdirSync(join(directory, 'dsh-plugin-desktop-beta/src'), { recursive: true })
    copyFileSync(new URL('../scripts/license.mjs', import.meta.url), script)
    assert.equal(spawnSync(process.execPath, [script, 'init'], { encoding: 'utf8' }).status, 0)
    assert.equal(spawnSync(process.execPath, [script, 'init'], { encoding: 'utf8' }).status, 1)
    const output = spawnSync(process.execPath, [script, 'issue', '--device', deviceCode(mac), '--days', '7', '--start', '2026-12-03T00:00:00+08:00'], { encoding: 'utf8' })
    assert.equal(output.status, 0, output.stderr)
    const publicSource = readFileSync(join(directory, 'dsh-plugin-desktop-beta/src/license-public-key.ts'), 'utf8')
    const publicKey = JSON.parse(publicSource.match(/LICENSE_PUBLIC_KEY = (".*")/)![1]!) as string
    const grant = verifyLicense(output.stdout.trim().split('\n').at(-1)!, publicKey)
    assert.equal(grant.expiresAt - grant.startsAt, 7 * DAY)
    assert.equal(grant.device, deviceCode(mac))
    assert.equal(spawnSync(process.execPath, [script, 'issue', '--device', deviceCode(mac), '--days', '0'], { encoding: 'utf8' }).status, 1)
    assert.equal(spawnSync(process.execPath, [script, 'issue', '--device', deviceCode(mac), '--days', '30', '--key', script], { encoding: 'utf8' }).status, 1)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
