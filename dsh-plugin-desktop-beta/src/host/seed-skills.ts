/** 把安装包内置技能播种到用户技能目录：每个技能只补一次，不覆盖修改、不复活删除。 */
import { cpSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { atomicJson, readPrivateFile } from '../private-files.ts'

/** 播种记录：已处理过的内置技能名单，放在 Next home 根下。 */
const MARKER_FILE = 'bundled-skills-seeded.json'

/**
 * 把内置技能补进用户技能目录。
 * @param home - Next home，技能落在 `<home>/skills`。
 * @param seedRoot - 随包资源里的内置技能目录；不存在时（未准备的开发树）直接跳过。
 * @returns 本次实际复制的技能数量。
 * @throws 记录文件损坏或复制失败时抛出，由调用方决定是否影响启动。
 */
export function seedBundledSkills(home: string, seedRoot: string): number {
  if (!existsSync(seedRoot)) return 0
  const markerPath = join(home, MARKER_FILE)
  const seeded = new Set(JSON.parse(readPrivateFile(markerPath) ?? '[]') as string[])
  const seen = new Set(seeded)
  let copied = 0
  for (const name of readdirSync(seedRoot)) {
    const source = join(seedRoot, name)
    if (!statSync(source).isDirectory()) continue
    if (seen.has(name)) continue
    const destination = join(home, 'skills', name)
    // 已有同名技能（用户自装或旧版残留）视为已处理，绝不覆盖。
    if (!existsSync(destination)) {
      cpSync(source, destination, { recursive: true })
      copied += 1
    }
    seen.add(name)
  }
  if (seen.size !== seeded.size) atomicJson(markerPath, [...seen].sort())
  return copied
}
