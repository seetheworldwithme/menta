import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { body, check, digest, fail, json, random, security, tenantId, WebError, type Identity, type Team } from './common.ts'
import type { RuntimeManager, Runtime } from './runtime-manager.ts'
import { forward, upgrade } from './proxy.ts'
interface Session { audience:'portal'|'runtime'; id:string; token:string; user:Identity; tenant:string; csrf:string; expires:number }
export interface GatewayOptions { publicUrl:string; allowedHosts?:string[]; allowHttp?:boolean; teamUrl:string; publicDir:string; idleMs:number; sessionMs?:number }
export const runtimePrefix=(tenant:string)=>'/u/'+tenant.slice(2)+'/'
export function runtimePath(path:string){const match=/^\/u\/([a-f0-9]{32})(\/.*)$/.exec(path);return match?{tenant:'u-'+match[1],path:match[2]!,prefix:'/u/'+match[1]+'/'}:undefined}
export function runtimeCsp(origin:string,prefix:string){
  const scoped=origin+prefix,ws=scoped.replace(/^http/,'ws')
  // Runtime code has no browser network access to the portal or another user's path.
  // No popups, origin-wide Service Workers, or persistent origin-wide browser state.
  return `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${scoped} blob:; connect-src ${scoped} ${ws}; style-src 'unsafe-inline' ${scoped}; img-src ${scoped} data: blob:; font-src ${scoped} data:; frame-src ${scoped} blob:; worker-src ${scoped} blob:; object-src 'none'; base-uri ${scoped}; form-action ${scoped}; frame-ancestors 'none'; sandbox allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-top-navigation-by-user-activation`
}
export function createGateway(team:Team,runtimes:RuntimeManager,options:GatewayOptions){
  const portal=new URL(options.publicUrl),secure=portal.protocol==='https:'
  check(!portal.username&&!portal.password&&portal.pathname==='/'&&!portal.search&&!portal.hash,500,'Web 地址必须为源地址')
  check(secure||options.allowHttp||['localhost','127.0.0.1'].includes(portal.hostname),500,'请显式配置内网 HTTP 或使用 HTTPS')
  const allowedHosts=new Set([portal.host,...options.allowedHosts??[]])
  const sessions=new Map<string,Session>(),sockets=new Map<string,Set<()=>void>>()
  const cookieName=(isPortal:boolean)=>(secure?(isPortal?'__Host-':'__Secure-'):'')+(isPortal?'menta_portal':'menta_runtime')
  const cookie=(value:string,age:number,path='/')=>cookieName(path==='/')+'='+value+'; HttpOnly; Path='+path+'; SameSite=Lax; Max-Age='+age+(secure?'; Secure':'')
  const requestOrigin=(req:IncomingMessage)=>{check(allowedHosts.has(req.headers.host??''),403,'访问地址不被允许');return portal.protocol+'//'+req.headers.host}
  const sessionCookie=(req:IncomingMessage,isPortal:boolean)=>{
    const name=cookieName(isPortal),values=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='))
    check(values.length===1,401,'请登录团队账户');return values[0]!.slice(name.length+1)
  }
  async function authenticate(req:IncomingMessage,tenant?:string):Promise<Session>{
    const session=sessions.get(digest(sessionCookie(req,!tenant)))
    check(session&&session.expires>Date.now()&&session.audience===(tenant?'runtime':'portal'),401,'登录已过期，请重新登录')
    check(!tenant||session.tenant===tenant,403,'此环境不属于当前账户')
    const state=await team.call(session.token,'/api/auth/me')
    check(state.user.id===session.user.id,401,'账户身份已变更');session.user=state.user;return session
  }
  function sameOrigin(req:IncomingMessage,expected:string){
    check(!req.headers.origin||req.headers.origin===expected,403,'请求来源不被允许')
    check(req.headers['sec-fetch-site']!=='cross-site'||(['GET','HEAD'].includes(req.method??'GET')&&req.headers['sec-fetch-mode']==='navigate'),403,'跨站请求不被允许')
    if(!['GET','HEAD'].includes(req.method??'GET'))check(req.headers.origin===expected,403,'缺少同源请求信息')
  }
  function guardStream(stream:ServerResponse|import('node:stream').Duplex,session:Session,close:()=>void){
    const set=sockets.get(session.id)??new Set();set.add(close);sockets.set(session.id,set)
    stream.once('close',()=>{set.delete(close);if(!set.size)sockets.delete(session.id)})
  }
  function disconnect(session:Session){for(const close of sockets.get(session.id)??[])close();sockets.delete(session.id);sessions.delete(session.id)}
  async function audit(s:Session|Runtime,action:string){await team.call(s.token,'/api/events','POST',{action,target:s.tenant})}
  async function logout(s:Session,res:ServerResponse){
    await runtimes.stop(s.tenant);await audit(s,'web.stop');await team.call(s.token,'/api/auth/logout','POST')
    for(const row of [...sessions.values()])if(row.token===s.token)disconnect(row)
    res.setHeader('set-cookie',[cookie('',0),cookie('',0,runtimePrefix(s.tenant))]);res.setHeader('clear-site-data','"cache", "storage"');json(res,200,{ok:true})
  }
  const server=createServer(async(req,res)=>{
    security(res)
    try{
      const origin=requestOrigin(req)
      check(req.headers['service-worker']!=='script',403,'此入口不注册 Service Worker')
      check(req.url?.startsWith('/')&&!req.url.startsWith('//')&&!req.url.includes('\\'),400,'请求地址无效')
      const url=new URL(req.url!,origin),path=url.pathname,route=runtimePath(path)
      sameOrigin(req,origin)
      if(!route){
        check(!path.startsWith('/u/'),404,'用户环境路径无效')
        if(req.method==='GET'&&['/','/portal.js','/portal.css'].includes(path)){
          res.setHeader('content-security-policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
          const file=path==='/'?'index.html':path.slice(1);res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(await readFile(join(options.publicDir,file)));return
        }
        if(path==='/favicon.ico'&&req.method==='GET'){res.writeHead(204);res.end();return}
        if(path==='/healthz'&&req.method==='GET'){json(res,200,{status:'ok'});return}
        if(path==='/__menta/api/login'&&req.method==='POST'){
          check(sessions.size<10_000,503,'登录容量已满')
          const b=await body(req);check(typeof b.username==='string'&&typeof b.password==='string',400,'请输入用户名和密码')
          const login=await team.login(b.username,b.password),raw=random(),id=digest(raw)
          const s:Session={audience:'portal',id,token:login.token,user:login.user,tenant:tenantId(options.teamUrl,login.user.id),csrf:random(),expires:Math.min(Date.parse(login.expiresAt),Date.now()+(options.sessionMs??12*3600_000))}
          // A browser switching accounts must not retain origin-wide application state.
          res.setHeader('clear-site-data','"cache", "storage"')
          sessions.set(id,s);res.setHeader('set-cookie',cookie(raw,Math.floor((s.expires-Date.now())/1000)));json(res,200,{user:s.user,csrf:s.csrf});return
        }
        const s=await authenticate(req)
        if(!['GET','HEAD'].includes(req.method??'GET'))check(req.headers['x-menta-csrf']===s.csrf,403,'安全令牌无效，请刷新页面')
        if(path==='/__menta/api/me'&&req.method==='GET'){json(res,200,{user:s.user,csrf:s.csrf,running:!!runtimes.get(s.tenant)});return}
        if(path==='/__menta/api/password'&&req.method==='POST'){await team.call(s.token,'/api/auth/password','POST',await body(req));json(res,200,{ok:true});return}
        if(path==='/__menta/api/logout'&&req.method==='POST'){
          await logout(s,res);return
        }
        check(!s.user.mustChangePassword,403,'请先修改初始密码')
        if(path==='/__menta/api/start'&&req.method==='POST'){
          await team.call(s.token,'/api/catalog');await audit(s,'web.start');const active=await runtimes.start(s.tenant,s.user.id,s.token);active.expiresAt??=s.expires;await authenticate(req)
          const raw=random(),id=digest(raw),prefix=runtimePrefix(s.tenant);sessions.set(id,{...s,id,audience:'runtime'})
          res.setHeader('set-cookie',cookie(raw,Math.floor((s.expires-Date.now())/1000),prefix));json(res,200,{url:prefix});return
        }
        if(path==='/__menta/api/stop'&&req.method==='POST'){await runtimes.stop(s.tenant);await audit(s,'web.stop');for(const row of sessions.values())if(row.tenant===s.tenant)for(const close of sockets.get(row.id)??[])close();json(res,200,{ok:true});return}
        throw new WebError(404,'接口不存在')
      }
      const s=await authenticate(req,route.tenant);check(!s.user.mustChangePassword,403,'请先修改密码')
      if(route.path==='/__menta/logout'&&req.method==='POST'){await logout(s,res);return}
      const r=runtimes.get(s.tenant);check(r,409,'环境已停止，请返回工作台重新进入');r.lastUsed=Date.now()
      const policy=runtimeCsp(origin,route.prefix)
      if(route.path==='/__menta/bridge.js'&&req.method==='GET'){
        res.setHeader('content-type','text/javascript');res.setHeader('content-security-policy',policy);res.end(await readFile(join(options.publicDir,'runtime-bridge.js')));return
      }
      check(!route.path.startsWith('/__menta/'),404,'接口不存在')
      const headers={'x-menta-runtime-key':r.key,'x-menta-dsh-cookie':r.cookie,'accept-encoding':'identity'}
      const target=new URL(route.path+url.search,'http://127.0.0.1:'+r.port)
      guardStream(res,s,()=>res.destroy())
      if((route.path==='/'||route.path==='/index.html')&&req.method==='GET'){
        const response=await fetch(target,{headers,redirect:'error',signal:AbortSignal.timeout(20_000)})
        check(response.ok,502,'工作环境页面暂不可用')
        let html='',size=0
        for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){size+=chunk.length;check(size<=8*1024*1024,502,'工作环境页面过大');html+=Buffer.from(chunk).toString()}
        // Gateway-owned bootstrap runs before native Web modules. No upstream source patch.
        html=html.replace(/\b(src|href|action)=(['"])\/(?!\/)/g,(_m,key,q)=>key+'='+q+route.prefix)
        html=html.replace(/<head[^>]*>/i,match=>match+'<script src="'+route.prefix+'__menta/bridge.js"></script>')
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':policy});res.end(html);return
      }
      forward(req,res,target,headers,{'content-security-policy':policy},{origin,prefix:route.prefix})
    }catch(e){fail(res,e)}
  })
  server.on('upgrade',async(req,socket,head)=>{
    try{
      const origin=requestOrigin(req),url=new URL(req.url!,origin),route=runtimePath(url.pathname);check(route,404,'环境路径无效')
      const s=await authenticate(req,route.tenant);check(!s.user.mustChangePassword,403,'请先修改密码');sameOrigin(req,origin);check(req.headers.origin===origin,403,'来源无效');check(!route.path.startsWith('/__menta/'),404,'禁止访问')
      const r=runtimes.get(s.tenant);check(r,409,'环境未运行');r.lastUsed=Date.now();guardStream(socket,s,()=>socket.destroy())
      upgrade(req,socket,head,new URL(route.path+url.search,'http://127.0.0.1:'+r.port),{'x-menta-runtime-key':r.key,'x-menta-dsh-cookie':r.cookie})
    }catch{socket.destroy()}
  })
  let ticking=false
  async function sweep(){if(ticking)return;ticking=true;try{
    for(const s of sessions.values())try{check(s.expires>Date.now(),401,'expired');const me=await team.call(s.token,'/api/auth/me');check(!me.user.mustChangePassword,401,'password reset')}catch{disconnect(s)}
    for(const r of runtimes.list()){
      let stop=Date.now()-r.lastUsed>options.idleMs||(r.expiresAt!==undefined&&r.expiresAt<Date.now());try{await team.call(r.token,'/api/catalog')}catch{stop=true}
      if(stop){await runtimes.stop(r.tenant);await audit(r,'web.expired').catch(()=>{});for(const s of sessions.values())if(s.tenant===r.tenant)for(const close of sockets.get(s.id)??[])close()}
    }
  }finally{ticking=false}}
  const timer=setInterval(()=>void sweep().catch(()=>{}),10_000);timer.unref()
  server.on('close',()=>{clearInterval(timer);for(const s of [...sessions.values()])disconnect(s)})
  server.requestTimeout=120_000;server.headersTimeout=15_000
  return {server,sweep,sessions}
}
