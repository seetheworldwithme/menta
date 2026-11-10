import test from 'node:test'
import assert from 'node:assert/strict'
import { publicAddress, teamRoute, publicTarget } from '../src/relay.ts'
import { workerArgs } from '../src/runtime-manager.ts'
test('egress refuses loopback, private, metadata, mapped IPv6, link-local, multicast and reserved ranges',async()=>{
 for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.0.1','169.254.169.254','0.0.0.0','100.64.0.1','::1','::ffff:127.0.0.1','fe80::1','fc00::1','224.1.2.3','192.0.2.1','255.255.255.255'])assert.equal(publicAddress(ip),false,ip)
 assert.equal(publicAddress('8.8.8.8'),true);await assert.rejects(publicTarget('localhost'))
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
