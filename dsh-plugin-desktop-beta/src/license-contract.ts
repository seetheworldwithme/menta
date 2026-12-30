/** Public activation state; signing keys and stored licenses never enter diagnostics. */
export interface LicenseState {
  device: string
  status: 'trial' | 'active' | 'expired' | 'device-mismatch' | 'clock-error' | 'storage-error' | 'no-device'
  allowed: boolean
  expiresAt: number | null
  remainingDays: number
}

export interface LicenseGrant {
  version: 1
  product: 'localbuddy'
  device: string
  id: string
  startsAt: number
  expiresAt: number
}
