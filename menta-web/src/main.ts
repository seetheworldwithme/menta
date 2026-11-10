import { resolve } from 'node:path'
import { check, TeamApi } from './common.ts'
import { DockerRuntimes } from './runtime-manager.ts'
import { createGateway } from './gateway.ts'
process.umask(0o077)
const publicUrl=process.env.MENTA_WEB_URL??'http://localhost:4320'
const teamUrl=process.env.MENTA_SERVER_URL??'http://127.0.0.1:4317'
const team=new URL(teamUrl)
check(team.protocol==='https:'||(['localhost','127.0.0.1','host.docker.internal'].includes(team.hostname)&&process.env.MENTA_WEB_LOCAL_TEST==='1'),500,'团队服务须使用 HTTPS')
check(!team.username&&!team.password&&team.pathname==='/'&&!team.search&&!team.hash,500,'团队地址无效')
const integer=(key:string,fallback:number,min:number,max:number)=>{const n=Number(process.env[key]??fallback);check(Number.isInteger(n)&&n>=min&&n<=max,500,key+' 配置无效');return n}
const runtimes=new DockerRuntimes({portalUrl:publicUrl,deployment:process.env.MENTA_WEB_DEPLOYMENT??'menta-web',image:process.env.MENTA_WEB_IMAGE??'menta-web:local',teamUrl:process.env.MENTA_WEB_RELAY_TEAM_URL??teamUrl,maxUsers:integer('MENTA_WEB_MAX_USERS',10,1,100),cpus:integer('MENTA_WEB_CPUS',2,1,32),memoryMiB:integer('MENTA_WEB_MEMORY_MIB',2048,512,65536),pids:integer('MENTA_WEB_PIDS',256,64,2048),diskMiB:integer('MENTA_WEB_DISK_MIB',5120,256,1048576),volumeDriver:process.env.MENTA_WEB_VOLUME_DRIVER??'menta-ext4',volumeOptions:JSON.parse(process.env.MENTA_WEB_VOLUME_OPTIONS??'{}'),quotaVerified:process.env.MENTA_WEB_QUOTA_VERIFIED==='1'})
await runtimes.recover()
const app=createGateway(new TeamApi(teamUrl),runtimes,{publicUrl,allowedHosts:(process.env.MENTA_WEB_ALLOWED_HOSTS??'').split(',').filter(Boolean),allowHttp:process.env.MENTA_WEB_LOCAL_TEST==='1',teamUrl,publicDir:resolve(import.meta.dirname,'../public'),idleMs:integer('MENTA_WEB_IDLE_MINUTES',120,5,1440)*60_000})
const port=integer('MENTA_WEB_PORT',4320,1,65535),host=process.env.MENTA_WEB_HOST??'127.0.0.1'
app.server.listen(port,host,()=>console.log('Menta Web: '+publicUrl))
let stopping=false
for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{if(stopping)return;stopping=true;void(async()=>{app.server.close();app.server.closeAllConnections();for(const r of runtimes.list())await runtimes.stop(r.tenant);process.exit(0)})()})
