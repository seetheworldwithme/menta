/** Real Desktop presentation and installed exploration bundle, using an owned HTTP/model fixture. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const plugin = resolve(import.meta.dirname, '..')
const root = resolve(import.meta.dirname, '../..'), desktop = join(root, 'dsh-plugin-desktop-beta')
const hostRequire = createRequire(join(desktop, 'package.json'))
const { chromium } = hostRequire('playwright')
const { DesktopHostProcess } = await import(pathToFileURL(join(desktop, 'lib/host-process.js')))
const { NextProfiles } = await import(pathToFileURL(join(desktop, 'lib/profiles.js')))
const { authenticateWebHost, serveWebDocument } = await import(pathToFileURL(join(desktop, 'lib/web-document.js')))
const ts = createRequire(join(plugin, 'package.json'))('typescript')
const base = await mkdtemp(join(tmpdir(), 'menta-workbench-ui-')), home = join(base, 'home'), fixture = join(base, 'fixture')
const resultFile = join(base, 'result.json'), archive = join(base, 'mentaExploration.tgz')
const profiles = new NextProfiles(home); profiles.ensure('desktop'); profiles.setFeatures('desktop', { market: false, remoteControl: false })
await mkdir(fixture)
let model = await readFile(join(plugin, 'tests/fixtures/model.ts'), 'utf8')
model = model.replace("'@deepseek-ai/dsh-llm'", JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-llm')).href))
  .replace("'zod'", JSON.stringify(pathToFileURL(createRequire(join(plugin, 'package.json')).resolve('zod')).href))
await writeFile(join(fixture, 'model.js'), ts.transpileModule(model, { compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext } }).outputText)
await writeFile(join(fixture, 'package.json'), JSON.stringify({ name:'menta-exploration-ui-fixture',version:'0.0.0',private:true,type:'module',exports:{'.':'./index.js'},dsh:{bundle:{patch:'./cordis.patch.yml'}} }))
await writeFile(join(fixture, 'cordis.patch.yml'), '- id: agent-default-model\n  config:\n    provider: menta-exploration-fixture\n    model: fixture\n- insert:\n    - id: menta-exploration-ui-fixture\n      name: menta-exploration-ui-fixture\n')
const imageCommand = "node -e 'require(\"node:fs\").writeFileSync(\"sample.png\",Buffer.from(\"iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGOQq7hDEmIY1TCqYfhqAAD2K3IQoc2C5QAAAABJRU5ErkJggg==\",\"base64\"))'"
const fixtureAnswer = "## 已核实的结果\n\n**已保存证据**，当前快照可核对。\n\n| 项目 | 状态 |\n| --- | --- |\n| HTTP | 已记录 |\n\n```http\nHTTP 200\nx-evidence-fixture: visible-header\n```\n\n<script>globalThis.__markdownExecuted=true</script>\n\n[危险链接](javascript:alert(1))\n\n后续问题仍需要实际证据。"
await writeFile(join(fixture, 'index.js'), `import { FixtureModel } from './model.js'
import { writeFile, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createUserMessage } from ${JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-llm')).href)}
import * as Native from ${JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-tool-executor-native')).href)}
export const inject=['mentaExploration','llm','agents','agentDefaultModel','sessions']
export function apply(ctx) {
  let received=0,approvals=0;
  const server=createServer((req,res)=>{if(req.url==='/browser'){res.setHeader('Content-Type','text/html');res.end('<title>Owned browser proof</title><h1>Browser capability available</h1><label>Note<input id=note></label>');return;}received++;res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('X-Evidence-Fixture','visible-header');res.end('Owned response for task session verification\\n中文响应正文\\n<script>globalThis.__evidenceExecuted = true</script>')});
  ctx.on('approval/request',async()=>{approvals++;return 'rejected'});
  const run=async()=>{try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const adapter=new FixtureModel(origin+'/fixture',true);ctx.llm.registerAdapter(['menta-exploration-fixture'],adapter);
    const task=await ctx.mentaExploration.execute({action:'create',input:{title:'网络与会话验证',description:'Verify scoped requests and task-owned sessions',goals:['Observe the owned HTTP fixture'],cwd:${JSON.stringify(base)},scope:[]}});
    await ctx.mentaExploration.runner.start(task.id);await ctx.mentaExploration.runner.wait(task.id);
    const result=ctx.mentaExploration.store.get(task.id);
    if(result.status!=='completed')throw new Error(JSON.stringify(result));
    for(let i=0;i<40;i++)await ctx.mentaExploration.asset(task.id,origin+'/api/items/'+i+'?filter='+('long-query-'.repeat(16)),new URL(origin).hostname);
    await ctx.mentaExploration.store.change(task.id,draft=>{for(const session of draft.sessions)if(session.role==='worker')session.title=origin+'/api/items/permissions 核对用户身份、对象归属和业务状态，保留实际请求与结果的完整证据';});
    adapter.nativeWorkflow=[{name:'write',args:{file_path:'native-proof.txt',content:'Owned desktop file proof'}},{name:'read',args:{file_path:'native-proof.txt'}},{name:'bash',args:{description:'Create owned sample image for tool verification',command:${JSON.stringify(imageCommand)}}},{name:'read_image',args:{file_path:'sample.png'}},{name:'browser_navigate',args:{url:origin+'/browser'}},{name:'browser_screenshot',args:{}}];
    const nativeTask=await ctx.mentaExploration.execute({action:'create',input:{title:'原生能力验证',description:'Owned file and browser fixture only',goals:['Verify real mounted tools'],cwd:${JSON.stringify(base)},scope:[origin]}});
    const requestStart=adapter.requests.length;
    await ctx.mentaExploration.runner.start(nativeTask.id);await ctx.mentaExploration.runner.wait(nativeTask.id);
    const nativeResult=ctx.mentaExploration.store.get(nativeTask.id);
    const nativeErrors=adapter.requests.slice(requestStart).flatMap(r=>r.messages.filter(m=>m.role==='tool'&&m.isError).map(m=>m.content));
    if(nativeResult.status!=='completed'||nativeErrors.length)throw new Error(JSON.stringify({error:nativeResult.error,nativeErrors}));
    const nativeWorkers=nativeResult.nodes.filter(n=>n.kind==='intent');
    const nativeFiles=await Promise.all(nativeWorkers.map(n=>readFile(nativeTask.cwd+'/.menta-exploration/'+nativeTask.id+'/'+n.id+'/native-proof.txt','utf8')));
    const imageBlocks=adapter.requests.slice(requestStart).flatMap(r=>r.messages.flatMap(m=>m.content)).filter(b=>b.type==='image').length;
    adapter.nativeWorkflow=[];

    const ordinary=await ctx.agents.create({meta:{cwd:${JSON.stringify(base)}},agentOptions:ctx.agentDefaultModel.currentSelection(),setup:async scope=>{await scope.plugin(Native);scope.tools.restrict({allow:[]})}});
    ordinary.agent.followup(createUserMessage({content:[{type:'text',text:'Ordinary conversation remains in the sidebar'}],source:{kind:'user'}}));
    await ordinary.agent.whenIdle();await ctx.sessions.flush(ordinary.agent.session);const ordinaryId=ordinary.agent.session.id;await ordinary.dispose();
    adapter.readOnlyDelayMs=1200;adapter.readOnlyText=${JSON.stringify(fixtureAnswer)};
    await ctx.mentaExploration.attach(task.id,{name:'旧版 HTTP 证据',mime:'application/json',source:'legacy fixture',content:Buffer.from(JSON.stringify({url:origin+'/legacy',method:'GET',status:200,headers:[['content-type','text/plain; charset=utf-8']],bodyBase64:Buffer.from('旧版中文正文').toString('base64'),truncated:true})).toString('base64')});
    const graphTask=await ctx.mentaExploration.execute({action:'create',input:{title:'探索图交互验证',description:'Owned tall graph fixture',goals:Array.from({length:40},(_,i)=>'图节点 '+(i+1)),cwd:${JSON.stringify(base)},scope:[]}});
    const failedTask=await ctx.mentaExploration.execute({action:'create',input:{title:'任务错误提示验证',description:'Owned failed model fixture',goals:['Read provider failure'],cwd:${JSON.stringify(base)},scope:[]}});
    adapter.beforeRequest=async()=>{throw new Error('Invalid API key (401)')};
    await ctx.mentaExploration.runner.start(failedTask.id);await ctx.mentaExploration.runner.wait(failedTask.id);adapter.beforeRequest=undefined;
    await writeFile(${JSON.stringify(resultFile)},JSON.stringify({graphTaskId:graphTask.id,failedTaskId:failedTask.id,taskId:task.id,planner:task.plannerSessionId,workers:result.nodes.filter(n=>n.sessionId).map(n=>({id:n.sessionId,title:n.title})),ordinaryId,received,approvals,nativeFiles,imageBlocks,nativeTools:nativeWorkers.map(n=>n.nativeTools)}));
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
  execFileSync('corepack', ['yarn','pack','--out',archive], {cwd:plugin,stdio:'pipe'})
  execFileSync(process.execPath, [installer,'plugin','--profile','desktop','add',archive,fixture,'--config.autoInstallPeers=false'], {cwd:root,env:environment,stdio:'pipe',timeout:60000})
  await writeFile(join(profiles.directory('desktop'),'cordis.patch.yml'), '\n- id: browser\n  config:\n    service: { provider: playwright }\n    playwright:\n      launch: { executablePath: '+JSON.stringify(chromium.executablePath())+', headless: true, persistent: false, profileDir: '+JSON.stringify(join(base,'browser-profile'))+' }\n      allowedDomains: [127.0.0.1]\n    tool: { allowEvaluate: false, allowCdp: false, diagnostics: false }\n')
  host = new DesktopHostProcess(process.execPath,desktop,profiles.directory('desktop'),undefined,environment,undefined,undefined,undefined,join(desktop,'lib/host.js'))
  const ready = await host.start(), origin = new URL(ready.url).origin
  let result
  for (const deadline = Date.now()+60000; Date.now()<deadline;) {
    try { result = JSON.parse(await readFile(resultFile,'utf8')); break } catch (error) { if(error.code!=='ENOENT')throw error }
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert.ok(result,'Fixture result'); assert.equal(result.error,undefined,result.error)
  assert.equal(result.received,2); assert.equal(result.approvals,0)
  assert.deepEqual(result.nativeFiles,['Owned desktop file proof','Owned desktop file proof'])
  assert.ok(result.imageBlocks>0,'Image tool must deliver image content to the model')
  for(const names of result.nativeTools)for(const name of ['bash','write','read','read_image','browser_navigate','browser_screenshot'])assert.ok(names.includes(name),'Real Desktop tools must include '+name)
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
  await page.evaluate(()=>{document.documentElement.dataset.platform='darwin'})
  const workbench=page.getByRole('button',{name:'探索工作台',exact:true})
  await workbench.waitFor();const market=page.getByRole('button',{name:'插件市场',exact:true})
  const order=await Promise.all([market.boundingBox(),workbench.boundingBox()])
  assert.ok(order[1].y>order[0].y && order[1].y-order[0].y<70,'Workbench directly follows marketplace')
  const ungrouped=page.locator('[data-row-key="workspace:"]');await ungrouped.waitFor();if(await ungrouped.getAttribute('aria-expanded')==='false')await ungrouped.click()
  await page.locator('[data-row-key="session:'+result.ordinaryId+'"]').waitFor()
  for(const id of [result.planner,...result.workers.map(worker=>worker.id)])assert.equal(await page.locator('[data-row-key="session:'+id+'"]').count(),0,'Owned session absent from sidebar')
  await workbench.click();await page.getByRole('button',{name:'网络与会话验证',exact:false}).click()
  await page.getByRole('button',{name:'收起侧边栏',exact:true}).click()
  await page.waitForFunction(()=>{const controls=document.querySelector('[data-shell-leading]'),header=document.querySelector('.axNavHeader');return controls&&header&&header.getBoundingClientRect().top>=controls.getBoundingClientRect().bottom})
  await page.getByRole('tab',{name:'任务会话',exact:true}).click()
  await page.getByRole('navigation',{name:'任务会话',exact:true}).getByRole('button',{name:/执行方向/}).first().click()
  await page.getByRole('article',{name:'会话记录',exact:true}).getByText('Owned response for task session verification',{exact:false}).waitFor({state:'attached'})
  assert.equal(await page.getByRole('tab',{name:'任务会话'}).getAttribute('aria-selected'),'true')
  assert.ok(await page.getByRole('navigation',{name:'任务会话'}).getByRole('button').count()>=4)
  assert.ok(await page.getByText('网络请求自动执行',{exact:true}).isVisible())
  const screenshots=join(root,'output/playwright/menta-workbench');await mkdir(screenshots,{recursive:true})
  assert.ok(await page.locator('.axSessionEntry').evaluateAll(rows=>rows.every(row=>row.getBoundingClientRect().height>=48&&row.scrollWidth<=row.clientWidth+1)),'Session rows do not shrink or overflow')
  assert.ok(await page.locator('.axSessionTool summary code').count()>0,'Tool cards display concrete tool names')
  await page.screenshot({path:join(screenshots,'task-sessions-light.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(screenshots,'task-sessions-dark.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'light'})
  await page.getByRole('button',{name:'任务错误提示验证',exact:false}).click()
  const taskError=page.locator('.axTaskError')
  await taskError.getByText('模型服务认证失败',{exact:false}).waitFor()
  assert.match(await taskError.innerText(),/Invalid API key \(401\)/)
  assert.match(await taskError.innerText(),/会话：/)
  await page.screenshot({path:join(screenshots,'task-error-chinese.png'),animations:'disabled'})
  await taskError.getByRole('button',{name:'任务会话',exact:true}).click()
  await page.locator('.axSessionReader').getByText('Invalid API key (401)',{exact:false}).waitFor({state:'attached'})
  await page.getByRole('button',{name:'探索图交互验证',exact:false}).click()
  await page.getByRole('tab',{name:'探索图',exact:true}).click()
  const graph=page.locator('.axGraphViewport'),canvas=page.locator('.axGraphCanvas'),scale=page.getByLabel('缩放比例',{exact:true})
  const transform=()=>canvas.evaluate(element=>{const m=new DOMMatrix(getComputedStyle(element).transform);return {x:m.e,y:m.f,scale:m.a}})
  await page.waitForFunction(()=>Number.parseInt(document.querySelector('.axGraphScale')?.textContent)<100)
  assert.ok((await graph.boundingBox()).height<700,'Tall graphs use a bounded canvas')
  const contained=await canvas.evaluate(element=>{const bounds=element.getBoundingClientRect(),viewport=element.parentElement.getBoundingClientRect();return bounds.left>=viewport.left&&bounds.top>=viewport.top&&bounds.right<=viewport.right&&bounds.bottom<=viewport.bottom})
  assert.ok(contained,'Fit to window shows every node without scrolling')
  await page.screenshot({path:join(screenshots,'graph-fit-light.png'),animations:'disabled'})
  await page.getByRole('button',{name:'重置为 100%',exact:true}).click();assert.equal(await scale.innerText(),'100%')
  await page.getByRole('button',{name:'放大',exact:true}).click();assert.equal(await scale.innerText(),'125%')
  await page.getByRole('button',{name:'缩小',exact:true}).click();assert.equal(await scale.innerText(),'100%')
  const bounds=await graph.boundingBox(),anchor={x:bounds.x+bounds.width-45,y:bounds.y+95}
  const wheelBefore=await transform()
  await page.mouse.move(anchor.x,anchor.y);await page.mouse.wheel(0,-120)
  await page.waitForFunction(()=>Number.parseInt(document.querySelector('.axGraphScale')?.textContent)>100)
  const wheelAfter=await transform()
  assert.ok(wheelAfter.scale/wheelBefore.scale>1.8,'One wheel step produces a substantial zoom response')
  assert.ok(Math.abs((anchor.x-bounds.x-wheelBefore.x)/wheelBefore.scale-(anchor.x-bounds.x-wheelAfter.x)/wheelAfter.scale)<1,'Wheel zoom remains anchored under the pointer')
  assert.ok(Math.abs((anchor.y-bounds.y-wheelBefore.y)/wheelBefore.scale-(anchor.y-bounds.y-wheelAfter.y)/wheelAfter.scale)<1)
  await page.mouse.wheel(0,120)
  await page.waitForFunction(()=>Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('.axGraphCanvas')).transform).a-1)<0.01)
  const pinchBefore=await transform()
  await graph.dispatchEvent('wheel',{deltaY:-4,deltaMode:0,ctrlKey:true,clientX:anchor.x,clientY:anchor.y,bubbles:true,cancelable:true})
  const pinchAfter=await transform()
  assert.ok(pinchAfter.scale/pinchBefore.scale>1.035,'Small trackpad pinch deltas give immediate visible feedback')
  assert.ok(Math.abs((anchor.x-bounds.x-pinchBefore.x)/pinchBefore.scale-(anchor.x-bounds.x-pinchAfter.x)/pinchAfter.scale)<1,'Pinch zoom remains anchored under the pointer')
  await graph.dispatchEvent('wheel',{deltaY:4,deltaMode:0,ctrlKey:true,clientX:anchor.x,clientY:anchor.y,bubbles:true,cancelable:true})
  assert.ok(Math.abs((await transform()).scale-pinchBefore.scale)<0.01,'Reverse pinch restores the previous zoom')
  const panBefore=await transform()
  await page.mouse.move(anchor.x,anchor.y);await page.mouse.down();await page.mouse.move(anchor.x-70,anchor.y+50,{steps:8});await page.mouse.up()
  const panAfter=await transform()
  assert.ok(Math.abs(panAfter.x-panBefore.x+70)<1&&Math.abs(panAfter.y-panBefore.y-50)<1,'Pointer drag pans the graph')
  assert.equal(await graph.getAttribute('data-dragging'),'false')
  await page.waitForTimeout(2200)
  assert.deepEqual(await transform(),panAfter,'Polling preserves manual pan and zoom')
  const embeddedGraphBounds=await graph.boundingBox()
  const expand=page.getByRole('button',{name:'全屏查看',exact:true})
  await expand.click()
  const fullGraph=page.getByRole('dialog',{name:'探索图',exact:true})
  await fullGraph.waitFor()
  const fullBounds=await fullGraph.boundingBox(),fullGraphBounds=await graph.boundingBox()
  assert.ok(fullBounds.x===0&&fullBounds.y===0&&fullBounds.width===1500&&fullBounds.height===980,'Expanded graph fills the application content area')
  assert.ok(fullGraphBounds.width>embeddedGraphBounds.width&&fullGraphBounds.height>embeddedGraphBounds.height,'Fullscreen provides more canvas space in both dimensions')
  assert.deepEqual(await transform(),panAfter,'Expanding preserves manual pan and zoom')
  assert.equal(await graph.evaluate(element=>element===document.activeElement),true,'Fullscreen focuses the graph')
  await page.getByRole('button',{name:'收起视图',exact:true}).click()
  assert.equal(await fullGraph.count(),0)
  assert.deepEqual(await transform(),panAfter,'Collapsing preserves manual pan and zoom')
  assert.equal(await expand.evaluate(element=>element===document.activeElement),true,'Collapsing restores focus to its control')
  await expand.click();await page.keyboard.press('Escape')
  assert.equal(await fullGraph.count(),0,'Escape collapses the fullscreen graph')
  await page.getByRole('button',{name:'重置为 100%',exact:true}).click()
  const firstNode=page.getByRole('button',{name:'目标: 图节点 1',exact:true})
  const nodeBounds=await firstNode.boundingBox()
  await page.mouse.move(nodeBounds.x+35,nodeBounds.y+35);await page.mouse.down();await page.mouse.move(nodeBounds.x+95,nodeBounds.y+65,{steps:8});await page.mouse.up()
  assert.equal(await firstNode.getAttribute('aria-pressed'),'false','Dragging a node does not select it')
  await firstNode.click();assert.equal(await firstNode.getAttribute('aria-pressed'),'true','A click after dragging still selects the node')
  await page.locator('.axGraphInspector h3').getByText('图节点 1',{exact:true}).waitFor()
  await graph.focus();const keyboardBefore=await transform();await page.keyboard.press('ArrowRight')
  assert.equal((await transform()).x,keyboardBefore.x-60)
  await page.keyboard.press('+');assert.ok((await transform()).scale>keyboardBefore.scale)
  await page.keyboard.press('0');assert.ok((await transform()).scale<1)
  await expand.click()
  await page.screenshot({path:join(screenshots,'graph-fullscreen-light.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(screenshots,'graph-fullscreen-dark.png'),animations:'disabled'})
  await page.getByRole('button',{name:'收起视图',exact:true}).click()
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:join(screenshots,'graph-fit-dark.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'light'})
  await page.setViewportSize({width:900,height:800})
  await page.getByRole('button',{name:'适应窗口',exact:true}).click()
  assert.ok(await graph.evaluate(element=>element.scrollWidth<=element.clientWidth+1&&element.scrollHeight<=element.clientHeight+1),'Canvas stays bounded at a compact width')
  await page.screenshot({path:join(screenshots,'graph-compact.png'),animations:'disabled'})
  await expand.click()
  assert.ok((await graph.boundingBox()).width>550,'Fullscreen keeps its side inspector at a compact desktop width')
  await page.screenshot({path:join(screenshots,'graph-fullscreen-compact.png'),animations:'disabled'})
  await page.setViewportSize({width:600,height:700})
  await page.waitForFunction(()=>document.querySelector('.axGraphPanel[data-expanded=true]')?.getBoundingClientRect().width===600)
  assert.ok(await graph.evaluate(element=>element.clientWidth>500&&element.clientHeight>200),'Small fullscreen windows retain a usable graph above the details')
  assert.ok(await page.locator('.axGraphInspector').evaluate(element=>element.clientHeight<200&&element.scrollHeight>=element.clientHeight),'Small fullscreen windows bound and scroll the inspector')
  await page.screenshot({path:join(screenshots,'graph-fullscreen-small.png'),animations:'disabled'})
  await page.keyboard.press('Escape')
  assert.equal(await fullGraph.count(),0)

  await page.setViewportSize({width:1500,height:980})
  await page.getByRole('button',{name:'网络与会话验证',exact:false}).click()
  await page.getByRole('tab',{name:'资产与证据',exact:true}).click()
  assert.equal(await page.locator('.axAssetGroup').count(),1,'Same origin is grouped once')
  await page.locator('.axAssetGroup>summary').click()
  assert.equal(await page.locator('.axAssetRow').count(),41)
  assert.ok(await page.locator('.axAssetRow').evaluateAll(rows=>rows.every(row=>row.getBoundingClientRect().height<=38&&row.scrollWidth<=row.clientWidth+1)),'URL rows stay compact')
  await page.screenshot({path:join(screenshots,'assets-grouped-light.png'),animations:'disabled'})
  await page.getByRole('button',{name:/^证据/}).click()
  await page.getByRole('button',{name:/GET \/fixture/}).first().click()
  await page.locator('pre[aria-label="响应报文"]').getByText('中文响应正文',{exact:false}).waitFor()
  assert.match(await page.locator('pre[aria-label="响应报文"]').innerText(), /x-evidence-fixture: visible-header/)
  assert.equal(await page.evaluate(()=>globalThis.__evidenceExecuted),undefined)
  await page.emulateMedia({colorScheme:'light'})
  await page.screenshot({path:join(screenshots,'http-evidence-light.png'),animations:'disabled'})
  await page.getByRole('button',{name:/旧版 HTTP 证据/}).click()
  await page.locator('pre[aria-label="响应报文"]').getByText('旧版中文正文',{exact:false}).waitFor()
  await page.getByText('正文达到采集上限，以下只包含已保存的部分。',{exact:true}).waitFor()
  await page.getByRole('tab',{name:'任务问答',exact:true}).click()
  const input=page.getByRole('textbox',{name:'基于当前快照提问',exact:true})
  await input.fill('请说明已核实的结果')
  const submitted=Date.now()
  await page.getByRole('button',{name:'提问',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.axQuestionComposer textarea')?.value==='')
  const acceptedMs=Date.now()-submitted
  assert.ok(acceptedMs<1800,'Admission must complete before the delayed model finishes')
  await page.getByText('正在回答…',{exact:true}).waitFor()
  await page.locator('.axQuestionAnswer strong').getByText('已保存证据',{exact:true}).waitFor()
  await page.screenshot({path:join(screenshots,'question-streaming.png'),animations:'disabled'})
  await page.getByRole('button',{name:'提问',exact:true}).waitFor()
  assert.equal(await page.locator('.axQuestionAnswer table').count(),1)
  assert.equal(await page.locator('.axQuestionAnswer pre code').count(),1)
  assert.equal(await page.locator('.axQuestionAnswer a[href^="javascript:"]').count(),0)
  assert.equal(await page.evaluate(()=>globalThis.__markdownExecuted),undefined)
  await input.fill('停止这次回答，保留已生成的内容')
  await input.press('Control+Enter')
  await page.getByText('正在回答…',{exact:true}).waitFor()
  await page.getByRole('button',{name:'停止回答',exact:true}).click()
  await page.getByRole('button',{name:'重新提问',exact:true}).waitFor()
  assert.equal(await page.locator('.axQuestionHistory article').count(),2)
  await page.screenshot({path:join(screenshots,'questions-light.png'),animations:'disabled'})
  await page.emulateMedia({colorScheme:'dark'})
  await page.screenshot({path:join(screenshots,'questions-dark.png'),animations:'disabled'})
  await page.getByRole('tab',{name:'报告',exact:true}).click()
  await page.getByRole('button',{name:'生成报告',exact:true}).click()
  await page.locator('.axReportDocument').getByRole('heading',{name:'已确认发现',exact:true}).waitFor()
  assert.ok(await page.locator('.axReportDocument ul li').count()>0)
  await page.getByRole('tab',{name:/^发现/}).click()
  await page.locator('.axEvidenceLink').first().click()
  await page.getByRole('dialog').locator('pre[aria-label="响应报文"]').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:900,height:800})
  await page.getByRole('tab',{name:'任务问答',exact:true}).click()
  await page.screenshot({path:join(screenshots,'questions-compact.png'),animations:'disabled'})
  assert.ok(await page.locator('.axWorkspace').evaluate(element=>element.scrollWidth<=element.clientWidth+1),'Workspace has no horizontal overflow')
  await page.getByRole('button',{name:'任务设置',exact:true}).click()
  const nativeTools=page.locator('.axSettingsBody input[type="checkbox"]')
  assert.equal(await nativeTools.isChecked(),true)
  await nativeTools.uncheck()
  await page.getByRole('button',{name:'保存工具设置并暂停任务',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('.axSettingsBody input[type="checkbox"]')?.checked===false)
  await page.keyboard.press('Escape')
  assert.deepEqual(errors,[])
  await writeFile(join(screenshots,'verification.json'),JSON.stringify({...result,sidebarOwnedRows:0,ordinaryRowVisible:true,fixedNavigation:true,inlineSessionReader:true,chineseAgentError:true,graphPanZoom:true,graphFullscreen:true,graphCollapse:true,graphFit:true,graphKeyboard:true,graphViewPreserved:true,collapsedSidebarClearance:true,groupedAssets:true,realNativeTools:true,httpPreview:true,legacyEvidence:true,markdown:true,questionStreaming:true,isolatedCancellation:true,acceptedMs},null,2)+'\n')
  console.log('verify-workbench-ui: graph fullscreen/collapse, pan/zoom, Chinese failures, navigation, HTTP/legacy evidence, Markdown, streaming questions, cancellation, and responsive layout passed; admission '+acceptedMs+' ms')
} finally {
  await browser?.close();await host?.stop();await rm(base,{recursive:true,force:true})
}
