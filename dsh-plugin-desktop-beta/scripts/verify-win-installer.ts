import { closeSync, openSync, readFileSync, readSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertAppImage, assertDebArchive, assertElfExecutable } from '../../dsh-plugin-desktop/scripts/verify-linux-artifacts.ts'
import { assertPortableExecutable } from '../../dsh-plugin-desktop/scripts/verify-win-installer.ts'
import { linuxPackageTargets } from './package-targets.ts'
const root = fileURLToPath(new URL('..', import.meta.url))
const { version: sourceVersion, build } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
// `DSH_BETA_BUILD_VERSION` lets a drill build a release whose version differs
// from the source tree (see scripts/package.ts); electron-builder names the
// artifact after that override, so the verifier must follow it too.
const version = process.env.DSH_BETA_BUILD_VERSION ?? sourceVersion
const verifyMode = process.env.DSH_PACKAGE_VERIFY_MODE ?? 'win'
if (verifyMode === 'win-portable') {
  const archivePath = join(root, 'dist', build.win.artifactName
    .replace('${version}', version).replace('${arch}', 'x64').replace('${ext}', 'zip'))
  const fd = openSync(archivePath, 'r')
  const header = Buffer.alloc(4)
  try {
    readSync(fd, header, 0, 4, 0)
  } finally {
    closeSync(fd)
  }
  if (!header.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) throw new Error(`Next portable archive is not a ZIP archive: ${archivePath}`)
  assertPortableExecutable(join(root, 'dist', 'win-unpacked', 'LocalBuddy.exe'), 'Next application')
} else if (verifyMode === 'linux') {
  // Linux packages the host CPU; electron-builder spells x64 as x86_64 and amd64 and keeps arm64 as is.
  const arm64 = process.arch === 'arm64'
  const targets = linuxPackageTargets(process.env)
  const artifact = (arch: string, ext: string): string => join(root, 'dist', build.linux.artifactName
    .replace('${version}', version).replace('${arch}', arch).replace('${ext}', ext))
  if (targets.includes('AppImage')) {
    const appImage = artifact(arm64 ? 'arm64' : 'x86_64', 'AppImage')
    // AppImage 以文件名前六个字节生成挂载目录，不得截断 UTF-8 字符。
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(basename(appImage)).subarray(0, 6))
    } catch (cause) {
      throw new Error(`AppImage 文件名前六个字节截断了 UTF-8 字符：${basename(appImage)}`, { cause })
    }
    assertAppImage(appImage, 'Next AppImage')
  }
  if (targets.includes('deb')) assertDebArchive(artifact(arm64 ? 'arm64' : 'amd64', 'deb'), 'Next Debian package')
  assertElfExecutable(join(root, 'dist', arm64 ? 'linux-arm64-unpacked' : 'linux-unpacked', 'menta-beta'), 'Next Linux application')
} else {
  const setup = join(root, 'dist', build.nsis.artifactName
    .replace('${version}', version).replace('${arch}', 'x64').replace('${ext}', 'exe'))
  assertPortableExecutable(setup, 'Next NSIS installer')
  // win.executableName 固定可执行文件名，不随品牌名变化。
  assertPortableExecutable(join(root, 'dist', 'win-unpacked', 'LocalBuddy.exe'), 'Next application')
}
