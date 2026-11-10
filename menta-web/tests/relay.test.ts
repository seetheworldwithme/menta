import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { createTeamRelay } from '../src/relay.ts'

async function until(check:()=>boolean){const deadline=Date.now()+3000;while(!check()){assert.ok(Date.now()<deadline,'stream did not close');await delay(10)}}
async function listen(server:ReturnType<typeof createServer>){await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));return new URL('http://127.0.0.1:'+(server.address() as import('node:net').AddressInfo).port)}
async function fixture(){
 let started=0,closed=0
 const upstream=createServer(async(req,res)=>{
  for await(const _chunk of req){}
  assert.equal(req.headers.authorization,'Bearer test-relay-token')
  if(req.url==='/api/catalog'){res.end('{"ok":true}');return}
  started++;res.once('close',()=>closed++)
  if(req.url==='/api/mcp/wait')return
  res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: first chunk\n\n')
  if(req.url==='/api/mcp/broken')setTimeout(()=>res.destroy(new Error('upstream disconnected')),20)
 })
 const relay=createTeamRelay(await listen(upstream),'test-relay-token'),url=await listen(relay)
 return {url,started:()=>started,closed:()=>closed,healthy:async()=>assert.deepEqual(await(await fetch(new URL('/api/catalog',url))).json(),{ok:true}),close:async()=>{
  for(const server of [relay,upstream]){server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}
 }}
}
test('stopping repeated model/MCP streams cancels upstream and leaves the relay usable',async()=>{
 const f=await fixture()
 try{
  for(let i=0;i<6;i++){
   const abort=new AbortController(),post=i%2===0
   const response=await fetch(new URL(post?'/api/models/test/v1/chat/completions':'/api/mcp/test',f.url),{signal:abort.signal,...(post?{method:'POST',body:'{}'}:{})})
   assert.equal(response.status,200)
   const reader=response.body!.getReader();assert.equal((await reader.read()).done,false)
   abort.abort();await assert.rejects(reader.read());await until(()=>f.closed()===i+1)
   await f.healthy()
  }
 }finally{await f.close()}
})
test('cancelling before response headers does not leave an upstream request running',async()=>{
 const f=await fixture()
 try{
  const abort=new AbortController(),response=fetch(new URL('/api/mcp/wait',f.url),{signal:abort.signal})
  const rejected=assert.rejects(response)
  await until(()=>f.started()===1);abort.abort();await rejected;await until(()=>f.closed()===1);await f.healthy()
 }finally{await f.close()}
})
test('an upstream body failure is handled and subsequent requests succeed',async()=>{
 const f=await fixture()
 try{
  const response=await fetch(new URL('/api/mcp/broken',f.url))
  await assert.rejects(response.text());await until(()=>f.closed()===1);await f.healthy()
 }finally{await f.close()}
})
