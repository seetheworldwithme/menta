import { createHash, verify } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { atomicText, readPrivateFile } from './private-files.ts'
import type { LicenseGrant, LicenseState } from './license-contract.ts'

export const DAY = 86_400_000
const TOLERANCE = 5 * 60_000
export function deviceCode(mac: string): string {
  return `LB1-${createHash('sha256').update(`localbuddy:1:${mac.toLowerCase().replaceAll('-', ':')}`).digest('hex').toUpperCase()}`
}
export function deviceMacs(): string[] {
  return [...new Set(Object.values(networkInterfaces()).flatMap(entries => entries ?? [])
    .filter(entry => !entry.internal && /^(?:[\da-f]{2}:){5}[\da-f]{2}$/i.test(entry.mac) && entry.mac !== '00:00:00:00:00:00')
    .map(entry => entry.mac.toLowerCase()))].sort()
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

interface RecordState { version: 1; mac: string; trialStartedAt: number; lastSeen: number; license?: string }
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
  constructor(options: LicenseOptions) {
    this.options = options
    try {
      const stored = readPrivateFile(options.file, 32_768)
      const now = this.now()
      if (stored === undefined) {
        const mac = this.macs()[0]
        if (mac) { this.record = { version: 1, mac, trialStartedAt: now, lastSeen: now }; this.save() }
      } else {
        const record = JSON.parse(options.decrypt(stored)) as RecordState
        if (record?.version !== 1 || !/^(?:[\da-f]{2}:){5}[\da-f]{2}$/.test(record.mac)
          || !Number.isSafeInteger(record.trialStartedAt) || record.trialStartedAt < 0 || !Number.isSafeInteger(record.lastSeen)
          || record.lastSeen < record.trialStartedAt || (record.license !== undefined && typeof record.license !== 'string')) throw new Error('Invalid activation storage')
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
  snapshot(): LicenseState {
    const now = this.now(), record = this.record
    const macs = this.macs()
    const device = record ? deviceCode(record.mac) : macs[0] ? deviceCode(macs[0]) : ''
    const result = (status: LicenseState['status'], expiresAt: number | null = null): LicenseState => ({ device, status,
      allowed: status === 'trial' || status === 'active', expiresAt, remainingDays: expiresAt === null ? 0 : Math.max(0, Math.ceil((expiresAt - now) / DAY)) })
    if (!macs.length) return result('no-device')
    if (this.error || !record) return result('storage-error')
    if (!macs.includes(record.mac)) return result('device-mismatch')
    if (now + TOLERANCE < Math.max(record.lastSeen, this.highWater)) return result('clock-error')
    this.highWater = Math.max(this.highWater, now)
    record.lastSeen = Math.max(record.lastSeen, now)
    if (now - this.savedAt >= 60_000) {
      try { this.save() } catch { this.error = true; return result('storage-error') }
    }
    let expiresAt = record.trialStartedAt === 0 ? 0 : record.trialStartedAt + 30 * DAY
    let status: 'trial' | 'active' = 'trial'
    if (record.license) {
      try {
        const grant = verifyLicense(record.license, this.options.publicKey)
        if (grant.device !== device) return result('device-mismatch')
        if (grant.startsAt <= now && grant.expiresAt > expiresAt) { expiresAt = grant.expiresAt; status = 'active' }
      } catch { return result('storage-error') }
    }
    return result(now < expiresAt ? status : 'expired', expiresAt)
  }
  activate(token: string): void {
    const current = this.snapshot(), now = this.now()
    if (current.status === 'clock-error' || current.status === 'no-device' || current.status === 'device-mismatch') throw new Error(current.status)
    const grant = verifyLicense(token, this.options.publicKey)
    if (grant.device !== current.device) throw new Error('device-mismatch')
    if (grant.startsAt > now) throw new Error('not-started')
    if (grant.expiresAt <= now) throw new Error('expired-license')
    if (current.allowed && grant.expiresAt <= (current.expiresAt ?? 0)) throw new Error('shorter-license')
    const previous = this.record
    this.record = { version: 1, mac: previous?.mac ?? this.macs()[0]!, trialStartedAt: previous?.trialStartedAt ?? 0,
      lastSeen: Math.max(now, previous?.lastSeen ?? 0), license: token.trim() }
    try { this.save(); this.error = false } catch { this.record = previous; this.error = true; throw new Error('storage-error') }
  }
  assertAllowed(): void { if (!this.snapshot().allowed) throw new Error('activation-required') }
}
