import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { assert } from './types.ts'
const scrypt = promisify(scryptCallback)
export const token = () => randomBytes(32).toString('base64url')
export const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export async function passwordHash(password: string): Promise<string> {
  assert(typeof password === 'string' && password.length >= 12 && password.length <= 256, 400, '密码需为 12–256 个字符')
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64) as Buffer
  return 'scrypt:' + salt + ':' + derived.toString('hex')
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, digest] = stored.split(':')
  if (!salt || !digest || typeof password !== 'string' || password.length > 256) return false
  const actual = await scrypt(password, salt, 64) as Buffer
  const expected = Buffer.from(digest, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
export class Vault {
  private key: Buffer
  constructor(key: string) {
    assert(/^[a-fA-F0-9]{64}$/.test(key), 500, 'MENTA_MASTER_KEY 必须是 32 字节十六进制密钥')
    this.key = Buffer.from(key, 'hex')
  }
  encrypt(value: string, context: string): string {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(context))
    const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return [iv, cipher.getAuthTag(), bytes].map(b => b.toString('base64url')).join('.')
  }
  decrypt(value: string, context: string): string {
    const [iv, tag, bytes] = value.split('.').map(b => Buffer.from(b, 'base64url'))
    assert(iv && tag && bytes, 500, '密钥数据损坏')
    const cipher = createDecipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(context)); cipher.setAuthTag(tag)
    return Buffer.concat([cipher.update(bytes), cipher.final()]).toString('utf8')
  }
}
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 20) return '[depth limit]'
  if (typeof value === 'string') return value.replace(/\bBearer\s+[\w.+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[\w-]{8,}/g, '[redacted]')
    .replace(/((?:api[_-]?key|password|secret|token)\s*[=:]\s*)[^\s,;"']+/gi, '$1[redacted]')
  if (Array.isArray(value)) return value.map(v => redact(v, depth + 1))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, /password|secret|authorization|api.?key|access.?token|refresh.?token|cookie/i.test(k) ? '[redacted]' : redact(v, depth + 1)]))
  return value
}
