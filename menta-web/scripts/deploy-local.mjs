/** Deploy isolated, reviewable releases to this user's macOS LaunchAgents. */
import { execFileSync } from 'node:child_process'
import { mkdir,readFile,writeFile,cp,chmod,rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { resolve,join,dirname } from 'node:path'
if(process.platform!=='darwin')throw new Error('This installer targets the local macOS experience service.')
const root=resolve(import.meta.dirname,'../..'),userHome=homedir(),domain='gui/'+process.getuid()
const run=(cmd,args,extra={})=>execFileSync(cmd,args,{encoding:'utf8',stdio:['pipe','pipe','pipe'],...extra}).trim()
if(run('git',['status','--porcelain','--','menta-web','menta-server/src'],{cwd:root}))throw new Error('Commit the tested Web and team changes before local deployment.')
const address=run('ipconfig',['getifaddr','en0'])
const servicePath=dirname(run('/usr/bin/which',['docker']))+':/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin'
const commit=run('git',['rev-parse','--short=12','HEAD'],{cwd:root}),image=run('docker',['image','inspect','menta-web:local','--format','{{.Id}}'])
const teamRoot=join(userHome,'Library/Application Support/Menta Team Local'),webRoot=join(userHome,'Library/Application Support/Menta Web Local')
const agents=join(userHome,'Library/LaunchAgents'),logs=join(userHome,'Library/Logs/Menta Web Local')
const teamPlist=join(agents,'com.megavector.menta-team.local.plist'),webPlist=join(agents,'com.megavector.menta-web.local.plist')
const previousTeam=await readFile(teamPlist),oldTeam=JSON.parse(run('plutil',['-convert','json','-o','-',teamPlist]))
const previousWeb=await readFile(webPlist).catch(()=>undefined)
const stamp=new Date().toISOString().replace(/[:.]/g,'-'),backup=join(webRoot,'backups',stamp)
await mkdir(backup,{recursive:true,mode:0o700});await mkdir(logs,{recursive:true});await mkdir(agents,{recursive:true})
await writeFile(join(backup,'team.plist'),previousTeam);if(previousWeb)await writeFile(join(backup,'web.plist'),previousWeb)
run(process.execPath,['--env-file='+join(teamRoot,'server.env'),'--experimental-strip-types',join(oldTeam.WorkingDirectory,'src/maintenance.ts'),'backup',join(backup,'team.sqlite')])
const teamRelease=join(teamRoot,'releases','web-'+commit),webRelease=join(webRoot,'releases',commit)
await cp(oldTeam.WorkingDirectory,teamRelease,{recursive:true});await cp(join(root,'menta-server/src'),join(teamRelease,'src'),{recursive:true})
await mkdir(webRelease,{recursive:true});for(const part of ['src','public','package.json'])await cp(join(root,'menta-web',part),join(webRelease,part),{recursive:true})
const envFile=join(webRoot,'web.env')
const previousEnv=await readFile(envFile,'utf8').catch(()=>undefined)
if(previousEnv!==undefined)await writeFile(join(backup,'web.env'),previousEnv,{mode:0o600})
let env=previousEnv??await readFile(join(root,'menta-web/deploy/local.env.example'),'utf8')
env=env.replace(/^MENTA_WEB_URL=.*$/m,'MENTA_WEB_URL=http://'+address+':4320').replace(/^MENTA_WEB_ALLOWED_HOSTS=.*$/m,'MENTA_WEB_ALLOWED_HOSTS=localhost:4320,127.0.0.1:4320').replace(/^MENTA_WEB_HOST=.*$/m,'MENTA_WEB_HOST=0.0.0.0')
env=env.replace(/^MENTA_WEB_IMAGE=.*$/m,'MENTA_WEB_IMAGE='+image)
await writeFile(envFile,env,{mode:0o600});await chmod(envFile,0o600)
const nextTeam={...oldTeam,ProgramArguments:oldTeam.ProgramArguments.map(v=>typeof v==='string'?v.replace(oldTeam.WorkingDirectory,teamRelease):v),WorkingDirectory:teamRelease}
const web={Label:'com.megavector.menta-web.local',RunAtLoad:true,KeepAlive:true,ThrottleInterval:10,WorkingDirectory:webRelease,EnvironmentVariables:{PATH:servicePath},ProgramArguments:[process.execPath,'--env-file='+envFile,'--experimental-strip-types',join(webRelease,'src/main.ts')],StandardOutPath:join(logs,'web.log'),StandardErrorPath:join(logs,'web.error.log')}
const plist=(path,value)=>run('plutil',['-convert','xml1','-o',path,'-'],{input:JSON.stringify(value)})
const unload=label=>{try{run('launchctl',['bootout',domain+'/'+label])}catch{}}
// launchd may return from bootout before the old job has fully deregistered.
const bootstrap=async path=>{let error;for(let i=0;i<20;i++){try{run('launchctl',['bootstrap',domain,path]);return}catch(e){error=e}await new Promise(r=>setTimeout(r,500))}throw error}
const health=async url=>{for(let i=0;i<30;i++){try{if((await fetch(url,{signal:AbortSignal.timeout(1000)})).ok)return}catch{}await new Promise(r=>setTimeout(r,500))}throw new Error('Local service did not become healthy: '+url)}
try{
 unload(nextTeam.Label);plist(teamPlist,nextTeam);await bootstrap(teamPlist);await health('http://127.0.0.1:4317/healthz')
 unload(web.Label);plist(webPlist,web);await bootstrap(webPlist);await health('http://localhost:4320/healthz')
 await writeFile(join(webRelease,'RELEASE.json'),JSON.stringify({commit,image,backup,teamRelease,source:root,deployedAt:new Date().toISOString(),publicUrl:'http://'+address+':4320'},null,2)+'\n')
 console.log('Menta Web local: http://'+address+':4320');console.log('Release: '+webRelease);console.log('Rollback backup: '+backup)
}catch(error){
 unload(web.Label);unload(nextTeam.Label);await writeFile(teamPlist,previousTeam);await bootstrap(teamPlist)
 if(previousEnv!==undefined)await writeFile(envFile,previousEnv,{mode:0o600});else await rm(envFile,{force:true})
 if(previousWeb){await writeFile(webPlist,previousWeb);await bootstrap(webPlist)}
 else await rm(webPlist,{force:true})
 throw error
}
