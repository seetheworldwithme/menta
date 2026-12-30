import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { patchSherpaLinuxNode } from '../scripts/prepare-bundled-tools.ts'

describe('patchSherpaLinuxNode', () => {
  const roots: string[] = []
  afterAll(() => { for (const root of roots) rmSync(root, { force: true, recursive: true }) })

  function setup(reference: string, target: string | null): string {
    const root = mkdtempSync(join(tmpdir(), 'sherpa-patch-'))
    roots.push(root)
    const referencePath = join(root, 'scripts/node-bin/sherpa-onnx-linux-x64')
    mkdirSync(referencePath, { recursive: true })
    writeFileSync(join(referencePath, 'sherpa-onnx.node'), reference)
    if (target !== null) {
      mkdirSync(join(root, 'node_modules/sherpa-onnx-linux-x64'), { recursive: true })
      writeFileSync(join(root, 'node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node'), target)
    }
    return root
  }

  it('linux x64 下用参考文件替换目标并允许上限内符号', () => {
    if (process.platform !== 'linux' || process.arch !== 'x64') return
    const root = setup('\u007fELF minimal GLIBC_2.14', 'stale upstream GLIBC_2.32')
    patchSherpaLinuxNode(root)
    expect(readFileSync(join(root, 'node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node'), 'utf8')).toBe('\u007fELF minimal GLIBC_2.14')
  })

  it('目标内容超过 glibc 上限时打包失败', () => {
    if (process.platform !== 'linux' || process.arch !== 'x64') return
    const root = setup('\u007fELF bad GLIBC_2.34', 'old')
    expect(() => patchSherpaLinuxNode(root)).toThrow(/GLIBC_2\.34/)
  })

  it('缺参考文件或缺目标依赖时明确报错', () => {
    if (process.platform !== 'linux' || process.arch !== 'x64') return
    const withoutReference = mkdtempSync(join(tmpdir(), 'sherpa-patch-'))
    roots.push(withoutReference)
    mkdirSync(join(withoutReference, 'node_modules/sherpa-onnx-linux-x64'), { recursive: true })
    writeFileSync(join(withoutReference, 'node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node'), 'x')
    expect(() => patchSherpaLinuxNode(withoutReference)).toThrow(/参考文件/)
    const withoutTarget = setup('\u007fELF ok', null)
    expect(() => patchSherpaLinuxNode(withoutTarget)).toThrow(/sherpa-onnx\.node 不存在/)
  })
})
