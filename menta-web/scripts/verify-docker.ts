import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { createServer, request } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { Database } from '../../menta-server/src/database.ts'
import { TeamService } from '../../menta-server/src/service.ts'
import { createTeamServer } from '../../menta-server/src/server.ts'
import { DockerRuntimes,docker } from '../src/runtime-manager.ts'
import { TeamApi,tenantId } from '../src/common.ts'
import { createGateway } from '../src/gateway.ts'
process.chdir(new URL('../..',import.meta.url).pathname)
const publicUrl=process.env.MENTA_VERIFY_PUBLIC_URL??'http://localhost:4321'
const db=new Database(':memory:'),service=new TeamService(db,'25'.repeat(32),{allowHttp:true}),password='Web-Verification-2026!'
await service.bootstrap('owner',password,'Verification owner','Menta Web verification')
const owner=await service.login({username:'owner',password,kind:'desktop'},'')
for(const name of ['alice','bob']){const user=await service.saveUser(service.authenticate(owner.token),undefined,{username:name,name,password},'');db.run('UPDATE users SET must_change_password=0 WHERE id=?',user.id)}
let modelCancellations=0
const model=createServer(async(req,res)=>{
 let raw='';for await(const c of req)raw+=c
 const input=JSON.parse(raw);res.writeHead(200,{'content-type':'text/event-stream'})
 if((process.env.MENTA_VERIFY_STREAM_ALL_FILE&&existsSync(process.env.MENTA_VERIFY_STREAM_ALL_FILE))||JSON.stringify(input.messages?.findLast((m:any)=>m.role==='user')?.content??'').includes('menta-stop-verification')){
   const chunk='data: {"choices":[{"delta":{"content":"Streaming stop verification. "},"finish_reason":null}]}\n\n'
   res.write(chunk);let count=0
   const timer=setInterval(()=>{if(++count>=300){clearInterval(timer);res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')}else res.write(chunk)},200)
   res.once('close',()=>{clearInterval(timer);if(!res.writableFinished)modelCancellations++});return
 }
 res.end('data: {"choices":[{"delta":{"content":"Menta Web verification response."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
})
await new Promise<void>(r=>model.listen(0,'127.0.0.1',r))
const resource=await service.saveResource(service.authenticate(owner.token),undefined,{kind:'model',name:'Web verification model',config:{baseUrl:'http://127.0.0.1:'+(model.address()as any).port+'/v1',model:'web-verification',maxTokens:512},grants:{everyone:true},secret:'verification-only'},'')
function tarEntry(path:string,text:string){const bytes=Buffer.from(text),h=Buffer.alloc(512);h.write(path);h.write('0000644\0',100);h.write(bytes.length.toString(8).padStart(11,'0')+'\0',124);h[156]=48;h.fill(32,148,156);h.write(h.reduce((a,b)=>a+b,0).toString(8).padStart(6,'0')+'\0 ',148);return Buffer.concat([h,bytes,Buffer.alloc(Math.ceil(bytes.length/512)*512-bytes.length)])}
const plugin=await service.saveResource(service.authenticate(owner.token),undefined,{kind:'plugin',name:'Web verification plugin',config:{packageName:'menta-web-proof-plugin',version:'1.0.0'},grants:{everyone:true}},'')
service.putArtifact(service.authenticate(owner.token),plugin.id,gzipSync(Buffer.concat([
 tarEntry('package/package.json',JSON.stringify({name:'menta-web-proof-plugin',version:'1.0.0',type:'module',exports:{'.':'./index.js'},dsh:{bundle:{patch:'./cordis.patch.yml'}}})),
 tarEntry('package/cordis.patch.yml','- insert:\n    - id: menta-web-proof-plugin\n      name: menta-web-proof-plugin\n'),
 tarEntry('package/index.js',"import {writeFileSync} from 'node:fs';export function apply(){writeFileSync('/home/node/workspace/team-plugin-proof.txt','authorized-team-plugin')}"),Buffer.alloc(1024)
])), '')
const backend=createTeamServer(service,{publicUrl:'http://localhost:4317'});await new Promise<void>(r=>backend.listen(0,'0.0.0.0',r))
const backendPort=(backend.address()as any).port,teamUrl='http://127.0.0.1:'+backendPort
const lan=createServer((_req,res)=>res.end('LAN business service reached'))
await new Promise<void>(r=>lan.listen(0,'0.0.0.0',r))
const lanHost=process.env.MENTA_VERIFY_LAN_HOST??'host.docker.internal',lanUrl='http://'+lanHost+':'+(lan.address()as any).port+'/'
const manager=new DockerRuntimes({portalUrl:publicUrl,deployment:'menta-web-test',image:'menta-web:local',teamUrl:'http://host.docker.internal:'+backendPort,maxUsers:2,cpus:1,memoryMiB:1536,pids:128,volumeDriver:'menta-ext4',volumeOptions:{},quotaVerified:false,diskMiB:1024})
await manager.recover()
const app=createGateway(new TeamApi(teamUrl),manager,{publicUrl,allowedHosts:['localhost:4321'],allowHttp:true,teamUrl,publicDir:new URL('../public',import.meta.url).pathname,idleMs:3600_000})
await new Promise<void>(r=>app.server.listen(4321,process.env.MENTA_VERIFY_PUBLIC_URL?'0.0.0.0':'127.0.0.1',r))
const results:Record<string,unknown>={startedAt:new Date().toISOString(),runtimeVersion:'0.2.2-rc.1'}
const log=(s:string)=>console.log('[web verification] '+s)
try{
 const a=await service.login({username:'alice',password,kind:'desktop'},''),b=await service.login({username:'bob',password,kind:'desktop'},'')
 const aid=tenantId(teamUrl,a.user.id),bid=tenantId(teamUrl,b.user.id)
 log('Starting Alice isolated runtime');const ar=await manager.start(aid,a.user.id,a.token)
 log('Starting Bob isolated runtime');const br=await manager.start(bid,b.user.id,b.token)
 const worker=(id:string)=>'menta-web-test-'+id+'-worker'
 const inspect=JSON.parse(await docker('inspect',worker(aid),worker(bid)))
 assert.ok(inspect.every((c:any)=>c.Config.User==='1000:1000'&&c.HostConfig.ReadonlyRootfs&&!c.HostConfig.Privileged&&c.HostConfig.Memory>0&&c.HostConfig.PidsLimit===128))
 assert.notEqual(inspect[0].Mounts[0].Name,inspect[1].Mounts[0].Name)
 results.containerIsolation=true
 await docker('exec',worker(aid),'bash','-lc','printf alice-only > /home/node/workspace/private-proof.txt')
 assert.equal(await docker('exec',worker(bid),'bash','-lc','test ! -e /home/node/workspace/private-proof.txt && echo isolated'),'isolated')
 assert.equal(await docker('exec',worker(aid),'bash','-lc','test ! -S /var/run/docker.sock && test ! -e /opt/menta/menta-server && echo isolated'),'isolated')
 const privateCall=await docker('exec',worker(aid),'curl','-s','-o','/dev/null','-w','%{http_code}','--proxy','http://relay:3128','http://169.254.169.254/')
 assert.equal(privateCall,'403');results.metadataBlocked=true
 const admin=await docker('exec',worker(aid),'curl','-s','-o','/dev/null','-w','%{http_code}','http://relay:4317/api/admin/users');assert.equal(admin,'403');results.adminDenied=true
 const management=await docker('exec',worker(aid),'curl','-sS','--max-time','5','-o','/dev/null','-w','%{http_code}','http://'+lanHost+':'+backendPort+'/api/admin/users')
 assert.equal(management,'403');results.directManagementBlocked=true
 for(const tunnel of [false,true]){
   const body=await docker('exec',worker(aid),'curl','-sS','--max-time','10',...(tunnel?['--proxytunnel']:[]),lanUrl)
   assert.equal(body,'LAN business service reached')
 }
 results.lanHttpAndConnect={url:lanUrl,passed:true};log('LAN HTTP and CONNECT custom-port requests passed')
 const peerNetwork=inspect[1].NetworkSettings.Networks['menta-web-test-'+bid+'-net']
 const peer=await docker('exec',worker(aid),'bash','-c','curl -sS --max-time 3 -o /dev/null -w "%{http_code}" "$1" || true','proof','http://'+peerNetwork.IPAddress+':3080/')
 assert.ok(['000','403'].includes(peer),peer)
 const peerRelay=JSON.parse(await docker('inspect','menta-web-test-'+bid+'-relay'))[0].NetworkSettings.Networks.bridge.IPAddress
 assert.equal(await docker('exec',worker(aid),'curl','-sS','--max-time','5','-o','/dev/null','-w','%{http_code}','http://'+peerRelay+':8080/'),'403')
 results.peerNetworkBlocked=true
 const direct=await docker('exec',worker(aid),'bash','-lc','curl --noproxy "*" --max-time 3 -s http://1.1.1.1 >/dev/null && echo escaped || echo blocked');assert.equal(direct,'blocked')
 if(process.env.MENTA_VERIFY_HTTP_URL){
   const url=new URL(process.env.MENTA_VERIFY_HTTP_URL);assert.equal(url.protocol,'http:')
   const status=await docker('exec',worker(aid),'curl','-sS','--max-time','20','-o','/dev/null','-w','%{http_code}',url.href)
   assert.equal(status,'200');results.publicHttpTarget={url:url.href,status:Number(status)}
   log('Public HTTP custom-port request passed from isolated worker')
 }
 const dsh=await fetch('http://127.0.0.1:'+ar.port+'/',{headers:{'x-menta-runtime-key':ar.key,'x-menta-dsh-cookie':ar.cookie}});assert.equal(dsh.status,200);assert.match(await dsh.text(),/DSH|harness|html/i);results.nativeWeb=true
 assert.equal((await fetch('http://127.0.0.1:'+br.port+'/')).status,403)
 const calls=await docker('exec',worker(aid),'node','-e',`fetch('http://127.0.0.1:4317/api/models/${resource.id}/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'test'}],model:'web-verification',stream:true})}).then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text())})`)
 assert.match(calls,/verification response/);results.teamModelProxy=true
 const relayName='menta-web-test-'+aid+'-relay',started=await docker('inspect',relayName,'--format','{{.State.StartedAt}}')
 const stopped=await docker('exec',worker(aid),'node','--input-type=module','-e',`
   for(let i=0;i<3;i++){
     const abort=new AbortController()
     const r=await fetch('http://127.0.0.1:4317/api/models/${resource.id}/v1/chat/completions',{method:'POST',signal:abort.signal,headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'menta-stop-verification'}],model:'web-verification',stream:true})})
     if(!r.ok)throw new Error('stream unavailable')
     const reader=r.body.getReader();if((await reader.read()).done)throw new Error('stream ended before stop')
     abort.abort();await reader.read().catch(()=>{})
     const catalog=await fetch('http://127.0.0.1:4317/api/catalog');if(!catalog.ok)throw new Error('relay unavailable after stop');await catalog.text()
   }
   console.log('three stops survived')
 `)
 assert.equal(stopped,'three stops survived')
 for(let i=0;i<100&&modelCancellations<3;i++)await new Promise(r=>setTimeout(r,20))
 assert.equal(modelCancellations,3)
 assert.equal(await docker('inspect',relayName,'--format','{{.State.Running}} {{.State.StartedAt}}'),'true '+started)
 results.repeatedModelStop={count:3,upstreamCancelled:true,relayRestarted:false};log('Repeated model stops cancelled upstream without restarting the relay')
 // The filesystem itself must reject writes beyond its quota; this is not a periodic size estimate.
 await docker('exec',worker(aid),'bash','-lc','dd if=/dev/zero of=/home/node/workspace/quota-test bs=1M count=1100 2>/tmp/quota-result; test $? -ne 0 && grep -q "No space left" /tmp/quota-result; result=$?; rm -f /home/node/workspace/quota-test; exit $result')
 results.hardDiskQuota=true
 await manager.stop(aid);await manager.start(aid,a.user.id,a.token)
 assert.equal(await docker('exec',worker(aid),'cat','/home/node/workspace/private-proof.txt'),'alice-only');results.restartPersistence=true
 const fresh=manager.get(aid)!
 const installed=await fetch('http://127.0.0.1:'+fresh.port+'/api/menta-web',{method:'POST',headers:{'content-type':'application/json','x-menta-runtime-key':fresh.key,'x-menta-dsh-cookie':fresh.cookie},body:JSON.stringify({action:'install',id:plugin.id}),signal:AbortSignal.timeout(120_000)})
 assert.equal(installed.status,200,await installed.text())
 assert.equal(await docker('exec',worker(aid),'cat','/home/node/workspace/team-plugin-proof.txt'),'authorized-team-plugin');results.teamPluginInstall=true
 results.auditIntegrity=service.verifyAudit().valid
 log('Container, network, model proxy, hard disk quota and restart checks passed')
 if(process.env.MENTA_VERIFY_KEEP==='1'){
   log('Browser fixture ready at '+publicUrl+' (alice / Web-Verification-2026!)')
   await mkdir('.build/menta-web',{recursive:true});await writeFile('.build/menta-web/browser-fixture.json',JSON.stringify({portal:publicUrl,username:'alice',password,aid,bid}))
   await new Promise<void>(resolve=>{process.once('SIGTERM',()=>resolve());process.once('SIGINT',()=>resolve())})
 }
}catch(e){
 for(const r of manager.list()){const logs=await docker('logs','--tail','35','menta-web-test-'+r.tenant+'-worker').catch(()=>'<unavailable>');console.error(logs.replace(/([?&]token=)[^\s]+/g,'$1[redacted]'))}
 throw e
}finally{
 results.modelCancellations=modelCancellations
 await mkdir('.build/menta-web',{recursive:true});await writeFile('.build/menta-web/docker-proof.json',JSON.stringify(results,null,2)+'\n')
 for(const r of manager.list())await manager.stop(r.tenant)
 app.server.closeAllConnections();app.server.close();backend.closeAllConnections();backend.close();model.closeAllConnections();model.close();lan.closeAllConnections();lan.close();db.close()
}
