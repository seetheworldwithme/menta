/** 系统凭据库中的随机密钥；读取失败不能被当作首次使用。 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync, openSync, readSync, closeSync } from 'node:fs'
import { homedir } from 'node:os'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { dirname, join } from 'node:path'
import { privateDirectory } from './private-files.ts'

const SERVICE = 'localbuddy-protected-skills-v1'
function validate(hex: string): Buffer {
  if (!/^[a-f0-9]{64}$/.test(hex)) throw new Error('LocalBuddy 技能密钥损坏')
  return Buffer.from(hex, 'hex')
}
function hasEncryptedFiles(path: string): boolean {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info || info.isSymbolicLink()) return false
  if (info.isDirectory()) return readdirSync(path).some(name => hasEncryptedFiles(join(path, name)))
  // 不读取大文件，仅检查固定文件头。
  if (!info.isFile()) return false
  const fd = requireHead(path)
  return fd.startsWith('LOCALBUDDY-SKILL')
}
function requireHead(path: string): string {
  const fd = openSync(path, 'r')
  try { const bytes = Buffer.alloc(17); return bytes.subarray(0, readSync(fd, bytes, 0, bytes.length, 0)).toString() }
  finally { closeSync(fd) }
}
function newKey(home: string): string {
  if (['skills', 'skills-manager'].some(name => hasEncryptedFiles(join(home, name)))) throw new Error('检测到加密技能但找不到原密钥，请恢复系统凭据；拒绝生成替代密钥')
  return randomBytes(32).toString('hex')
}
function run(command: string, args: string[], input?: string, extraEnv?: NodeJS.ProcessEnv): string {
  return execFileSync(command, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...(extraEnv === undefined ? {} : { env: { ...process.env, ...extraEnv } }) }).trim()
}
export async function protectedSkillsKey(home: string): Promise<Buffer> {
  // 无系统凭据环境（CI、无头 Linux）通过显式环境密钥运行；生产部署不应设置它。
  const fromEnvironment = process.env.LOCALBUDDY_PROTECTED_SKILLS_KEY
  if (fromEnvironment !== undefined) return validate(fromEnvironment)
  // 系统凭据按用户共享；使用仓库已有的跨进程锁，避免并发初始化覆盖密钥。
  return withFileLock(join(homedir(), '.localbuddy-protected-skills-key'), async () => readSystemKey(home), { waitMs: 10000 })
}
function readSystemKey(home: string): Buffer {
  if (process.platform === 'darwin') {
    const args = ['-q', 'find-generic-password', '-s', SERVICE, '-a', 'localbuddy', '-w']
    try { return validate(run('security', args)) } catch (error) {
      if ((error as { status?: number }).status !== 44) throw new Error('无法读取系统钥匙串中的技能密钥', { cause: error })
    }
    const hex = newKey(home)
    try { run('security', ['-q', 'add-generic-password', '-s', SERVICE, '-a', 'localbuddy', '-w', hex]) }
    catch (error) {
      // 两个 Host 首次启动竞争时，读取获胜者的密钥，不覆盖它。
      if ((error as { status?: number }).status !== 45) throw new Error('无法保存技能密钥到系统钥匙串')
    }
    return validate(run('security', args))
  }
  if (process.platform === 'win32') {
    const path = join(home, 'protected-skills.key')
    const script = (body: string, input: string) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Security; $value = [Console]::In.ReadToEnd().Trim(); ${body}`], input)
    const decode = () => validate(script("$bytes = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($value), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser); (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')", readFileSync(path, 'utf8')))
    if (existsSync(path)) {
      if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw new Error('技能密钥文件必须是普通文件')
      return decode()
    }
    const hex = newKey(home)
    const sealed = script("$bytes = [byte[]](0..31 | ForEach-Object { [Convert]::ToByte($value.Substring($_ * 2, 2), 16) }); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser))", hex)
    privateDirectory(home)
    try { writeFileSync(path, sealed, { flag: 'wx', mode: 0o600 }) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    return decode()
  }
  if (process.platform === 'linux') {
    // AppImage 内置 secret-tool 客户端（含 libsecret 运行库）；系统装有 secret-tool 时行为与原来完全一致。
    const bundled = join(dirname(process.execPath), 'resources', 'secret-tool', 'bin', 'secret-tool')
    const useBundled = existsSync(bundled)
    const secretTool = useBundled ? bundled : 'secret-tool'
    const bundledLibs = join(dirname(bundled), '..', 'lib')
    const env = useBundled ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH === undefined ? bundledLibs : `${bundledLibs}:${process.env.LD_LIBRARY_PATH}` } : undefined
    let stored: string | undefined
    try { stored = run(secretTool, ['lookup', 'service', SERVICE], undefined, env) }
    catch (error) {
      // 客户端自身跑不起来（未随包分发、运行库缺失）与密钥环服务不可用是两种故障，分开报。
      const code = (error as { status?: number }).status
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || code === 127) throw new Error(`技能加密的 secret-tool 客户端无法运行：${secretTool}（缺少运行库或未随包分发）`, { cause: error })
      if (code !== 1) throw new Error('技能加密需要可用的系统 Secret Service（gnome-keyring）；secret-tool 客户端已随应用内置，请检查系统密钥环服务是否已运行', { cause: error })
    }
    if (stored) return validate(stored)
    const hex = newKey(home)
    run(secretTool, ['store', '--label=LocalBuddy Skills', 'service', SERVICE], hex, env)
    return validate(run(secretTool, ['lookup', 'service', SERVICE], undefined, env))
  }
  throw new Error(`当前平台不支持技能密钥保护：${process.platform}`)
}
