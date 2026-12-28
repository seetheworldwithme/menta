/** Release-owned presentation bundles; never downloaded into a user's Profile at startup. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { bundlePatchPaths, loadOverlayPatches, type Profile } from '@deepseek-ai/dsh-app-boot'

export const OPENMEMFIT_BUNDLES = [
  '@michengai/dsh-codex-ui',
  '@michengai/dsh-skills-manager',
  '@michengai/dsh-archive-manager',
  'dsh-browser-playwright-codex',
  '@fooxe/dsh-memory',
  '@guowenzhang/dsh-mcp-manager',
  'dsh-usage-guard',
] as const

/** Defaults introduced after the first presentation preview; older explicit choices stay intact. */
export const OPENMEMFIT_CAPABILITY_BUNDLES = OPENMEMFIT_BUNDLES.slice(3)
export const OPENMEMFIT_BUNDLE_VERSION = 2

/** Resolve from the installation, even when a Profile contains an older copy of the same bundle. */
export function openmemfitLayers(installAnchor: string, selected: readonly string[] = OPENMEMFIT_BUNDLES): Profile['layers'] {
  return installedBundleLayers(installAnchor, OPENMEMFIT_BUNDLES.filter(name => selected.includes(name)))
}

export function installedBundleLayers(installAnchor: string, packageNames: readonly string[]): Profile['layers'] {
  const require = createRequire(installAnchor)
  return packageNames.map(packageName => {
    const manifestPath = require.resolve(`${packageName}/package.json`)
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
