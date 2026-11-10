/** Trusted per-user network relay. It has no Docker socket or workspace mount. */
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { lookup } from 'node:dns/promises'
import { Readable } from 'node:stream'
import ipaddr from 'ipaddr.js'
import { check, fail, json, WebError } from './common.ts'
import { forward, upgrade } from './proxy.ts'
export function publicAddress(address: string): boolean {
  try { let parsed = ipaddr.parse(address); if (parsed.kind() === 'ipv6' && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) parsed = (parsed as ipaddr.IPv6).toIPv4Address(); return parsed.range() === 'unicast' } catch { return false }
}
export async function publicTarget(hostname: string) {
  const values = await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true })
  check(values.length && values.every(v => publicAddress(v.address)), 403, '禁止访问内部网络地址')
  return values[0]!
}
export function teamRoute(path: string, method: string): boolean {
  return (path === '/api/catalog' && method === 'GET') || (path === '/api/uploads' && method === 'POST')
    || (/^\/api\/models\/[a-zA-Z0-9-]+\/v1\/(chat\/completions|messages)$/.test(path) && method === 'POST')
    || (/^\/api\/mcp\/[a-zA-Z0-9-]+$/.test(path) && ['GET','POST','DELETE'].includes(method))
    || (/^\/api\/plugins\/[a-zA-Z0-9-]+\/download$/.test(path) && method === 'GET')
}
/** Validate proxy protocol and port independently from public-address policy. */
export function egressTarget(raw:string, tunnel:boolean):{url:URL;port:number} {
  let url:URL
  try { url=new URL(tunnel?'https://'+raw:raw) } catch { throw new WebError(400,'代理目标地址或端口无效') }
  check(!url.username&&!url.password&&!url.hash,400,'代理目标不能包含账户信息或片段')
  if(tunnel)check(/^(?:\[[0-9a-fA-F:.]+\]|[^:@/\\?#\s]+):[0-9]+$/.test(raw)&&url.pathname==='/'&&!url.search,400,'CONNECT 必须指定主机和端口')
  else check(url.protocol==='http:',400,'HTTP 代理需要 http:// 地址；HTTPS 请使用 CONNECT')
  const port=Number(url.port||(tunnel?443:80))
  check(Number.isInteger(port)&&port>=1&&port<=65535,400,'目标端口必须为 1–65535')
  return {url,port}
}
/** Resolver injection is only for local transport tests; deployed relays always use publicTarget. */
export function createEgressProxy(resolveTarget:typeof publicTarget=publicTarget){
  const egress = createServer(async (req,res) => {
    try {
      const { url:u, port } = egressTarget(req.url!, false)
      const destination = await resolveTarget(u.hostname)
      const headers: import('node:http').OutgoingHttpHeaders = { ...req.headers, host:u.host }; delete headers['proxy-authorization']; delete headers['proxy-connection']; delete headers.connection
      const upstream = request({ hostname:destination.address, family:destination.family, port, path:u.pathname+u.search, method:req.method, headers, timeout:30_000 }, r => { res.writeHead(r.statusCode ?? 502,r.headers); r.pipe(res) })
      upstream.on('error',()=>res.destroy()); upstream.on('timeout',()=>upstream.destroy()); res.on('close',()=>upstream.destroy()); req.pipe(upstream)
    } catch(e) { fail(res,e) }
  })
  egress.on('connect',async(req,socket,head)=>{
    try {
      const { url:u, port }=egressTarget(req.url!, true)
      const destination=await resolveTarget(u.hostname), peer=connect({host:destination.address,port,family:destination.family})
      peer.setTimeout(120_000,()=>peer.destroy()); peer.on('connect',()=>{socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)peer.write(head);peer.pipe(socket);socket.pipe(peer)})
      socket.on('error',()=>peer.destroy());socket.on('close',()=>peer.destroy());peer.on('error',()=>socket.destroy());peer.on('close',()=>socket.destroy())
    }catch{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')}
  })
  return egress
}
export async function startRelay(env = process.env) {
  const runtime = new URL('http://runtime:3080'), team = new URL(env.MENTA_TEAM_URL!), key = env.MENTA_INGRESS_KEY!
  check(key?.length >= 32 && env.MENTA_TEAM_TOKEN, 500, 'Relay configuration missing')
  const ingress = createServer(async (req, res) => {
    try {
      check(req.headers['x-menta-runtime-key'] === key, 403, '禁止访问')
      if (req.url === '/__menta/ready') {
        const r = await fetch('http://runtime:3081/ready', { signal: AbortSignal.timeout(3000) }); json(res, r.status, await r.json()); return
      }
      const cookie = req.headers['x-menta-dsh-cookie']; check(typeof cookie === 'string', 403, '缺少运行凭证')
      delete req.headers['x-menta-dsh-cookie']
      forward(req, res, new URL(req.url!, runtime), { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080', cookie })
    } catch (e) { fail(res, e) }
  })
  ingress.on('upgrade', (req, socket, head) => {
    if (req.headers['x-menta-runtime-key'] !== key || typeof req.headers['x-menta-dsh-cookie'] !== 'string') { socket.destroy(); return }
    const cookie = req.headers['x-menta-dsh-cookie']; delete req.headers['x-menta-dsh-cookie']
    upgrade(req, socket, head, new URL(req.url!, runtime), { host:'127.0.0.1:3080', origin:'http://127.0.0.1:3080', cookie })
  })
  const teamServer = createServer(async (req, res) => {
    try {
      check(teamRoute(req.url ?? '', req.method ?? 'GET'), 403, '此接口不向运行环境开放')
      const abort = new AbortController(); res.on('close', () => abort.abort())
      const headers: Record<string,string> = { authorization: 'Bearer ' + env.MENTA_TEAM_TOKEN, 'content-type': req.headers['content-type'] ?? 'application/json', accept: String(req.headers.accept ?? 'application/json') }
      for (const k of ['mcp-session-id','mcp-protocol-version']) if (req.headers[k]) headers[k] = String(req.headers[k])
      const init = { method: req.method, headers, redirect: 'error' as const, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(600_000)]), ...(req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {}) } as RequestInit
      const r = await fetch(new URL(req.url!, team), init)
      const out: Record<string,string> = { 'content-type':r.headers.get('content-type') ?? 'application/json','cache-control':'no-store' }
      for (const k of ['mcp-session-id','x-content-sha256']) if (r.headers.get(k)) out[k] = r.headers.get(k)!
      res.writeHead(r.status, out); if (r.body) Readable.fromWeb(r.body as any).pipe(res); else res.end()
    } catch (e) { fail(res,e) }
  })
  const egress = createEgressProxy()
  const privateAddress=(await lookup('relay')).address
  for(const [s,p] of [[ingress,8080],[teamServer,4317],[egress,3128]] as const){ s.maxConnections=256;s.headersTimeout=15_000;s.requestTimeout=600_000;s.listen(p,s===ingress?'0.0.0.0':privateAddress) }
  return {ingress,teamServer,egress}
}
if (process.argv[1] === import.meta.filename) await startRelay()
