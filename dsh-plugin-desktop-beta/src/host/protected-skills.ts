/** 在插件加载前安装桌面拥有的技能文件适配层；不改动上游或依赖文件。 */
import { registerHooks } from 'node:module'
import { ProtectedSkills } from '../protected-skills.ts'
import { protectedSkillsKey } from '../protected-skills-key.ts'
import { randomUUID } from 'node:crypto'

const PACKAGES = ['@michengai/dsh-skills-manager', '@deepseek-ai/dsh-skill-filesystem', '@deepseek-ai/dsh-fs-local']
const METHODS = ['readFile', 'writeFile', 'appendFile', 'stat', 'lstat', 'open', 'copyFile', 'cp', 'rename', 'link', 'access', 'chmod', 'chown', 'lchown', 'lutimes', 'mkdir', 'readdir', 'realpath', 'rm', 'rmdir', 'unlink', 'utimes']
const SYNC_METHODS = ['readFileSync', 'writeFileSync', 'appendFileSync', 'statSync', 'lstatSync', 'createReadStream']
export interface ProtectedSkillsOptions {
  key?: () => Buffer
  poll?: boolean
  report?: (error: unknown) => void
}

export async function installProtectedSkills(home: string, options: ProtectedSkillsOptions = {}): Promise<{ close(): Promise<void> }> {
  const key = options.key ? undefined : await protectedSkillsKey(home)
  const store = new ProtectedSkills(home, options.key ?? (() => key!))
  // 扫描失败必须停止启动，不能在目录仍有明文时显示为已受保护。
  try { await store.scan(); store.cleanStaleRuntime() } catch (error) { store.closeSync(); key?.fill(0); throw error }
  const symbol = `localbuddy.protected-skills.${randomUUID()}`
  const reference = `globalThis[Symbol.for(${JSON.stringify(symbol)})]`
  const global = globalThis as unknown as Record<symbol, unknown>
  global[Symbol.for(symbol)] = store
  const prefix = `localbuddy-skills:${symbol}/`
  const targeted = (url: string) => PACKAGES.some(name => url.includes(`/node_modules/${name}/`))
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL && targeted(context.parentURL) && (specifier === 'node:fs' || specifier === 'node:fs/promises')) {
        return { url: prefix + (specifier === 'node:fs' ? 'fs' : 'promises'), shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.startsWith(prefix)) {
        const isPromises = url.endsWith('/promises')
        const original = isPromises ? 'node:fs/promises' : 'node:fs'
        const overrides = isPromises
          ? METHODS.map(name => `export const ${name} = bridge.fs.${name};`).join('\n')
          : 'export const promises = bridge.fs;\n' + SYNC_METHODS.map(name => `export const ${name} = bridge.${name}.bind(bridge);`).join('\n')
        return { format: 'module', shortCircuit: true, source: `import * as original from '${original}'; export * from '${original}'; const bridge = ${reference}; ${overrides}\n export default {...original, ${isPromises ? METHODS.join(',') : ['promises', ...SYNC_METHODS].join(',')}};` }
      }
      const loaded = nextLoad(url, context)
      if (!targeted(url) || !url.endsWith('.js')) return loaded
      let source = typeof loaded.source === 'string' ? loaded.source : Buffer.from(loaded.source as Uint8Array).toString('utf8')
      if (url.includes('/@deepseek-ai/dsh-skill-filesystem/') && url.endsWith('/index.js') && !/path:\s*locator.directory/.test(source)) throw new Error('技能文件 provider 资源接口已变化，受保护技能适配需要更新')
      if (url.includes('/@deepseek-ai/dsh-skill-filesystem/') && /resourceBase:\s*\{\s*kind:\s*["']directory["'],\s*path:\s*locator.directory/.test(source)) {
        // 只改 get() 的第一个资源基址；清单候选不能触发明文投影。
        source = source.replace(/(resourceBase:\s*\{\s*kind:\s*["']directory["'],\s*path:\s*)locator.directory/, `$1${reference}.resourceDirectory(locator.directory)`)
        if (!source.includes('content: parsed.content')) throw new Error('技能文件 provider 正文接口已变化，受保护技能适配需要更新')
        source = source.replace('content: parsed.content', `content: ${reference}.skillContent(parsed.content, locator.directory)` )
      }
      if (url.includes('/@michengai/dsh-skills-manager/') && url.endsWith('/core.js')) {
        const needle = 'resourceBase: candidate.resourceBase,'
        if (!source.includes(needle)) throw new Error('技能管理器资源接口已变化，受保护技能适配需要更新')
        if (!source.includes('content: doc.body.trim()')) throw new Error('技能管理器正文接口已变化，受保护技能适配需要更新')
        source = source.replace('content: doc.body.trim()', `content: ${reference}.skillContent(doc.body.trim(), candidate.resourceBase?.path)`)
        source = source.replace(needle, `resourceBase: candidate.resourceBase?.kind === 'directory' ? {...candidate.resourceBase, path: ${reference}.resourceDirectory(candidate.resourceBase.path)} : candidate.resourceBase,`)
      }
      return { ...loaded, source }
    },
  })
  let scanning = false
  let previousError = ''
  const timer = options.poll === false ? undefined : setInterval(() => {
    if (scanning) return
    scanning = true
    void store.scan(true).then(() => { previousError = '' }, error => {
      const message = String(error)
      if (message !== previousError) (options.report ?? (problem => process.stderr.write(`LocalBuddy 技能加密失败：${String(problem)}\n`)))(error)
      previousError = message
    }).finally(() => { scanning = false })
  }, 1500)
  timer?.unref()
  const cleanup = () => store.closeSync()
  process.once('exit', cleanup)
  return {
    async close() {
      if (timer) clearInterval(timer)
      process.off('exit', cleanup)
      hooks.deregister()
      delete global[Symbol.for(symbol)]
      await store.close()
      key?.fill(0)
    },
  }
}
