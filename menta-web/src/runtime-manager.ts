import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { networkInterfaces } from 'node:os'
import { check, random } from './common.ts'
const exec = promisify(execFile)
export interface Runtime { tenant: string; port: number; key: string; cookie: string; userId: string; token: string; lastUsed: number; expiresAt?:number }
export interface RuntimeManager {
  get(tenant: string): Runtime | undefined
  start(tenant: string, userId: string, token: string): Promise<Runtime>
  stop(tenant: string): Promise<void>
  list(): Runtime[]
}
export interface DockerOptions {
  deployment: string; image: string; teamUrl: string; maxUsers: number; cpus: number; memoryMiB: number; pids: number
  portalUrl?: string; diskMiB?: number; volumeDriver: string; volumeOptions: Record<string,string>; quotaVerified: boolean
}
export const docker = async (...args: string[]) => (await exec('docker',args,{timeout:120_000,maxBuffer:4*1024*1024})).stdout.trim()
export function workerArgs(o:DockerOptions,tenant:string,network:string,volume:string) {
  return ['run','-d','--name',o.deployment+'-'+tenant+'-worker','--label','menta.web='+o.deployment,
    '--network',network,'--network-alias','runtime','--user','1000:1000','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges',
    '--cpus',String(o.cpus),'--memory',o.memoryMiB+'m','--memory-swap',o.memoryMiB+'m','--pids-limit',String(o.pids),
    '--ulimit','nofile=4096:4096','--tmpfs','/tmp:rw,nosuid,nodev,exec,size=268435456,mode=1777','--shm-size','64m',
    '--mount','type=volume,src='+volume+',dst=/home/node','--log-driver','local','--log-opt','max-size=10m','--log-opt','max-file=2',
    '-e','MENTA_WEB_PORTAL_URL='+(o.portalUrl??'http://localhost:4320'),'-e','HOME=/home/node','-e','HTTP_PROXY=http://relay:3128','-e','HTTPS_PROXY=http://relay:3128','-e','http_proxy=http://relay:3128','-e','https_proxy=http://relay:3128','-e','NO_PROXY=localhost,127.0.0.1,relay','-e','NODE_USE_ENV_PROXY=1',
    o.image,'node','--experimental-strip-types','menta-web/src/runtime.ts']
}
export class DockerRuntimes implements RuntimeManager {
  private running=new Map<string,Runtime>(); private operations=new Map<string,Promise<unknown>>(); private starting=new Set<string>()
  readonly options:DockerOptions
  constructor(options:DockerOptions){this.options=options;check(/^[a-z][a-z0-9-]{1,30}$/.test(options.deployment),500,'部署标识无效');check(options.volumeDriver==='menta-ext4'||options.quotaVerified,500,'需先配置并验证用户持久卷的硬容量配额')}
  get(tenant:string){return this.running.get(tenant)}
  list(){return [...this.running.values()]}
  private names(tenant:string){check(/^u-[a-f0-9]{32}$/.test(tenant),400,'用户环境标识无效');const base=this.options.deployment+'-'+tenant;return {worker:base+'-worker',relay:base+'-relay',network:base+'-net',volume:base+'-home'}}
  private async serial<T>(tenant:string,run:()=>Promise<T>):Promise<T>{const previous=this.operations.get(tenant)??Promise.resolve();const pending=previous.catch(()=>{}).then(run);this.operations.set(tenant,pending);try{return await pending}finally{if(this.operations.get(tenant)===pending)this.operations.delete(tenant)}}
  async recover(){
    // On gateway restart all browser credentials are lost; stop only this deployment's workloads.
    const ids=(await docker('ps','-aq','--filter','label=menta.web='+this.options.deployment)).split('\n').filter(Boolean)
    if(ids.length)await docker('rm','-f',...ids)
    const networks=(await docker('network','ls','-q','--filter','label=menta.web='+this.options.deployment)).split('\n').filter(Boolean)
    for(const id of networks)await docker('network','rm',id)
  }
  start(tenant:string,userId:string,token:string):Promise<Runtime>{return this.serial(tenant,async()=>{
    const old=this.running.get(tenant);if(old){old.lastUsed=Date.now();return old}
    check(this.running.size+this.starting.size<this.options.maxUsers,503,'运行环境已达容量上限，请稍后重试')
    this.starting.add(tenant)
    const n=this.names(tenant),o=this.options,key=random()
    try{
      if(o.volumeDriver==='menta-ext4'){
        const backing=o.deployment+'-disks'
        await docker('volume','create','--label','menta.web.storage='+o.deployment,backing)
        const device=await docker('run','--rm','--privileged','--user','0:0','--network','none','--mount','type=volume,src='+backing+',dst=/images','--mount','type=bind,src=/dev,dst=/host-dev',o.image,'bash','menta-web/scripts/provision-volume.sh',o.deployment+'-'+tenant,String(o.diskMiB??5120))
        check(/^\/dev\/loop[0-9]+$/.test(device),500,'容量卷初始化失败')
        // Reattach after a Docker VM reboot; the backing image is never removed.
        await docker('volume','rm',n.volume).catch(()=>{})
        await docker('volume','create','--driver','local','--label','menta.web='+o.deployment,'--opt','type=ext4','--opt','device='+device,'--opt','o=rw,nosuid,nodev',n.volume)
      }else await docker('volume','create','--driver',o.volumeDriver,'--label','menta.web='+o.deployment,...Object.entries(o.volumeOptions).flatMap(([k,v])=>['--opt',k+'='+v.replaceAll('{tenant}',tenant)]),n.volume)
      await docker('network','create','--internal','--label','menta.web='+o.deployment,n.network)
      const hostAddresses=Object.values(networkInterfaces()).flatMap(values=>(values??[]).map(v=>v.address))
      // Credentials exist only in this trusted relay, never in the task container or its filesystem.
      await docker('create','--name',n.relay,'--label','menta.web='+o.deployment,'--network','bridge','--user','1000:1000','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--cpus','0.5','--memory','256m','--memory-swap','256m','--pids-limit','64','--publish','127.0.0.1::8080','--log-driver','local','--log-opt','max-size=5m','--log-opt','max-file=2','-e','MENTA_TEAM_URL='+o.teamUrl,'-e','MENTA_TEAM_TOKEN='+token,'-e','MENTA_INGRESS_KEY='+key,'-e','MENTA_WEB_PORTAL_URL='+(o.portalUrl??'http://localhost:4320'),'-e','MENTA_PLATFORM_HOST_ADDRESSES='+JSON.stringify(hostAddresses),o.image,'node','--experimental-strip-types','menta-web/src/relay.ts')
      await docker('network','connect','--alias','relay',n.network,n.relay)
      await docker('start',n.relay)
      await docker(...workerArgs(o,tenant,n.network,n.volume))
      const inspected=JSON.parse(await docker('inspect',n.relay))[0];const port=Number(inspected.NetworkSettings.Ports['8080/tcp'][0].HostPort)
      const deadline=Date.now()+90_000;let cookie:string|undefined
      while(Date.now()<deadline){
        try{const r=await fetch('http://127.0.0.1:'+port+'/__menta/ready',{headers:{'x-menta-runtime-key':key},signal:AbortSignal.timeout(3000)});if(r.ok){cookie=(await r.json() as any).cookie;if(cookie)break}}catch{}
        await new Promise(r=>setTimeout(r,500))
      }
      check(cookie,503,'运行环境启动超时，请联系管理员查看容器日志')
      const runtime={tenant,userId,token,port,key,cookie,lastUsed:Date.now()};this.running.set(tenant,runtime);return runtime
    }catch(e){const detail=await docker('logs','--tail','20',n.worker).catch(()=> '');if(detail)process.stderr.write(detail.replace(/([?&]token=)[^\s)]+/g,'$1[redacted]')+'\n');await this.remove(tenant);throw e}finally{this.starting.delete(tenant)}
  })}
  private async remove(tenant:string){const n=this.names(tenant);await docker('rm','-f',n.worker,n.relay).catch(()=>{});await docker('network','rm',n.network).catch(()=>{});this.running.delete(tenant)}
  stop(tenant:string){return this.serial(tenant,()=>this.remove(tenant))}
}
