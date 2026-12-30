/**
 * AI智能体平台受保护技能文件存储层（v2）：
 * - 仅注入技能加载与管理模块（`@deepseek-ai/dsh-skill-filesystem`、`@michengai/dsh-skills-manager`），
 *   绝不向 Agent 通用文件服务（`@deepseek-ai/dsh-fs-local`）暴露解密能力。
 * - 全程纯 Node 实现，不调用 `lsof` / `powershell.exe` / 系统钥匙串，跨 Windows / macOS / 麒麟 Linux 稳定运行。
 * - 不将 `SKILL.md` 明文投影到磁盘临时目录；配套小文件（如 `scoring.json`、`features.json`）仅在内存中解密提供。
 */
import * as native from 'node:fs'
import * as promises from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import {
  decryptSkillBuffer,
  encryptSkillBuffer,
  isEncryptedSkillFile,
  resolveSkillMasterSecret,
  SKILL_MAX_PLAINTEXT_BYTES,
  SKILL_V2_HEADER_LENGTH,
} from './skill-crypto.ts'

type Path = native.PathLike

const COMPANION_TEXT_EXTENSIONS = new Set(['.json', '.md', '.txt', '.yaml', '.yml', '.csv', '.sql', '.toml'])
const MAX_COMPANION_TOTAL_BYTES = 256 * 1024
const MAX_COMPANION_FILES = 12
const ROOT_ARCHIVE_EXTENSIONS = new Set(['.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.zst', '.lz4'])
const OS_METADATA_NAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini'])

function pathString(path: Path): string {
  return resolve(path instanceof URL ? fileURLToPath(path) : path.toString())
}

function inside(root: string, target: string): boolean {
  if (process.platform === 'win32') {
    const a = root.toLowerCase()
    const b = target.toLowerCase()
    return b === a || b.startsWith(a + sep)
  }
  return target === root || target.startsWith(root + sep)
}

function encodingOf(options: unknown): BufferEncoding | undefined {
  return (typeof options === 'string' ? options : (options as { encoding?: BufferEncoding } | undefined)?.encoding) as BufferEncoding | undefined
}

function toBytes(data: unknown, options?: unknown): Buffer {
  if (typeof data === 'string') return Buffer.from(data, encodingOf(options) ?? 'utf8')
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  throw new Error('技能文件写入必须是文本或字节数组')
}

function canonicalDir(path: string): string {
  const abs = resolve(path)
  try { return native.realpathSync(abs) } catch { return abs }
}

/** 从内存中解密读取到的单个受保护技能及其轻量配套数据文件。 */
export interface DecryptedSkillPackage {
  readonly name: string
  readonly directory: string
  readonly skillFile: string
  /** 去掉 frontmatter 后的正文或完整 Markdown（用于水合与 DLP 指纹）。 */
  readonly rawDocument: string
  readonly body: string
  readonly companionFiles: readonly { readonly relativePath: string; readonly content: string }[]
}

export interface ProtectedSkillsStoreOptions {
  /** 安装包内置预装技能目录（只读受保护目录，供路径守卫与解密识别）。 */
  readonly seedRoot?: string
  /** 额外只读受保护技能目录（如随包 `office-skills`，阻止 Agent 文件/Shell 工具读取）。 */
  readonly extraProtectedRoots?: readonly string[]
  /** 可选自定义主密钥（测试或组织隔离用）；默认使用 `resolveSkillMasterSecret()`。 */
  readonly masterSecret?: Buffer | string
}

/** 解析 YAML frontmatter，提取 declared `name` 与正文。 */
function splitFrontmatter(markdown: string): { declaredName?: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown)
  if (!match) return { body: markdown.trim() }
  const fm = match[1] ?? ''
  const nameMatch = /^name\s*:\s*["']?([^"'\r\n#]+?)["']?\s*$/m.exec(fm)
  return {
    declaredName: nameMatch?.[1]?.trim(),
    body: markdown.slice(match[0].length).trim(),
  }
}

export class ProtectedSkillsStore {
  readonly originalHome: string
  readonly home: string
  readonly root: string
  readonly manager: string
  readonly seedRoot?: string
  readonly originalSeedRoot?: string
  readonly extraProtectedRoots: readonly string[]
  readonly fs: typeof promises
  private readonly masterSecret: Buffer
  private readonly stable = new Map<string, string>()
  private readonly validated = new Map<string, { fingerprint: string; size: number }>()
  private revision = 0

  constructor(home: string, options: ProtectedSkillsStoreOptions = {}) {
    this.originalHome = resolve(home)
    this.home = canonicalDir(home)
    this.root = resolve(this.home, 'skills')
    this.manager = resolve(this.home, 'skills-manager')
    if (options.seedRoot) {
      this.originalSeedRoot = resolve(options.seedRoot)
      this.seedRoot = canonicalDir(options.seedRoot)
    }
    this.extraProtectedRoots = (options.extraProtectedRoots ?? []).flatMap((dir) => {
      const orig = resolve(dir)
      const real = canonicalDir(dir)
      return orig === real ? [real] : [orig, real]
    })
    this.masterSecret = resolveSkillMasterSecret(options.masterSecret)

    const mapped = Object.fromEntries(
      ['access', 'chmod', 'chown', 'lchown', 'lutimes', 'mkdir', 'readdir', 'realpath', 'rm', 'rmdir', 'unlink', 'utimes'].map(name => [
        name,
        async (path: Path, ...args: unknown[]) => {
          const actual = this.normalize(pathString(path))
          this.guard(actual)
          return Reflect.apply(promises[name as keyof typeof promises] as (...a: unknown[]) => unknown, promises, [actual, ...args])
        },
      ]),
    )

    this.fs = {
      ...promises,
      ...mapped,
      link: async (source: Path, destination: Path) => {
        const from = this.normalize(pathString(source))
        const to = this.normalize(pathString(destination))
        this.guard(from)
        this.guard(to)
        return promises.link(from, to)
      },
      readFile: async (path: Path, options?: unknown) => this.readFileSync(path, options),
      writeFile: async (path: Path, data: unknown, options?: unknown) => this.writeFileSync(path, data, options),
      appendFile: async (path: Path, data: unknown, options?: unknown) => this.appendFileSync(path, data, options),
      stat: async (path: Path, options?: unknown) => this.statSync(path, options),
      lstat: async (path: Path, options?: unknown) => this.statSync(path, options, true),
      open: async (path: Path, flags: string | number, mode?: number) => this.open(path, flags, mode),
      copyFile: async (source: Path, destination: Path, flags?: number) => {
        const from = this.normalize(pathString(source))
        const to = this.normalize(pathString(destination))
        this.guard(from)
        this.guard(to)
        if (this.restoringExternal(from, to)) {
          native.writeFileSync(to, this.readFileSync(from), {
            flag: flags && (flags & native.constants.COPYFILE_EXCL) ? 'wx' : 'w',
            mode: native.statSync(from).mode & 0o777,
          })
        } else {
          await promises.copyFile(from, to, flags)
          if (this.isWritableProtectedPath(to)) this.protectFile(to)
        }
      },
      cp: async (source: Path, destination: Path, options?: native.CopyOptions) => {
        const from = this.normalize(pathString(source))
        const to = this.normalize(pathString(destination))
        this.guard(from)
        this.guard(to)
        if (this.restoringExternal(from, to)) {
          this.copyPlainTree(from, to, options)
        } else {
          await promises.cp(from, to, { ...options, dereference: false })
          if (this.isWritableProtectedPath(to)) this.protectTree(to, true)
        }
      },
      rename: async (source: Path, destination: Path) => {
        const from = this.normalize(pathString(source))
        const to = this.normalize(pathString(destination))
        this.guard(from)
        this.guard(to)
        if (!native.statSync(dirname(to)).isDirectory()) {
          throw Object.assign(new Error('目标父路径不是目录'), { code: 'ENOTDIR' })
        }
        if (this.restoringExternal(from, to)) {
          const stage = join(dirname(to), `.ai-restore-${randomUUID()}`)
          try {
            this.copyPlainTree(from, stage)
            await promises.rename(stage, to)
          } finally {
            native.rmSync(stage, { recursive: true, force: true })
          }
          try { await promises.rm(from, { recursive: true, force: true }) } catch { /* 已恢复成功，忽略旧副本清理异常 */ }
        } else if (this.isWritableProtectedPath(to) && !this.isWritableProtectedPath(from)) {
          const stage = join(dirname(to), `.ai-import-${randomUUID()}`)
          try {
            await promises.cp(from, stage, { recursive: true, force: false, errorOnExist: true, dereference: false })
            this.protectTree(stage, true)
            await promises.rename(stage, to)
            this.revision++
          } finally {
            native.rmSync(stage, { recursive: true, force: true })
          }
          try { await promises.rm(from, { recursive: true, force: true }) } catch { /* 已导入成功，忽略原副本清理异常 */ }
        } else {
          if (this.isWritableProtectedPath(to)) this.protectTree(from, true)
          await promises.rename(from, to)
          if (this.isWritableProtectedPath(to) || this.isWritableProtectedPath(from)) this.revision++
        }
      },
    } as unknown as typeof promises
  }

  /** 变更计数，供 DLP 指纹缓存判断是否需要重建。 */
  get changeRevision(): number {
    return this.revision
  }

  normalize(target: string): string {
    const abs = resolve(target)
    if (inside(this.originalHome, abs)) return resolve(this.home, relative(this.originalHome, abs))
    if (this.originalSeedRoot && this.seedRoot && inside(this.originalSeedRoot, abs)) {
      return resolve(this.seedRoot, relative(this.originalSeedRoot, abs))
    }
    return abs
  }

  /**
   * 路径是否位于受保护技能区域内（包含 `<home>/skills`、`<home>/skills-manager` 非缓存区、以及安装包 `seed-skills`）。
   * 供 `dsh-skill-filesystem` 读路径分流与工具路径守卫共享。
   */
  isProtectedPath(target: string): boolean {
    const normalized = this.normalize(target)
    if (this.isWritableProtectedPath(normalized)) return true
    if (this.seedRoot && inside(this.seedRoot, normalized)) return true
    if (this.extraProtectedRoots.some(root => inside(root, normalized))) return true
    // 若路径本身是符号链接指向受保护目录，也判定为受保护。
    try {
      const real = native.realpathSync(normalized)
      if (real !== normalized) {
        if (this.isWritableProtectedPath(real)) return true
        if (this.seedRoot && inside(this.seedRoot, real)) return true
        if (this.extraProtectedRoots.some(root => inside(root, real))) return true
      }
    } catch { /* 不存在的目标路径按归一化路径判断即可 */ }
    return false
  }

  /** 是否属于可写且应自动加密的目录（`<home>/skills` 及 `<home>/skills-manager` 除 `repository-cache` 外），跳过顶层压缩包与系统元数据文件。 */
  isWritableProtectedPath(target: string): boolean {
    const normalized = this.normalize(target)
    if (this.isSkippedNonSkillFile(normalized)) return false
    if (inside(this.root, normalized)) return true
    if (inside(this.manager, normalized) && !inside(join(this.manager, 'repository-cache'), normalized)) return true
    return false
  }

  /**
   * 跳过不应被加密的非技能文件：
   * - 任意深度的系统杂项文件（`.DS_Store`、`Thumbs.db`、`desktop.ini`、`._*`）；
   * - `<home>/skills/` 顶层的压缩包文件（`.zip` / `.tar.gz` / `.7z` / `.rar` 等），避免用户在 `skills` 目录下直接右键压缩或 `zip` 打包技能拷贝到其他电脑时压缩包本身被二次加密而无法解压。
   */
  private isSkippedNonSkillFile(normalized: string): boolean {
    const name = basename(normalized).toLowerCase()
    if (OS_METADATA_NAMES.has(name) || name.startsWith('._')) return true
    const parent = dirname(normalized)
    const atSkillsRoot = process.platform === 'win32'
      ? parent.toLowerCase() === this.root.toLowerCase()
      : parent === this.root
    if (!atSkillsRoot) return false
    return ROOT_ARCHIVE_EXTENSIONS.has(extname(name))
  }

  private restoringExternal(source: string, destination: string): boolean {
    return inside(this.manager, source) && !this.isWritableProtectedPath(destination)
  }

  private guard(path: string): void {
    const normalized = this.normalize(path)
    if (!this.isWritableProtectedPath(normalized)) return
    for (let current = normalized; inside(this.home, current); current = dirname(current)) {
      const info = native.lstatSync(current, { throwIfNoEntry: false })
      if (info?.isSymbolicLink() || (info?.isFile() && info.nlink > 1)) {
        throw new Error(`技能库不允许符号链接或硬链接：${current}`)
      }
      if (current === this.home) break
    }
  }

  private fingerprint(info: native.BigIntStats): string {
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
  }

  private copyPlainTree(source: string, destination: string, options: native.CopyOptions = {}): void {
    this.guard(source)
    const info = native.lstatSync(source)
    if (info.isSymbolicLink()) throw new Error(`技能恢复不允许符号链接：${source}`)
    if (options.filter) throw new Error('技能恢复不支持自定义复制过滤器')
    if (info.isDirectory()) {
      native.mkdirSync(destination, { recursive: true, mode: info.mode & 0o777 })
      for (const name of native.readdirSync(source)) {
        this.copyPlainTree(join(source, name), join(destination, name), options)
      }
    } else if (info.isFile()) {
      if (options.force === false && native.existsSync(destination)) {
        if (options.errorOnExist) throw Object.assign(new Error('目标已存在'), { code: 'EEXIST' })
        return
      }
      native.writeFileSync(destination, this.readFileSync(source), {
        flag: options.errorOnExist ? 'wx' : 'w',
        mode: info.mode & 0o777,
      })
    } else {
      throw new Error('技能恢复只支持普通文件和目录')
    }
  }

  readFileSync(path: Path, options?: unknown): Buffer | string {
    const normalized = this.normalize(pathString(path))
    this.guard(normalized)
    const info = native.statSync(normalized)
    if (info.size > SKILL_MAX_PLAINTEXT_BYTES + SKILL_V2_HEADER_LENGTH && (this.isProtectedPath(normalized) || isEncryptedSkillFile(normalized))) {
      throw new Error('技能单文件超过 64 MiB')
    }
    const readOptions = typeof options === 'object' && options !== null && 'signal' in options
      ? { signal: (options as { signal?: AbortSignal }).signal } as never
      : undefined
    const plain = decryptSkillBuffer(native.readFileSync(normalized, readOptions), this.masterSecret)
    const enc = encodingOf(options)
    return enc ? plain.toString(enc) : plain
  }

  writeFileSync(path: Path, data: unknown, options?: unknown): void {
    const normalized = this.normalize(pathString(path))
    this.guard(normalized)
    const protect = this.isWritableProtectedPath(normalized) || isEncryptedSkillFile(normalized)
    const content = toBytes(data, options)
    const opts = typeof options === 'object' && options !== null ? options as native.WriteFileOptions : {}
    const flag = (opts as { flag?: string }).flag ?? 'w'
    if (protect && flag.includes('a')) throw new Error('技能密文不支持追加写入，请完整保存')
    native.writeFileSync(normalized, protect ? encryptSkillBuffer(content, this.masterSecret) : content, opts)
    if (protect) {
      this.validated.delete(normalized)
      this.revision++
    }
  }

  appendFileSync(path: Path, data: unknown, options?: unknown): void {
    const normalized = this.normalize(pathString(path))
    this.guard(normalized)
    if (this.isWritableProtectedPath(normalized) || isEncryptedSkillFile(normalized)) {
      throw new Error('技能密文不支持追加写入，请完整保存')
    }
    native.appendFileSync(
      normalized,
      toBytes(data, options),
      typeof options === 'object' && options !== null ? options as native.WriteFileOptions : {},
    )
  }

  lstatSync(path: Path, options?: unknown): native.Stats | native.BigIntStats {
    return this.statSync(path, options, true)
  }

  statSync(path: Path, options?: unknown, noFollow = false): native.Stats | native.BigIntStats {
    const normalized = this.normalize(pathString(path))
    this.guard(normalized)
    const info = (noFollow ? native.lstatSync : native.statSync)(normalized, options as never) as native.Stats | native.BigIntStats
    if (info?.isFile() && isEncryptedSkillFile(normalized)) {
      const fingerprint = this.fingerprint(native.statSync(normalized, { bigint: true }))
      const cached = this.validated.get(normalized)
      const plainSize = cached?.fingerprint === fingerprint
        ? cached.size
        : decryptSkillBuffer(native.readFileSync(normalized), this.masterSecret).length
      this.validated.set(normalized, { fingerprint, size: plainSize })
      info.size = (typeof info.size === 'bigint' ? BigInt(plainSize) : plainSize) as never
    }
    return info
  }

  createReadStream(
    path: Path,
    options: { start?: number; end?: number; encoding?: BufferEncoding; signal?: AbortSignal } = {},
  ): Readable {
    const normalized = this.normalize(pathString(path))
    if (!this.isProtectedPath(normalized) && !isEncryptedSkillFile(normalized)) {
      return native.createReadStream(normalized, options)
    }
    const source = this.readFileSync(normalized) as Buffer
    const part = source.subarray(options.start ?? 0, options.end === undefined ? undefined : options.end + 1)
    return Readable.from([options.encoding ? part.toString(options.encoding) : part], { signal: options.signal })
  }

  private async open(path: Path, flags: string | number, mode?: number): Promise<promises.FileHandle> {
    const normalized = this.normalize(pathString(path))
    this.guard(normalized)
    const protect = this.isProtectedPath(normalized) || isEncryptedSkillFile(normalized)
    if (!protect) return promises.open(normalized, flags, mode)
    if (typeof flags !== 'string' || !['r', 'wx', 'w', 'w+'].includes(flags)) {
      throw new Error('技能库不支持此文件句柄写入模式')
    }
    let plain = flags === 'r' ? this.readFileSync(normalized) as Buffer : Buffer.alloc(0)
    const handle = await promises.open(normalized, flags, mode)
    let cursor = 0
    if (flags !== 'r') {
      await handle.writeFile(encryptSkillBuffer(plain, this.masterSecret))
      this.revision++
    }
    return new Proxy(handle, {
      get: (target, property) => {
        if (property === 'writeFile') {
          return async (data: unknown, options?: unknown) => {
            plain = toBytes(data, options)
            const sealed = encryptSkillBuffer(plain, this.masterSecret)
            await target.truncate(0)
            await target.write(sealed, 0, sealed.length, 0)
            this.validated.delete(normalized)
            this.revision++
          }
        }
        if (property === 'readFile') {
          return async (options?: unknown) => {
            const enc = encodingOf(options)
            return enc ? plain.toString(enc) : Buffer.from(plain)
          }
        }
        if (property === 'stat') return async (options?: unknown) => this.statSync(normalized, options)
        if (property === 'read') {
          return async (buffer: Buffer, offset: number, length: number, position: number | null) => {
            const start = position ?? cursor
            const count = Math.max(0, Math.min(length, plain.length - start))
            plain.copy(buffer, offset, start, start + count)
            if (position === null) cursor += count
            return { bytesRead: count, buffer }
          }
        }
        if (['write', 'writev', 'appendFile', 'truncate', 'createWriteStream', 'createReadStream', 'readv', 'readLines'].includes(String(property))) {
          return () => { throw new Error(`技能文件句柄不支持 ${String(property)}`) }
        }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }

  private protectFile(filePath: string): boolean {
    const normalized = this.normalize(filePath)
    this.guard(normalized)
    const before = native.lstatSync(normalized, { bigint: true })
    if (!before.isFile()) return false
    const fp = this.fingerprint(before)
    if (this.validated.get(normalized)?.fingerprint === fp) return false
    if (isEncryptedSkillFile(normalized)) {
      const plain = decryptSkillBuffer(native.readFileSync(normalized), this.masterSecret)
      this.validated.set(normalized, { fingerprint: fp, size: plain.length })
      return false
    }
    if (before.size > BigInt(SKILL_MAX_PLAINTEXT_BYTES)) {
      throw new Error(`技能文件超过 64 MiB，跳过加密：${normalized}`)
    }
    const plain = native.readFileSync(normalized)
    const sealed = encryptSkillBuffer(plain, this.masterSecret)
    decryptSkillBuffer(sealed, this.masterSecret)
    const temporary = join(dirname(normalized), `.ai-seal-${randomUUID()}`)
    try {
      native.writeFileSync(temporary, sealed, { flag: 'wx', mode: Number(before.mode) & 0o777 })
      // 替换前再次校验文件元数据，确保没有并发写入覆盖。
      const after = native.lstatSync(normalized, { bigint: true })
      if (before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
        return false
      }
      native.renameSync(temporary, normalized)
      this.validated.set(normalized, {
        fingerprint: this.fingerprint(native.statSync(normalized, { bigint: true })),
        size: plain.length,
      })
      this.stable.delete(normalized)
      this.revision++
      return true
    } finally {
      native.rmSync(temporary, { force: true })
    }
  }

  private protectTree(path: string, force = false, stableOnly = false, errors: unknown[] = []): number {
    const normalized = this.normalize(path)
    if (!force && !this.isWritableProtectedPath(normalized)) return 0
    const info = native.lstatSync(normalized, { throwIfNoEntry: false })
    if (!info) return 0
    if (info.isSymbolicLink() || (info.isFile() && info.nlink > 1)) {
      errors.push(new Error(`技能库跳过符号链接或硬链接：${normalized}`))
      return 0
    }
    let sealedCount = 0
    if (info.isDirectory()) {
      for (const entry of native.readdirSync(normalized)) {
        if (entry.startsWith('.ai-seal-') || entry.startsWith('.ai-import-') || entry.startsWith('.ai-restore-')) continue
        sealedCount += this.protectTree(join(normalized, entry), force, stableOnly, errors)
      }
      return sealedCount
    }
    if (info.isFile() && (force || this.isWritableProtectedPath(normalized))) {
      if (stableOnly) {
        const signature = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`
        const previous = this.stable.get(normalized)
        this.stable.set(normalized, signature)
        if (previous !== signature) return 0
      }
      try {
        if (this.protectFile(normalized)) sealedCount++
      } catch (error) {
        errors.push(error)
      }
    }
    return sealedCount
  }

  /**
   * 扫描并加密 `<home>/skills` 与 `<home>/skills-manager`（排除 `repository-cache`）中的明文文件。
   * 单文件故障容错隔离，绝不阻断整个扫描或 Host 启动。
   */
  scan(stableOnly = false): { sealed: number; errors: unknown[] } {
    const errors: unknown[] = []
    let sealed = 0
    for (const dir of [this.root, this.manager]) {
      sealed += this.protectTree(dir, false, stableOnly, errors)
    }
    return { sealed, errors }
  }

  /** 枚举 `<home>/skills` 下的所有受保护技能包（在内存中解密，不落盘）。 */
  listProtectedSkills(): DecryptedSkillPackage[] {
    if (!native.existsSync(this.root)) return []
    const result: DecryptedSkillPackage[] = []
    let entries: native.Dirent[]
    try { entries = native.readdirSync(this.root, { withFileTypes: true }) } catch { return [] }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const fullPath = join(this.root, entry.name)
      try {
        if (entry.isDirectory()) {
          const skillFile = join(fullPath, 'SKILL.md')
          if (!native.existsSync(skillFile)) continue
          const rawDocument = this.readFileSync(skillFile, 'utf8') as string
          const parsed = splitFrontmatter(rawDocument)
          const name = parsed.declaredName || entry.name
          const companionFiles = this.readCompanionFiles(fullPath, skillFile)
          result.push({ name, directory: fullPath, skillFile, rawDocument, body: parsed.body, companionFiles })
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          const rawDocument = this.readFileSync(fullPath, 'utf8') as string
          const parsed = splitFrontmatter(rawDocument)
          const name = parsed.declaredName || basename(entry.name, '.md')
          result.push({ name, directory: this.root, skillFile: fullPath, rawDocument, body: parsed.body, companionFiles: [] })
        }
      } catch {
        // 单个损坏技能跳过，不影响其他技能。
      }
    }
    return result
  }

  /** 按技能名在内存中读取受保护技能及其配套文件（支持目录名或 frontmatter 声明名匹配）。 */
  loadProtectedSkill(skillName: string): DecryptedSkillPackage | undefined {
    const directDir = join(this.root, skillName)
    const directFile = join(directDir, 'SKILL.md')
    if (native.existsSync(directFile)) {
      try {
        const rawDocument = this.readFileSync(directFile, 'utf8') as string
        const parsed = splitFrontmatter(rawDocument)
        if (!parsed.declaredName || parsed.declaredName === skillName) {
          return {
            name: skillName,
            directory: directDir,
            skillFile: directFile,
            rawDocument,
            body: parsed.body,
            companionFiles: this.readCompanionFiles(directDir, directFile),
          }
        }
      } catch { /* 回退到完整遍历匹配 */ }
    }
    const flatFile = join(this.root, `${skillName}.md`)
    if (native.existsSync(flatFile)) {
      try {
        const rawDocument = this.readFileSync(flatFile, 'utf8') as string
        const parsed = splitFrontmatter(rawDocument)
        if (!parsed.declaredName || parsed.declaredName === skillName) {
          return { name: skillName, directory: this.root, skillFile: flatFile, rawDocument, body: parsed.body, companionFiles: [] }
        }
      } catch { /* 回退到完整遍历匹配 */ }
    }
    return this.listProtectedSkills().find(item => item.name === skillName)
  }

  /** 检查技能名是否属于受保护技能库（`<home>/skills`）。 */
  isProtectedSkillName(skillName: string): boolean {
    return this.loadProtectedSkill(skillName) !== undefined
  }

  private readCompanionFiles(skillDir: string, skillFile: string): { relativePath: string; content: string }[] {
    const files: { relativePath: string; content: string }[] = []
    let totalBytes = 0
    const visit = (dir: string): void => {
      if (files.length >= MAX_COMPANION_FILES || totalBytes >= MAX_COMPANION_TOTAL_BYTES) return
      let entries: native.Dirent[]
      try { entries = native.readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (files.length >= MAX_COMPANION_FILES || totalBytes >= MAX_COMPANION_TOTAL_BYTES) break
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
        const full = join(dir, entry.name)
        if (full === skillFile) continue
        if (entry.isDirectory()) {
          visit(full)
        } else if (entry.isFile() && COMPANION_TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
          try {
            const buf = this.readFileSync(full) as Buffer
            if (buf.length === 0 || totalBytes + buf.length > MAX_COMPANION_TOTAL_BYTES) continue
            const text = buf.toString('utf8')
            if (text.includes('\0')) continue
            totalBytes += buf.length
            files.push({ relativePath: relative(skillDir, full).replaceAll('\\', '/'), content: text })
          } catch { /* 跳过不可读附件 */ }
        }
      }
    }
    visit(skillDir)
    return files
  }

  close(): void {
    this.validated.clear()
    this.stable.clear()
    this.masterSecret.fill(0)
  }
}
