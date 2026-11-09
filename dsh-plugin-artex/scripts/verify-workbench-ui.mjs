/** Real Desktop presentation and installed exploration bundle, using an owned HTTP/model fixture. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = resolve(import.meta.dirname, '../..'), desktop = join(root, 'dsh-plugin-desktop-beta')
const hostRequire = createRequire(join(desktop, 'package.json'))
const { chromium } = hostRequire('playwright')
const { DesktopHostProcess } = await import(pathToFileURL(join(desktop, 'lib/host-process.js')))
const { NextProfiles } = await import(pathToFileURL(join(desktop, 'lib/profiles.js')))
const { authenticateWebHost, serveWebDocument } = await import(pathToFileURL(join(desktop, 'lib/web-document.js')))
const ts = createRequire(join(root, 'dsh-plugin-artex/package.json'))('typescript')
const base = await mkdtemp(join(tmpdir(), 'artex-workbench-ui-')), home = join(base, 'home'), fixture = join(base, 'fixture')
const resultFile = join(base, 'result.json'), archive = join(base, 'artex.tgz')
const profiles = new NextProfiles(home); profiles.ensure('desktop'); profiles.setFeatures('desktop', { market: false, remoteControl: false })
await mkdir(fixture)
let model = await readFile(join(root, 'dsh-plugin-artex/tests/fixtures/model.ts'), 'utf8')
model = model.replace("'@deepseek-ai/dsh-llm'", JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-llm')).href))
  .replace("'zod'", JSON.stringify(pathToFileURL(createRequire(join(root, 'dsh-plugin-artex/package.json')).resolve('zod')).href))
await writeFile(join(fixture, 'model.js'), ts.transpileModule(model, { compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext } }).outputText)
await writeFile(join(fixture, 'package.json'), JSON.stringify({ name:'artex-ui-fixture',version:'0.0.0',private:true,type:'module',exports:{'.':'./index.js'},dsh:{bundle:{patch:'./cordis.patch.yml'}} }))
await writeFile(join(fixture, 'cordis.patch.yml'), '- id: agent-default-model\n  config:\n    provider: artex-fixture\n    model: fixture\n- insert:\n    - id: artex-ui-fixture\n      name: artex-ui-fixture\n')
await writeFile(join(fixture, 'index.js'), `import { FixtureModel } from './model.js'
import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createUserMessage } from ${JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-llm')).href)}
import * as Native from ${JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-tool-executor-native')).href)}
export const inject=['artex','llm','agents','agentDefaultModel','sessions']
export function apply(ctx) {
  let received=0,approvals=0;
  const server=createServer((req,res)=>{received++;res.end('Owned response for task session verification')});
  ctx.on('approval/request',async()=>{approvals++;return 'rejected'});
  const run=async()=>{try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    ctx.llm.registerAdapter(['artex-fixture'],new FixtureModel(origin+'/fixture',true));
    const task=await ctx.artex.execute({action:'create',input:{title:'网络与会话验证',description:'Verify scoped requests and task-owned sessions',goals:['Observe the owned HTTP fixture'],cwd:${JSON.stringify(base)},scope:[]}});
    await ctx.artex.runner.start(task.id);await ctx.artex.runner.wait(task.id);
    const result=ctx.artex.store.get(task.id);
    if(result.status!=='completed')throw new Error(JSON.stringify(result));
    const ordinary=await ctx.agents.create({meta:{cwd:${JSON.stringify(base)}},agentOptions:ctx.agentDefaultModel.currentSelection(),setup:async scope=>{await scope.plugin(Native);scope.tools.restrict({allow:[]})}});
    ordinary.agent.followup(createUserMessage({content:[{type:'text',text:'Ordinary conversation remains in the sidebar'}],source:{kind:'user'}}));
    await ordinary.agent.whenIdle();await ctx.sessions.flush(ordinary.agent.session);const ordinaryId=ordinary.agent.session.id;await ordinary.dispose();
    await writeFile(${JSON.stringify(resultFile)},JSON.stringify({taskId:task.id,planner:task.plannerSessionId,workers:result.nodes.filter(n=>n.sessionId).map(n=>({id:n.sessionId,title:n.title})),ordinaryId,received,approvals}));
  }catch(error){await writeFile(${JSON.stringify(resultFile)},JSON.stringify({error:String(error)}))}};
  ctx.effect(()=>{const timer=setTimeout(()=>void run(),200);return()=>{clearTimeout(timer);server.closeAllConnections();server.close()}})
}
`)
const entry = join(dirname(hostRequire.resolve('@deepseek-ai/dsh/package.json')), 'lib/bin.js')
const installer = join(base, 'installer.mjs')
await writeFile(installer, `import {runCli} from ${JSON.stringify(pathToFileURL(entry).href)}; await runCli({manageDesktopProfile:true,packageManager:{command:process.execPath,args:[${JSON.stringify(join(desktop,'node_modules/pnpm/bin/pnpm.cjs'))}]}})`)
const environment = { ...process.env, DSH_HOME:home, DSH_TELEMETRY_DISABLED:'1' }
let host, browser
try {
  execFileSync('corepack', ['yarn','pack','--out',archive], {cwd:join(root,'dsh-plugin-artex'),stdio:'pipe'})
  execFileSync(process.execPath, [installer,'plugin','--profile','desktop','add',archive,fixture,'--config.autoInstallPeers=false'], {cwd:root,env:environment,stdio:'pipe',timeout:60000})
  host = new DesktopHostProcess(process.execPath,desktop,profiles.directory('desktop'),undefined,environment,undefined,undefined,undefined,join(desktop,'lib/host.js'))
  const ready = await host.start(), origin = new URL(ready.url).origin
  let result
  for (const deadline = Date.now()+30000; Date.now()<deadline;) {
    try { result = JSON.parse(await readFile(resultFile,'utf8')); break } catch (error) { if(error.code!=='ENOENT')throw error }
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert.ok(result,'Fixture result'); assert.equal(result.error,undefined,result.error)
  assert.equal(result.received,2); assert.equal(result.approvals,0)
  const cookie = await authenticateWebHost(ready.url), separator = cookie.indexOf('=')
  const webRoot = dirname(hostRequire.resolve('@deepseek-ai/dsh-web-frontend/dist/index.html'))
  const document = await (await serveWebDocument(new Request('dsh-app://app/'),webRoot)).text()
  browser = await chromium.launch({headless:true})
  const context = await browser.newContext({viewport:{width:1500,height:980},locale:'zh-CN',colorScheme:'light'})
  await context.grantPermissions(['local-network-access'],{origin})
  await context.addCookies([{url:origin,name:cookie.slice(0,separator),value:cookie.slice(separator+1)}])
  await context.route(origin+'/',route=>route.fulfill({contentType:'text/html',body:document}))
  await context.exposeFunction('__boot',async()=>({injections:await host.collectInjections(),streamBaseUrl:origin}))
  await context.addInitScript(()=>{
    globalThis.dshDesktop={protocolVersion:1,keyboard:{subscribe:()=>()=>{},closeWindow:async()=>{}},shortcuts:{get:async()=>[],subscribe:()=>()=>{},recording:async()=>{}}}
    globalThis.dshDesktopBoot={ready:()=>globalThis.__boot(),failed:async message=>console.error('BOOT',message)}
  })
  const page = await context.newPage(); page.setDefaultTimeout(20000)
  const errors=[];page.on('pageerror',error=>errors.push(error.message))
  await page.goto(origin)
  const workbench=page.getByRole('button',{name:'探索工作台',exact:true})
  await workbench.waitFor();const market=page.getByRole('button',{name:'插件市场',exact:true})
  const order=await Promise.all([market.boundingBox(),workbench.boundingBox()])
  assert.ok(order[1].y>order[0].y && order[1].y-order[0].y<70,'Workbench directly follows marketplace')
  const ungrouped=page.locator('[data-row-key="workspace:"]');await ungrouped.waitFor();if(await ungrouped.getAttribute('aria-expanded')==='false')await ungrouped.click()
  await page.locator('[data-row-key="session:'+result.ordinaryId+'"]').waitFor()
  for(const id of [result.planner,...result.workers.map(worker=>worker.id)])assert.equal(await page.locator('[data-row-key="session:'+id+'"]').count(),0,'Owned session absent from sidebar')
  await workbench.click();await page.getByRole('button',{name:'网络与会话验证',exact:false}).click()
  await page.getByRole('tab',{name:'任务会话',exact:true}).click()
  await page.getByRole('navigation',{name:'任务会话',exact:true}).getByRole('button',{name:/执行方向/}).first().click()
  await page.getByRole('article',{name:'会话记录',exact:true}).getByText('Owned response for task session verification',{exact:false}).waitFor({state:'attached'})
  assert.equal(await page.getByRole('tab',{name:'任务会话'}).getAttribute('aria-selected'),'true')
  assert.equal(await page.getByRole('navigation',{name:'任务会话'}).getByRole('button').count(),3)
  assert.ok(await page.getByText('网络请求自动执行',{exact:true}).isVisible())
  const screenshots=join(root,'output/playwright/artex-workbench');await mkdir(screenshots,{recursive:true})
  await page.screenshot({path:join(screenshots,'task-sessions-light.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(screenshots,'task-sessions-dark.png'),animations:'disabled'})
  assert.deepEqual(errors,[])
  await writeFile(join(screenshots,'verification.json'),JSON.stringify({...result,sidebarOwnedRows:0,ordinaryRowVisible:true,fixedNavigation:true,inlineSessionReader:true},null,2)+'\n')
  console.log('verify-workbench-ui: fixed navigation, scoped automatic HTTP (2 requests/0 approvals), hidden task sessions, ordinary sidebar row, and inline history passed')
} finally {
  await browser?.close();await host?.stop();await rm(base,{recursive:true,force:true})
}
