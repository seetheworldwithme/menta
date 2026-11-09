export type Role = 'owner' | 'admin' | 'auditor' | 'member'
export type ResourceKind = 'plugin' | 'skill' | 'mcp' | 'model'
export interface User {
  id: string; username: string; name: string; role: Role; active: boolean
  groups: string[]; mustChangePassword: boolean; createdAt: string
}
export interface Policy {
  allowCustomModels: boolean; allowPersonalPlugins: boolean
  uploadSessions: boolean; uploadMemories: boolean; retentionDays: number
}
export const DEFAULT_POLICY: Policy = {
  allowCustomModels: false, allowPersonalPlugins: false,
  uploadSessions: true, uploadMemories: false, retentionDays: 90,
}
export interface Grant {
  everyone: boolean; users: string[]; groups: string[]; denyUsers: string[]; denyGroups: string[]
}
export interface Resource {
  id: string; kind: ResourceKind; name: string; description: string; enabled: boolean
  version: number; config: Record<string, unknown>; grants: Grant; hasSecret: boolean
  createdAt: string; updatedAt: string
}
export interface Principal { user: User; sessionId: string; csrf: string; kind: string }
export class HttpError extends Error {
  status: number; code: string
  constructor(status: number, message: string, code = 'REQUEST_FAILED') {
    super(message); this.status = status; this.code = code
  }
}
export function assert(condition: unknown, status: number, message: string, code?: string): asserts condition {
  if (!condition) throw new HttpError(status, message, code)
}
export function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value), 400, '请求必须是对象')
  return value as Record<string, unknown>
}
export function string(value: unknown, field: string, max = 200, min = 1): string {
  assert(typeof value === 'string' && value.trim().length >= min && value.length <= max, 400, field + '格式不正确')
  return value.trim()
}
export function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback
  assert(typeof value === 'boolean', 400, '开关值必须是布尔值'); return value
}
export function integer(value: unknown, min: number, max: number): number {
  assert(typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max, 400, '数值超出允许范围')
  return value
}
export function list(value: unknown): string[] {
  assert(Array.isArray(value) && value.length <= 1000 && value.every(v => typeof v === 'string' && v.length < 200), 400, '列表格式不正确')
  return [...new Set(value)]
}
export function policy(value: unknown, base = DEFAULT_POLICY): Policy {
  const p = object(value)
  assert(Object.keys(p).every(k => k in DEFAULT_POLICY), 400, '包含未知策略')
  return {
    allowCustomModels: bool(p.allowCustomModels, base.allowCustomModels),
    allowPersonalPlugins: bool(p.allowPersonalPlugins, base.allowPersonalPlugins),
    uploadSessions: bool(p.uploadSessions, base.uploadSessions),
    uploadMemories: bool(p.uploadMemories, base.uploadMemories),
    retentionDays: p.retentionDays === undefined ? base.retentionDays : integer(p.retentionDays, 1, 3650),
  }
}
export function canUse(user: User, r: Resource): boolean {
  const g = r.grants
  return r.enabled && !g.denyUsers.includes(user.id) && !user.groups.some(id => g.denyGroups.includes(id))
    && (g.everyone || g.users.includes(user.id) || user.groups.some(id => g.groups.includes(id)))
}
