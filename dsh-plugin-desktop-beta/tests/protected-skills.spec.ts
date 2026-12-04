import * as fs from 'node:fs/promises'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { afterEach, expect, it } from 'vitest'
import { ProtectedSkills } from '../src/protected-skills.ts'

const roots: string[] = []
function setup(key = randomBytes(32)) {
  const home = mkdtempSync(join(tmpdir(), 'localbuddy-protected-test-'))
  roots.push(home)
  const store = new ProtectedSkills(home, () => key)
  return { home, store, file: join(home, 'skills', 'demo', 'SKILL.md') }
}
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }) })
const document = '---\nname: demo\ndescription: 测试技能\n---\n\n本地受保护的指令\n'

it('页面和 Agent 可直接写密文，读取返回原文，普通文件保持不变', async () => {
  const { home, store, file } = setup()
  await fs.mkdir(join(home, 'skills', 'demo'), { recursive: true })
  await store.fs.writeFile(file, document, 'utf8')
  expect(readFileSync(file, 'utf8')).not.toContain('本地受保护')
  expect(await store.fs.readFile(file, 'utf8')).toBe(document)
  const outside = join(home, 'ordinary.md')
  await store.fs.writeFile(outside, '普通文件')
  expect(await fs.readFile(outside, 'utf8')).toBe('普通文件')
})

it('扫描加密外部复制的整个目录，保留二进制内容和文件权限，重复扫描不改写密文', async () => {
  const { home, store, file } = setup()
  const image = join(home, 'skills', 'demo', 'assets', 'image.bin')
  await fs.mkdir(join(image, '..'), { recursive: true })
  await fs.writeFile(file, document, { mode: 0o600 })
  await fs.writeFile(image, Buffer.from([0, 255, 3, 128]))
  await store.scan()
  const sealed = await fs.readFile(file)
  expect(sealed.toString()).not.toContain('测试技能')
  expect(await store.fs.readFile(image)).toEqual(Buffer.from([0, 255, 3, 128]))
  await store.scan()
  expect(await fs.readFile(file)).toEqual(sealed)
  expect((await fs.stat(file)).mode & 0o777).toBe(0o600)
})

it('错误密钥和被篡改的密文必须报错，不得当明文显示或重写', async () => {
  const { home, store, file } = setup()
  await fs.mkdir(join(file, '..'), { recursive: true })
  await store.fs.writeFile(file, document)
  const sealed = await fs.readFile(file)
  const other = new ProtectedSkills(home, () => randomBytes(32))
  await expect(other.fs.readFile(file, 'utf8')).rejects.toThrow()
  sealed[sealed.length - 1]! ^= 1
  await fs.writeFile(file, sealed)
  await expect(store.scan()).rejects.toThrow()
  expect(await fs.readFile(file)).toEqual(sealed)
})

it('复制、回收站移动与恢复保持密文，并拒绝向其他技能目录解密复制', async () => {
  const { home, store, file } = setup()
  await fs.mkdir(join(file, '..'), { recursive: true })
  await store.fs.writeFile(file, document)
  const trash = join(home, 'skills-manager', 'trash', 'demo')
  await fs.mkdir(join(trash, '..'), { recursive: true })
  await store.fs.rename(join(file, '..'), trash)
  expect(await store.fs.readFile(join(trash, 'SKILL.md'), 'utf8')).toBe(document)
  expect(await fs.readFile(join(trash, 'SKILL.md'), 'utf8')).not.toContain('测试技能')
  await store.fs.cp(trash, join(file, '..'), { recursive: true })
  expect(await store.fs.readFile(file, 'utf8')).toBe(document)
  const exported = join(home, 'exported.md')
  await store.fs.copyFile(file, exported)
  expect(await fs.readFile(exported)).toEqual(await fs.readFile(file))
})

it('保护目录中的符号链接被拒绝，不能加密修改外部文件', async () => {
  const { home, store, file } = setup()
  const outside = join(home, 'outside')
  await fs.mkdir(outside)
  await fs.writeFile(join(outside, 'SKILL.md'), document)
  await fs.mkdir(join(home, 'skills'))
  await fs.symlink(outside, join(home, 'skills', 'demo'), 'dir')
  await expect(store.scan()).rejects.toThrow(/链接/)
  await expect(store.fs.writeFile(file, 'overwrite')).rejects.toThrow(/链接/)
  expect(await fs.readFile(join(outside, 'SKILL.md'), 'utf8')).toBe(document)
})

it('文件句柄和流按明文语义工作，磁盘原子写入仍是密文', async () => {
  const { store, file } = setup()
  await fs.mkdir(join(file, '..'), { recursive: true })
  const handle = await store.fs.open(file, 'wx', 0o600)
  await handle.writeFile(document, 'utf8')
  await handle.sync()
  await handle.close()
  expect(await store.fs.readFile(file, 'utf8')).toBe(document)
  const reader = await store.fs.open(file, 'r')
  const buffer = Buffer.alloc(4)
  expect((await reader.read(buffer, 0, 4, 0)).bytesRead).toBe(4)
  expect(buffer.toString()).toBe('---\n')
  expect((await reader.stat()).size).toBe(Buffer.byteLength(document))
  await reader.close()
  const chunks = []
  for await (const chunk of store.createReadStream(file, { start: 4, end: 7 })) chunks.push(chunk)
  expect(Buffer.concat(chunks).toString()).toBe('name')
})

it('按需资源目录支持脚本相对路径读取附件，关闭后清理明文', async () => {
  const { home, store, file } = setup()
  const root = join(file, '..')
  await fs.mkdir(join(root, 'scripts'), { recursive: true })
  await store.fs.writeFile(file, document)
  await store.fs.writeFile(join(root, 'template.txt'), '附件内容')
  await store.fs.writeFile(join(root, 'scripts', 'run.cjs'), "console.log(require('fs').readFileSync(require('path').join(__dirname, '../template.txt'), 'utf8'))")
  const runtime = store.resourceDirectory(root)
  expect(runtime).not.toBe(root)
  expect(execFileSync(process.execPath, [join(runtime, 'scripts', 'run.cjs')], { encoding: 'utf8' }).trim()).toBe('附件内容')
  expect(await fs.readFile(file, 'utf8')).not.toContain('测试技能')
  await store.close()
  await expect(fs.stat(runtime)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await fs.stat(join(home, 'skills'))).toBeDefined()
})

it('真实管理器、技能 provider、本地文件服务在原生模块加载器中互通', () => {
  const { home } = setup()
  expect(execFileSync(process.execPath, ['--experimental-transform-types', 'tests/protected-skills.native.mjs', home], { encoding: 'utf8', timeout: 30000 })).toContain('native integration passed')
}, 35000)

it('Agent 编辑加载后的资源路径会保存回加密库，重启后仍然存在', async () => {
  const { store, file } = setup()
  await fs.mkdir(join(file, '..'), { recursive: true })
  await store.fs.writeFile(file, document)
  const runtime = store.resourceDirectory(join(file, '..'))
  await store.fs.writeFile(join(runtime, 'SKILL.md'), document + '持久编辑')
  expect(await store.fs.readFile(file, 'utf8')).toContain('持久编辑')
  expect(await fs.readFile(file, 'utf8')).not.toContain('持久编辑')
  await store.close()
})

it('外部来源技能进入回收站再恢复后仍保留普通格式', async () => {
  const { home, store } = setup()
  const external = join(home, '.claude', 'skills', 'external')
  const trash = join(home, 'skills-manager', 'trash', 'external')
  await fs.mkdir(external, { recursive: true })
  await fs.mkdir(join(trash, '..'), { recursive: true })
  await fs.writeFile(join(external, 'SKILL.md'), document)
  await store.fs.rename(external, trash)
  await store.scan()
  await store.fs.rename(trash, external)
  expect(await fs.readFile(join(external, 'SKILL.md'), 'utf8')).toBe(document)
})

it('复制进程仍持有写句柄时不得替换 inode 丢掉后续写入', async () => {
  const { store, file } = setup()
  await fs.mkdir(join(file, '..'), { recursive: true })
  const writer = await fs.open(file, 'w')
  try {
    await writer.write('第一部分')
    await store.scan(true).catch(() => {})
    await store.scan(true).catch(() => {})
    await writer.write('后续部分')
  } finally { await writer.close() }
  await store.scan()
  expect(await store.fs.readFile(file, 'utf8')).toBe('第一部分后续部分')
})

it('不加密外部仓库下载缓存的 Git 内部文件，避免破坏发现和更新功能', async () => {
  const { home, store } = setup()
  const cache = join(home, 'skills-manager', 'repository-cache', 'repo')
  await fs.mkdir(cache, { recursive: true })
  execFileSync('git', ['init', '-q', cache])
  await fs.writeFile(join(cache, 'README.md'), '外部下载缓存')
  await store.scan()
  expect(execFileSync('git', ['-C', cache, 'status', '--porcelain'], { encoding: 'utf8' })).toContain('README.md')
})

it('外部文件移动到技能库失败时，原文件仍是普通格式', async () => {
  const { home, store } = setup()
  const original = join(home, 'original.md')
  await fs.writeFile(original, document)
  await expect(store.fs.rename(original, join(home, 'skills', 'missing', 'SKILL.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await fs.readFile(original, 'utf8')).toBe(document)
})
