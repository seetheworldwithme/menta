/** Release-owned presentation bundles; never downloaded into a user's Profile at startup. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { bundlePatchPaths, loadOverlayPatches, type Profile } from '@deepseek-ai/dsh-app-boot'

export const OPENMEMFIT_BUNDLES = [
  '@michengai/dsh-codex-ui',
  '@michengai/dsh-skills-manager',
  '@michengai/dsh-archive-manager',
] as const

/** Resolve from the installation, even when a Profile contains an older copy of the same bundle. */
export function openmemfitLayers(installAnchor: string): Profile['layers'] {
  const require = createRequire(installAnchor)
  return OPENMEMFIT_BUNDLES.map(packageName => {
    const manifestPath = require.resolve(`${packageName}/package.json`)
    const packageDir = dirname(manifestPath)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { dsh?: { bundle?: { patch: string | string[] } } }
    if (!manifest.dsh?.bundle) throw new Error(`OpenMemfit bundle has no declaration: ${packageName}`)
    const patchPaths = bundlePatchPaths(packageDir, manifest.dsh.bundle)
    return { packageName, packageDir, patchPaths,
      patches: patchPaths.flatMap(path => loadOverlayPatches(packageName, path)) }
  })
}

/** Preserve Profile configuration while giving shipped components one, installation-owned layer each. */
export function composeOpenmemfitLayers(profile: Profile, installAnchor: string): void {
  const owned = new Set<string>(OPENMEMFIT_BUNDLES)
  profile.layers = profile.layers.filter(layer => !owned.has(layer.packageName))
  profile.layers.push(...openmemfitLayers(installAnchor))
}
