import { resolve } from 'node:path'
import { Database } from './database.ts'
import { TeamService } from './service.ts'
import { createTeamServer } from './server.ts'
import { assert } from './types.ts'
process.umask(0o077)
const host = process.env.MENTA_HOST ?? '127.0.0.1'
const port = Number(process.env.MENTA_PORT ?? 4317)
const publicUrl = process.env.MENTA_PUBLIC_URL ?? 'http://127.0.0.1:' + port
assert(new URL(publicUrl).protocol === 'https:' || (['127.0.0.1', 'localhost', '[::1]'].includes(new URL(publicUrl).hostname) && ['127.0.0.1', '::1'].includes(host)), 500, '非本机部署必须设置 HTTPS 的 MENTA_PUBLIC_URL')
assert(process.env.MENTA_MASTER_KEY, 500, '请先设置 MENTA_MASTER_KEY（openssl rand -hex 32）')
const db = new Database(resolve(process.env.MENTA_DB ?? 'data/menta.sqlite'))
const service = new TeamService(db, process.env.MENTA_MASTER_KEY, {
  allowHttp: process.env.MENTA_ALLOW_HTTP_UPSTREAM === '1',
  upstreamOrigins: (process.env.MENTA_UPSTREAM_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean),
})
if (!db.get('SELECT id FROM users LIMIT 1')) {
  assert(process.env.MENTA_ADMIN_USERNAME && process.env.MENTA_ADMIN_PASSWORD, 500, '首次启动请设置 MENTA_ADMIN_USERNAME 与 MENTA_ADMIN_PASSWORD')
  await service.bootstrap(process.env.MENTA_ADMIN_USERNAME, process.env.MENTA_ADMIN_PASSWORD, process.env.MENTA_ADMIN_NAME ?? '团队管理员', process.env.MENTA_ORGANIZATION ?? 'Menta 团队')
}
delete process.env.MENTA_ADMIN_PASSWORD
const server = createTeamServer(service, { publicUrl, staticDir: resolve(import.meta.dirname, '../dist') })
service.enforceRetention()
const cleanup = setInterval(() => service.enforceRetention(), 3600_000); cleanup.unref()
server.listen(port, host, () => console.log('Menta 团队服务: ' + publicUrl))
let stopping = false
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
  if (stopping) return; stopping = true; clearInterval(cleanup)
  server.close(() => { db.close(); process.exit(0) })
  setTimeout(() => { server.closeAllConnections(); db.close(); process.exit(0) }, 10_000).unref()
})
