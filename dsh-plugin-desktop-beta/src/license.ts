import { createHash, verify } from 'node:crypto'
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'
import { atomicText, readPrivateFile } from './private-files.ts'
import type { LicenseGrant, LicenseState } from './license-contract.ts'

export const DAY = 86_400_000
const TOLERANCE = 5 * 60_000

/** 明显无效或系统隐私脱敏占位 MAC（含 macOS 沙盒/隐私占位 `02:00:00:00:00:00`）。 */
const INVALID_MACS = new Set(['00:00:00:00:00:00', '02:00:00:00:00:00', 'ff:ff:ff:ff:ff:ff'])

/** 常见虚拟/桥接/VPN/临时网卡名（跨 macOS / Linux / Windows），仅作兜底，绝不优先于物理网卡。 */
const VIRTUAL_INTERFACE_NAME = /^(?:docker\d*|veth[\w.-]*|br-[\da-f]+|virbr\d*|tun\d*|tap\d*|wg\d*|tailscale\d*|utun\d*|cni\d*|flannel[\w.-]*|kube-[\w.-]*|dummy\d*|vmnet\d*|vboxnet\d*|podman\d*|awdl\d*|llw\d*|bridge\d*|vmenet\d*|anpi\d*|ap\d*|nan\d*|gif\d*|stf\d*|feth\d*|pktap\d*|ipsec\d*|lo\d*|vethernet\b|vmware\b|virtualbox\b|hyper-v\b|loopback\b|tap-windows\b|openvpn\b|clash\b|mihomo\b|meta\b|bluetooth\b|wsl\b)/i

/** 常见虚拟化厂商 OUI 前缀（VMware、Hyper-V、VirtualBox、QEMU/KVM、Docker）。 */
const VIRTUAL_MAC_PREFIXES = ['00:50:56:', '00:0c:29:', '00:05:69:', '00:15:5d:', '08:00:27:', '52:54:00:', '02:42:']

function isLocallyAdministeredMac(mac: string): boolean {
  const firstOctet = Number.parseInt(mac.slice(0, 2), 16)
  return Number.isFinite(firstOctet) && (firstOctet & 0x02) !== 0
}

function isVirtualMac(mac: string): boolean {
  return VIRTUAL_MAC_PREFIXES.some(prefix => mac.startsWith(prefix))
}

function interfaceRank(name: string, mac: string): number {
  const virtualName = VIRTUAL_INTERFACE_NAME.test(name)
  const virtualOrLocalMac = isLocallyAdministeredMac(mac) || isVirtualMac(mac)
  if (!virtualName && !virtualOrLocalMac) return 0 // 物理网卡 + IEEE 全局唯一硬件 MAC（最稳定）
  if (!virtualName) return 1                       // 非虚拟网卡名（例如 macOS 开启私有无线局域网地址的 en0）
  return 2                                         // 虚拟/桥接/VPN 网卡（仅在无物理网卡的容器/虚拟机环境兜底）
}

function compareInterfaceNames(a: string, b: string): number {
  // 优先常见主物理网卡名（如 en0、eth0、eno1、enp*、wlan0、以太网/Ethernet/WLAN）。
  const primaryScore = (name: string): number => {
    if (/^(?:en0|eth0)$/i.test(name)) return 0
    if (/^(?:eno\d+|enp\d+s\d+|ens\d+|enx[\da-f]+|eth\d+|以太网|ethernet)$/i.test(name)) return 1
    if (/^(?:wlan\d+|wlp\d+s\d+|wi-fi|wlan|en\d+)$/i.test(name)) return 2
    return 3
  }
  const scoreDiff = primaryScore(a) - primaryScore(b)
  if (scoreDiff !== 0) return scoreDiff
  return a < b ? -1 : a > b ? 1 : 0
}

export function deviceCode(mac: string): string {
  return `LB1-${createHash('sha256').update(`localbuddy:1:${mac.toLowerCase().replaceAll('-', ':')}`).digest('hex').toUpperCase()}`
}

/**
 * 从网卡表提取可用 MAC 列表，按稳定性优先排序：
 * 1. 过滤全零、广播及 macOS 隐私占位假 MAC（`02:00:00:00:00:00`）；
 * 2. 物理硬件网卡排在最前，虚拟/容器/VPN/桥接网卡排在末尾（仅作兜底并保留旧绑定兼容）。
 */
export function selectDeviceMacs(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string[] {
  const bestByMac = new Map<string, { rank: number; name: string }>()
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue
      const mac = entry.mac?.toLowerCase()
      if (!mac || !/^(?:[\da-f]{2}:){5}[\da-f]{2}$/.test(mac) || INVALID_MACS.has(mac)) continue
      const rank = interfaceRank(name, mac)
      const previous = bestByMac.get(mac)
      if (!previous || rank < previous.rank || (rank === previous.rank && compareInterfaceNames(name, previous.name) < 0)) {
        bestByMac.set(mac, { rank, name })
      }
    }
  }
  return [...bestByMac.entries()]
    .sort(([macA, a], [macB, b]) => a.rank - b.rank || compareInterfaceNames(a.name, b.name) || (macA < macB ? -1 : macA > macB ? 1 : 0))
    .map(([mac]) => mac)
}

export function deviceMacs(): string[] {
  return selectDeviceMacs(networkInterfaces())
}

export function verifyLicense(token: string, publicKey: string): LicenseGrant {
  if (token.length > 4096) throw new Error('invalid-license')
  const parts = token.trim().split('.')
  if (parts.length !== 3 || parts[0] !== 'LB1' || !parts.slice(1).every(part => /^[\w-]+$/.test(part))) throw new Error('invalid-license')
  const payload = Buffer.from(parts[1]!, 'base64url')
  const signature = Buffer.from(parts[2]!, 'base64url')
  if (signature.length !== 64 || !verify(null, payload, publicKey, signature)) throw new Error('invalid-license')
  const grant = JSON.parse(payload.toString('utf8')) as LicenseGrant
  if (grant?.version !== 1 || grant.product !== 'localbuddy' || !/^LB1-[A-F0-9]{64}$/.test(grant.device)
    || typeof grant.id !== 'string' || !grant.id || !Number.isSafeInteger(grant.startsAt) || !Number.isSafeInteger(grant.expiresAt)
    || grant.startsAt < 0 || grant.expiresAt <= grant.startsAt || grant.expiresAt > 8_640_000_000_000_000) throw new Error('invalid-license')
  return grant
}

interface RecordState {
  version: 1; mac: string; trialStartedAt: number; lastSeen: number
  /** Legacy absolute-expiry license, retained when an existing installation upgrades. */
  license?: string
  redemptions?: { token: string; redeemedAt: number }[]
}
interface LicenseOptions {
  file: string
  publicKey: string
  encrypt(text: string): string
  decrypt(text: string): string
  macs?: () => string[]
  now?: () => number
}

/** Main-process authority. Storage is outside profiles, Safe Mode and movable user data. */
export class DesktopLicense {
  private readonly options: LicenseOptions
  private record: RecordState | undefined
  private error = false
  private savedAt = 0
  private highWater = 0
  private readonly grants = new Map<string, LicenseGrant>()
  constructor(options: LicenseOptions) {
    this.options = options
    try {
      const stored = readPrivateFile(options.file, 4 * 1024 * 1024)
      const now = this.now()
      if (stored === undefined) {
        const mac = this.macs()[0]
        if (mac) { this.record = { version: 1, mac, trialStartedAt: now, lastSeen: now }; this.save() }
      } else {
        const record = JSON.parse(options.decrypt(stored)) as RecordState
        if (record?.version !== 1 || !/^(?:[\da-f]{2}:){5}[\da-f]{2}$/.test(record.mac)
          || !Number.isSafeInteger(record.trialStartedAt) || record.trialStartedAt < 0 || !Number.isSafeInteger(record.lastSeen)
          || record.lastSeen < record.trialStartedAt || (record.license !== undefined && typeof record.license !== 'string')
          || (record.redemptions !== undefined && (!Array.isArray(record.redemptions) || record.redemptions.length > 512
            || record.redemptions.some(entry => !entry || typeof entry.token !== 'string' || !Number.isSafeInteger(entry.redeemedAt)
              || entry.redeemedAt < 0 || entry.redeemedAt > record.lastSeen)))) throw new Error('Invalid activation storage')
        // 兼容旧版在 macOS 沙盒/隐私模式下误绑定的占位假 MAC（02:00:00:00:00:00）：
        // 若尚未绑定任何已购激活码，则原地迁移到当前稳定物理网卡，严格保留原始 trialStartedAt 与 lastSeen（不重置试用期）。
        if (INVALID_MACS.has(record.mac.toLowerCase()) && !record.license && !(record.redemptions?.length)) {
          const liveMac = this.macs()[0]
          if (liveMac) {
            record.mac = liveMac
            this.record = record
            this.save()
            return
          }
        }
        this.record = record
      }
    } catch { this.error = true }
  }
  private now(): number { return (this.options.now ?? Date.now)() }
  private macs(): string[] { return (this.options.macs ?? deviceMacs)() }
  private save(): void {
    atomicText(this.options.file, this.options.encrypt(JSON.stringify(this.record)))
    this.savedAt = this.now()
  }
  private grant(token: string): LicenseGrant {
    let grant = this.grants.get(token)
    if (!grant) { grant = verifyLicense(token, this.options.publicKey); this.grants.set(token, grant) }
    return grant
  }
  private entitlement(record: RecordState, device: string): { expiresAt: number; activated: boolean; used: Set<string> } {
    let expiresAt = record.trialStartedAt === 0 ? 0 : record.trialStartedAt + 30 * DAY
    let activated = false
    const used = new Set<string>()
    if (record.license) {
      const grant = this.grant(record.license)
      if (grant.device !== device) throw new Error('device-mismatch')
      used.add(grant.id)
      if (grant.expiresAt > expiresAt) { expiresAt = grant.expiresAt; activated = true }
    }
    for (const entry of record.redemptions ?? []) {
      const grant = this.grant(entry.token)
      if (grant.device !== device || used.has(grant.id) || entry.redeemedAt < grant.startsAt || entry.redeemedAt >= grant.expiresAt) throw new Error('Invalid redemption history')
      used.add(grant.id)
      expiresAt = Math.max(expiresAt, entry.redeemedAt) + grant.expiresAt - grant.startsAt
      if (!Number.isSafeInteger(expiresAt) || expiresAt > 8_640_000_000_000_000) throw new Error('Invalid expiration')
      activated = true
    }
    return { expiresAt, activated, used }
  }
  snapshot(): LicenseState {
    const now = this.now(), record = this.record
    const macs = this.macs()
    const boundLive = record !== undefined && macs.includes(record.mac)
    // 当原绑定网卡已失效（device-mismatch）时，展示当前在线主网卡的设备码，方便管理员签发新激活码恢复绑定。
    const device = boundLive
      ? deviceCode(record.mac)
      : macs[0]
        ? deviceCode(macs[0])
        : record ? deviceCode(record.mac) : ''
    const result = (status: LicenseState['status'], expiresAt: number | null = null): LicenseState => ({ device, status,
      allowed: status === 'trial' || status === 'active', expiresAt, remainingDays: expiresAt === null ? 0 : Math.max(0, Math.ceil((expiresAt - now) / DAY)) })
    if (!macs.length) return result('no-device')
    if (this.error || !record) return result('storage-error')
    if (!boundLive) return result('device-mismatch')
    if (now + TOLERANCE < Math.max(record.lastSeen, this.highWater)) return result('clock-error')
    this.highWater = Math.max(this.highWater, now)
    record.lastSeen = Math.max(record.lastSeen, now)
    if (now - this.savedAt >= 60_000) {
      try { this.save() } catch { this.error = true; return result('storage-error') }
    }
    try {
      const { expiresAt, activated } = this.entitlement(record, device)
      return result(now < expiresAt ? activated ? 'active' : 'trial' : 'expired', expiresAt)
    } catch { return result('storage-error') }
  }
  activate(token: string): void {
    const current = this.snapshot(), now = this.now()
    if (current.status === 'clock-error' || current.status === 'no-device') throw new Error(current.status)
    const trimmed = token.trim()
    const grant = this.grant(trimmed)
    const liveMacs = this.macs()

    // 网卡变更或旧假 MAC 导致的 device-mismatch：允许使用为当前在线网卡签发的有效新激活码重新绑定恢复，
    // 但不赠送新的 30 天试用（trialStartedAt: 0），并保留时间高水位线防止回拨绕过。
    if (current.status === 'device-mismatch') {
      const matchedMac = liveMacs.find(mac => deviceCode(mac) === grant.device)
      if (!matchedMac) throw new Error('device-mismatch')
      if (grant.startsAt > now) throw new Error('not-started')
      if (grant.expiresAt <= now) throw new Error('expired-license')
      const previous = this.record
      const next: RecordState = {
        version: 1,
        mac: matchedMac,
        trialStartedAt: 0,
        lastSeen: Math.max(now, previous?.lastSeen ?? 0, this.highWater),
        redemptions: [{ token: trimmed, redeemedAt: now }],
      }
      this.entitlement(next, deviceCode(matchedMac))
      this.record = next
      try { this.save(); this.error = false } catch { this.record = previous; this.error = true; throw new Error('storage-error') }
      return
    }

    if (grant.device !== current.device) throw new Error('device-mismatch')
    if (grant.startsAt > now) throw new Error('not-started')
    if (grant.expiresAt <= now) throw new Error('expired-license')
    const previous = this.record
    if (previous) {
      // A history we cannot validate must not be discarded to redeem spent codes again.
      const entitlement = this.entitlement(previous, current.device)
      if (entitlement.used.has(grant.id)) throw new Error('already-redeemed')
    }
    const redemptions = [...(previous?.redemptions ?? []), { token: trimmed, redeemedAt: now }]
    if (redemptions.length > 512) throw new Error('license-history-full')
    const next: RecordState = { ...previous, version: 1, mac: previous?.mac ?? liveMacs[0]!, trialStartedAt: previous?.trialStartedAt ?? 0,
      lastSeen: Math.max(now, previous?.lastSeen ?? 0), redemptions }
    this.entitlement(next, current.device)
    this.record = next
    try { this.save(); this.error = false } catch { this.record = previous; this.error = true; throw new Error('storage-error') }
  }
  assertAllowed(): void { if (!this.snapshot().allowed) throw new Error('activation-required') }
}
