/** Release-owned presentation bundles; never downloaded into a user's Profile at startup. */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { bundlePatchPaths, loadOverlayPatches, type Profile } from '@deepseek-ai/dsh-app-boot'

export const OPENMEMFIT_BUNDLES = [
  '@michengai/dsh-codex-ui',
  '@michengai/dsh-skills-manager',
  '@michengai/dsh-archive-manager',
  'dsh-browser-playwright-codex',
  '@fooxe/dsh-memory',
  '@guowenzhang/dsh-mcp-manager',
  'dsh-usage-guard',
  '@tt-a1i/archify-dsh',
  '@changfenhuang/dsh-genui',
  '@liustack/modlens',
  'billion-context',
  'cc-safety-net',
  'dsh-bi-dashboard',
  'dsh-db-tool',
  'dsh-image-gen',
  'dsh-ppt-maker',
] as const

/** Defaults introduced after the first presentation preview; older explicit choices stay intact. */
export const OPENMEMFIT_CAPABILITY_BUNDLES = OPENMEMFIT_BUNDLES.slice(3, 7)
/** Built-in market bundles migrated to the official Installed Plugins list. */
export const OPENMEMFIT_MARKET_BUNDLES = OPENMEMFIT_BUNDLES.slice(7)
export const OPENMEMFIT_BUNDLE_VERSION = 3

/** Resolve from the installation, even when a Profile contains an older copy of the same bundle. */
export function openmemfitLayers(installAnchor: string, selected: readonly string[] = OPENMEMFIT_BUNDLES): Profile['layers'] {
  return installedBundleLayers(installAnchor, OPENMEMFIT_BUNDLES.filter(name => selected.includes(name)))
}

/** Resolve a bundle's package.json even when its "exports" map omits "./package.json". */
export function resolvePackageManifest(installAnchor: string, packageName: string): string {
  const require = createRequire(installAnchor)
  try {
    return require.resolve(`${packageName}/package.json`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error
    let current = dirname(installAnchor)
    while (true) {
      const candidate = join(current, 'node_modules', ...packageName.split('/'), 'package.json')
      if (existsSync(candidate)) return candidate
      const parent = dirname(current)
      if (parent === current) throw error
      current = parent
    }
  }
}

export function installedBundleLayers(installAnchor: string, packageNames: readonly string[]): Profile['layers'] {
  return packageNames.map(packageName => {
    const manifestPath = resolvePackageManifest(installAnchor, packageName)
    const packageDir = dirname(manifestPath)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dsh?: { bundle?: { patch: string | string[] } } }
    if (!manifest.dsh?.bundle) throw new Error(`Menta bundle has no declaration: ${packageName}`)
    const patchPaths = bundlePatchPaths(packageDir, manifest.dsh.bundle)
    return { packageName, packageDir, patchPaths,
      patches: patchPaths.flatMap(path => loadOverlayPatches(packageName, path)) }
  })
}

/** Respect the manager's selection while resolving enabled product bundles from the installation. */
export function composeOpenmemfitLayers(profile: Profile, installAnchor: string): void {
  const owned = new Set<string>(OPENMEMFIT_BUNDLES)
  const selected = profile.layers.filter(layer => owned.has(layer.packageName)).map(layer => layer.packageName)
  profile.layers = profile.layers.filter(layer => !owned.has(layer.packageName))
  profile.layers.push(...openmemfitLayers(installAnchor, selected))
}
