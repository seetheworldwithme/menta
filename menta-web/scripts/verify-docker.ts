import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { Database } from '../../menta-server/src/database.ts'
import { TeamService } from '../../menta-server/src/service.ts'
import { createTeamServer } from '../../menta-server/src/server.ts'
import { DockerRuntimes,docker } from '../src/runtime-manager.ts'
import { TeamApi,tenantId } from '../src/common.ts'
import { createGateway } from '../src/gateway.ts'
const db=new Database(':memory:'),service=new TeamService(db,'25'.repeat(32),{allowHttp:true}),password='Web-Verification-2026!'
await service.bootstrap('owner',password,'Verification owner','Menta Web verification')
const owner=await service.login({username:'owner',password,kind:'desktop'},'')
for(const name of ['alice','bob']){const user=await service.saveUser(service.authenticate(owner.token),undefined,{username:name,name,password},'');db.run('UPDATE users SET must_change_password=0 WHERE id=?',user.id)}
const model=createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;JSON.parse(raw);res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: {"choices":[{"delta":{"content":"Menta Web verification response."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')})
await new Promise<void>(r=>model.listen(0,'127.0.0.1',r))
const resource=await service.saveResource(service.authenticate(owner.token),undefined,{kind:'model',name:'Web verification model',config:{baseUrl:'http://127.0.0.1:'+(model.address()as any).port+'/v1',model:'web-verification',maxTokens:512},grants:{everyone:true},secret:'verification-only'},'')
const backend=createTeamServer(service,{publicUrl:'http://localhost:4317'});await new Promise<void>(r=>backend.listen(0,'0.0.0.0',r))
const backendPort=(backend.address()as any).port,teamUrl='http://127.0.0.1:'+backendPort
const manager=new DockerRuntimes({deployment:'menta-web-test',image:'menta-web:local',teamUrl:'http://host.docker.internal:'+backendPort,maxUsers:2,cpus:1,memoryMiB:1536,pids:128,volumeDriver:'menta-ext4',volumeOptions:{},quotaVerified:false,diskMiB:512})
await manager.recover()
const app=createGateway(new TeamApi(teamUrl),manager,{publicUrl:'http://localhost:4321',runtimeDomain:'localhost:4321',teamUrl,publicDir:new URL('../public',import.meta.url).pathname,idleMs:3600_000})
await new Promise<void>(r=>app.server.listen(4321,'127.0.0.1',r))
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
 assert.equal(privateCall,'403');results.privateNetworkBlocked=true
 const admin=await docker('exec',worker(aid),'curl','-s','-o','/dev/null','-w','%{http_code}','http://relay:4317/api/admin/users');assert.equal(admin,'403');results.adminDenied=true
 const direct=await docker('exec',worker(aid),'bash','-lc','curl --noproxy "*" --max-time 3 -s http://1.1.1.1 >/dev/null && echo escaped || echo blocked');assert.equal(direct,'blocked')
 const dsh=await fetch('http://127.0.0.1:'+ar.port+'/',{headers:{'x-menta-runtime-key':ar.key,'x-menta-dsh-cookie':ar.cookie}});assert.equal(dsh.status,200);assert.match(await dsh.text(),/DSH|harness|html/i);results.nativeWeb=true
 assert.equal((await fetch('http://127.0.0.1:'+br.port+'/')).status,403)
 const calls=await docker('exec',worker(aid),'node','-e',`fetch('http://127.0.0.1:4317/api/models/${resource.id}/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'test'}],model:'web-verification',stream:true})}).then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text())})`)
 assert.match(calls,/verification response/);results.teamModelProxy=true
 // The filesystem itself must reject writes beyond its quota; this is not a periodic size estimate.
 await docker('exec',worker(aid),'bash','-lc','dd if=/dev/zero of=/home/node/workspace/quota-test bs=1M count=600 2>/tmp/quota-result; test $? -ne 0 && grep -q "No space left" /tmp/quota-result; result=$?; rm -f /home/node/workspace/quota-test; exit $result')
 results.hardDiskQuota=true
 await manager.stop(aid);await manager.start(aid,a.user.id,a.token)
 assert.equal(await docker('exec',worker(aid),'cat','/home/node/workspace/private-proof.txt'),'alice-only');results.restartPersistence=true
 results.auditIntegrity=service.verifyAudit().valid
 log('Container, network, model proxy, hard disk quota and restart checks passed')
 if(process.env.MENTA_VERIFY_KEEP==='1'){
   log('Browser fixture ready at http://localhost:4321 (alice / Web-Verification-2026!)')
   await mkdir('.build/menta-web',{recursive:true});await writeFile('.build/menta-web/browser-fixture.json',JSON.stringify({portal:'http://localhost:4321',username:'alice',password,aid,bid}))
   await new Promise<void>(resolve=>{process.once('SIGTERM',()=>resolve());process.once('SIGINT',()=>resolve())})
 }
}catch(e){
 for(const r of manager.list()){const logs=await docker('logs','--tail','35','menta-web-test-'+r.tenant+'-worker').catch(()=>'<unavailable>');console.error(logs.replace(/([?&]token=)[^\s]+/g,'$1[redacted]'))}
 throw e
}finally{
 await mkdir('.build/menta-web',{recursive:true});await writeFile('.build/menta-web/docker-proof.json',JSON.stringify(results,null,2)+'\n')
 for(const r of manager.list())await manager.stop(r.tenant)
 app.server.closeAllConnections();app.server.close();backend.closeAllConnections();backend.close();model.closeAllConnections();model.close();db.close()
}
