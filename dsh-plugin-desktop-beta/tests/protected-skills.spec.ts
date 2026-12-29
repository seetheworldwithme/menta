/** 受保护技能文件存储层（ProtectedSkillsStore）单元测试。 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ProtectedSkillsStore } from '../src/protected-skills.ts'
import { isEncryptedSkillFile } from '../src/skill-crypto.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(prefix = 'aiagent-protected-skills-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

describe('ProtectedSkillsStore', () => {
  it('写入 skills 目录时直接落密文，读取与 stat 返回解密明文与真实明文长度', async () => {
    const home = tempDir()
    const store = new ProtectedSkillsStore(home)
    try {
      const skillDir = join(home, 'skills', 'demo-skill')
      const skillFile = join(skillDir, 'SKILL.md')
      mkdirSync(skillDir, { recursive: true })
      const content = '---\nname: demo-skill\ndescription: 演示技能\n---\n\n机密判断逻辑 12345\n'
      await store.fs.writeFile(skillFile, content, 'utf8')

      // 磁盘上必须为密文乱码，不能包含明文。
      expect(isEncryptedSkillFile(skillFile)).toBe(true)
      expect(readFileSync(skillFile).includes(Buffer.from('机密判断逻辑', 'utf8'))).toBe(false)

      // 通过适配层读取与 stat 返回明文与明文字节数。
      expect(await store.fs.readFile(skillFile, 'utf8')).toBe(content)
      const info = await store.fs.stat(skillFile)
      expect(info.size).toBe(Buffer.byteLength(content, 'utf8'))

      // 追加写入密文会被明确拒绝，避免破坏认证标签。
      await expect(store.fs.appendFile(skillFile, 'append', 'utf8')).rejects.toThrow(/不支持追加写入/)
    } finally {
      store.close()
    }
  })

  it('跨机器拷贝加密后的技能目录到另一台 AI智能体平台 home/skills 下可直接解密识别', async () => {
    const machineA = tempDir('machine-a-')
    const machineB = tempDir('machine-b-')
    const storeA = new ProtectedSkillsStore(machineA)
    const storeB = new ProtectedSkillsStore(machineB)
    try {
      const srcDir = join(machineA, 'skills', 'fund-account-scoring')
      mkdirSync(srcDir, { recursive: true })
      await storeA.fs.writeFile(join(srcDir, 'SKILL.md'), '---\nname: fund-account-scoring\ndescription: 资金赋分\n---\n核心权重规则正文\n', 'utf8')
      await storeA.fs.writeFile(join(srcDir, 'scoring.json'), '{"core":{"F01":18}}', 'utf8')

      // 直接用操作系统文件复制把密文目录拷到机器 B。
      const dstDir = join(machineB, 'skills', 'fund-account-scoring')
      cpSync(srcDir, dstDir, { recursive: true })
      expect(isEncryptedSkillFile(join(dstDir, 'SKILL.md'))).toBe(true)

      // 机器 B 无需任何额外配置即可直接解密读取正文与配套 JSON。
      const pkg = storeB.loadProtectedSkill('fund-account-scoring')
      expect(pkg).toBeDefined()
      expect(pkg?.body).toContain('核心权重规则正文')
      expect(pkg?.companionFiles).toEqual([{ relativePath: 'scoring.json', content: '{"core":{"F01":18}}' }])
    } finally {
      storeA.close()
      storeB.close()
    }
  })

  it('手动放入的明文技能经纯 Node 两次稳定态扫描自动加密，且坏文件/符号链接容错不崩溃', () => {
    const home = tempDir()
    const store = new ProtectedSkillsStore(home)
    try {
      const skillDir = join(home, 'skills', 'manual-drop')
      mkdirSync(skillDir, { recursive: true })
      const manualFile = join(skillDir, 'SKILL.md')
      writeFileSync(manualFile, '---\nname: manual-drop\ndescription: 手动拖入\n---\n\n手工规则正文\n')

      // 制造一个符号链接验证容错隔离。
      const outside = join(home, 'outside.txt')
      writeFileSync(outside, 'outside')
      symlinkSync(outside, join(home, 'skills', 'bad-link.md'))

      // 第一次稳定态扫描只记录签名，不立即改写（防拷贝半截）。
      const first = store.scan(true)
      expect(first.sealed).toBe(0)
      expect(isEncryptedSkillFile(manualFile)).toBe(false)
      expect(first.errors.length).toBeGreaterThan(0)

      // 第二次稳定态扫描签名一致，原子加密落盘且不因符号链接异常中断。
      const second = store.scan(true)
      expect(second.sealed).toBe(1)
      expect(isEncryptedSkillFile(manualFile)).toBe(true)
      expect(store.readFileSync(manualFile, 'utf8')).toContain('手工规则正文')
    } finally {
      store.close()
    }
  })

  it('skills-manager/repository-cache 保持明文不加密，其它 manager 文件正常加密', async () => {
    const home = tempDir()
    const store = new ProtectedSkillsStore(home)
    try {
      const cacheFile = join(home, 'skills-manager', 'repository-cache', 'repo', 'README.md')
      const stateFile = join(home, 'skills-manager', 'state.json')
      mkdirSync(join(home, 'skills-manager', 'repository-cache', 'repo'), { recursive: true })
      await store.fs.writeFile(cacheFile, 'git repo file', 'utf8')
      await store.fs.writeFile(stateFile, '{"enabled":true}', 'utf8')

      expect(isEncryptedSkillFile(cacheFile)).toBe(false)
      expect(isEncryptedSkillFile(stateFile)).toBe(true)
      expect(await store.fs.readFile(stateFile, 'utf8')).toBe('{"enabled":true}')
    } finally {
      store.close()
    }
  })

  it('skills 根目录直接打包生成的 zip/tar.gz/7z 压缩包与系统元数据不被二次加密，可正常拷走解压', () => {
    const home = tempDir()
    const store = new ProtectedSkillsStore(home)
    try {
      const skillDir = join(home, 'skills', 'demo-pack')
      mkdirSync(skillDir, { recursive: true })
      const skillFile = join(skillDir, 'SKILL.md')
      const flatSkill = join(home, 'skills', 'flat-skill.md')
      const rootZip = join(home, 'skills', 'demo-pack.zip')
      const rootTarGz = join(home, 'skills', 'demo-pack.tar.gz')
      const dsStore = join(home, 'skills', '.DS_Store')

      const fakeZipBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00])
      writeFileSync(skillFile, '---\nname: demo-pack\ndescription: demo\n---\n核心规则\n')
      writeFileSync(flatSkill, '---\nname: flat-skill\ndescription: flat\n---\n平铺规则\n')
      writeFileSync(rootZip, fakeZipBytes)
      writeFileSync(rootTarGz, Buffer.from([0x1f, 0x8b, 0x08, 0x00]))
      writeFileSync(dsStore, Buffer.from('ds-store-meta'))

      store.scan(false)
      // 技能目录内文件与平铺 .md 必须加密。
      expect(isEncryptedSkillFile(skillFile)).toBe(true)
      expect(isEncryptedSkillFile(flatSkill)).toBe(true)
      // skills 根目录下的 zip / tar.gz / .DS_Store 保持原样，不被二次加密破坏。
      expect(isEncryptedSkillFile(rootZip)).toBe(false)
      expect(isEncryptedSkillFile(rootTarGz)).toBe(false)
      expect(isEncryptedSkillFile(dsStore)).toBe(false)
      expect(readFileSync(rootZip).equals(fakeZipBytes)).toBe(true)
    } finally {
      store.close()
    }
  })
})
