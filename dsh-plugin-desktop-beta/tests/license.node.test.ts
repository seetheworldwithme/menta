import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, symlinkSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DesktopLicense, DAY, deviceCode, deviceMacs, parseMacOsHardwarePorts, parseWindowsGetmacCsv,
  readLinuxSysfsCandidates, selectDeviceMacs, verifyLicense,
} from '../src/license.ts'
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
test('selectDeviceMacs filters macOS placeholder 02:00:00:00:00:00 and prioritizes physical NICs across macOS, Linux, and Windows', () => {
  const nic = (macAddress: string, internal = false) => [{ address: '192.168.1.2', netmask: '255.255.255.0', family: 'IPv4' as const, mac: macAddress, internal, cidr: '192.168.1.2/24' }]
  // macOS: filters 02:00:00:00:00:00, picks en0 ahead of anpi0 / bridge100 / awdl0 / vmenet0.
  assert.deepEqual(selectDeviceMacs({
    lo0: nic('00:00:00:00:00:00', true),
    anpi0: nic('16:89:3d:8a:17:e1'),
    awdl0: nic('02:00:00:00:00:00'),
    bridge100: nic('02:00:00:00:00:00'),
    vmenet0: nic('8e:37:7c:a7:28:8a'),
    en0: nic('56:51:3d:59:0d:6f'),
  }), ['56:51:3d:59:0d:6f', '16:89:3d:8a:17:e1', '8e:37:7c:a7:28:8a'])

  // Linux (Kylin / Ubuntu): picks physical enp3s0 ahead of docker0 (02:42:...) and veth*.
  assert.deepEqual(selectDeviceMacs({
    docker0: nic('02:42:ac:11:00:01'),
    veth1234: nic('02:42:ac:11:00:02'),
    enp3s0: nic('d8:bb:c1:12:34:56'),
  }), ['d8:bb:c1:12:34:56', '02:42:ac:11:00:01', '02:42:ac:11:00:02'])

  // Windows: picks physical Ethernet ahead of Hyper-V vEthernet (00:15:5d:...) and VMware (00:50:56:...).
  assert.deepEqual(selectDeviceMacs({
    'vEthernet (WSL)': nic('00:15:5d:12:34:56'),
    'VMware Network Adapter VMnet8': nic('00:50:56:c0:00:08'),
    '以太网': nic('a4:bb:6d:77:88:99'),
  }), ['a4:bb:6d:77:88:99', '00:50:56:c0:00:08', '00:15:5d:12:34:56'])
})
test('device-mismatch exposes the live device code and recovers with a newly signed license without granting a new trial', () => fixture(({ license, file, options, initial, setMacs, setTime }) => {
  const newMac = 'a4:bb:6d:11:22:33'
  setTime(initial + 10 * DAY)
  license.snapshot()
  setMacs([newMac])
  const mismatched = license.snapshot()
  assert.equal(mismatched.status, 'device-mismatch')
  assert.equal(mismatched.allowed, false)
  // 界面展示当前在线网卡的新设备码，而非已失效旧网卡的设备码。
  assert.equal(mismatched.device, deviceCode(newMac))
  // 旧设备激活码或无关设备激活码仍被拒绝。
  assert.throws(() => license.activate(token(deviceCode(mac), initial + 10 * DAY, initial + 40 * DAY)), /device-mismatch/)
  assert.throws(() => license.activate(token(deviceCode('99:88:77:66:55:44'), initial + 10 * DAY, initial + 40 * DAY)), /device-mismatch/)
  // 用新设备码签发的有效激活码立即恢复绑定并激活，且不赠送新 30 天试用。
  license.activate(token(deviceCode(newMac), initial + 10 * DAY, initial + 40 * DAY))
  const recovered = license.snapshot()
  assert.equal(recovered.status, 'active')
  assert.equal(recovered.allowed, true)
  assert.equal(recovered.remainingDays, 30)
  const stored = JSON.parse(Buffer.from(readFileSync(file, 'utf8'), 'base64').toString())
  assert.equal(stored.mac, newMac)
  assert.equal(stored.trialStartedAt, 0)
  assert.equal(new DesktopLicense(options).snapshot().status, 'active')
}))
test('legacy unactivated macOS placeholder 02:00:00:00:00:00 auto-heals to live NIC without resetting trial', () => fixture(({ file, options, initial, setTime }) => {
  writeFileSync(file, options.encrypt(JSON.stringify({ version: 1, mac: '02:00:00:00:00:00', trialStartedAt: initial, lastSeen: initial + 5 * DAY })))
  setTime(initial + 10 * DAY)
  const healed = new DesktopLicense(options)
  const snap = healed.snapshot()
  assert.equal(snap.status, 'trial')
  assert.equal(snap.device, deviceCode(mac))
  assert.equal(snap.remainingDays, 20)
  const stored = JSON.parse(Buffer.from(readFileSync(file, 'utf8'), 'base64').toString())
  assert.equal(stored.mac, mac)
  assert.equal(stored.trialStartedAt, initial)
}))
test('parseMacOsHardwarePorts prioritizes built-in en0 permanent MAC over USB dock, private Wi-Fi MAC, and redacted getifaddrs', () => {
  const sample = `
Hardware Port: Ethernet Adapter (en4)
Device: en4
Ethernet Address: 16:89:3d:8a:17:c1

Hardware Port: USB 10/100/1000 LAN
Device: en7
Ethernet Address: 98:fc:84:e5:2d:92

Hardware Port: Thunderbolt Bridge
Device: bridge0
Ethernet Address: 36:5d:e9:59:2d:80

Hardware Port: Wi-Fi
Device: en0
Ethernet Address: bc:d0:74:68:b7:26

Hardware Port: Empty Port
Device: en9
Ethernet Address: N/A
`
  const hw = parseMacOsHardwarePorts(sample)
  const nic = (macAddress: string) => [{ address: '192.168.1.2', netmask: '255.255.255.0', family: 'IPv4' as const, mac: macAddress, internal: false, cidr: '192.168.1.2/24' }]

  // 1) 即使 os.networkInterfaces() 在沙盒/隐私限制下全部返回 02:00:00:00:00:00，仍稳定返回内置 en0 固化硬件 MAC。
  const redacted = selectDeviceMacs({ en0: nic('02:00:00:00:00:00'), bridge100: nic('02:00:00:00:00:00') }, hw)
  assert.equal(redacted[0], 'bc:d0:74:68:b7:26')

  // 2) 当 en0 开启私有无线地址且外接 USB 网卡 en7 时，板载 en0 固化 MAC 仍排第一；旧随机 MAC 仍保留兼容历史激活。
  const withLive = selectDeviceMacs({ en0: nic('56:51:3d:59:0d:6f'), en7: nic('98:fc:84:e5:2d:92') }, hw)
  assert.equal(withLive[0], 'bc:d0:74:68:b7:26')
  assert.ok(withLive.includes('56:51:3d:59:0d:6f'))
  assert.ok(withLive.includes('98:fc:84:e5:2d:92'))
})

test('readLinuxSysfsCandidates reads offline PCI hardware NICs ahead of USB and virtual /devices/virtual/ NICs', () => {
  const root = mkdtempSync(join(tmpdir(), 'localbuddy-sysfs-'))
  try {
    const pciDir = join(root, 'devices/pci0000:00/0000:00:1f.6/net/enp3s0')
    const usbDir = join(root, 'devices/pci0000:00/usb1/1-2/net/enx98fc84e52d92')
    const virtDir = join(root, 'devices/virtual/net/docker0')
    const loDir = join(root, 'devices/virtual/net/lo')
    const classNet = join(root, 'class/net')
    for (const d of [pciDir, usbDir, virtDir, loDir, classNet]) mkdirSync(d, { recursive: true })

    writeFileSync(join(pciDir, 'type'), '1\n')
    writeFileSync(join(pciDir, 'address'), 'd8:bb:c1:12:34:56\n')
    writeFileSync(join(pciDir, 'addr_assign_type'), '0\n')

    writeFileSync(join(usbDir, 'type'), '1\n')
    writeFileSync(join(usbDir, 'address'), '98:fc:84:e5:2d:92\n')

    writeFileSync(join(virtDir, 'type'), '1\n')
    writeFileSync(join(virtDir, 'address'), '02:42:ac:11:00:01\n')

    writeFileSync(join(loDir, 'type'), '772\n')
    writeFileSync(join(loDir, 'address'), '00:00:00:00:00:00\n')

    symlinkSync(pciDir, join(classNet, 'enp3s0'))
    symlinkSync(usbDir, join(classNet, 'enx98fc84e52d92'))
    symlinkSync(virtDir, join(classNet, 'docker0'))
    symlinkSync(loDir, join(classNet, 'lo'))

    const candidates = readLinuxSysfsCandidates(classNet)
    // 即使离线（os.networkInterfaces() 为空），板载 PCI 物理网卡也排第一位，其次 USB，最后 docker0，lo 被过滤。
    const macs = selectDeviceMacs({}, candidates)
    assert.deepEqual(macs, ['d8:bb:c1:12:34:56', '98:fc:84:e5:2d:92', '02:42:ac:11:00:01'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('parseWindowsGetmacCsv reads disconnected physical NICs ahead of USB, Hyper-V, VMware, and VPN adapters', () => {
  const sample = [
    '"vEthernet (WSL)","Hyper-V Virtual Ethernet Adapter","00-15-5D-12-34-56","\\Device\\Tcpip_{1}"',
    '"VMware Network Adapter VMnet8","VMware Virtual Ethernet Adapter for VMnet8","00-50-56-C0-00-08","\\Device\\Tcpip_{2}"',
    '"USB Ethernet","Realtek USB GbE Family Controller","98-FC-84-E5-2D-92","\\Device\\Tcpip_{3}"',
    '"以太网","Realtek PCIe GbE Family Controller","A4-BB-6D-77-88-99","媒体已断开连接"',
    '"WLAN","Intel(R) Wi-Fi 6 AX201 160MHz","B8-9A-2A-11-22-33","Media disconnected"',
    '"蓝牙网络连接","Bluetooth Device (Personal Area Network)","C0-DE-F0-11-22-33","媒体已断开连接"',
    '"Clash","Clash Tunnel","N/A","Hardware not present"',
  ].join('\r\n')
  const hw = parseWindowsGetmacCsv(sample)
  const macs = selectDeviceMacs({}, hw)
  assert.equal(macs[0], 'a4:bb:6d:77:88:99')
  assert.equal(macs[1], 'b8:9a:2a:11:22:33')
  assert.equal(macs[2], '98:fc:84:e5:2d:92')
  // 虚拟/蓝牙网卡仅作为兜底排在物理网卡之后
  assert.ok(macs.indexOf('00:15:5d:12:34:56') > 2)
  assert.ok(macs.indexOf('00:50:56:c0:00:08') > 2)
  assert.ok(macs.indexOf('c0:de:f0:11:22:33') > 2)
})

test('deviceMacs returns at least one non-placeholder hardware MAC on the current host', () => {
  const macs = deviceMacs(true)
  assert.ok(macs.length > 0, 'expected at least one usable MAC on this machine')
  assert.ok(!macs.includes('02:00:00:00:00:00'))
  assert.ok(!macs.includes('00:00:00:00:00:00'))
})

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
