import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DesktopLicense, DAY, deviceCode, verifyLicense } from '../src/license.ts'
import { licenseRemainingTime } from '../src/license-time.ts'

test('remaining time displays days, hours, minutes and seconds and stops at zero', () => {
  assert.deepEqual(licenseRemainingTime(2 * DAY + 3_661_000, 0), { days: 2, hours: 1, minutes: 1, seconds: 1, expired: false })
  assert.deepEqual(licenseRemainingTime(500, 0), { days: 0, hours: 0, minutes: 0, seconds: 1, expired: false })
  assert.deepEqual(licenseRemainingTime(1000, 1000), { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true })
  assert.deepEqual(licenseRemainingTime(1000, 2000), { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true })
})

const keys = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
const mac = '10:20:30:40:50:60'
function token(device: string, startsAt: number, expiresAt: number, privateKey = keys.privateKey, id: string = randomUUID()): string {
  const payload = Buffer.from(JSON.stringify({ version: 1, product: 'localbuddy', id, device, startsAt, expiresAt }))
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
  assert.throws(() => license.activate(grant), /already-redeemed/)
  license.activate(token(deviceCode(mac), initial + 31 * DAY, initial + 61 * DAY))
  assert.equal(license.snapshot().expiresAt, initial + 68 * DAY)
  setTime(initial + 68 * DAY)
  assert.equal(license.snapshot().status, 'expired')
}))

test('a 30-day code adds to 30 remaining trial days, and another distinct code adds another 30 days', () => fixture(({ license, options, initial }) => {
  const first = token(deviceCode(mac), initial, initial + 30 * DAY)
  license.activate(first)
  assert.equal(license.snapshot().expiresAt, initial + 60 * DAY)
  assert.equal(license.snapshot().remainingDays, 60)
  const reloaded = new DesktopLicense(options)
  assert.equal(reloaded.snapshot().remainingDays, 60)
  assert.throws(() => reloaded.activate(first), /already-redeemed/)
  reloaded.activate(token(deviceCode(mac), initial, initial + 30 * DAY))
  assert.equal(reloaded.snapshot().remainingDays, 90)
}))

test('30 remaining activated days plus a new 30-day code yields 60 days', () => fixture(({ license, options, initial, setTime }) => {
  setTime(initial + 31 * DAY)
  license.activate(token(deviceCode(mac), initial + 31 * DAY, initial + 61 * DAY))
  assert.equal(license.snapshot().remainingDays, 30)
  license.activate(token(deviceCode(mac), initial + 31 * DAY, initial + 61 * DAY))
  assert.equal(license.snapshot().remainingDays, 60)
  assert.equal(license.snapshot().expiresAt, initial + 91 * DAY)
  assert.equal(new DesktopLicense(options).snapshot().remainingDays, 60)
}))

test('unused days are preserved and an expired entitlement starts new time at redemption', () => fixture(({ license, options, initial, setTime }) => {
  setTime(initial + 29 * DAY + 1234)
  license.activate(token(deviceCode(mac), initial, initial + 30 * DAY))
  assert.equal(license.snapshot().expiresAt, initial + 60 * DAY)
  const restarted = new DesktopLicense(options)
  setTime(initial + 65 * DAY + 1234)
  assert.equal(restarted.snapshot().status, 'expired')
  restarted.activate(token(deviceCode(mac), initial + 65 * DAY, initial + 95 * DAY))
  assert.equal(restarted.snapshot().expiresAt, initial + 95 * DAY + 1234)
}))

test('upgrading keeps legacy absolute expiry and blocks replay of the previously installed code', () => fixture(({ file, options, initial }) => {
  const legacy = token(deviceCode(mac), initial, initial + 60 * DAY)
  writeFileSync(file, options.encrypt(JSON.stringify({ version: 1, mac, trialStartedAt: initial, lastSeen: initial, license: legacy })))
  const upgraded = new DesktopLicense(options)
  assert.equal(upgraded.snapshot().remainingDays, 60)
  assert.throws(() => upgraded.activate(legacy), /already-redeemed/)
  upgraded.activate(token(deviceCode(mac), initial, initial + 30 * DAY))
  assert.equal(new DesktopLicense(options).snapshot().remainingDays, 90)
}))

test('a signed token with an already used grant ID cannot add time again', () => fixture(({ license, initial }) => {
  license.activate(token(deviceCode(mac), initial, initial + 30 * DAY, keys.privateKey, 'same-id'))
  assert.throws(() => license.activate(token(deviceCode(mac), initial, initial + 60 * DAY, keys.privateKey, 'same-id')), /already-redeemed/)
  assert.equal(license.snapshot().remainingDays, 60)
}))

test('a failed write does not consume the code or persist an extra duration', () => fixture(({ license, options, initial }) => {
  const grant = token(deviceCode(mac), initial, initial + 30 * DAY)
  const encrypt = options.encrypt
  options.encrypt = () => { throw new Error('write failed') }
  assert.throws(() => license.activate(grant), /storage-error/)
  options.encrypt = encrypt
  const restarted = new DesktopLicense(options)
  assert.equal(restarted.snapshot().remainingDays, 30)
  restarted.activate(grant)
  assert.equal(restarted.snapshot().remainingDays, 60)
}))

test('duplicate or tampered redemption history fails closed', () => fixture(({ license, file, options, initial }) => {
  license.activate(token(deviceCode(mac), initial, initial + 30 * DAY))
  const record = JSON.parse(options.decrypt(readFileSync(file, 'utf8')))
  record.redemptions.push(record.redemptions[0])
  writeFileSync(file, options.encrypt(JSON.stringify(record)))
  assert.equal(new DesktopLicense(options).snapshot().status, 'storage-error')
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
