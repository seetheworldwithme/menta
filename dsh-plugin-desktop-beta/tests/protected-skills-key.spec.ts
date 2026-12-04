import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { protectedSkillsKey } from '../src/protected-skills-key.ts'

vi.mock('node:child_process', () => ({ execFileSync: vi.fn() }))
vi.mock('node:os', async importOriginal => { const original = await importOriginal<typeof import('node:os')>(); return { ...original, homedir: () => process.env.LOCALBUDDY_KEY_TEST_HOME! } })
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
const roots: string[] = []
function home() { const path = mkdtempSync(join(tmpdir(), 'localbuddy-key-test-')); roots.push(path); process.env.LOCALBUDDY_KEY_TEST_HOME = path; return path }
afterEach(() => { Object.defineProperty(process, 'platform', platform); vi.resetAllMocks(); delete process.env.LOCALBUDDY_KEY_TEST_HOME; for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

it('钥匙串暂时不可访问时不生成新密钥覆盖旧技能', async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  vi.mocked(execFileSync).mockImplementation(() => { throw Object.assign(new Error('locked'), { status: 36 }) })
  await expect(protectedSkillsKey(home())).rejects.toThrow('无法读取系统钥匙串')
  expect(execFileSync).toHaveBeenCalledTimes(1)
})

it('库里已有密文但钥匙串条目缺失时拒绝生成替代密钥', async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  const root = home()
  mkdirSync(join(root, 'skills'))
  writeFileSync(join(root, 'skills', 'demo.md'), 'LOCALBUDDY-SKILL\x00\x01ciphertext')
  vi.mocked(execFileSync).mockImplementation(() => { throw Object.assign(new Error('not found'), { status: 44 }) })
  await expect(protectedSkillsKey(root)).rejects.toThrow('拒绝生成替代密钥')
  expect(execFileSync).toHaveBeenCalledTimes(1)
})

it('macOS 并发首次创建读取获胜者的密钥，不覆盖它', async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  const stored = '12'.repeat(32)
  vi.mocked(execFileSync)
    .mockImplementationOnce(() => { throw Object.assign(new Error('not found'), { status: 44 }) })
    .mockImplementationOnce(() => { throw Object.assign(new Error('duplicate'), { status: 45 }) })
    .mockReturnValueOnce(stored)
  expect(await protectedSkillsKey(home())).toEqual(Buffer.from(stored, 'hex'))
  expect(vi.mocked(execFileSync).mock.calls[1]?.[1]).not.toContain('-U')
})

it('两个 Linux Host 首次初始化被现有跨进程锁串行化，得到同一密钥', async () => {
  Object.defineProperty(process, 'platform', { value: 'linux' })
  const root = home()
  let stored: string | undefined
  vi.mocked(execFileSync).mockImplementation((_command, args, options) => {
    if ((args as string[])[0] === 'lookup') {
      if (!stored) throw Object.assign(new Error('not found'), { status: 1 })
      return stored
    }
    stored = (options as { input: string }).input
    return ''
  })
  const [first, second] = await Promise.all([protectedSkillsKey(root), protectedSkillsKey(root)])
  expect(first).toEqual(second)
  expect(vi.mocked(execFileSync).mock.calls.filter(call => (call[1] as string[])[0] === 'store')).toHaveLength(1)
})

it('prefers an explicit environment key over the system credential store', async () => {
  vi.stubEnv('LOCALBUDDY_PROTECTED_SKILLS_KEY', 'ab'.repeat(32))
  const execCalls = vi.mocked(execFileSync).mock.calls
  expect(await protectedSkillsKey('/tmp/protected-skills-env')).toEqual(Buffer.from('ab'.repeat(32), 'hex'))
  // 环境密钥路径不触碰系统凭据库。
  expect(execCalls.filter(call => String(call[0]).includes('security') || String(call[0]).includes('secret-tool'))).toHaveLength(0)
})
