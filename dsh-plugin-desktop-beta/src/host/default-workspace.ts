/** Platform-branded default Workspace directory override for first-use initialization. */
import { posix, win32 } from 'node:path'

const UPSTREAM_PARENT_DIRECTORY = 'deepseek-harness'
const DEFAULT_WORKSPACE_DIRECTORY = 'default-workspace'

export function defaultWorkspaceBrandName(platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform === 'win32') return 'AI智能体平台'
  if (platform === 'linux') return 'ai_agent'
  return undefined
}

export function rewriteDefaultWorkspaceDirectory(candidate: string, platform: NodeJS.Platform = process.platform): string {
  const brand = defaultWorkspaceBrandName(platform)
  if (brand === undefined) return candidate
  const paths = platform === 'win32' ? win32 : posix
  const leaf = paths.basename(candidate)
  if (leaf !== DEFAULT_WORKSPACE_DIRECTORY) return candidate
  const parent = paths.dirname(candidate)
  if (paths.basename(parent) !== UPSTREAM_PARENT_DIRECTORY) return candidate
  return paths.join(paths.dirname(parent), brand, leaf)
}

interface WorkspaceRegistryLike {
  initializeDefault?: (resolveDirectory: () => Promise<string>) => Promise<unknown>
}

interface HostContextLike {
  get?: (name: string) => unknown
}

/**
 * Override only the first-use directory returned during `initializeDefault`.
 * Existing Workspaces and data are unaffected because upstream skips calling
 * `resolveDirectory` once any Workspace or Session exists.
 */
export function installDefaultWorkspaceDirectory(ctx: HostContextLike, platform: NodeJS.Platform = process.platform): boolean {
  if (defaultWorkspaceBrandName(platform) === undefined) return false
  const registry = ctx.get?.('workspaceRegistry') as WorkspaceRegistryLike | undefined
  if (registry === undefined || typeof registry.initializeDefault !== 'function') return false
  const original = registry.initializeDefault.bind(registry)
  registry.initializeDefault = (resolveDirectory) => original(async () => rewriteDefaultWorkspaceDirectory(await resolveDirectory(), platform))
  return true
}
