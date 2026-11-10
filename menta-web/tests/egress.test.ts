import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { createServer as tcpServer } from 'node:net'
import { once } from 'node:events'
import { createEgressProxy, egressTarget } from '../src/relay.ts'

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
test('nonstandard ports do not bypass private-address checks for HTTP or CONNECT',async()=>{
 const proxy=createEgressProxy(),port=await listen(proxy)
 try{
  for(const address of ['127.0.0.1','169.254.169.254','10.0.0.1','[::1]'])assert.equal((await get(port,'http://'+address+':28080/')).status,403)
  const status=await new Promise<number>((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port,method:'CONNECT',path:'127.0.0.1:28443'});req.on('connect',(res,socket)=>{socket.destroy();resolve(res.statusCode!)});req.on('error',reject);req.end()})
  assert.equal(status,403)
 }finally{await close(proxy)}
})
test('proxy protocol and port validation rejects malformed targets',()=>{
 assert.equal(egressTarget('http://118.184.169.142:28080/',false).port,28080)
 assert.equal(egressTarget('example.com:28443',true).port,28443)
 assert.equal(egressTarget('http://example.com/',false).port,80)
 assert.equal(egressTarget('example.com:443',true).port,443)
 for(const url of ['http://example.com:0/','http://example.com:65536/','ftp://example.com/','http://user:password@example.com/'])assert.throws(()=>egressTarget(url,false))
 for(const authority of ['example.com','example.com:0','example.com:65536','example.com:443/','user@example.com:443','example.com:443?x=1'])assert.throws(()=>egressTarget(authority,true))
})
