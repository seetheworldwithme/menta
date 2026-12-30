/**
 * Host 侧受保护技能启动初始化：
 * 1. `decryptLegacyProtectedSkills`：兼容迁移旧版（v1 每机随机密钥）密文为明文，随后由 v2 自动重加密；
 * 2. `installProtectedSkills`：在加载上游技能插件前注册 `node:module` 钩子，仅向
 *    `@deepseek-ai/dsh-skill-filesystem` 与 `@michengai/dsh-skills-manager` 注入透明加解密适配层，
 *    不向 `@deepseek-ai/dsh-fs-local` 暴露解密能力，并启动纯 Node 防抖收纳扫描。
 */
import { createDecipheriv, randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { protectedSkillsKey } from '../protected-skills-key.ts'
import { ProtectedSkillsStore } from '../protected-skills.ts'

const LEGACY_MAGIC = Buffer.from('LOCALBUDDY-SKILL\x00\x01')
const LEGACY_HEADER = LEGACY_MAGIC.length + 12 + 16
const LEGACY_MAX_BYTES = 64 * 1024 * 1024

const TARGET_PACKAGES = ['@michengai/dsh-skills-manager', '@deepseek-ai/dsh-skill-filesystem']
const PROMISES_METHODS = [
  'readFile', 'writeFile', 'appendFile', 'stat', 'lstat', 'open', 'copyFile', 'cp', 'rename', 'link',
  'access', 'chmod', 'chown', 'lchown', 'lutimes', 'mkdir', 'readdir', 'realpath', 'rm', 'rmdir', 'unlink', 'utimes',
]
const SYNC_METHODS = ['readFileSync', 'writeFileSync', 'appendFileSync', 'statSync', 'lstatSync', 'createReadStream']

function inside(root: string, path: string): boolean {
  return path === root || path.startsWith(root + (process.platform === 'win32' ? '\\' : '/'))
}

function isLegacyEncrypted(path: string): boolean {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(LEGACY_MAGIC.length)
    return readSync(fd, header, 0, header.length, 0) === header.length && header.equals(LEGACY_MAGIC)
  } finally {
    closeSync(fd)
  }
}

function collectLegacy(path: string, files: string[], skip: string): void {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info || info.isSymbolicLink()) return
  if (info.isDirectory()) {
    if (resolve(path) === skip) return
    for (const name of readdirSync(path)) collectLegacy(join(path, name), files, skip)
  } else if (info.isFile() && isLegacyEncrypted(path)) {
    files.push(path)
  }
}

function decryptLegacy(raw: Buffer, key: Buffer): Buffer {
  if (raw.length < LEGACY_HEADER || raw.length > LEGACY_MAX_BYTES + LEGACY_HEADER) {
    throw new Error('旧技能密文损坏或超出限制')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(LEGACY_MAGIC.length, LEGACY_MAGIC.length + 12))
  decipher.setAuthTag(raw.subarray(LEGACY_MAGIC.length + 12, LEGACY_HEADER))
  return Buffer.concat([decipher.update(raw.subarray(LEGACY_HEADER)), decipher.final()])
}

/** 一次性迁移旧版（v1）加密技能为明文；随后由 v2 扫描器重新加密落盘。 */
export async function decryptLegacyProtectedSkills(home: string): Promise<number> {
  const root = resolve(home, 'skills')
  const manager = resolve(home, 'skills-manager')
  const files: string[] = []
  collectLegacy(root, files, '')
  collectLegacy(manager, files, resolve(manager, 'repository-cache'))
  if (files.length === 0) return 0
  const key = await protectedSkillsKey(home)
  const errors: unknown[] = []
  let decrypted = 0
  try {
    for (const file of files) {
      try {
        const plain = decryptLegacy(readFileSync(file), key)
        const mode = statSync(file).mode & 0o777
        const temp = join(dirname(file), `.lb-decrypt-${randomUUID()}`)
        try {
          writeFileSync(temp, plain, { flag: 'wx', mode })
          renameSync(temp, file)
        } finally {
          rmSync(temp, { force: true })
        }
        decrypted++
      } catch (error) {
        if (!inside(root, resolve(file)) && !inside(manager, resolve(file))) continue
        errors.push(new Error(`无法解密旧技能文件 ${file}: ${String(error)}`, { cause: error }))
      }
    }
  } finally {
    key.fill(0)
  }
  if (errors.length) throw new AggregateError(errors, errors.map(error => String(error)).join('\n'))
  return decrypted
}

export interface InstallProtectedSkillsOptions {
  /** 安装包内置预装技能目录（用于路径识别与只读解密）。 */
  readonly seedRoot?: string
  /** 额外只读受保护技能目录（如 `office-skills`）。 */
  readonly extraProtectedRoots?: readonly string[]
  /** 可选自定义主密钥（测试或组织隔离用）。 */
  readonly masterSecret?: Buffer | string
  /** 是否开启运行期后台增量加密扫描（默认 true）。 */
  readonly poll?: boolean
  /** 后台扫描间隔毫秒数（默认 1500ms）。 */
  readonly pollIntervalMs?: number
  /** 非致命错误回调（记录日志，不阻断 Host 启动）。 */
  readonly report?: (error: unknown) => void
}

export interface InstalledProtectedSkills {
  readonly store: ProtectedSkillsStore
  readonly initialSealed: number
  close(): Promise<void>
}

/**
 * 在加载 Cordis 技能插件前安装 v2 受保护技能适配层。
 * 单文件扫描异常记录日志并容错，绝不阻断 Host 启动。
 */
export function installProtectedSkills(home: string, options: InstallProtectedSkillsOptions = {}): InstalledProtectedSkills {
  const report = options.report ?? (error => process.stderr.write(`AI智能体平台技能加密告警：${String(error)}\n`))
  const store = new ProtectedSkillsStore(home, {
    seedRoot: options.seedRoot,
    extraProtectedRoots: options.extraProtectedRoots,
    masterSecret: options.masterSecret,
  })
  const initial = store.scan(false)
  for (const error of initial.errors) report(error)

  const symbolName = `aiagent.protected-skills.${randomUUID()}`
  const reference = `globalThis[Symbol.for(${JSON.stringify(symbolName)})]`
  const globals = globalThis as unknown as Record<symbol, unknown>
  globals[Symbol.for(symbolName)] = store
  const prefix = `aiagent-skills:${symbolName}/`
  const targeted = (url: string) => TARGET_PACKAGES.some(pkg => url.includes(`/node_modules/${pkg}/`))

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL && targeted(context.parentURL)) {
        if (specifier === 'node:fs' || specifier === 'fs') {
          return { url: `${prefix}fs`, shortCircuit: true }
        }
        if (specifier === 'node:fs/promises' || specifier === 'fs/promises') {
          return { url: `${prefix}promises`, shortCircuit: true }
        }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.startsWith(prefix)) {
        const isPromises = url.endsWith('/promises')
        const original = isPromises ? 'node:fs/promises' : 'node:fs'
        const overrides = isPromises
          ? PROMISES_METHODS.map(name => `export const ${name} = bridge.fs.${name};`).join('\n')
          : `export const promises = bridge.fs;\n${SYNC_METHODS.map(name => `export const ${name} = bridge.${name}.bind(bridge);`).join('\n')}`
        const defaultFields = isPromises ? PROMISES_METHODS.join(',') : ['promises', ...SYNC_METHODS].join(',')
        return {
          format: 'module',
          shortCircuit: true,
          source: `import * as original from '${original}'; export * from '${original}'; const bridge = ${reference}; ${overrides}\nexport default { ...original, ${defaultFields} };`,
        }
      }
      const loaded = nextLoad(url, context)
      if (!targeted(url) || !url.endsWith('.js')) return loaded
      // 让 `@deepseek-ai/dsh-skill-filesystem` 读取受保护技能目录时走本模块的 decrypting `node:fs/promises`，
      // 避免依赖 `@deepseek-ai/dsh-fs-local`（确保通用文件工具读不到明文）。
      if (url.includes('/@deepseek-ai/dsh-skill-filesystem/') && url.endsWith('/index.js')) {
        const source = typeof loaded.source === 'string'
          ? loaded.source
          : Buffer.from(loaded.source as Uint8Array).toString('utf8')
        const needle = /if\s*\(\s*fs\s*!==\s*(?:void 0|undefined)\s*&&\s*!trustedHost\s*\)/
        if (!needle.test(source)) {
          throw new Error('技能文件 provider 读取接口已变化，受保护技能适配需要更新')
        }
        const patched = source.replace(needle, `if (fs !== void 0 && !trustedHost && !${reference}.isProtectedPath(path))`)
        return { ...loaded, source: patched }
      }
      return loaded
    },
  })

  let scanning = false
  let previousError = ''
  const timer = options.poll === false
    ? undefined
    : setInterval(() => {
      if (scanning) return
      scanning = true
      try {
        const { errors } = store.scan(true)
        if (errors.length === 0) {
          previousError = ''
        } else {
          const message = errors.map(error => String(error)).join('\n')
          if (message !== previousError) {
            previousError = message
            report(new AggregateError(errors, message))
          }
        }
      } catch (error) {
        const message = String(error)
        if (message !== previousError) {
          previousError = message
          report(error)
        }
      } finally {
        scanning = false
      }
    }, options.pollIntervalMs ?? 1500)
  timer?.unref()

  let closed = false
  const closeSync = (): void => {
    if (closed) return
    closed = true
    if (timer) clearInterval(timer)
    hooks.deregister()
    delete globals[Symbol.for(symbolName)]
    store.close()
  }
  process.once('exit', closeSync)

  return {
    store,
    initialSealed: initial.sealed,
    async close() {
      process.off('exit', closeSync)
      closeSync()
    },
  }
}
