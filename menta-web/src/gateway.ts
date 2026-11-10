import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { body, check, digest, fail, json, random, security, tenantId, WebError, type Identity, type Team } from './common.ts'
import type { RuntimeManager, Runtime } from './runtime-manager.ts'
import { forward, upgrade } from './proxy.ts'
interface Session { audience:'portal'|'runtime'; id:string; token:string; user:Identity; tenant:string; csrf:string; expires:number }
interface Ticket { session:Session; expires:number }
export interface GatewayOptions { publicUrl:string; runtimeDomain:string; teamUrl:string; publicDir:string; idleMs:number; sessionMs?:number }
export function createGateway(team:Team,runtimes:RuntimeManager,options:GatewayOptions){
  const portal=new URL(options.publicUrl), secure=portal.protocol==='https:'
  check(!portal.username&&!portal.password&&portal.pathname==='/'&&!portal.search&&!portal.hash,500,'Web 地址必须为源地址')
  check(/^[a-z0-9.-]+(?::\d+)?$/.test(options.runtimeDomain)&&!options.runtimeDomain.startsWith('.'),500,'运行环境域名无效')
  check(secure||(portal.hostname==='localhost'&&options.runtimeDomain.startsWith('localhost:')),500,'服务器部署必须使用 HTTPS')
  const sessions=new Map<string,Session>(),tickets=new Map<string,Ticket>(),sockets=new Map<string,Set<()=>void>>()
  const origin=(tenant:string)=>portal.protocol+'//'+tenant+'.'+options.runtimeDomain
  const cookieName=(portalOnly:boolean)=>(secure?'__Host-':'')+(portalOnly?'menta_portal':'menta_runtime')
  const cookie=(value:string,age:number,portalOnly=true)=>cookieName(portalOnly)+'='+value+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+age+(secure?'; Secure':'')
  const sessionCookie=(req:IncomingMessage,portalOnly:boolean)=>{
    const name=cookieName(portalOnly)
    const values=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'='))
    check(values.length===1,401,'请登录团队账户');return values[0]!.slice(name.length+1)
  }
  async function authenticate(req:IncomingMessage,portalOnly=false):Promise<Session>{
    const key=digest(sessionCookie(req,portalOnly)),session=sessions.get(key)
    check(session&&session.expires>Date.now()&&session.audience===(portalOnly?'portal':'runtime'),401,'登录已过期，请重新登录')
    const host=portalOnly?portal.host:new URL(origin(session.tenant)).host
    check(req.headers.host===host,403,'此环境不属于当前账户')
    const state=await team.call(session.token,'/api/auth/me')
    check(state.user.id===session.user.id,401,'账户身份已变更');session.user=state.user
    return session
  }
  function sameOrigin(req:IncomingMessage,expected:string){
    check(!req.headers.origin||req.headers.origin===expected,403,'请求来源不被允许')
    check(req.headers['sec-fetch-site']!=='cross-site'||(['GET','HEAD'].includes(req.method??'GET')&&req.headers['sec-fetch-mode']==='navigate'),403,'跨站请求不被允许')
    if(!['GET','HEAD'].includes(req.method??'GET'))check(req.headers.origin===expected,403,'缺少同源请求信息')
  }
  function guardStream(req:IncomingMessage,session:Session,close:()=>void){
    const set=sockets.get(session.id)??new Set();set.add(close);sockets.set(session.id,set)
    req.socket.once('close',()=>{set.delete(close);if(!set.size)sockets.delete(session.id)})
  }
  function disconnect(session:Session){for(const close of sockets.get(session.id)??[])close();sockets.delete(session.id);sessions.delete(session.id);for(const [k,t]of tickets)if(t.session.id===session.id)tickets.delete(k)}
  async function audit(s:Session|Runtime,action:string){await team.call(s.token,'/api/events','POST',{action,target:s.tenant})}
  const server=createServer(async(req,res)=>{
    security(res)
    try{
      check(req.url?.startsWith('/')&&!req.url.startsWith('//'),400,'请求地址无效')
      const url=new URL(req.url!,portal),path=url.pathname,isPortal=req.headers.host===portal.host
      if(isPortal){
        sameOrigin(req,portal.origin)
        if(req.method==='GET'&&['/','/portal.js','/portal.css'].includes(path)){
          res.setHeader('content-security-policy',`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self' ${portal.protocol}//*.${options.runtimeDomain}`)
          const file=path==='/'?'index.html':path.slice(1);res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8');res.end(await readFile(join(options.publicDir,file)));return
        }
        if(path==='/favicon.ico'&&req.method==='GET'){res.writeHead(204);res.end();return}
        if(path==='/healthz'&&req.method==='GET'){json(res,200,{status:'ok'});return}
        if(path==='/__menta/api/login'&&req.method==='POST'){
          check(sessions.size<10_000,503,'登录容量已满')
          const b=await body(req);check(typeof b.username==='string'&&typeof b.password==='string',400,'请输入用户名和密码')
          const login=await team.login(b.username,b.password),raw=random(),id=digest(raw)
          const s:Session={audience:'portal',id,token:login.token,user:login.user,tenant:tenantId(options.teamUrl,login.user.id),csrf:random(),expires:Math.min(Date.parse(login.expiresAt),Date.now()+(options.sessionMs??12*3600_000))}
          sessions.set(id,s);res.setHeader('set-cookie',cookie(raw,Math.floor((s.expires-Date.now())/1000)));json(res,200,{user:s.user,csrf:s.csrf});return
        }
        const s=await authenticate(req,true)
        if(!['GET','HEAD'].includes(req.method??'GET'))check(req.headers['x-menta-csrf']===s.csrf,403,'安全令牌无效，请刷新页面')
        if(path==='/__menta/api/me'&&req.method==='GET'){json(res,200,{user:s.user,csrf:s.csrf,running:!!runtimes.get(s.tenant)});return}
        if(path==='/__menta/api/password'&&req.method==='POST'){const b=await body(req);await team.call(s.token,'/api/auth/password','POST',b);json(res,200,{ok:true});return}
        if(path==='/__menta/api/logout'&&req.method==='POST'){
          // Stop before revoking the credential so the lifecycle audit can be delivered.
          await runtimes.stop(s.tenant);await audit(s,'web.stop');await team.call(s.token,'/api/auth/logout','POST');disconnect(s);res.setHeader('set-cookie',cookie('',0));json(res,200,{ok:true});return
        }
        check(!s.user.mustChangePassword,403,'请先修改初始密码')
        if(path==='/__menta/api/start'&&req.method==='POST'){
          await team.call(s.token,'/api/catalog');await audit(s,'web.start');await runtimes.start(s.tenant,s.user.id,s.token)
          // Revalidate after potentially slow provisioning; revoked identities never receive a ticket.
          await authenticate(req,true)
          const ticket=random();tickets.set(digest(ticket),{session:s,expires:Date.now()+60_000})
          json(res,200,{url:origin(s.tenant)+'/__menta/connect',ticket});return
        }
        if(path==='/__menta/api/stop'&&req.method==='POST'){await runtimes.stop(s.tenant);await audit(s,'web.stop');for(const row of sessions.values())if(row.tenant===s.tenant)for(const close of sockets.get(row.id)??[])close();json(res,200,{ok:true});return}
        throw new WebError(404,'接口不存在')
      }
      if(path==='/__menta/connect'&&req.method==='POST'){
        // Only a form submitted by our authenticated portal may switch the browser's runtime identity.
        check(req.headers.origin===portal.origin,403,'请从团队工作台进入环境')
        check(req.headers['content-type']?.split(';')[0]==='application/x-www-form-urlencoded',415,'登录交接格式无效')
        let rawBody='';for await(const chunk of req){rawBody+=chunk;check(rawBody.length<2048,413,'请求过大')}
        const params=new URLSearchParams(rawBody);check(params.getAll('ticket').length===1,400,'登录交接无效')
        const key=digest(params.get('ticket')??''),t=tickets.get(key);tickets.delete(key)
        check(t&&t.expires>Date.now()&&t.session.expires>Date.now()&&sessions.has(t.session.id),401,'登录链接已过期，请从工作台重新进入')
        check(req.headers.host===new URL(origin(t.session.tenant)).host,403,'环境身份不匹配')
        await team.call(t.session.token,'/api/catalog');check(runtimes.get(t.session.tenant),409,'环境已经停止')
        // Mint a separate host-only runtime credential. The portal cookie never travels to a tenant.
        const raw=random(),id=digest(raw);sessions.set(id,{...t.session,id,audience:'runtime'});res.setHeader('set-cookie',cookie(raw,Math.floor((t.session.expires-Date.now())/1000),false));res.writeHead(303,{location:'/'});res.end();return
      }
      const s=await authenticate(req);check(!s.user.mustChangePassword,403,'请先修改密码');sameOrigin(req,origin(s.tenant))
      check(!path.startsWith('/__menta/'),404,'接口不存在')
      const r=runtimes.get(s.tenant);check(r,409,'环境已停止，请返回工作台重新进入');r.lastUsed=Date.now()
      guardStream(req,s,()=>res.destroy())
      forward(req,res,new URL(req.url!,'http://127.0.0.1:'+r.port),{'x-menta-runtime-key':r.key,'x-menta-dsh-cookie':r.cookie})
    }catch(e){fail(res,e)}
  })
  server.on('upgrade',async(req,socket,head)=>{
    try{const s=await authenticate(req);check(!s.user.mustChangePassword,403,'请先修改密码');sameOrigin(req,origin(s.tenant));check(req.headers.origin===origin(s.tenant),403,'来源无效');check(!req.url?.startsWith('/__menta/'),404,'禁止访问');const r=runtimes.get(s.tenant);check(r,409,'环境未运行');r.lastUsed=Date.now();guardStream(req,s,()=>socket.destroy());upgrade(req,socket,head,new URL(req.url!,'http://127.0.0.1:'+r.port),{'x-menta-runtime-key':r.key,'x-menta-dsh-cookie':r.cookie})}catch{socket.destroy()}
  })
  let ticking=false
  async function sweep(){if(ticking)return;ticking=true;try{
    for(const [key,t]of tickets)if(t.expires<Date.now())tickets.delete(key)
    for(const s of sessions.values()){
      try{check(s.expires>Date.now(),401,'expired');const me=await team.call(s.token,'/api/auth/me');check(!me.user.mustChangePassword,401,'password reset')}
      catch{disconnect(s)}
    }
    for(const r of runtimes.list()){
      let stop=Date.now()-r.lastUsed>options.idleMs
      try{await team.call(r.token,'/api/catalog')}catch{stop=true}
      if(stop){await runtimes.stop(r.tenant);await audit(r,'web.expired').catch(()=>{});for(const s of sessions.values())if(s.tenant===r.tenant)for(const close of sockets.get(s.id)??[])close()}
    }
  }finally{ticking=false}}
  const timer=setInterval(()=>void sweep().catch(()=>{}),10_000);timer.unref()
  server.on('close',()=>{clearInterval(timer);for(const s of [...sessions.values()])disconnect(s)})
  server.requestTimeout=120_000;server.headersTimeout=15_000
  return {server,sweep,sessions}
}
