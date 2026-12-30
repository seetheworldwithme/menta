/** AppImage 内置 secret-tool 客户端与 libsecret 运行库；密钥存储仍然完全走系统 Secret Service。 */
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// 种子包：secret-tool 与 libsecret 运行库。其余依赖（libglib2.0-0 的 libgio/libgobject、zlib、libffi 等）
// 由下方闭包解析从 deb 的 Depends 字段自动补齐——构建宿主自带的系统库会掩盖缺口（冒烟时链接器兜底），
// 只有依赖闭包完整，目标机（如麒麟的最小桌面）才能独立加载。
const PACKAGES = ['libsecret-tools', 'libsecret-1-0', 'libgcrypt20', 'libgpg-error0']
// libc 必须交给目标系统；bundle 的 LD_LIBRARY_PATH 只作用于 secret-tool 进程本身。
const NON_BUNDLED = new Set(['libc6'])
// 源套件决定运行库的 glibc 下限：jammy 的库要求 glibc 2.33/2.34，麒麟 V10（2.28/2.31）加载即失败。
// bionic（glibc 2.27）同时覆盖麒麟桌面与服务器；arm64 包在 ubuntu-ports 仓库。
const SUITE = process.env.DSH_BUNDLED_TOOLS_APT_SUITE ?? 'bionic'
const MIRROR = process.env.DSH_BUNDLED_TOOLS_APT_MIRROR ?? 'http://mirrors.aliyun.com/ubuntu-ports/'
// 目标系统 glibc 上限：默认麒麟桌面 V10 的 2.31，服务器版可在打包环境调低。
const GLIBC_CEILING = process.env.DSH_BUNDLED_TOOLS_GLIBC_MAX ?? '2.31'

/** 读取 ELF 里的 GLIBC_x.y 符号版本，超过上限即抛错——构建机自己能加载，只有这个检查能拦住目标机不兼容。 */
function assertGlibcCeiling(file: string, content: Buffer): void {
  if (content.subarray(0, 4).toString('latin1') !== '\u007fELF') return
  const [ceilingMajor = 0, ceilingMinor = 0] = GLIBC_CEILING.split('.').map(Number)
  for (const match of content.toString('latin1').matchAll(/GLIBC_(\d+)\.(\d+)/g)) {
    const [major, minor] = [Number(match[1]), Number(match[2])]
    if (major > ceilingMajor || (major === ceilingMajor && minor > ceilingMinor)) {
      throw new Error(`${file} 要求 GLIBC_${major}.${minor}，超过目标上限 ${GLIBC_CEILING}；请改用更低版本的源套件（DSH_BUNDLED_TOOLS_APT_SUITE）`)
    }
  }
}

/** 上游 sherpa-onnx-linux-x64@1.13.8 的桥接壳引用 GLIBC_2.32 的 __libc_single_threaded，麒麟 V10 x86（2.31）加载即失败；
 *  用 scripts/node-bin/sherpa-onnx-linux-x64 下按同版本源码在 glibc 2.31 工具链重编的等价壳替换
 *  （ABI 与上游一致，未重编 sherpa/onnxruntime 本体，见该目录 README）。ARM64 壳要求 ≤2.30，无需替换。 */
export function patchSherpaLinuxNode(desktopRoot: string): void {
  if (process.platform !== 'linux' || process.arch !== 'x64') return
  const target = join(desktopRoot, 'node_modules', 'sherpa-onnx-linux-x64', 'sherpa-onnx.node')
  const reference = join(desktopRoot, 'scripts', 'node-bin', 'sherpa-onnx-linux-x64', 'sherpa-onnx.node')
  if (!existsSync(reference)) throw new Error('缺少重编的 sherpa-onnx.node 参考文件（scripts/node-bin/sherpa-onnx-linux-x64）')
  if (!existsSync(target)) throw new Error('node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node 不存在：linux x64 打包必须带 SenseVoice 原生依赖')
  copyFileSync(reference, target)
  // 落地即检查：日后重编或升级依赖若引入超过目标上限的符号，打包当场失败，而不是到麒麟上才失败。
  assertGlibcCeiling(target, readFileSync(target))
  console.log('Patched sherpa-onnx-linux-x64/sherpa-onnx.node for glibc ceiling')
}

/** 从指定套件的 Debian 仓库提取 host 架构的 secret-tool 及其运行库，供缺少 libsecret-tools 的系统（如麒麟 AppImage）直接使用。 */
export function prepareBundledSecretTool(desktopRoot: string): void {
  if (process.platform !== 'linux') throw new Error('secret-tool 内置仅支持 Linux 打包')
  const hostArch = spawnSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).stdout?.trim() || 'arm64'
  const target = join(desktopRoot, '.desktop-build', 'bundled-tools', 'secret-tool')
  const marker = join(target, '.prepared')
  if (existsSync(marker) && readFileSync(marker, 'utf8').startsWith(`suite=${SUITE}\n`)) {
    console.log(`Reusing bundled secret-tool from:\n${readFileSync(marker, 'utf8').trim()}`)
    return
  }
  rmSync(target, { force: true, recursive: true })
  const staging = join(desktopRoot, '.desktop-build', 'bundled-tools')
  mkdirSync(staging, { recursive: true })
  const work = mkdtempSync(join(staging, 'deb-'))
  try {
    // 非 root 的隔离 apt：列表与缓存都落在临时目录，不污染构建机自身源。
    // trusted=yes：旧套件的归档签名密钥不在新构建机的密钥环里；构建期拉固定套件包可接受，产物完整性由载荷封签兜底。
    // arch=：ubuntu-ports 没有 amd64 索引，构建机装过外来架构时必须限定，否则 update 404。
    writeFileSync(join(work, 'suite.list'), `deb [arch=${hostArch} trusted=yes] ${MIRROR} ${SUITE} main universe\n`)
    const aptOptions = [
      '-o', `Dir::Etc::sourcelist=${join(work, 'suite.list')}`,
      '-o', 'Dir::Etc::sourceparts=/dev/null',
      '-o', `Dir::State::lists=${join(work, 'lists')}`,
      '-o', `Dir::Cache=${join(work, 'cache')}`,
      '-o', `Dir::Log=${join(work, 'log')}`,
      // 空 status：屏蔽构建机已装的更高版本，否则候选版本指向系统包而隔离源里没有，download 直接报"没有源"。
      '-o', `Dir::State::status=${join(work, 'status')}`,
    ]
    mkdirSync(join(work, 'lists'), { recursive: true })
    mkdirSync(join(work, 'cache'), { recursive: true })
    mkdirSync(join(work, 'log'), { recursive: true })
    writeFileSync(join(work, 'status'), '')
    const update = spawnSync('apt-get', [...aptOptions, 'update'], { cwd: work, stdio: 'inherit' })
    if (update.status !== 0) throw new Error(`apt-get update（${SUITE} @ ${MIRROR}）失败`)
    // 依赖闭包：下载种子包后读取每个 deb 的 Depends，把缺失的依赖继续入队，直到没有新包。
    const seen = new Set<string>()
    const parsedDebs = new Set<string>()
    const queue = [...PACKAGES]
    while (queue.length > 0) {
      const name = queue.shift()!
      if (seen.has(name)) continue
      seen.add(name)
      const result = spawnSync('apt-get', [...aptOptions, 'download', name], { cwd: work, stdio: 'inherit' })
      if (result.status !== 0) throw new Error(`apt-get download ${name} 失败：Linux 打包需要在基于 Debian/Ubuntu 的环境执行`)
      for (const deb of readdirSync(work).filter(file => file.endsWith('.deb') && !parsedDebs.has(file))) {
        parsedDebs.add(deb)
        const depends = spawnSync('dpkg-deb', ['-f', join(work, deb), 'Depends'], { encoding: 'utf8' }).stdout ?? ''
        for (const alternative of depends.split(',')) {
          for (const choice of alternative.split('|')) {
            const dependency = choice.trim().match(/^([a-z0-9][a-z0-9+.-]*)/u)?.[1]
            if (dependency !== undefined && !NON_BUNDLED.has(dependency)) queue.push(dependency)
          }
        }
      }
    }
    const root = join(work, 'rootfs')
    for (const deb of readdirSync(work).filter(file => file.endsWith('.deb'))) {
      const result = spawnSync('dpkg', ['-x', join(work, deb), root], { stdio: 'inherit' })
      if (result.status !== 0) throw new Error(`dpkg -x ${deb} 失败`)
    }
    const binary = join(root, 'usr', 'bin', 'secret-tool')
    if (!existsSync(binary)) throw new Error('libsecret-tools 未提供 secret-tool 二进制')
    mkdirSync(join(target, 'bin'), { recursive: true })
    mkdirSync(join(target, 'lib'), { recursive: true })
    cpSync(binary, join(target, 'bin', 'secret-tool'))
    chmodSync(join(target, 'bin', 'secret-tool'), 0o755)
    // usr-merge 之前的套件（如 bionic）把 libgcrypt/libgpg-error 装在 /lib 而不是 /usr/lib，两棵树都要扫。
    for (const libTree of ['usr/lib', 'lib'].map(dir => join(root, dir))) {
      if (!existsSync(libTree)) continue
      for (const entry of readdirSync(libTree, { recursive: true, withFileTypes: true })) {
        // 库的 DT_NEEDED 名字多为符号链接（libsecret-1.so.0 -> libsecret-1.so.0.0.0），必须按原名落地。
        // copyFileSync 跟随链接复制内容；cpSync 的 dereference 对链接会报 ERR_FS_EISDIR。
        if (entry.isDirectory() || !entry.name.includes('.so')) continue
        try { copyFileSync(join(entry.parentPath, entry.name), join(target, 'lib', entry.name)) }
        catch { /* 指向未打包包的链接不影响 secret-tool 本身 */ }
      }
    }
    // 上限检查在落地副本上做，保证进包的就是被检查的字节。
    assertGlibcCeiling(join(target, 'bin', 'secret-tool'), readFileSync(join(target, 'bin', 'secret-tool')))
    for (const file of readdirSync(join(target, 'lib'))) {
      assertGlibcCeiling(join(target, 'lib', file), readFileSync(join(target, 'lib', file)))
    }
    // 打包时就验证运行库闭环，避免把加载失败的客户端带进 AppImage。
    // 无参数运行时 secret-tool 打印 usage 并以 1 退出，这已证明动态库解析成功；只有加载器失败才拦。
    const smoke = spawnSync(join(target, 'bin', 'secret-tool'), [], { env: { ...process.env, LD_LIBRARY_PATH: join(target, 'lib') }, encoding: 'utf8' })
    const loaderFailure = smoke.error?.message ?? (smoke.status === 127 || /shared librar|cannot open shared object/u.test(smoke.stderr ?? '') ? smoke.stderr : '')
    if (loaderFailure) throw new Error(`内置 secret-tool 无法加载运行库：${String(loaderFailure).trim()}`)
    const manifest = readdirSync(work).filter(file => file.endsWith('.deb')).sort().join('\n')
    writeFileSync(marker, `suite=${SUITE}\n${manifest}\n`)
    console.log(`Bundled secret-tool from ${manifest.split('\n').length} packages`)
  } finally {
    rmSync(work, { force: true, recursive: true })
  }
}
