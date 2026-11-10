import test from 'node:test'
import assert from 'node:assert/strict'
import { egressAddress, teamRoute, createTargetResolver } from '../src/relay.ts'
import { workerArgs } from '../src/runtime-manager.ts'
test('egress allows public and private business networks but rejects special-use addresses',async()=>{
 for(const ip of ['127.0.0.1','169.254.169.254','0.0.0.0','100.64.0.1','::1','::ffff:127.0.0.1','fe80::1','224.1.2.3','192.0.2.1','255.255.255.255'])assert.equal(egressAddress(ip),false,ip)
 for(const ip of ['8.8.8.8','10.0.0.1','172.16.0.1','172.31.255.254','192.168.0.1','::ffff:192.168.1.10','fc00::1'])assert.equal(egressAddress(ip),true,ip)
 await assert.rejects(createTargetResolver()('localhost',28080))
})
test('runtime relay exposes no administration, identity mutation, URL normalization bypass or arbitrary upstream',()=>{
 for(const path of ['/api/admin/users','/api/auth/me','/api/auth/login','/api/auth/password','//evil.example/api/catalog','/api/catalog?x=1','/api/models/../admin/v1/messages','/api/%61dmin/users','/api/uploads/../admin/users'])assert.equal(teamRoute(path,'GET'),false,path)
 assert.equal(teamRoute('/api/catalog','GET'),true);assert.equal(teamRoute('/api/uploads','POST'),true);assert.equal(teamRoute('/api/models/abc/v1/chat/completions','POST'),true);assert.equal(teamRoute('/api/catalog','POST'),false)
})
test('worker has private network, one home volume, finite resources and no privileged host access',()=>{
 const args=workerArgs({deployment:'test-web',image:'test-image',teamUrl:'https://team.example',maxUsers:10,cpus:2,memoryMiB:2048,pids:256,volumeDriver:'local',volumeOptions:{},quotaVerified:true},'u-'+'a'.repeat(32),'private-net','private-home')
 for(const value of ['--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--memory','--memory-swap','--pids-limit','--cpus','--user','--network'])assert.ok(args.includes(value))
 assert.ok(args.includes('type=volume,src=private-home,dst=/home/node'))
 assert.ok(!args.some(a=>/docker.sock|--privileged|host-gateway|network=host|TEAM_TOKEN/.test(a)))
})
