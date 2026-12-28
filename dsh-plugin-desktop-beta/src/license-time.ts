/** Display the remaining entitlement without rounding a partial day up to a full day. */
export function licenseRemainingTime(expiresAt: number, now: number): { days: number; hours: number; minutes: number; seconds: number; expired: boolean } {
  const totalSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  return { days: Math.floor(totalSeconds / 86400), hours: Math.floor(totalSeconds / 3600) % 24,
    minutes: Math.floor(totalSeconds / 60) % 60, seconds: totalSeconds % 60, expired: now >= expiresAt }
}
