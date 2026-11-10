/** Worker entry: private writable HOME; immutable image packages/profile. */
import { createServer, request } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { networkInterfaces } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
const require = createRequire(import.meta.url)
const home = '/home/node'
await mkdir(home + '/workspace',{recursive:true})
await mkdir(home + '/.dsh/profiles/web',{recursive:true})
// The profile packages are image-owned, while all session/settings/storage state is user-owned.
await writeFile(home+'/.dsh/profiles/web/package.json',await readFile('/opt/menta/menta-web/runtime-profile.json'))
const { symlink } = await import('node:fs/promises')
try { await symlink('/opt/menta/menta-web/node_modules',home+'/.dsh/profiles/web/node_modules') } catch(e:any) { if(e.code!=='EEXIST')throw e }
const bind = Object.values(networkInterfaces()).flat().find(a=>a?.family==='IPv4'&&!a.internal)?.address
if (!bind) throw new Error('Missing isolated network')
const bridge=createServer((req,res)=>{
  const upstream=request({hostname:'relay',port:4317,path:req.url,method:req.method,headers:{...req.headers,host:'relay:4317'}},r=>{res.writeHead(r.statusCode??502,r.headers);r.pipe(res)})
  upstream.on('error',()=>{res.writeHead(503);res.end()});res.on('close',()=>upstream.destroy());req.pipe(upstream)
});bridge.listen(4317,'127.0.0.1')
let cookie:string|undefined
const ready=createServer((req,res)=>{res.setHeader('content-type','application/json');res.statusCode=cookie?200:503;res.end(JSON.stringify(cookie?{cookie}:{status:'starting'}))});ready.listen(3081,bind)
const entry=join(dirname(require.resolve('@deepseek-ai/dsh/package.json')),'lib/bin.js')
const child=spawn(process.execPath,[entry,'web','--no-open','--host',bind,'--port','3080'],{cwd:home+'/workspace',env:{...process.env,DSH_HOME:home+'/.dsh',DSH_AGENTS_HOME:home+'/.agents',DSH_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']})
let pending='',exchanging=false
async function output(chunk:Buffer){
  const text=chunk.toString();process.stdout.write(text.replace(/([?&]token=)[^\s)]+/g,'$1[redacted]'));pending=(pending+text).slice(-65536)
  const token=/[?&]token=([A-Za-z0-9_-]+)/.exec(pending)?.[1]
  if(!token||cookie||exchanging)return
  exchanging=true
  try{
    cookie=await new Promise<string>((resolve,reject)=>{const req=request({hostname:bind,port:3080,path:'/?token='+token,headers:{host:'127.0.0.1:3080'},agent:false},r=>{const value=r.headers['set-cookie']?.[0]?.split(';')[0];r.resume();if(r.statusCode===303&&value)resolve(value);else reject(new Error('DSH launch exchange failed'))});req.on('error',reject);req.end()})
  }catch{exchanging=false}
}
child.stdout.on('data',c=>void output(c));child.stderr.on('data',c=>void output(c))
child.on('exit',code=>process.exit(code??1))
for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{child.kill(signal);setTimeout(()=>process.exit(0),8000).unref()})
