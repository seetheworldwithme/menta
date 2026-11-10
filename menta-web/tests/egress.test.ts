import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { createServer as tcpServer } from 'node:net'
import { once } from 'node:events'
import { createEgressProxy, createTargetResolver, egressTarget } from '../src/relay.ts'

async function listen(server:import('node:net').Server){server.listen(0,'127.0.0.1');await once(server,'listening');return (server.address() as import('node:net').AddressInfo).port}
async function close(server:import('node:net').Server){await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()))}
function get(proxy:number,path:string){return new Promise<{status:number;body:string}>((resolve,reject)=>{
 const req=request({hostname:'127.0.0.1',port:proxy,path,headers:{'proxy-authorization':'must-not-reach-target'}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode!,body}))});req.on('error',reject);req.end()
})}
test('public HTTP forwards to the requested nonstandard port, preserving Host and path',async()=>{
 const target=createServer((req,res)=>{assert.equal(req.headers['proxy-authorization'],undefined);res.end(JSON.stringify({host:req.headers.host,path:req.url}))})
 const port=await listen(target),hosts:string[]=[]
 const proxy=createEgressProxy(async host=>{hosts.push(host);return {address:'127.0.0.1',family:4}}),proxyPort=await listen(proxy)
 try{
  const response=await get(proxyPort,'http://118.184.169.142:'+port+'/demo?x=1')
  assert.equal(response.status,200)
  assert.deepEqual(JSON.parse(response.body),{host:'118.184.169.142:'+port,path:'/demo?x=1'})
  assert.deepEqual(hosts,['118.184.169.142'])
 }finally{await close(proxy);await close(target)}
})
test('CONNECT carries bytes to a nonstandard destination port',async()=>{
 const target=tcpServer(socket=>socket.on('data',data=>socket.end(Buffer.concat([Buffer.from('reply:'),data])))),port=await listen(target)
 const proxy=createEgressProxy(async host=>{assert.equal(host,'public.example');return {address:'127.0.0.1',family:4}}),proxyPort=await listen(proxy)
 try{
  const response=await new Promise<string>((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port:proxyPort,method:'CONNECT',path:'public.example:'+port})
   req.on('error',reject);req.on('connect',(res,socket)=>{
    if(res.statusCode!==200){socket.destroy();reject(new Error('CONNECT rejected'));return}
    socket.setTimeout(3000,()=>socket.destroy(new Error('Tunnel timed out')))
    let text='';socket.on('error',reject);socket.on('data',chunk=>text+=chunk);socket.on('end',()=>{socket.destroy();resolve(text)});socket.write('custom-port-proof')
   });req.end()
  })
  assert.equal(response,'reply:custom-port-proof')
 }finally{await close(proxy);await close(target)}
})
test('nonstandard ports do not bypass special-use address checks for HTTP or CONNECT',async()=>{
 const proxy=createEgressProxy(),port=await listen(proxy)
 try{
  for(const address of ['127.0.0.1','169.254.169.254','[::1]'])assert.equal((await get(port,'http://'+address+':28080/')).status,403)
  const status=await new Promise<number>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,method:'CONNECT',path:'127.0.0.1:28443'});req.on('connect',(res,socket)=>{socket.destroy();resolve(res.statusCode!)});req.on('error',reject);req.end()})
  assert.equal(status,403)
 }finally{await close(proxy)}
})
test('LAN access preserves platform network and management endpoint isolation',async()=>{
 const resolve=createTargetResolver({networks:['172.17.0.2/16','172.30.0.2/24'],managementAddresses:['192.168.1.20'],managementPorts:[4317,4320,2375,2376]})
 for(const ip of ['192.168.1.21','172.24.0.152','10.1.2.3','fc00::1'])assert.equal((await resolve(ip,28080)).address,ip)
 // Business applications on the platform host remain available on other ports.
 assert.equal((await resolve('192.168.1.20',28080)).address,'192.168.1.20')
 for(const ip of ['172.17.0.5','172.30.0.3','::ffff:172.17.0.5'])await assert.rejects(resolve(ip,28080),/容器网络/)
 for(const port of [4317,4320,2375,2376])await assert.rejects(resolve('::ffff:192.168.1.20',port),/管理接口/)
})
test('mixed DNS answers cannot hide a protected platform address',async()=>{
 const resolve=createTargetResolver({networks:['172.17.0.0/16']},async()=>[{address:'192.168.1.10',family:4},{address:'172.17.0.5',family:4}])
 await assert.rejects(resolve('mixed.example',28080),/容器网络/)
})
test('host LAN routing avoids Docker overlap without bypassing management policy',async()=>{
 const destination={address:'192.168.65.254',family:4}
 const resolve=createTargetResolver({managementAddresses:['172.24.0.152'],managementPorts:[4317,4320],hostRoute:{addresses:['172.24.0.152'],destination}})
 assert.deepEqual(await resolve('172.24.0.152',28080),destination)
 assert.deepEqual(await resolve('::ffff:172.24.0.152',28080),destination)
 assert.equal((await resolve('172.24.0.153',28080)).address,'172.24.0.153')
 await assert.rejects(resolve('172.24.0.152',4317),/管理接口/)
})
test('proxy protocol and port validation rejects malformed targets',()=>{
 assert.equal(egressTarget('http://118.184.169.142:28080/',false).port,28080)
 assert.equal(egressTarget('example.com:28443',true).port,28443)
 assert.equal(egressTarget('http://example.com/',false).port,80)
 assert.equal(egressTarget('example.com:443',true).port,443)
 for(const url of ['http://example.com:0/','http://example.com:65536/','ftp://example.com/','http://user:password@example.com/'])assert.throws(()=>egressTarget(url,false))
 for(const authority of ['example.com','example.com:0','example.com:65536','example.com:443/','user@example.com:443','example.com:443?x=1'])assert.throws(()=>egressTarget(authority,true))
})
