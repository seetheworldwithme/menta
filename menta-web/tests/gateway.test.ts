import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { Database } from '../../menta-server/src/database.ts'
import { TeamService } from '../../menta-server/src/service.ts'
import { createTeamServer } from '../../menta-server/src/server.ts'
import { TeamApi, tenantId } from '../src/common.ts'
import { createGateway } from '../src/gateway.ts'
import type { Runtime, RuntimeManager } from '../src/runtime-manager.ts'
const password='Local-Web-Test-2026!', portal='http://localhost:4320'
async function fixture(){
  const db=new Database(':memory:'),service=new TeamService(db,'12'.repeat(32))
  await service.bootstrap('owner',password,'Owner','Web Test')
  const owner=await service.login({username:'owner',password,kind:'desktop'},'')
  for(const username of ['alice','bob']){const u=await service.saveUser(service.authenticate(owner.token),undefined,{username,name:username,password},'');db.run('UPDATE users SET must_change_password=0 WHERE id=?',u.id)}
  const backend=createTeamServer(service,{publicUrl:'http://localhost:4317'});await new Promise<void>(r=>backend.listen(0,'127.0.0.1',r))
  const teamUrl='http://127.0.0.1:'+(backend.address() as any).port
  const workers=new Map<string,ReturnType<typeof createServer>>(),running=new Map<string,Runtime>(),starts:string[]=[]
  const manager:RuntimeManager={get:id=>running.get(id),list:()=>[...running.values()],start:async(tenant,userId,token)=>{
    if(running.has(tenant))return running.get(tenant)!
    starts.push(tenant)
    const worker=createServer((req,res)=>{if(req.url?.startsWith('/redirect')){res.writeHead(302,{location:req.url.endsWith('external')?'http://localhost:4320/__menta/api/me':'/__menta/api/me'});res.end();return}if(req.url==='/stream'){res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: started\n\n');return}res.setHeader('set-cookie','attacker=bad; Domain=localhost');res.end(JSON.stringify({tenant,cookie:req.headers.cookie,authorization:req.headers.authorization,secret:req.headers['x-menta-runtime-key']}))})
    await new Promise<void>(r=>worker.listen(0,'127.0.0.1',r));workers.set(tenant,worker)
    const runtime={tenant,userId,token,port:(worker.address()as any).port,key:'key-'+tenant,cookie:'dsh=fake',lastUsed:Date.now()};running.set(tenant,runtime);return runtime
  },stop:async tenant=>{const worker=workers.get(tenant);if(worker){worker.closeAllConnections();await new Promise<void>(r=>worker.close(()=>r()));workers.delete(tenant)}running.delete(tenant)}}
  const app=createGateway(new TeamApi(teamUrl),manager,{publicUrl:portal,teamUrl,publicDir:new URL('../public',import.meta.url).pathname,idleMs:3600_000})
  await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const port=(app.server.address()as any).port
  const call=(path:string,opts:{host?:string;method?:string;data?:unknown;raw?:string;cookie?:string;csrf?:string;origin?:string;headers?:Record<string,string>}={})=>new Promise<{status:number;data:any;headers:any}>((resolve,reject)=>{
    const method=opts.method??(opts.data?'POST':'GET'),host=opts.host??'localhost:4320'
    const req=request({hostname:'127.0.0.1',port,path,method,headers:{host,'content-type':'application/json',...(!['GET','HEAD'].includes(method)?{origin:opts.origin??'http://'+host}:{}),...(opts.cookie?{cookie:opts.cookie}:{}),...(opts.csrf?{'x-menta-csrf':opts.csrf}:{}),...opts.headers}},res=>{const chunks:Buffer[]=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{const text=Buffer.concat(chunks).toString();let data:any=text;try{data=JSON.parse(text)}catch{}resolve({status:res.statusCode!,data,headers:res.headers})})});req.on('error',reject);req.end(opts.raw??(opts.data?JSON.stringify(opts.data):undefined))
  })
  const login=async(username:string)=>{const r=await call('/__menta/api/login',{data:{username,password}});assert.equal(r.status,200);return{cookie:r.headers['set-cookie'][0].split(';')[0],csrf:r.data.csrf,user:r.data.user}}
  const enter=async(auth:Awaited<ReturnType<typeof login>>)=>{const start=await call('/__menta/api/start',{...auth,data:{}});assert.equal(start.status,200,JSON.stringify(start.data));assert.match(start.data.url,/^\/u\/[a-f0-9]{32}\/$/);assert.match(start.headers['set-cookie'][0],new RegExp('Path='+start.data.url));return{prefix:start.data.url,host:'localhost:4320',cookie:start.headers['set-cookie'][0].split(';')[0]}}
  return {db,service,app,manager,starts,port,call,login,enter,teamUrl,close:async()=>{for(const r of manager.list())await manager.stop(r.tenant);app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));backend.closeAllConnections();await new Promise<void>(r=>backend.close(()=>r()));db.close()}}
}
test('real team identities: IP/path ownership, CSRF, separate cookies and forged headers',async()=>{
 const f=await fixture();try{
   assert.equal((await f.call('/__menta/api/me')).status,401)
   const a=await f.login('alice'),b=await f.login('bob')
   assert.equal((await f.call('/__menta/api/start',{...a,csrf:'wrong',data:{}})).status,403)
   assert.equal((await f.call('/__menta/api/start',{...a,origin:'https://evil.example',data:{}})).status,403)
   const ar=await f.enter(a),br=await f.enter(b)
   assert.notEqual(ar.prefix,br.prefix);assert.equal(f.starts.length,2)
   const own=await f.call(ar.prefix+'probe',ar);assert.equal(own.status,200);assert.equal(own.data.tenant,tenantId(f.teamUrl,a.user.id));assert.equal(own.headers['set-cookie'],undefined)
   assert.equal((await f.call(br.prefix+'probe',ar)).status,403)
   assert.equal((await f.call(ar.prefix+'probe',a)).status,401)
   assert.equal((await f.call('/__menta/api/me',ar)).status,401)
   assert.equal((await f.call(ar.prefix+'__menta/ready',ar)).status,404)
   assert.equal((await f.call(ar.prefix+'api',{...ar,data:{},origin:'https://evil.example'})).status,403)
   const forged=await f.call(ar.prefix+'probe',{...ar,headers:{authorization:'Bearer victim','x-menta-runtime-key':'forged','x-menta-dsh-cookie':'victim'}})
   assert.equal(forged.data.authorization,undefined);assert.equal(forged.data.secret,'key-'+own.data.tenant)
   assert.equal((await f.call('/api/admin/users',{host:'evil.localhost:4320',cookie:ar.cookie})).status,403)
   assert.equal((await f.call(ar.prefix+'worker.js',{...ar,headers:{'service-worker':'script'}})).status,403)
   assert.equal((await f.call(ar.prefix+'redirect',ar)).headers.location,portal+ar.prefix+'__menta/api/me')
   assert.equal((await f.call(ar.prefix+'redirect-external',ar)).status,502)
   assert.equal((await f.call('/u/%2e%2e/__menta/api/me',ar)).status,401)
   const policy=own.headers['content-security-policy'];assert.ok(policy.includes('connect-src '+portal+ar.prefix+' '));assert.ok(!policy.includes("connect-src 'self'"));assert.ok(policy.includes('sandbox allow-scripts'))
 }finally{await f.close()}
})
test('revocation closes active streams, prevents reentry, and stops only that user',async()=>{
 const f=await fixture();try{
   const a=await f.login('alice'),b=await f.login('bob'),ar=await f.enter(a),br=await f.enter(b)
   const stream=await new Promise<import('node:http').IncomingMessage>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port:f.port,path:ar.prefix+'stream',headers:{host:ar.host,cookie:ar.cookie}},resolve);req.on('error',reject);req.end()})
   stream.resume();const closed=new Promise<void>(r=>stream.on('close',()=>r()))
   f.db.run('UPDATE users SET active=0 WHERE id=?',a.user.id)
   await f.app.sweep();await closed
   assert.equal((await f.call(ar.prefix+'probe',ar)).status,401);assert.equal(f.manager.list().length,1);assert.equal((await f.call(br.prefix+'probe',br)).status,200)
   assert.equal(f.service.verifyAudit().valid,true)
 }finally{await f.close()}
})
test('logout revokes runtime credentials; password changes and first-login gate use team backend',async()=>{
 const f=await fixture();try{
   const a=await f.login('alice');f.db.run('UPDATE users SET must_change_password=1 WHERE id=?',a.user.id)
   assert.equal((await f.call('/__menta/api/start',{...a,data:{}})).status,403)
   assert.equal((await f.call('/__menta/api/password',{...a,data:{currentPassword:password,password:password+'new'}})).status,200)
   const ar=await f.enter(a)
   assert.equal((await f.call('/__menta/api/logout',{...a,data:{}})).status,200)
   assert.equal((await f.call(ar.prefix+'probe',ar)).status,401);assert.equal(f.manager.list().length,0)
 }finally{await f.close()}
})
test('Menta account menu can sign out its own runtime without accessing portal APIs',async()=>{
 const f=await fixture();try{
   const a=await f.login('alice'),b=await f.login('bob'),ar=await f.enter(a),br=await f.enter(b)
   assert.equal((await f.call(ar.prefix+'__menta/logout',{...ar,method:'POST',origin:'https://evil.example'})).status,403)
   assert.equal((await f.call(ar.prefix+'__menta/logout',{...ar,method:'POST'})).status,200)
   assert.equal((await f.call('/__menta/api/me',a)).status,401)
   assert.equal((await f.call(ar.prefix+'probe',ar)).status,401)
   assert.equal((await f.call(br.prefix+'probe',br)).status,200)
 }finally{await f.close()}
})
test('completed runtime requests do not accumulate guards on keep-alive sockets',async()=>{
 const f=await fixture(),sockets=new Set<import('node:net').Socket>()
 f.app.server.on('request',req=>sockets.add(req.socket))
 try{
  const ar=await f.enter(await f.login('alice'))
  for(let i=0;i<25;i++)assert.equal((await f.call(ar.prefix+'probe',ar)).status,200)
  assert.ok(sockets.size<25,'test must reuse connections')
  for(const socket of sockets)assert.ok(socket.listenerCount('close')<5,'completed response guards must be released')
 }finally{await f.close()}
})
