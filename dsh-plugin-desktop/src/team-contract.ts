/** Desktop-owned wire contract for the independently deployed Menta team service. */
export const TEAM_ROUTE = '/api/menta-team'
export interface TeamPolicy {
  allowCustomModels: boolean; allowPersonalPlugins: boolean
  uploadSessions: boolean; uploadMemories: boolean; retentionDays: number
}
export interface TeamResource {
  id: string; kind: 'plugin' | 'skill' | 'mcp' | 'model'; name: string; description: string
  enabled: boolean; version: number; config: Record<string, unknown>
  artifact?: { sha256: string; size: number }
}
export interface TeamIdentity { id: string; name: string; username: string; role: string; mustChangePassword: boolean }
export interface TeamCatalog {
  organization: string; user: TeamIdentity; policy: TeamPolicy; resources: TeamResource[]; syncedAt: string
}
export interface TeamState {
  serverUrl: string; managed: boolean; signedIn: boolean; user?: TeamIdentity | undefined; catalog?: TeamCatalog | undefined
  error?: string | undefined; pendingUploads: number; installed: Record<string, { name: string; version: string; sha256: string }>
}
