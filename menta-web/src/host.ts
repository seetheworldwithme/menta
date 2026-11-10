/** DSH Host face: reuses Menta's model wire adapters and durable audit queue. */
import type { Context, Fiber } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-plugin-manager'
import type {} from '@deepseek-ai/dsh-client-connection'
import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm'
import * as mcp from '@deepseek-ai/dsh-mcp-client'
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
    await client.flush();auditFailure=undefined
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
  manager.setBundleEnabled=async(id,on)=>{if(id==='menta-web'&&!on)throw new Error('不能停用团队服务');if(on&&!(await client.refresh()).policy.allowPersonalPlugins)throw new Error('团队策略不允许启用个人插件');return bundle(id,on)}
  ctx.connection.fetch.register({path:'/api/menta-web',methods:['GET'],requestBody:'buffered',fetch:async()=>Response.json({user:client.catalog?.user,organization:client.catalog?.organization,pendingUploads:client.state().pendingUploads},{headers:{'cache-control':'no-store'}})})
  const timer=setInterval(()=>{if(dead||busy)return;busy=true;void sync().catch(e=>{auditFailure=e}).finally(()=>{busy=false})},10_000);timer.unref()
  ctx.effect(()=>()=>{dead=true;clearInterval(timer);manager.installBundle=install;manager.setPluginEnabled=enable;manager.setBundleEnabled=bundle;for(const active of mcps.values())void active.fiber.dispose()},'Menta Web team lifecycle')
}
