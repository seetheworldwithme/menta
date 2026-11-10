/** Trusted per-user network relay. It has no Docker socket or workspace mount. */
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { lookup } from 'node:dns/promises'
import { networkInterfaces } from 'node:os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import ipaddr from 'ipaddr.js'
import { check, fail, json, WebError } from './common.ts'
import { forward, upgrade } from './proxy.ts'
const parseAddress=(address:string)=>ipaddr.process(address)
export function egressAddress(address: string): boolean {
  try { return ['unicast','private','uniqueLocal'].includes(parseAddress(address).range()) } catch { return false }
}
export interface EgressPolicy {
  networks?:string[]; managementAddresses?:string[]; managementPorts?:number[]
  hostRoute?:{addresses:string[];destination:import('node:dns').LookupAddress}
}
/** Check every DNS result and connect to the approved IP, including for CONNECT. */
export function createTargetResolver(policy:EgressPolicy={},resolve:(hostname:string,options:{all:true})=>Promise<import('node:dns').LookupAddress[]>=lookup) {
  const networks=(policy.networks??[]).map(cidr=>ipaddr.parseCIDR(cidr))
  const management=new Set((policy.managementAddresses??[]).map(address=>parseAddress(address).toString()))
  const hostAliases=new Set((policy.hostRoute?.addresses??[]).map(address=>parseAddress(address).toString()))
  return async(hostname:string,port:number)=>{
    const values=await resolve(hostname.replace(/^\[|\]$/g,''),{all:true})
    for(const value of values){
      check(egressAddress(value.address),403,'禁止访问回环、链路本地或保留地址')
      const address=parseAddress(value.address)
      check(!networks.some(([network,bits])=>address.kind()===network.kind()&&address.match(network,bits)),403,'禁止访问运行平台容器网络')
      check(!(management.has(address.toString())&&policy.managementPorts?.includes(port)),403,'禁止直接访问运行平台管理接口')
    }
    check(values.length,502,'目标域名没有可用地址')
    const destination=values[0]!
    // Docker Desktop may have bridge routes overlapping the host's LAN. Only
    // exact host-owned addresses use its VM host alias; retain the original Host/SNI.
    return hostAliases.has(parseAddress(destination.address).toString())?policy.hostRoute!.destination:destination
  }
}
export function teamRoute(path: string, method: string): boolean {
  return (path === '/api/catalog' && method === 'GET') || (path === '/api/uploads' && method === 'POST')
    || (/^\/api\/models\/[a-zA-Z0-9-]+\/v1\/(chat\/completions|messages)$/.test(path) && method === 'POST')
    || (/^\/api\/mcp\/[a-zA-Z0-9-]+$/.test(path) && ['GET','POST','DELETE'].includes(method))
    || (/^\/api\/plugins\/[a-zA-Z0-9-]+\/download$/.test(path) && method === 'GET')
}
/** Validate proxy protocol and port independently from address policy. */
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
export function createEgressProxy(resolveTarget=createTargetResolver()){
  const egress = createServer(async (req,res) => {
    try {
      const { url:u, port } = egressTarget(req.url!, false)
      const destination = await resolveTarget(u.hostname,port)
      const headers: import('node:http').OutgoingHttpHeaders = { ...req.headers, host:u.host }; delete headers['proxy-authorization']; delete headers['proxy-connection']; delete headers.connection
      const upstream = request({ hostname:destination.address, family:destination.family, port, path:u.pathname+u.search, method:req.method, headers, timeout:30_000 }, r => { res.writeHead(r.statusCode ?? 502,r.headers); r.pipe(res) })
      upstream.on('error',()=>res.destroy()); upstream.on('timeout',()=>upstream.destroy()); res.on('close',()=>upstream.destroy()); req.pipe(upstream)
    } catch(e) { fail(res,e) }
  })
  egress.on('connect',async(req,socket,head)=>{
    try {
      const { url:u, port }=egressTarget(req.url!, true)
      const destination=await resolveTarget(u.hostname,port), peer=connect({host:destination.address,port,family:destination.family})
      peer.setTimeout(120_000,()=>peer.destroy()); peer.on('connect',()=>{socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)peer.write(head);peer.pipe(socket);socket.pipe(peer)})
      socket.on('error',()=>peer.destroy());socket.on('close',()=>peer.destroy());peer.on('error',()=>socket.destroy());peer.on('close',()=>socket.destroy())
    }catch{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')}
  })
  return egress
}
export function createTeamRelay(team:URL,token:string){
  return createServer(async(req,res)=>{
    const abort=new AbortController()
    const cancel=()=>{if(!res.writableFinished)abort.abort()}
    res.once('close',cancel)
    try{
      check(teamRoute(req.url??'',req.method??'GET'),403,'此接口不向运行环境开放')
      const headers:Record<string,string>={authorization:'Bearer '+token,'content-type':req.headers['content-type']??'application/json',accept:String(req.headers.accept??'application/json')}
      for(const k of ['mcp-session-id','mcp-protocol-version'])if(req.headers[k])headers[k]=String(req.headers[k])
      const init={method:req.method,headers,redirect:'error' as const,signal:AbortSignal.any([abort.signal,AbortSignal.timeout(600_000)]),...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})} as RequestInit
      const upstream=await fetch(new URL(req.url!,team),init)
      const out:Record<string,string>={'content-type':upstream.headers.get('content-type')??'application/json','cache-control':'no-store'}
      for(const k of ['mcp-session-id','x-content-sha256'])if(upstream.headers.get(k))out[k]=upstream.headers.get(k)!
      res.writeHead(upstream.status,out)
      // A stopped task aborts fetch while its body is flowing. Await pipeline so
      // AbortError and upstream stream failures are handled, never process-fatal.
      if(upstream.body)await pipeline(Readable.fromWeb(upstream.body as any),res)
      else res.end()
    }catch(error){if(!res.destroyed)fail(res,error)}
    finally{res.off('close',cancel)}
  })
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
  const teamServer=createTeamRelay(team,env.MENTA_TEAM_TOKEN!)
  const portal=new URL(env.MENTA_WEB_PORTAL_URL??'http://localhost:4320')
  const platformAddresses=JSON.parse(env.MENTA_PLATFORM_HOST_ADDRESSES??'[]') as string[]
  const hostAddresses=[...platformAddresses]
  let dockerHost:import('node:dns').LookupAddress|undefined
  for(const name of [team.hostname,portal.hostname,'host.docker.internal','gateway.docker.internal']){
    const addresses=await lookup(name.replace(/^\[|\]$/g,''),{all:true}).catch(()=>[])
    if(name==='host.docker.internal')dockerHost=addresses.find(v=>v.family===4)??addresses[0]
    hostAddresses.push(...addresses.map(v=>v.address))
  }
  const networks=Object.values(networkInterfaces()).flatMap(values=>(values??[]).filter(v=>!v.internal&&v.cidr).map(v=>v.cidr!))
  const managementPorts=[Number(team.port||(team.protocol==='https:'?443:80)),Number(portal.port||(portal.protocol==='https:'?443:80)),2375,2376]
  const egress = createEgressProxy(createTargetResolver({networks,managementAddresses:hostAddresses,managementPorts,hostRoute:dockerHost?{addresses:platformAddresses,destination:dockerHost}:undefined}))
  const privateAddress=(await lookup('relay')).address
  for(const [s,p] of [[ingress,8080],[teamServer,4317],[egress,3128]] as const){ s.maxConnections=256;s.headersTimeout=15_000;s.requestTimeout=600_000;s.listen(p,s===ingress?'0.0.0.0':privateAddress) }
  return {ingress,teamServer,egress}
}
if (process.argv[1] === import.meta.filename) await startRelay()
