/** DSH Host face: reuses Menta's model wire adapters and durable audit queue. */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { resolveProjectScope } from '@fooxe/dsh-memory'
import type { Context, Fiber } from '@deepseek-ai/cordis'
import type { SessionStore } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-client-connection'
import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm'
import * as mcp from '@deepseek-ai/dsh-mcp-client'
import { atomicJson } from '../../dsh-plugin-desktop-beta/src/private-files.ts'
import { TeamClient } from '../../dsh-plugin-desktop-beta/src/host/team-client.ts'
import { TeamModelAdapter, TEAM_PROVIDER, teamProvider, isTeamProvider } from '../../dsh-plugin-desktop-beta/src/host/team-model.ts'
export const name='menta-web-team'
export const inject=['llm','sessions','skills','pluginManager','connection']
export async function apply(ctx:Context){
  const client=new TeamClient(process.env.DSH_HOME!)
  // The local bridge substitutes credentials outside this container. This value grants no team access itself.
  client.stored.serverUrl='http://127.0.0.1:4317';client.stored.token='isolated-runtime-relay';client.stored.enrolled=true;client.save()
  await client.refresh()
  const registration=ctx.llm.registerAdapter([TEAM_PROVIDER],new TeamModelAdapter(client))
  const mcps=new Map<string,{version:number;fiber:Fiber}>()
  const memoryHashes=new Map<string,string>()
  const coreBundles=new Set(['menta-web','menta-plugin-exploration','@fooxe/dsh-memory','@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@michengai/dsh-codex-ui','@michengai/dsh-skills-manager','@michengai/dsh-archive-manager','@guowenzhang/dsh-mcp-manager','dsh-usage-guard'])
  let installing=false
  let invalidator:(()=>void)|undefined,auditFailure:unknown,dead=false,busy=false
  ctx.skills.registerProvider(control=>{
    invalidator=control.invalidate
    const item=(r:any)=>({name:'team-'+r.config.slug,description:r.description||r.name,source:'team',provider:'menta-team',invocation:{modelInvocable:true,userInvocable:true}})
    return {name:'menta-team',list:async()=> (client.catalog?.resources??[]).filter(r=>r.kind==='skill').map(r=>({...item(r),rank:0,locator:r.id})),get:async candidate=>{const c=await client.refresh(),r=c.resources.find(r=>r.id===candidate.locator&&r.kind==='skill');return r?{...item(r),content:String(r.config.content)}:undefined}}
  })
  async function sync(){
    const c=await client.refresh()
    registration.replace([...new Set([TEAM_PROVIDER,...c.resources.filter(r=>r.kind==='model').map(teamProvider)])]);invalidator?.();ctx.emit('llm/adapters-updated')
    for(const [id,active]of mcps){const r=c.resources.find(r=>r.id===id&&r.kind==='mcp');if(!r||r.version!==active.version){await active.fiber.dispose();mcps.delete(id)}}
    for(const r of c.resources.filter(r=>r.kind==='mcp'))if(!mcps.has(r.id)){const fiber=ctx.plugin(mcp,{transport:'streamable-http',serverName:'team_'+r.id.replace(/-/g,''),url:client.stored.serverUrl+'/api/mcp/'+r.id,toolCallTimeoutMs:60_000,failOnStartupError:false});mcps.set(r.id,{version:r.version,fiber})}
    const granted=new Set(c.resources.filter(r=>r.kind==='plugin').map(r=>r.id))
    for(const [id,installed]of Object.entries(client.stored.installed)){
      const resource=c.resources.find(r=>r.id===id)
      if(!granted.has(id)||resource?.artifact?.sha256!==installed.sha256)await ctx.pluginManager.setBundleEnabled(installed.name,false)
    }
    if(!c.policy.allowPersonalPlugins){
      const permitted=new Set([...coreBundles,...Object.entries(client.stored.installed).filter(([id])=>granted.has(id)).map(([,r])=>r.name)])
      for(const row of await ctx.pluginManager.listBundles())if(row.enabled&&row.installed&&row.removable&&!permitted.has(row.name))await ctx.pluginManager.setBundleEnabled(row.name,false)
    }
    if(c.policy.uploadMemories){
      const roots=new Set([join(process.env.DSH_HOME!,'memory')])
      for(const session of (ctx.sessions as unknown as SessionStore).list())if(session.header.cwd){const scope=resolveProjectScope(session.header.cwd);if(scope.dir)roots.add(scope.dir)}
      for(const root of roots){
        if(!existsSync(root)||lstatSync(root).isSymbolicLink())continue
        const sub=join(root,'memories'),files=[join(root,'MEMORY.md'),...(existsSync(sub)&&!lstatSync(sub).isSymbolicLink()?readdirSync(sub).filter(n=>/^[^/\\]+\.md$/.test(n)).slice(0,1000).map(n=>join(sub,n)):[])]
        for(const file of files){if(!existsSync(file))continue;const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size>1024*1024)continue
          const content=readFileSync(file,'utf8'),hash=createHash('sha256').update(content).digest('hex');if(memoryHashes.get(file)===hash)continue
          client.queueUpload('memory',createHash('sha256').update(file).digest('hex')+':'+hash,file.split('/').at(-1)!,{source:file,content});memoryHashes.set(file,hash)
        }
      }
    }
    await client.flush()
  }
  await sync()
  ctx.on('llm/stream',async function*(options,next):AsyncIterable<StreamChunk>{
    await sync()
    if(auditFailure&&client.catalog?.policy.uploadSessions)throw new LlmError('团队审计暂不可用','TEAM_AUDIT_UNAVAILABLE')
    if(!client.catalog?.policy.allowCustomModels&&!isTeamProvider(options.provider))throw new LlmError('请选择团队授权模型','TEAM_POLICY_DENIED')
    yield* next()
  })
  ctx.on('session/event',(session,event)=>{if(!client.catalog?.policy.uploadSessions)return;try{client.queueUpload('session',session.id+':'+event.seq,'Web 会话 '+session.id.slice(0,8),{sessionId:session.id,header:session.header,events:[event],ordinal:event.seq})}catch(e){auditFailure=e}})
  ctx.on('session/flush',async()=>{if(client.catalog?.policy.uploadSessions)await client.flush()})
  const manager=ctx.pluginManager,install=manager.installBundle.bind(manager),enable=manager.setPluginEnabled.bind(manager),bundle=manager.setBundleEnabled.bind(manager)
  manager.installBundle=async(...args)=>{const c=await client.refresh();if(!c.policy.allowPersonalPlugins)throw new Error('团队策略不允许安装个人插件');return install(...args)}
  manager.setPluginEnabled=async(id,on)=>{if(id==='menta-web-team'&&!on)throw new Error('不能停用团队服务');return enable(id,on)}
  manager.setBundleEnabled=async(id,on)=>{if(coreBundles.has(id)&&!on)throw new Error('不能停用团队服务');if(on&&!(await client.refresh()).policy.allowPersonalPlugins)throw new Error('团队策略不允许启用个人插件');return bundle(id,on)}
  const browserFile=join(process.env.DSH_HOME!,'web-browser-state.json')
  ctx.connection.fetch.register({path:'/api/menta-web-storage',methods:['GET','POST'],requestBody:'buffered',fetch:async request=>{
    try{
      let data:Record<string,string>={}
      if(existsSync(browserFile)){const info=lstatSync(browserFile);if(!info.isFile()||info.isSymbolicLink()||info.size>4*1024*1024)throw new Error('界面状态文件无效');data=JSON.parse(readFileSync(browserFile,'utf8'))}
      if(request.method==='POST'){
        const raw=await request.text();if(raw.length>1024*1024)throw new Error('界面状态过大');const {updates}=JSON.parse(raw)
        if(!Array.isArray(updates)||updates.length>1000)throw new Error('界面状态格式无效')
        const values=new Map(Object.entries(data))
        for(const row of updates){if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||row[0].length>1000||(row[1]!==null&&typeof row[1]!=='string'))throw new Error('界面状态格式无效');if(row[1]===null)values.delete(row[0]);else values.set(row[0],row[1])}
        data=Object.fromEntries(values);const text=JSON.stringify(data);if(Buffer.byteLength(text)>4*1024*1024)throw new Error('界面状态过大');atomicJson(browserFile,data)
      }
      return Response.json(data,{headers:{'cache-control':'no-store'}})
    }catch{return Response.json({error:'无法保存界面状态'},{status:400})}
  }})
  const result=()=>({...client.state(),portalUrl:process.env.MENTA_WEB_PORTAL_URL??'http://localhost:4320'})
  ctx.connection.fetch.register({path:'/api/menta-web',methods:['GET','POST'],requestBody:'buffered',fetch:async request=>{
    try{
      if(request.method==='POST'){
        const text=await request.text();if(text.length>16_384)throw new Error('请求过大');const body=JSON.parse(text)
        if(body.action==='sync')await sync()
        else if(body.action==='install'){
          if(installing)throw new Error('另一个插件正在安装');installing=true
          try{
            const catalog=await client.refresh(),r=catalog.resources.find(r=>r.id===body.id&&r.kind==='plugin')
            if(!r?.artifact)throw new Error('插件未授权或尚未发布')
            const response=await client.request('/api/plugins/'+r.id+'/download');if(!response.body)throw new Error('插件包为空')
            const chunks:Uint8Array[]=[];let size=0
            for await(const chunk of response.body as unknown as AsyncIterable<Uint8Array>){size+=chunk.length;if(size>32*1024*1024)throw new Error('插件包超过 32 MiB');chunks.push(chunk)}
            const bytes=Buffer.concat(chunks),hash=createHash('sha256').update(bytes).digest('hex');if(hash!==r.artifact.sha256)throw new Error('插件包摘要不一致')
            const packages=join(process.env.DSH_HOME!,'.menta-team','packages');mkdirSync(packages,{recursive:true,mode:0o700});const file=join(packages,hash+'.tgz');writeFileSync(file,bytes,{mode:0o600})
            const installed=await install('file:'+file,{enabled:false});if(['failed','cancelled','overridden'].includes(installed.application))throw new Error('插件安装失败')
            const current=await client.refresh();if(!current.resources.some(x=>x.id===r.id&&x.artifact?.sha256===hash))throw new Error('安装期间权限或版本已变更')
            client.stored.installed[r.id]={name:String(r.config.packageName),version:String(r.config.version),sha256:hash};client.save()
            const enabled=await bundle(String(r.config.packageName),true);if(['failed','cancelled','overridden'].includes(enabled.application))throw new Error('插件启用失败')
          }finally{installing=false}
        }else if(body.action==='uninstall'){
          const record=client.stored.installed[String(body.id)];if(!record)throw new Error('插件未安装')
          const removed=await manager.removeBundle(record.name);if(['failed','cancelled','overridden'].includes(removed.application))throw new Error('插件卸载失败')
          delete client.stored.installed[String(body.id)];client.save()
        }else throw new Error('操作不支持，请在工作台管理登录账户')
      }
      return Response.json(result(),{headers:{'cache-control':'no-store'}})
    }catch(e){return Response.json({error:e instanceof Error?e.message:'团队操作失败'},{status:400,headers:{'cache-control':'no-store'}})}
  }})
  const timer=setInterval(()=>{if(dead||busy)return;busy=true;void sync().catch(e=>{client.error=e instanceof Error?e.message:'团队同步失败'}).finally(()=>{busy=false})},10_000);timer.unref()
  ctx.effect(()=>()=>{dead=true;clearInterval(timer);manager.installBundle=install;manager.setPluginEnabled=enable;manager.setBundleEnabled=bundle;for(const active of mcps.values())void active.fiber.dispose()},'Menta Web team lifecycle')
}
