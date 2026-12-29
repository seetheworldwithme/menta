/**
 * AI智能体平台技能加密核心（v2）：
 * - 纯 Node `node:crypto` 实现，零系统凭据/外部进程依赖（Windows / macOS / 麒麟 Linux 全平台稳定）。
 * - 使用应用级共享根密钥 + 每文件随机 Salt 的 HKDF-SHA256 派生 AES-256-GCM 密钥：
 *   - 磁盘上为不可读二进制密文，双击或命令行查看均显示乱码，复制到其他智能体平台无法识别；
 *   - 拷贝到另一台装有本软件的电脑对应 skills 目录后可直接解密使用；
 *   - 支持构建/打包期通过环境变量 `AI_PLATFORM_SKILL_KEY` 覆写组织专属根密钥。
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

declare const __AI_PLATFORM_SKILL_KEY_OVERRIDE__: string | undefined

/**
 * 16 字节二进制魔数 + 版本头（含非 ASCII/控制字节，编辑器与终端视为二进制乱码，且不可能被误解析为 YAML frontmatter）。
 * 布局：[16B MAGIC][16B SALT][12B IV][16B AUTHTAG][CIPHERTEXT...]
 */
export const SKILL_V2_MAGIC = Buffer.from([
  0x89, 0x41, 0x49, 0x53, 0x4b, 0x49, 0x4c, 0x4c,
  0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x02, 0x00, 0x01,
])
export const SKILL_V2_SALT_LENGTH = 16
export const SKILL_V2_IV_LENGTH = 12
export const SKILL_V2_TAG_LENGTH = 16
export const SKILL_V2_HEADER_LENGTH = SKILL_V2_MAGIC.length + SKILL_V2_SALT_LENGTH + SKILL_V2_IV_LENGTH + SKILL_V2_TAG_LENGTH
export const SKILL_MAX_PLAINTEXT_BYTES = 64 * 1024 * 1024

const HKDF_INFO = Buffer.from('ai-agent-platform-protected-skill-envelope-v2')
const BUILTIN_MASK = 0x5a
// 分段混淆的应用共享根种子，避免源码与产物中出现显式明文密钥字符串。
const BUILTIN_SEGMENTS: readonly (readonly number[])[] = [
  [0x3b, 0x13, 0x69, 0x2f, 0x17, 0x34, 0x2e, 0x3b],
  [0x77, 0x29, 0x31, 0x33, 0x36, 0x36, 0x77, 0x2c],
  [0x68, 0x70, 0x29, 0x32, 0x3b, 0x28, 0x3f, 0x3e],
  [0x77, 0x39, 0x28, 0x35, 0x29, 0x29, 0x77, 0x37],
  [0x3b, 0x39, 0x32, 0x33, 0x34, 0x3f, 0x77, 0x6c],
  [0x62, 0x6e, 0x6f, 0x69, 0x6a, 0x6b, 0x61, 0x6d],
]

let cachedMasterSecret: Buffer | undefined

function normalizeSecretMaterial(raw: string): Buffer {
  const trimmed = raw.trim()
  if (/^[a-fA-F0-9]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex')
  return createHash('sha256').update('ai-agent-platform-custom-skill-key-v2:').update(trimmed, 'utf8').digest()
}

function deriveBuiltinMasterSecret(): Buffer {
  const raw = Buffer.alloc(BUILTIN_SEGMENTS.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (let i = 0; i < BUILTIN_SEGMENTS.length; i++) {
    for (const byte of BUILTIN_SEGMENTS[i]!) {
      raw[offset++] = byte ^ BUILTIN_MASK ^ ((i * 17) & 0x3f)
    }
  }
  return createHash('sha256')
    .update('ai-agent-platform::skill-master::v2::')
    .update(raw)
    .digest()
}

/**
 * 解析当前应用使用的 32 字节主密钥：
 * 1. 若显式传入覆写值（测试或自定义密钥），使用之；
 * 2. 否则优先读取构建/打包期注入的 `AI_PLATFORM_SKILL_KEY`（环境变量或 tsdown define）；
 * 3. 默认使用本软件内置共享主密钥（同款软件跨电脑互通）。
 */
export function resolveSkillMasterSecret(override?: string | Buffer): Buffer {
  if (override !== undefined) {
    if (Buffer.isBuffer(override)) {
      if (override.length !== 32) throw new Error('技能主密钥必须为 32 字节')
      return Buffer.from(override)
    }
    if (override.trim().length > 0) return normalizeSecretMaterial(override)
  }
  const envKey = process.env.AI_PLATFORM_SKILL_KEY
  if (typeof envKey === 'string' && envKey.trim().length > 0) return normalizeSecretMaterial(envKey)
  const buildTimeKey = typeof __AI_PLATFORM_SKILL_KEY_OVERRIDE__ === 'string' ? __AI_PLATFORM_SKILL_KEY_OVERRIDE__ : ''
  if (buildTimeKey.trim().length > 0) return normalizeSecretMaterial(buildTimeKey)
  cachedMasterSecret ??= deriveBuiltinMasterSecret()
  return Buffer.from(cachedMasterSecret)
}

function deriveFileKey(masterSecret: Buffer, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', masterSecret, salt, HKDF_INFO, 32))
}

/** 判断字节缓冲区是否已经是 v2 技能密文。 */
export function isEncryptedSkillBuffer(data: Buffer): boolean {
  return data.length >= SKILL_V2_MAGIC.length && data.subarray(0, SKILL_V2_MAGIC.length).equals(SKILL_V2_MAGIC)
}

/** 仅读取文件前 16 字节，判断磁盘文件是否已经是 v2 技能密文。 */
export function isEncryptedSkillFile(path: string): boolean {
  let fd: number | undefined
  try {
    if (!statSync(path).isFile()) return false
    fd = openSync(path, 'r')
    const head = Buffer.alloc(SKILL_V2_MAGIC.length)
    return readSync(fd, head, 0, head.length, 0) === head.length && head.equals(SKILL_V2_MAGIC)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** 将明文字节加密为 v2 技能密文信封。已加密内容不可二次加密，由调用方或此处保证幂等。 */
export function encryptSkillBuffer(plain: Buffer, masterSecret?: Buffer): Buffer {
  if (plain.length > SKILL_MAX_PLAINTEXT_BYTES) {
    throw new Error('技能单文件超过 64 MiB，拒绝加密')
  }
  const master = masterSecret ?? resolveSkillMasterSecret()
  const salt = randomBytes(SKILL_V2_SALT_LENGTH)
  const iv = randomBytes(SKILL_V2_IV_LENGTH)
  const key = deriveFileKey(master, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.concat([SKILL_V2_MAGIC, salt]))
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
    const tag = cipher.getAuthTag()
    return Buffer.concat([SKILL_V2_MAGIC, salt, iv, tag, ciphertext])
  } finally {
    key.fill(0)
    if (masterSecret === undefined) master.fill(0)
  }
}

/**
 * 解密 v2 技能密文信封；若缓冲区不带 v2 魔数头则按明文原样返回（兼容尚未完成收纳的明文文件）。
 * 带 v2 魔数头但密钥不匹配或文件损坏时抛出明确错误。
 */
export function decryptSkillBuffer(raw: Buffer, masterSecret?: Buffer): Buffer {
  if (!isEncryptedSkillBuffer(raw)) return raw
  if (raw.length < SKILL_V2_HEADER_LENGTH || raw.length > SKILL_MAX_PLAINTEXT_BYTES + SKILL_V2_HEADER_LENGTH) {
    throw new Error('受保护技能密文损坏或超出长度限制')
  }
  const saltStart = SKILL_V2_MAGIC.length
  const ivStart = saltStart + SKILL_V2_SALT_LENGTH
  const tagStart = ivStart + SKILL_V2_IV_LENGTH
  const salt = raw.subarray(saltStart, ivStart)
  const iv = raw.subarray(ivStart, tagStart)
  const tag = raw.subarray(tagStart, SKILL_V2_HEADER_LENGTH)
  const ciphertext = raw.subarray(SKILL_V2_HEADER_LENGTH)
  const master = masterSecret ?? resolveSkillMasterSecret()
  const key = deriveFileKey(master, salt)
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.concat([SKILL_V2_MAGIC, salt]))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch (error) {
    throw new Error('技能解密失败：非本软件授权密钥加密或密文已损坏', { cause: error })
  } finally {
    key.fill(0)
    if (masterSecret === undefined) master.fill(0)
  }
}

/**
 * 递归将目录下所有未加密普通文件原子加密为 v2 密文（供打包期加密 `seed-skills` 与测试使用）。
 * 跳过符号链接与临时 `.ai-seal-` 文件。
 */
export function encryptSkillTree(rootDir: string, masterSecret?: Buffer): number {
  let count = 0
  const visit = (target: string): void => {
    const info = lstatSync(target, { throwIfNoEntry: false })
    if (!info || info.isSymbolicLink()) return
    if (info.isDirectory()) {
      for (const name of readdirSync(target)) {
        if (name.startsWith('.ai-seal-')) continue
        visit(join(target, name))
      }
      return
    }
    if (!info.isFile()) return
    if (isEncryptedSkillFile(target)) return
    const plain = readFileSync(target)
    const sealed = encryptSkillBuffer(plain, masterSecret)
    // 写入前自校验可还原，避免异常破坏源文件。
    decryptSkillBuffer(sealed, masterSecret)
    const temp = join(dirname(target), `.ai-seal-${randomUUID()}`)
    try {
      writeFileSync(temp, sealed, { flag: 'wx', mode: info.mode & 0o777 })
      renameSync(temp, target)
      count++
    } finally {
      rmSync(temp, { force: true })
    }
  }
  visit(rootDir)
  return count
}
