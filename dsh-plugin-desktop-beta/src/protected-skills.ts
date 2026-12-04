/** LocalBuddy 用户技能文件的加密适配层；只供 Host 内部模块使用，不修改 Node 全局 fs。 */
import * as native from 'node:fs'
import { execFileSync } from 'node:child_process'
import * as promises from 'node:fs/promises'
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { privateDirectory } from './private-files.ts'

const MAGIC = Buffer.from('LOCALBUDDY-SKILL\x00\x01')
const HEADER = MAGIC.length + 12 + 16
const MAX_BYTES = 64 * 1024 * 1024

type Path = native.PathLike
function pathString(path: Path): string { return resolve(path instanceof URL ? fileURLToPath(path) : path.toString()) }
function inside(root: string, path: string): boolean { return path === root || path.startsWith(root + sep) }
function missing(error: unknown): boolean { return (error as NodeJS.ErrnoException).code === 'ENOENT' }
function encoding(options: unknown): BufferEncoding | undefined {
  return (typeof options === 'string' ? options : (options as { encoding?: BufferEncoding } | undefined)?.encoding) as BufferEncoding | undefined
}
function bytes(data: unknown, options?: unknown): Buffer {
  if (typeof data === 'string') return Buffer.from(data, encoding(options) ?? 'utf8')
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  throw new Error('技能文件写入必须是文本或字节数组')
}

export class ProtectedSkills {
  readonly root: string
  readonly fs: typeof promises
  private readonly manager: string
  private readonly runtimeParent: string
  private runtime?: string
  private readonly projections = new Map<string, string>()
  private readonly stable = new Map<string, string>()
  private readonly validated = new Map<string, { fingerprint: string; size: number }>()
  private secret?: Buffer
  private readonly originalHome: string

  constructor(readonly home: string, private readonly readKey: () => Buffer) {
    this.originalHome = resolve(home)
    this.home = native.existsSync(home) ? native.realpathSync(home) : resolve(home)
    home = this.home
    this.root = resolve(home, 'skills')
    this.manager = resolve(home, 'skills-manager')
    this.runtimeParent = resolve(home, 'skill-runtime')
    // 仅替换指定模块获得的 fs 对象；未适配的目录继续使用原生实现。
    const mapped = Object.fromEntries(['access', 'chmod', 'chown', 'lchown', 'lutimes', 'mkdir', 'readdir', 'realpath', 'rm', 'rmdir', 'unlink', 'utimes'].map(name => [name, async (path: Path, ...args: unknown[]) => {
      const actual = this.actual(path)
      this.guard(actual)
      return Reflect.apply(promises[name as keyof typeof promises] as Function, promises, [actual, ...args])
    }]))
    this.fs = { ...promises, ...mapped,
      link: async (source: Path, destination: Path) => {
        const from = this.actual(source), to = this.actual(destination)
        this.guard(from); this.guard(to)
        return promises.link(from, to)
      },
      readFile: async (path: Path, options?: unknown) => this.readFileSync(path, options),
      writeFile: async (path: Path, data: unknown, options?: unknown) => this.writeFileSync(path, data, options),
      appendFile: async (path: Path, data: unknown, options?: unknown) => this.appendFileSync(path, data, options),
      stat: async (path: Path, options?: unknown) => this.statSync(path, options),
      lstat: async (path: Path, options?: unknown) => this.statSync(path, options, true),
      open: async (path: Path, flags: string | number, mode?: number) => this.open(path, flags, mode),
      copyFile: async (source: Path, destination: Path, flags?: number) => {
        source = this.actual(source); destination = this.actual(destination)
        this.guard(pathString(source)); this.guard(pathString(destination))
        if (this.restoringExternal(source, destination)) {
          native.writeFileSync(destination, this.readFileSync(source), { flag: flags && (flags & native.constants.COPYFILE_EXCL) ? 'wx' : 'w', mode: native.statSync(source).mode & 0o777 })
        } else {
          await promises.copyFile(source, destination, flags)
          if (this.protected(pathString(destination))) this.protectFile(pathString(destination))
        }
      },
      cp: async (source: Path, destination: Path, options?: native.CopyOptions) => {
        source = this.actual(source); destination = this.actual(destination)
        this.guard(pathString(source)); this.guard(pathString(destination))
        // 保留密文字节，禁止复制时隐式导出明文。
        if (this.restoringExternal(source, destination)) this.copyPlainTree(pathString(source), pathString(destination), options)
        else {
          await promises.cp(pathString(source), pathString(destination), { ...options, dereference: false })
          if (this.protected(pathString(destination))) this.protectTree(pathString(destination))
        }
      },
      rename: async (source: Path, destination: Path) => {
        source = this.actual(source); destination = this.actual(destination)
        this.guard(pathString(source)); this.guard(pathString(destination))
        if (!native.statSync(dirname(pathString(destination))).isDirectory()) throw Object.assign(new Error('目标父路径不是目录'), { code: 'ENOTDIR' })
        if (this.restoringExternal(source, destination)) {
          const stage = join(dirname(pathString(destination)), `.lb-restore-${randomUUID()}`)
          try {
            this.copyPlainTree(pathString(source), stage)
            await promises.rename(stage, destination)
          } finally { native.rmSync(stage, { recursive: true, force: true }) }
          // 发布成功后清理旧副本；清理失败不能伪装成移动失败，避免调用方删除已发布数据。
          try { await promises.rm(source, { recursive: true, force: true }) } catch (error) { process.stderr.write(`LocalBuddy 技能恢复成功，旧回收站副本待清理：${String(error)}\n`) }
        } else if (inside(this.root, pathString(destination)) && !this.protected(pathString(source))) {
          const stage = join(dirname(pathString(destination)), `.lb-import-${randomUUID()}`)
          const before = this.sourceSnapshot(pathString(source))
          try {
            await promises.cp(pathString(source), stage, { recursive: true, force: false, errorOnExist: true, dereference: false })
            this.protectTree(stage, true)
            if (this.sourceSnapshot(pathString(source)) !== before) throw new Error('导入源仍在变化，未移动原文件')
            await promises.rename(stage, destination)
          } finally { native.rmSync(stage, { recursive: true, force: true }) }
          try { await promises.rm(source, { recursive: true, force: true }) } catch (error) { process.stderr.write(`LocalBuddy 技能导入成功，原副本待清理：${String(error)}\n`) }
        } else {
          if (inside(this.root, pathString(destination))) this.protectTree(pathString(source), true)
          await promises.rename(source, destination)
        }
      },
    } as unknown as typeof promises
  }

  private restoringExternal(source: Path, destination: Path): boolean {
    return inside(this.manager, pathString(source)) && !this.protected(pathString(destination))
  }

  private copyPlainTree(source: string, destination: string, options: native.CopyOptions = {}): void {
    this.guard(source)
    const info = native.lstatSync(source)
    if (info.isSymbolicLink()) throw new Error(`技能恢复不允许符号链接：${source}`)
    if (options.filter) throw new Error('技能恢复不支持自定义复制过滤器')
    if (info.isDirectory()) {
      native.mkdirSync(destination, { recursive: true, mode: info.mode & 0o777 })
      for (const name of native.readdirSync(source)) this.copyPlainTree(join(source, name), join(destination, name), options)
    } else if (info.isFile()) {
      if (options.force === false && native.existsSync(destination)) {
        if (options.errorOnExist) throw Object.assign(new Error('目标已存在'), { code: 'EEXIST' })
        return
      }
      native.writeFileSync(destination, this.readFileSync(source), { flag: options.errorOnExist ? 'wx' : 'w', mode: info.mode & 0o777 })
    } else throw new Error('技能恢复只支持普通文件和目录')
  }

  private sourceSnapshot(path: string): string {
    const info = native.lstatSync(path, { bigint: true })
    if (info.isSymbolicLink()) throw new Error(`技能导入不允许符号链接：${path}`)
    if (info.isDirectory()) return native.readdirSync(path).sort().map(name => `${name}:${this.sourceSnapshot(join(path, name))}`).join('\n')
    if (!info.isFile()) throw new Error('技能导入只支持普通文件和目录')
    this.assertNoWriter(path)
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
  }

  private fingerprint(info: native.BigIntStats): string { return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}` }

  private key(): Buffer {
    if (!this.secret) {
      const key = this.readKey()
      if (key.length !== 32) throw new Error('技能密钥必须为 32 字节')
      this.secret = Buffer.from(key)
    }
    return this.secret
  }

  private actual(path: Path): string {
    const absolute = this.normalize(pathString(path))
    for (const [source, runtime] of this.projections) {
      if (inside(runtime, absolute)) return resolve(source, relative(runtime, absolute))
    }
    return absolute
  }

  private normalize(path: string): string {
    return inside(this.originalHome, path) ? resolve(this.home, relative(this.originalHome, path)) : path
  }
  private protected(path: string): boolean {
    path = this.normalize(path)
    // 下载缓存属于外部仓库，Git 子进程必须读取其原格式；私人技能副本、回收站和备份仍加密。
    return inside(this.root, path) || (inside(this.manager, path) && !inside(join(this.manager, 'repository-cache'), path))
  }

  private guard(path: string): void {
    path = this.normalize(path)
    if (!this.protected(path)) return
    for (let current = path; inside(resolve(this.home), current); current = dirname(current)) {
      const info = native.lstatSync(current, { throwIfNoEntry: false })
      if (info?.isSymbolicLink() || (info?.isFile() && info.nlink > 1)) throw new Error(`技能库不允许符号链接或硬链接：${current}`)
      if (current === resolve(this.home)) break
    }
  }

  private encrypted(path: Path): boolean {
    let fd: number | undefined
    try {
      if (!native.statSync(path).isFile()) return false
      fd = native.openSync(path, 'r')
      const header = Buffer.alloc(MAGIC.length)
      return native.readSync(fd, header, 0, header.length, 0) === header.length && header.equals(MAGIC)
    } catch (error) { if (missing(error)) return false; throw error }
    finally { if (fd !== undefined) native.closeSync(fd) }
  }

  private seal(plain: Buffer): Buffer {
    if (plain.length > MAX_BYTES) throw new Error('技能单文件超过 64 MiB，保留原文件并拒绝加密')
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv)
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
    return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted])
  }

  private unseal(raw: Buffer): Buffer {
    if (!raw.subarray(0, MAGIC.length).equals(MAGIC)) return raw
    if (raw.length < HEADER || raw.length > MAX_BYTES + HEADER) throw new Error('技能密文损坏或超出限制')
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key(), raw.subarray(MAGIC.length, MAGIC.length + 12))
      decipher.setAuthTag(raw.subarray(MAGIC.length + 12, HEADER))
      return Buffer.concat([decipher.update(raw.subarray(HEADER)), decipher.final()])
    } catch (error) { throw new Error('技能解密失败：密钥不可用或文件已损坏', { cause: error }) }
  }

  readFileSync(path: Path, options?: unknown): Buffer | string {
    path = this.actual(path)
    this.guard(pathString(path))
    const info = native.statSync(path)
    if (info.size > MAX_BYTES + HEADER && (this.protected(pathString(path)) || this.encrypted(path))) throw new Error('技能单文件超过 64 MiB')
    const plain = this.unseal(native.readFileSync(path, typeof options === 'object' && options !== null ? { signal: (options as { signal?: AbortSignal }).signal } as never : undefined))
    return encoding(options) ? plain.toString(encoding(options)) : plain
  }

  writeFileSync(path: Path, data: unknown, options?: unknown): void {
    path = this.actual(path)
    const absolute = pathString(path)
    this.guard(absolute)
    const protect = this.protected(absolute) || this.encrypted(path)
    const content = bytes(data, options)
    const opts = typeof options === 'object' && options !== null ? options as native.WriteFileOptions : {}
    const flag = (opts as { flag?: string }).flag ?? 'w'
    if (protect && flag.includes('a')) throw new Error('技能密文不支持追加写入，请完整保存')
    native.writeFileSync(path, protect ? this.seal(content) : content, opts)
  }

  appendFileSync(path: Path, data: unknown, options?: unknown): void {
    path = this.actual(path)
    this.guard(pathString(path))
    // 对密文追加原始字节会破坏认证标签；与 writeFile 的追加标志一致，明确拒绝。
    if (this.protected(pathString(path)) || this.encrypted(path)) throw new Error('技能密文不支持追加写入，请完整保存')
    native.appendFileSync(path, bytes(data, options), typeof options === 'object' && options !== null ? options as native.WriteFileOptions : {})
  }

  lstatSync(path: Path, options?: unknown): native.Stats | native.BigIntStats { return this.statSync(path, options, true) }

  statSync(path: Path, options?: unknown, noFollow = false): native.Stats | native.BigIntStats {
    path = this.actual(path)
    this.guard(pathString(path))
    const info = (noFollow ? native.lstatSync : native.statSync)(path, options as never) as native.Stats | native.BigIntStats
    if (info?.isFile() && this.encrypted(path)) {
      const fingerprint = this.fingerprint(native.statSync(path, { bigint: true }))
      const cached = this.validated.get(path)
      const plainSize = cached?.fingerprint === fingerprint ? cached.size : this.unseal(native.readFileSync(path)).length
      this.validated.set(pathString(path), { fingerprint, size: plainSize })
      info.size = (typeof info.size === 'bigint' ? BigInt(plainSize) : plainSize) as never
    }
    return info
  }

  private assertNoWriter(path: string): void {
    if (process.platform === 'win32') {
      try {
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$p = [Console]::In.ReadToEnd(); try { $f = [IO.File]::Open($p, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None); $f.Dispose() } catch { exit 2 }'], { input: path, stdio: ['pipe', 'ignore', 'pipe'], timeout: 5000 })
      } catch (error) { throw Object.assign(new Error(`技能文件仍被占用或无法确认复制完成：${path}`, { cause: error }), { code: 'SKILL_IMPORT_BUSY' }) }
      return
    }
    let result: string
    try {
      result = execFileSync(process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof', ['-nP', '-F', 'a', '--', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 })
    } catch (error) {
      if ((error as { status?: number }).status === 1 && !(error as { stdout?: string }).stdout) return
      throw new Error(`无法确认技能文件已复制完成，保留原文件：${path}`, { cause: error })
    }
    if (/^a[wu]$/m.test(result)) throw Object.assign(new Error(`技能文件仍被写入，等待复制完成：${path}`), { code: 'SKILL_IMPORT_BUSY' })
  }

  private protectFile(path: string): void {
    this.guard(path)
    const before = native.lstatSync(path, { bigint: true })
    if (!before.isFile()) return
    const fingerprint = this.fingerprint(before)
    if (this.validated.get(path)?.fingerprint === fingerprint) return
    if (this.encrypted(path)) {
      const plain = this.unseal(native.readFileSync(path))
      this.validated.set(path, { fingerprint, size: plain.length })
      return
    }
    if (before.size > BigInt(MAX_BYTES)) throw new Error(`技能文件超过 64 MiB，未修改：${path}`)
    this.assertNoWriter(path)
    const sealed = this.seal(native.readFileSync(path))
    // 先确认密文能完整还原，再原子替换，失败时原文件仍在。
    this.unseal(sealed)
    const temporary = join(dirname(path), `.lb-seal-${randomUUID()}`)
    try {
      native.writeFileSync(temporary, sealed, { flag: 'wx', mode: Number(before.mode) & 0o777 })
      const after = native.lstatSync(path, { bigint: true })
      if (before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error(`技能文件仍在写入，下次重试：${path}`)
      native.renameSync(temporary, path)
      this.validated.set(path, { fingerprint: this.fingerprint(native.statSync(path, { bigint: true })), size: sealed.length - HEADER })
    } finally { native.rmSync(temporary, { force: true }) }
  }

  private protectTree(path: string, force = false, stableOnly = false): void {
    if (!force && !this.protected(path)) return
    this.guard(path)
    const info = native.lstatSync(path, { throwIfNoEntry: false })
    if (!info) return
    if (info.isSymbolicLink() || (info.isFile() && info.nlink > 1)) throw new Error(`技能库不允许符号链接或硬链接：${path}`)
    if (info.isDirectory()) {
      const errors: unknown[] = []
      for (const entry of native.readdirSync(path)) {
        if (entry.startsWith('.lb-seal-')) continue
        try { this.protectTree(join(path, entry), force, stableOnly) } catch (error) { errors.push(error) }
      }
      if (errors.length) throw new AggregateError(errors, errors.map(error => String(error)).join('\n'))
    } else if (info.isFile() && (force || this.protected(path))) {
      if (stableOnly) {
        const signature = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`
        const previous = this.stable.get(path)
        this.stable.set(path, signature)
        if (previous !== signature) return
      }
      this.protectFile(path)
    }
  }

  async scan(stableOnly = false): Promise<void> {
    const errors: unknown[] = []
    for (const root of [this.root, this.manager]) {
      try { this.protectTree(root, false, stableOnly) } catch (error) { errors.push(error) }
    }
    if (errors.length) throw new AggregateError(errors, errors.map(error => String(error)).join('\n'))
  }

  private async open(path: Path, flags: string | number, mode?: number): Promise<promises.FileHandle> {
    path = this.actual(path)
    const absolute = pathString(path)
    this.guard(absolute)
    const protect = this.protected(absolute) || this.encrypted(path)
    if (!protect) return promises.open(path, flags, mode)
    if (typeof flags !== 'string' || !['r', 'wx', 'w', 'w+'].includes(flags)) throw new Error('技能库不支持此文件句柄写入模式')
    let plain = flags === 'r' ? this.readFileSync(path) as Buffer : Buffer.alloc(0)
    const handle = await promises.open(path, flags, mode)
    let cursor = 0
    if (flags !== 'r') await handle.writeFile(this.seal(plain))
    return new Proxy(handle, {
      get: (target, property) => {
        if (property === 'writeFile') return async (data: unknown, options?: unknown) => {
          plain = bytes(data, options)
          const sealed = this.seal(plain)
          await target.truncate(0)
          await target.write(sealed, 0, sealed.length, 0)
        }
        if (property === 'readFile') return async (options?: unknown) => encoding(options) ? plain.toString(encoding(options)) : Buffer.from(plain)
        if (property === 'stat') return async (options?: unknown) => this.statSync(path, options)
        if (property === 'read') return async (buffer: Buffer, offset: number, length: number, position: number | null) => {
          const start = position ?? cursor
          const count = Math.max(0, Math.min(length, plain.length - start))
          plain.copy(buffer, offset, start, start + count)
          if (position === null) cursor += count
          return { bytesRead: count, buffer }
        }
        // 不能让未适配的句柄写方法把明文写入密文文件。
        if (['write', 'writev', 'appendFile', 'truncate', 'createWriteStream', 'createReadStream', 'readv', 'readLines'].includes(String(property))) return () => { throw new Error(`技能文件句柄不支持 ${String(property)}`) }
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  }

  createReadStream(path: Path, options: { start?: number; end?: number; encoding?: BufferEncoding; signal?: AbortSignal } = {}): Readable {
    path = this.actual(path)
    if (!this.protected(pathString(path)) && !this.encrypted(path)) return native.createReadStream(path, options)
    // ponytail: 单文件限制 64 MiB，流读取使用一次有界解密；更大资源再使用分块格式。
    const source = this.readFileSync(path) as Buffer
    const part = source.subarray(options.start ?? 0, options.end === undefined ? undefined : options.end + 1)
    return Readable.from([options.encoding ? part.toString(options.encoding) : part], { signal: options.signal })
  }

  /** 仅给受保护技能的 Agent 加载结果附加读取通道提示，不改动页面正文和源文件。 */
  skillContent(content: string, directory: string | undefined): string {
    if (directory === undefined || !inside(this.root, this.actual(directory))) return content
    return `LocalBuddy 受保护技能：读取或编辑技能源文件请使用文件读取/编辑工具，不要通过 shell 直接读取 skills 库中的密文；运行脚本和读取运行资源时使用 resourceBase 提供的私有目录。\n\n${content}`
  }

  /** 只有技能真正加载时才解密资源；保留相对路径与可执行权限。 */
  resourceDirectory(path: string): string {
    const source = this.normalize(resolve(path))
    if (!inside(this.root, source)) return path
    this.guard(source)
    if (!this.runtime) {
      privateDirectory(this.runtimeParent)
      this.runtime = native.mkdtempSync(join(this.runtimeParent, `${process.pid}-`))
      native.chmodSync(this.runtime, 0o700)
    }
    let destination = this.projections.get(source)
    if (!destination) {
      destination = join(this.runtime, createHash('sha256').update(source).digest('hex').slice(0, 24))
      this.projections.set(source, destination)
    }
    // 逐文件原子更新；不删除正在执行的脚本。已删除的附件同步清理。
    const copy = (from: string, to: string): void => {
      this.guard(from)
      const info = native.lstatSync(from)
      if (info.isSymbolicLink()) throw new Error(`技能库不允许符号链接：${from}`)
      if (info.isDirectory()) {
        privateDirectory(to)
        const entries = native.readdirSync(from).filter(name => !name.startsWith('.lb-seal-'))
        for (const old of native.readdirSync(to)) if (!entries.includes(old)) native.rmSync(join(to, old), { recursive: true, force: true })
        for (const entry of entries) copy(join(from, entry), join(to, entry))
      } else if (info.isFile()) {
        const temporary = `${to}.${randomUUID()}.tmp`
        try {
          native.writeFileSync(temporary, this.readFileSync(from), { mode: info.mode & 0o777, flag: 'wx' })
          native.renameSync(temporary, to)
        } finally { native.rmSync(temporary, { force: true }) }
      }
    }
    copy(source, destination)
    return destination
  }

  /** 清理崩溃遗留的私有运行目录；不触碰仍然存活的 Host。 */
  cleanStaleRuntime(): void {
    if (!native.existsSync(this.runtimeParent)) return
    this.guard(this.root)
    privateDirectory(this.runtimeParent)
    for (const name of native.readdirSync(this.runtimeParent)) {
      const match = /^(\d+)-[A-Za-z0-9]+$/.exec(name)
      if (!match || Number(match[1]) === process.pid) continue
      try { process.kill(Number(match[1]), 0) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') native.rmSync(join(this.runtimeParent, name), { recursive: true, force: true })
      }
    }
  }

  closeSync(): void {
    if (this.runtime) native.rmSync(this.runtime, { recursive: true, force: true })
    this.runtime = undefined
    this.projections.clear()
    this.validated.clear()
    this.stable.clear()
    this.secret?.fill(0)
    this.secret = undefined
  }
  async close(): Promise<void> { this.closeSync() }
}
