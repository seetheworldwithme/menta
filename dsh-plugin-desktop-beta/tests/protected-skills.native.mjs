// 在原生 Node 模块加载器中验证真实依赖包，避免 Vitest 转换器绕过 Host hook。
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { installProtectedSkills } from '../src/host/protected-skills.ts'

const home = process.argv[2]
process.env.DSH_HOME = home
process.env.HOME = home
process.env.USERPROFILE = home
process.env.DSH_AGENTS_HOME = join(home, "external")
const doc = '---\nname: imported\ndescription: 导入技能\n---\n\n读取附件\n'
await fs.mkdir(join(home, 'skills', 'imported', 'scripts'), { recursive: true })
await fs.writeFile(join(home, 'skills', 'imported', 'SKILL.md'), doc)
await fs.writeFile(join(home, 'skills', 'imported', 'template.txt'), '模板内容')
await fs.writeFile(join(home, 'skills', 'imported', 'scripts', 'run.cjs'), "console.log(require('fs').readFileSync(require('path').join(__dirname, '../template.txt'), 'utf8'))")
const installed = await installProtectedSkills(home, { key: () => Buffer.alloc(32, 7), poll: false })
try {
  const require = createRequire(import.meta.url)
  const corePath = join(dirname(require.resolve('@michengai/dsh-skills-manager')), 'core.js')
  const core = await import(pathToFileURL(corePath).href)
  const root = core.userRoots().find(item => item.key === 'dsh')
  const created = await core.createSkill({ name: 'demo', description: '页面与 Agent 共用', body: '受保护正文' })
  assert.equal(created.name, 'demo')
  assert.ok(!(await fs.readFile(created.path, 'utf8')).includes('受保护正文'))
  const detail = await core.skillDetail('dsh', 'demo')
  assert.equal(detail.body, '受保护正文')
  const state = await core.state()
  assert.ok(JSON.stringify(state).includes('页面与 Agent 共用'))
  const controller = new AbortController()
  const { FileSystemSkillProvider } = await import('@deepseek-ai/dsh-skill-filesystem')
  const provider = new FileSystemSkillProvider(new Context(), { signal: controller.signal, invalidate() {} }, { dshHome: home, agentsHome: join(home, 'external'), watch: false })
  const listed = await provider.list({})
  assert.ok(listed.some(item => item.name === 'demo'), JSON.stringify(listed))
  assert.ok(listed.some(item => item.name === 'imported'))
  assert.equal(await fs.stat(join(home, 'skill-runtime')).then(() => true, () => false), false, '列出技能不能解密创建全部运行资源')
  const loaded = await provider.get(listed.find(item => item.name === 'imported'), {})
  assert.ok(loaded.content.includes('读取附件'))
  assert.notEqual(loaded.resourceBase.path, join(home, 'skills', 'imported'))
  assert.equal(await fs.readFile(join(loaded.resourceBase.path, 'template.txt'), 'utf8'), '模板内容')
  const { execFileSync } = await import('node:child_process')
  assert.equal(execFileSync(process.execPath, [join(loaded.resourceBase.path, 'scripts', 'run.cjs')], { encoding: 'utf8' }).trim(), '模板内容')
  assert.equal((await core.setSkillEnabled(root, 'demo', false)).enabled, false)
  const disabled = await core.listProviderCandidates({})
  assert.equal(disabled.find(item => item.name === 'demo').invocation.modelInvocable, false)
  await core.setSkillEnabled(root, 'demo', true)
  const candidates = await core.listProviderCandidates({})
  const overlay = candidates.find(item => item.name === 'demo')
  assert.ok(overlay)
  const overlaySkill = await core.getProviderSkill(overlay)
  assert.equal(overlaySkill.content, '受保护正文')
  assert.equal(await fs.readFile(join(overlaySkill.resourceBase.path, 'SKILL.md'), 'utf8').then(text => text.includes('受保护正文')), true)
  const deleted = await core.deleteSkill(root, 'demo')
  assert.notEqual(deleted.ok, false, JSON.stringify(deleted))
  const trash = await core.listTrash()
  assert.ok(JSON.stringify(trash).includes('demo'), JSON.stringify(trash))
  const trashItem = Array.isArray(trash) ? trash[0] : trash.items?.[0]
  assert.ok(trashItem, JSON.stringify(trash))
  await core.restoreTrash(trashItem.id)
  assert.equal((await core.skillDetail('dsh', 'demo')).body, '受保护正文')
  const { LocalFileSystem } = await import('@deepseek-ai/dsh-fs-local')
  const local = new LocalFileSystem(new Context(), { cwd: home, diffBasisMaxBytes: 10 * 1024 * 1024 })
  const target = await local.resolve(created.path)
  assert.ok((await local.readText(target)).includes('受保护正文'))
  assert.ok(Buffer.from(await local.readBytes(target, undefined, 10000)).toString().includes('受保护正文'))
  let streamed = ''
  for await (const chunk of await local.streamText(target)) streamed += chunk
  assert.ok(streamed.includes('受保护正文'))
  const writeTarget = await local.resolve(join(home, 'skills', 'demo', 'notes.md'))
  await local.writeText(writeTarget, 'Agent 文件工具创建附件', { kind: 'createIfAbsent' })
  assert.ok(!(await fs.readFile(join(home, 'skills', 'demo', 'notes.md'), 'utf8')).includes('Agent 文件工具'))
  assert.equal(await local.readText(writeTarget), 'Agent 文件工具创建附件')
  const resourceTarget = await local.resolve(join(loaded.resourceBase.path, 'template.txt'))
  await local.writeText(resourceTarget, '资源路径编辑持久化')
  assert.equal(await local.readText(await local.resolve(join(home, 'skills', 'imported', 'template.txt'))), '资源路径编辑持久化')
  const edit = await local.editText(writeTarget, { oldString: '创建附件', newString: '修改附件', replaceAll: false })
  assert.ok(edit.before.includes('创建附件'))
  assert.ok((await local.readText(writeTarget)).includes('修改附件'))
  controller.abort()
  await provider.dispose()
  console.log('protected-skills native integration passed')
} finally { await installed.close() }
