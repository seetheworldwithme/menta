/** 解密旧版本写入的已加密技能文件，恢复为普通明文后不再启用技能加密。 */
import { createDecipheriv, randomUUID } from 'node:crypto'
import { lstatSync, openSync, closeSync, readSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { protectedSkillsKey } from '../protected-skills-key.ts'

const MAGIC = Buffer.from('LOCALBUDDY-SKILL\x00\x01')
const HEADER = MAGIC.length + 12 + 16
const MAX_BYTES = 64 * 1024 * 1024

function inside(root: string, path: string): boolean {
  return path === root || path.startsWith(root + (process.platform === 'win32' ? '\\' : '/'))
}

function encrypted(path: string): boolean {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(MAGIC.length)
    return readSync(fd, header, 0, header.length, 0) === header.length && header.equals(MAGIC)
  } finally { closeSync(fd) }
}

function collect(path: string, files: string[], skip: string): void {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info || info.isSymbolicLink()) return
  if (info.isDirectory()) {
    if (resolve(path) === skip) return
    for (const name of readdirSync(path)) collect(join(path, name), files, skip)
  } else if (info.isFile() && encrypted(path)) files.push(path)
}

function decrypt(raw: Buffer, key: Buffer): Buffer {
  if (raw.length < HEADER || raw.length > MAX_BYTES + HEADER) throw new Error('旧技能密文损坏或超出限制')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(MAGIC.length, MAGIC.length + 12))
  decipher.setAuthTag(raw.subarray(MAGIC.length + 12, HEADER))
  return Buffer.concat([decipher.update(raw.subarray(HEADER)), decipher.final()])
}

export async function decryptLegacyProtectedSkills(home: string): Promise<number> {
  const root = resolve(home, 'skills')
  const manager = resolve(home, 'skills-manager')
  const files: string[] = []
  collect(root, files, '')
  collect(manager, files, resolve(manager, 'repository-cache'))
  if (files.length === 0) return 0
  const key = await protectedSkillsKey(home)
  const errors: unknown[] = []
  let decrypted = 0
  try {
    for (const file of files) {
      try {
        const plain = decrypt(readFileSync(file), key)
        const mode = statSync(file).mode & 0o777
        const temp = join(dirname(file), `.lb-decrypt-${randomUUID()}`)
        try {
          writeFileSync(temp, plain, { flag: 'wx', mode })
          renameSync(temp, file)
        } finally { rmSync(temp, { force: true }) }
        decrypted++
      } catch (error) {
        if (!inside(root, resolve(file)) && !inside(manager, resolve(file))) continue
        errors.push(new Error(`无法解密旧技能文件 ${file}: ${String(error)}`, { cause: error }))
      }
    }
  } finally { key.fill(0) }
  if (errors.length) throw new AggregateError(errors, errors.map(error => String(error)).join('\n'))
  return decrypted
}
