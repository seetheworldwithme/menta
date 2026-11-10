import { useEffect, useState } from 'react'
import { registerMentaPresentation } from '../../dsh-plugin-desktop-beta/src/client/presentation.tsx'
import { installWindowStyles } from '../../dsh-plugin-desktop-beta/src/client/styles.ts'
import { MentaAccountLauncher, registerAccountLauncher, OPENMEMFIT_ACCOUNT_STYLES, type AccountMenuProps } from '../../dsh-plugin-desktop-beta/src/client/account-presentation.tsx'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { TeamState } from '../../dsh-plugin-desktop-beta/src/team-contract.ts'
export const inject=['slots','locale']
export function apply(ctx:Context){
  registerMentaPresentation(ctx, OPENMEMFIT_ACCOUNT_STYLES)
  registerAccountLauncher(ctx, props => <WebAccount {...props} ctx={ctx}/>)
  ctx.effect(installWindowStyles, 'Shared Menta settings layout')
  ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:'menta-web-team' as any},TeamPage))
  ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:'menta-web-team' as any,order:36,label:()=> '团队资源'},()=> <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v3"/></svg>))
}
function WebAccount({ctx,...props}:AccountMenuProps&{ctx:Context}){
 const [state,setState]=useState<TeamState>(),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 useEffect(()=>{void fetch('/api/menta-web').then(r=>{if(!r.ok)throw new Error('账户信息暂不可用');return r.json()}).then(setState).catch(e=>setError(e.message))},[])
 async function select(id:string){
  if(id==='resources'){setOpen(false);ctx.layout.selectPanel('menta-web-team' as any);return}
  if(id==='account'){location.assign('/');return}
  setBusy(true);setError('')
  try{const r=await fetch('/__menta/logout',{method:'POST'});if(!r.ok)throw new Error('退出失败，请重试');location.assign('/')}
  catch(e){setError(e instanceof Error?e.message:String(e));setBusy(false)}
 }
 return <MentaAccountLauncher props={props} name={state?.user?.name??'团队账户'} username={state?.user?.username??''} signedIn open={open} setOpen={setOpen} busy={busy} error={error} select={select}/>
}
function TeamPage(){
 const [state,setState]=useState<TeamState&{portalUrl:string}>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function load(body?:unknown){const r=await fetch('/api/menta-web',{method:body?'POST':'GET',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});const s=await r.json();if(!r.ok)throw new Error(s.error??'团队请求失败');setState(s)}
 useEffect(()=>{void load().catch(e=>setError(String(e)));const timer=setInterval(()=>void load().catch(e=>setError(String(e))),15_000);return()=>clearInterval(timer)},[])
 async function run(body:unknown){setBusy(true);setError('');try{await load(body)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 return <section style={{padding:28,maxWidth:960,margin:'0 auto',color:'var(--dsw-alias-label-primary)',fontSize:14}}>
  <h1 style={{fontSize:22,fontWeight:500}}>团队资源</h1><p>{state?.catalog?.organization} · {state?.user?.name}</p>
  <p style={{color:'var(--dsw-alias-label-secondary)'}}>资源权限与采集策略由团队管理员配置。</p>
  <div style={{display:'flex',gap:16,alignItems:'center',margin:'20px 0'}}><button disabled={busy} onClick={()=>void run({action:'sync'})}>同步资源</button>{state&&<a href={state.portalUrl}>返回工作台 / 退出登录</a>}</div>
  {error&&<p role="alert">{error}</p>}
  {state?.catalog&&<p>会话采集：{state.catalog.policy.uploadSessions?'开启':'关闭'} · 记忆采集：{state.catalog.policy.uploadMemories?'开启':'关闭'} · 待上传 {state.pendingUploads} 条</p>}
  {(['model','skill','mcp','plugin'] as const).map(kind=><section key={kind} style={{marginTop:28}}><h2 style={{fontSize:16,fontWeight:500}}>{{model:'模型',skill:'Skills',mcp:'MCP',plugin:'插件'}[kind]}</h2>
   {(state?.catalog?.resources??[]).filter(r=>r.kind===kind).map(r=><article key={r.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:16,padding:'16px 0',borderBottom:'1px solid var(--dsw-alias-border-l1)'}}><div><strong style={{fontWeight:500}}>{r.name}</strong><p style={{margin:'5px 0',fontSize:13,color:'var(--dsw-alias-label-secondary)'}}>{r.description||'团队共享资源'}</p></div>{kind==='plugin'?<div><button disabled={busy||!r.artifact} onClick={()=>void run({action:'install',id:r.id})}>{state?.installed[r.id]?'更新':'安装'}</button>{state?.installed[r.id]&&<button disabled={busy} onClick={()=>void run({action:'uninstall',id:r.id})}>卸载</button>}</div>:<span style={{fontSize:12}}>已授权</span>}</article>)}
   {!(state?.catalog?.resources??[]).some(r=>r.kind===kind)&&<p style={{color:'var(--dsw-alias-label-secondary)'}}>暂无授权资源</p>}
  </section>)}
 </section>
}
