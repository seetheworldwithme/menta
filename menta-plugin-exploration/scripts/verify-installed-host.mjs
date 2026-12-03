/** Exercise the packed bundle with the real Web preset and its independently installed dependency tree. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const workspace = fileURLToPath(new URL('..', import.meta.url))
const root = resolve(workspace, '..')
const desktop = join(root, 'dsh-plugin-desktop-beta')
const hostRequire = createRequire(join(desktop, 'package.json'))
const { initProfile } = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-app-boot')))
const { PROFILE_TEMPLATES } = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-official-bundles')))
const ts = createRequire(join(workspace, 'package.json'))('typescript')
const base = await mkdtemp(join(tmpdir(), 'menta-exploration-installed-proof-'))
const home = join(base, 'home'), fixture = join(base, 'fixture'), resultFile = join(base, 'result.json')
await mkdir(fixture, { recursive: true })
const profile = 'menta-exploration-proof'
initProfile(join(home, 'profiles', profile), PROFILE_TEMPLATES.web.bundles)
const model = (await readFile(join(workspace, 'tests/fixtures/model.ts'), 'utf8'))
  .replace("'@deepseek-ai/dsh-llm'", JSON.stringify(pathToFileURL(hostRequire.resolve('@deepseek-ai/dsh-llm')).href))
  .replace("'zod'", JSON.stringify(pathToFileURL(createRequire(join(workspace, 'package.json')).resolve('zod')).href))
await writeFile(join(fixture, 'model.js'), ts.transpileModule(model, { compilerOptions: { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.ESNext } }).outputText)
await writeFile(join(fixture, 'package.json'), JSON.stringify({ name:'menta-exploration-installed-fixture',version:'0.0.0',private:true,type:'module',exports:{'.':'./index.js'},dsh:{bundle:{patch:'./cordis.patch.yml'}} }))
await writeFile(join(fixture, 'cordis.patch.yml'), `- id: agent-default-model\n  config:\n    provider: menta-exploration-fixture\n    model: fixture\n- insert:\n    - id: menta-exploration-installed-proof\n      name: menta-exploration-installed-fixture\n`)
await writeFile(join(fixture, 'index.js'), `import { FixtureModel } from './model.js'
import { writeFile, readFile } from 'node:fs/promises'
export const inject=['llm','mentaExploration','agentDefaultModel','agentPresets','agents']
export function apply(ctx) {
  const adapter=new FixtureModel();adapter.nativeWorkflow=[{name:'write',args:{file_path:'native-proof.txt',content:'Owned native file proof'}},{name:'read',args:{file_path:'native-proof.txt'}}];ctx.effect(()=>ctx.llm.registerAdapter(['menta-exploration-fixture'],adapter));
  const run=async()=>{try {
    const task=await ctx.mentaExploration.execute({action:'create',input:{title:'Packed native exploration',description:'Verify production preset scope identity',goals:['First recorded property','Second recorded property'],cwd:${JSON.stringify(base)},scope:[]}});
    await ctx.mentaExploration.runner.start(task.id);await ctx.mentaExploration.runner.wait(task.id);
    const result=ctx.mentaExploration.store.get(task.id);
    const nativeFiles=await Promise.all(result.nodes.filter(n=>n.kind==='intent').map(n=>readFile(task.cwd+'/.menta-exploration/'+task.id+'/'+n.id+'/native-proof.txt','utf8')));
    const nativeErrors=adapter.requests.flatMap(r=>r.messages.filter(m=>m.role==='tool'&&m.isError).map(m=>m.content));
    await ctx.mentaExploration.question(task.id,'What did the fixture verify?');
    await ctx.mentaExploration.waitQuestion(task.id);
    const question=ctx.mentaExploration.questionRows(task.id).at(-1);
    await writeFile(${JSON.stringify(resultFile)},JSON.stringify({status:result.status,error:result.error,nativeFiles,nativeErrors,nativeTools:result.nodes.filter(n=>n.kind==='intent').map(n=>n.nativeTools),goals:result.nodes.filter(n=>n.kind==='goal').map(n=>n.state),facts:result.nodes.filter(n=>n.kind==='fact').length,question:question.status,toolSets:adapter.requests.map(r=>r.tools?.map(t=>t.name)??[]),liveAgents:ctx.agents.list().length}));
  }catch(error){await writeFile(${JSON.stringify(resultFile)},JSON.stringify({error:String(error)}))}};
  ctx.effect(()=>{const timer=setTimeout(()=>void run(),100);return()=>clearTimeout(timer)})
}
`)
const archive = join(base, 'mentaExploration.tgz')
const env = { ...process.env, DSH_HOME:home, DSH_TELEMETRY_DISABLED:'1' }
let child
let logs = ''
try {
  const yarnEntry = process.env.COREPACK_ROOT ? join(process.env.COREPACK_ROOT, 'dist', 'yarn.js') : process.env.npm_execpath
  assert.ok(yarnEntry && /\.[cm]?js$/u.test(yarnEntry), 'Run installed Host verification through the root Yarn release')
  execFileSync(process.execPath, [yarnEntry,'pack','--out',archive], {cwd:workspace,stdio:'pipe'})
  const entry=join(dirname(hostRequire.resolve('@deepseek-ai/dsh/package.json')),'lib/bin.js')
  const pnpm=join(desktop,'node_modules/pnpm/bin/pnpm.cjs')
  const installer=join(base,'installer.mjs')
  await writeFile(installer, `import { runCli } from ${JSON.stringify(pathToFileURL(entry).href)}; await runCli({packageManager:{command:process.execPath,args:[${JSON.stringify(pnpm)}]}})`)
  execFileSync(process.execPath, [installer,'plugin','--profile',profile,'add',archive,fixture,'--config.autoInstallPeers=false'], {cwd:root,env,stdio:'pipe',timeout:60000})
  child=spawn(process.execPath,[entry,profile,'--no-open','--port','0'],{cwd:root,env,stdio:['ignore','pipe','pipe']})
  child.stdout.on('data',data=>{logs+=data});child.stderr.on('data',data=>{logs+=data})
  let result
  const deadline=Date.now()+45000
  while(Date.now()<deadline){
    try{result=JSON.parse(await readFile(resultFile,'utf8'));break}catch(error){if(error.code!=='ENOENT' && !(error instanceof SyntaxError))throw error}
    if(logs.includes('entry did not activate') || logs.includes('entries did not activate'))throw new Error(`Installed Host activation failed: ${logs.slice(-5000)}`)
    if(child.exitCode!==null)throw new Error(`Installed Host exited: ${logs.slice(-5000)}`)
    await new Promise(resolve=>setTimeout(resolve,30))
  }
  assert.ok(result,`Installed Host proof timed out: ${logs.slice(-5000)}`)
  assert.equal(result.error,undefined,JSON.stringify(result))
  assert.equal(result.status,'completed')
  assert.deepEqual(result.goals,['met','met'])
  assert.equal(result.facts,2)
  assert.deepEqual(result.nativeErrors,[],'Real filesystem tools must execute without tool errors')
  assert.deepEqual(result.nativeFiles,['Owned native file proof','Owned native file proof'])
  for(const names of result.nativeTools){for(const name of ['write','read','read_image','bash'])assert.ok(names.includes(name),'Preset must supply '+name);assert.ok(!names.includes('spawn_agent'))}
  assert.ok(result.toolSets.filter(names=>names.includes('menta_add_intent')).every(names=>!names.includes('write')),'Planner must remain without filesystem tools')
  assert.equal(result.question,'done')
  assert.equal(result.liveAgents,0,'All role-owned Agents must be disposed')
  assert.ok(result.toolSets.some(names=>names.includes('menta_add_intent')))
  assert.ok(result.toolSets.some(names=>names.includes('menta_record_fact')))
  assert.ok(result.toolSets.at(-1).length===0,'Read-only questions must stay tool-free under the real PTC preset')
  assert.ok(!logs.includes('Only one tool executor'),'Installed preset/executor scope collision')
  assert.ok(!logs.includes('is already registered'),'Installed runtime identity duplication')
  const output=join(root,'.build/menta-exploration/installed-host-proof.json')
  await mkdir(dirname(output),{recursive:true})
  await writeFile(output,JSON.stringify({...result,realWebPreset:true,installedTarball:true},null,2)+'\n')
  console.log('verify-installed-host: packed bundle verified preset file writes/reads, 2 goals, 2 Workers and an isolated question under the real Web/PTC preset')
} finally {
  if(child && child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);if(child.exitCode===null)child.kill('SIGKILL')}
  await rm(base,{recursive:true,force:true})
}
