import { resolve } from 'node:path'
import { Database } from './database.ts'
const [command, target] = process.argv.slice(2)
if (command !== 'backup' || !target) throw new Error('用法: yarn team:backup /absolute/path/backup.sqlite')
const db = new Database(resolve(process.env.MENTA_DB ?? 'data/menta.sqlite'))
try { db.backup(resolve(target)); console.log('备份已写入 ' + resolve(target)) } finally { db.close() }
