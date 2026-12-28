/** 内置技能播种的补缺契约：只补缺失，不覆盖、不复活。 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { seedBundledSkills } from '../src/host/seed-skills.ts'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function home() { const path = mkdtempSync(join(tmpdir(), 'localbuddy-seed-test-')); roots.push(path); return path }

function seedRoot() {
  const root = mkdtempSync(join(tmpdir(), 'localbuddy-seed-src-')); roots.push(root)
  for (const name of ['alpha', 'beta']) {
    mkdirSync(join(root, name), { recursive: true })
    writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: 演示技能\n---\n`)
  }
  return root
}

it('首次启动把缺失的内置技能全部补齐', () => {
  const root = home()
  expect(seedBundledSkills(root, seedRoot())).toBe(2)
  expect(readdirSync(join(root, 'skills')).sort()).toEqual(['alpha', 'beta'])
})

it('再次启动与用户删除后都不复活、不重复复制', () => {
  const root = home()
  const source = seedRoot()
  expect(seedBundledSkills(root, source)).toBe(2)
  rmSync(join(root, 'skills', 'alpha'), { recursive: true })
  expect(seedBundledSkills(root, source)).toBe(0)
  expect(existsSync(join(root, 'skills', 'alpha'))).toBe(false)
})

it('用户改过的技能不被覆盖', () => {
  const root = home()
  const source = seedRoot()
  expect(seedBundledSkills(root, source)).toBe(2)
  writeFileSync(join(root, 'skills', 'alpha', 'SKILL.md'), '用户修改')
  expect(seedBundledSkills(root, source)).toBe(0)
  expect(String(readFileSync(join(root, 'skills', 'alpha', 'SKILL.md'), 'utf8'))).toBe('用户修改')
})

it('已有同名技能只记名不复制', () => {
  const root = home()
  const source = seedRoot()
  mkdirSync(join(root, 'skills', 'alpha'), { recursive: true })
  writeFileSync(join(root, 'skills', 'alpha', 'SKILL.md'), '用户自装')
  expect(seedBundledSkills(root, source)).toBe(1)
  expect(String(readFileSync(join(root, 'skills', 'alpha', 'SKILL.md'), 'utf8'))).toBe('用户自装')
})

it('非目录项与缺失的种子目录都被忽略', () => {
  const root = home()
  const source = seedRoot()
  writeFileSync(join(source, 'README.md'), '说明')
  expect(seedBundledSkills(root, source)).toBe(2)
  expect(existsSync(join(root, 'skills', 'README.md'))).toBe(false)
  expect(seedBundledSkills(root, join(source, '不存在'))).toBe(0)
})

it('种子随包更新后只补新增技能', () => {
  const root = home()
  const source = seedRoot()
  expect(seedBundledSkills(root, source)).toBe(2)
  cpSync(source, `${source}-v2`, { recursive: true }); roots.push(`${source}-v2`)
  mkdirSync(join(`${source}-v2`, 'gamma'), { recursive: true })
  writeFileSync(join(`${source}-v2`, 'gamma', 'SKILL.md'), '---\nname: gamma\ndescription: 新技能\n---\n')
  expect(seedBundledSkills(root, `${source}-v2`)).toBe(1)
  expect(readdirSync(join(root, 'skills')).sort()).toEqual(['alpha', 'beta', 'gamma'])
})
