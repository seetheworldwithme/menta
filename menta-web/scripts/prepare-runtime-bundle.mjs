import { mkdir,readFile,writeFile,cp,symlink } from 'node:fs/promises'
const manifest=JSON.parse(await readFile('menta-web/package.json','utf8'))
const path='runtime-bundles/menta-web'
await mkdir(path,{recursive:true});await cp('menta-web/lib',path+'/lib',{recursive:true});await cp('menta-web/cordis.patch.yml',path+'/cordis.patch.yml')
const {name,version,type,license,exports,dsh,engines}=manifest
await writeFile(path+'/package.json',JSON.stringify({name,version,type,license,exports,dsh,engines,dependencies:{'@deepseek-ai/dsh-llm':'0.2.2-rc.1','@deepseek-ai/dsh-mcp-client':'0.2.2-rc.1','@fooxe/dsh-memory':'0.13.10'},peerDependencies:{'@deepseek-ai/cordis':'4.1.0'}},null,2))
await symlink('../../menta-web/node_modules',path+'/node_modules')
await symlink('../../runtime-bundles/menta-web','menta-web/node_modules/menta-web')
