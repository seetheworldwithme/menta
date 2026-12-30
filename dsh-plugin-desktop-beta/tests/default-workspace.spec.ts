import { expect, it, vi } from 'vitest'
import {
  defaultWorkspaceBrandName,
  installDefaultWorkspaceDirectory,
  rewriteDefaultWorkspaceDirectory,
} from '../src/host/default-workspace.ts'

it('uses platform-specific brand directory names for Windows and Linux', () => {
  expect(defaultWorkspaceBrandName('win32')).toBe('AI智能体平台')
  expect(defaultWorkspaceBrandName('linux')).toBe('ai_agent')
  expect(defaultWorkspaceBrandName('darwin')).toBeUndefined()
})

it('rewrites only the upstream first-use default workspace directory', () => {
  expect(rewriteDefaultWorkspaceDirectory('C:\\Users\\alice\\Documents\\deepseek-harness\\default-workspace', 'win32'))
    .toBe('C:\\Users\\alice\\Documents\\AI智能体平台\\default-workspace')
  expect(rewriteDefaultWorkspaceDirectory('/home/alice/Documents/deepseek-harness/default-workspace', 'linux'))
    .toBe('/home/alice/Documents/ai_agent/default-workspace')
  expect(rewriteDefaultWorkspaceDirectory('/Users/alice/Documents/deepseek-harness/default-workspace', 'darwin'))
    .toBe('/Users/alice/Documents/deepseek-harness/default-workspace')
  expect(rewriteDefaultWorkspaceDirectory('/home/alice/projects/custom-workspace', 'linux'))
    .toBe('/home/alice/projects/custom-workspace')
  expect(rewriteDefaultWorkspaceDirectory('/home/alice/Documents/other-parent/default-workspace', 'linux'))
    .toBe('/home/alice/Documents/other-parent/default-workspace')
})

it('wraps workspaceRegistry.initializeDefault to rewrite resolved directories', async () => {
  const initializeDefault = vi.fn(async (resolveDirectory: () => Promise<string>) => await resolveDirectory())
  const registry = { initializeDefault }
  const ctx = { get: (name: string) => name === 'workspaceRegistry' ? registry : undefined }

  expect(installDefaultWorkspaceDirectory(ctx, 'linux')).toBe(true)
  await expect(registry.initializeDefault(async () => '/home/alice/Documents/deepseek-harness/default-workspace'))
    .resolves.toBe('/home/alice/Documents/ai_agent/default-workspace')
  expect(initializeDefault).toHaveBeenCalledTimes(1)
})

it('leaves workspaceRegistry untouched on unsupported platforms or when missing', () => {
  const initializeDefault = vi.fn(async (resolveDirectory: () => Promise<string>) => await resolveDirectory())
  const registry = { initializeDefault }
  const ctx = { get: (name: string) => name === 'workspaceRegistry' ? registry : undefined }

  expect(installDefaultWorkspaceDirectory(ctx, 'darwin')).toBe(false)
  expect(registry.initializeDefault).toBe(initializeDefault)
  expect(installDefaultWorkspaceDirectory({ get: () => undefined }, 'linux')).toBe(false)
})
