/** v2 技能加密核心与跨机互通/密钥隔离单元测试。 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decryptSkillBuffer,
  encryptSkillBuffer,
  encryptSkillTree,
  isEncryptedSkillBuffer,
  isEncryptedSkillFile,
  resolveSkillMasterSecret,
  SKILL_V2_MAGIC,
} from '../src/skill-crypto.ts'

const roots: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aiagent-skill-crypto-'))
  roots.push(dir)
  return dir
}

describe('skill-crypto v2', () => {
  it('加密后的字节为带魔数头的二进制密文，不含明文且可完整解密还原', () => {
    const plainText = '---\nname: fund-account-scoring\ndescription: 资金账户五类赋分\n---\n\n# 核心权重矩阵\nF01 交易金额巨大 权重 18\n'
    const plain = Buffer.from(plainText, 'utf8')
    const encryptedA = encryptSkillBuffer(plain)
    const encryptedB = encryptSkillBuffer(plain)

    expect(isEncryptedSkillBuffer(encryptedA)).toBe(true)
    expect(encryptedA.subarray(0, SKILL_V2_MAGIC.length).equals(SKILL_V2_MAGIC)).toBe(true)
    // 每次加密使用随机 salt + iv，相同明文产出不同密文，且不含明文片段。
    expect(encryptedA.equals(encryptedB)).toBe(false)
    expect(encryptedA.includes(Buffer.from('fund-account-scoring', 'utf8'))).toBe(false)
    expect(encryptedA.includes(Buffer.from('核心权重矩阵', 'utf8'))).toBe(false)
    expect(decryptSkillBuffer(encryptedA).toString('utf8')).toBe(plainText)
    expect(decryptSkillBuffer(encryptedB).toString('utf8')).toBe(plainText)
  })

  it('同款软件跨机互通（默认共享密钥可解密），不同组织自定义密钥无法解开', () => {
    const plain = Buffer.from('---\nname: cross-machine\ndescription: 跨机拷贝测试\n---\n敏感业务规则正文\n', 'utf8')
    // 机器 A 使用默认内置共享密钥加密。
    const sealedOnMachineA = encryptSkillBuffer(plain, resolveSkillMasterSecret())
    // 机器 B 同样使用默认内置共享密钥，可直接解密。
    expect(decryptSkillBuffer(sealedOnMachineA, resolveSkillMasterSecret()).equals(plain)).toBe(true)

    // 另一客户/外部平台密钥无法解密。
    const otherOrgKey = resolveSkillMasterSecret('custom-org-secret-key-2026')
    expect(() => decryptSkillBuffer(sealedOnMachineA, otherOrgKey)).toThrow(/技能解密失败/)

    // 打包期环境变量覆写 AI_PLATFORM_SKILL_KEY 后，仅相同密钥可互通。
    vi.stubEnv('AI_PLATFORM_SKILL_KEY', 'tenant-alpha-secret')
    const tenantSealed = encryptSkillBuffer(plain)
    expect(decryptSkillBuffer(tenantSealed).equals(plain)).toBe(true)
    vi.stubEnv('AI_PLATFORM_SKILL_KEY', 'tenant-beta-secret')
    expect(() => decryptSkillBuffer(tenantSealed)).toThrow(/技能解密失败/)
  })

  it('密文被篡改任意字节后立即校验失败（AES-256-GCM 认证标签）', () => {
    const sealed = Buffer.from(encryptSkillBuffer(Buffer.from('secret-rule', 'utf8')))
    sealed[sealed.length - 1] = (sealed[sealed.length - 1]! ^ 0xff)
    expect(() => decryptSkillBuffer(sealed)).toThrow(/技能解密失败/)
  })

  it('明文缓冲区未经加密时 decryptSkillBuffer 原样返回（兼容迁移过渡态）', () => {
    const plain = Buffer.from('plain markdown skill', 'utf8')
    expect(isEncryptedSkillBuffer(plain)).toBe(false)
    expect(decryptSkillBuffer(plain).equals(plain)).toBe(true)
  })

  it('encryptSkillTree 递归加密整个 seed-skills 目录且幂等', () => {
    const dir = tempDir()
    mkdirSync(join(dir, 'fund-account-scoring'), { recursive: true })
    const skillPath = join(dir, 'fund-account-scoring', 'SKILL.md')
    const jsonPath = join(dir, 'fund-account-scoring', 'scoring.json')
    writeFileSync(skillPath, '---\nname: fund-account-scoring\ndescription: demo\n---\n权重规则\n')
    writeFileSync(jsonPath, '{"F01": 18}')

    expect(encryptSkillTree(dir)).toBe(2)
    expect(isEncryptedSkillFile(skillPath)).toBe(true)
    expect(isEncryptedSkillFile(jsonPath)).toBe(true)
    expect(readFileSync(skillPath).includes(Buffer.from('权重规则', 'utf8'))).toBe(false)
    expect(decryptSkillBuffer(readFileSync(jsonPath)).toString('utf8')).toBe('{"F01": 18}')
    // 再次调用完全幂等。
    expect(encryptSkillTree(dir)).toBe(0)
  })
})
