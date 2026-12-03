/** Export the committed LocalBuddy app-icon PNG to every platform resource; no Xcode required. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(import.meta.dirname, '..')
export const ICON_PACKAGES = Object.freeze({
  beta: 'dsh-plugin-desktop-beta',
})
/** hicolor theme sizes up to the theme's 512px maximum; Linux packages install each PNG under hicolor/<size>x<size>/apps. */
export const LINUX_ICON_SIZES = Object.freeze([16, 22, 24, 32, 48, 64, 128, 256, 512])
const LINUX_ICON_CHANNELS = new Set(['beta'])
// electron-builder's Linux targets install every file in the set directory named like this.
const LINUX_SIZED_ICON = /^\d+(?:x\d+)?\.png$/i
const outputs = ['app-icon.png', 'app-icon-mac.png', 'app-icon.ico', 'app-icon.icns']
const linuxOutputs = LINUX_ICON_SIZES.map(size => `icons/${size}x${size}.png`)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

/** Digest of the committed 1024px source artwork; detects stale exports. */
export function iconSourceDigest(file) {
  return hash(readFileSync(file))
}

/**
 * Fail on source edits or missing/modified platform exports on any build host.
 * @param {string} buildDirectory - a channel's build directory.
 * @param {{ linux?: boolean }} [options] - `linux` also requires the Linux set and rejects any other size in its directory.
 */
export function checkIconResources(buildDirectory, { linux = false } = {}) {
  const record = JSON.parse(readFileSync(join(buildDirectory, 'app-icon.resources.json'), 'utf8'))
  const stale = () => { throw new Error(`${buildDirectory}: icon resources are stale; run corepack yarn icons:export and commit the results`) }
  if (record.source !== 'app-icon.png' || record.sourceSha256 !== iconSourceDigest(join(buildDirectory, 'app-icon.png'))) stale()
  for (const name of linux ? [...outputs, ...linuxOutputs] : outputs) {
    if (!existsSync(join(buildDirectory, name)) || record.outputs?.[name] !== hash(readFileSync(join(buildDirectory, name)))) stale()
  }
  if (linux && readdirSync(join(buildDirectory, 'icons')).some(name => LINUX_SIZED_ICON.test(name) && !linuxOutputs.includes(`icons/${name}`))) stale()
}

/**
 * Render the Linux set from the canonical source with the resampling of the Windows ICO frames.
 * @param {string} source - absolute path to the canonical 1024px PNG.
 * @param {string} directory - set directory; its previous contents are replaced.
 */
async function generateLinuxIconSet(source, directory) {
  const sharp = createRequire(join(root, 'dsh-plugin-desktop/package.json'))('sharp')
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory)
  for (const size of LINUX_ICON_SIZES) {
    let pipeline = sharp(source, { failOn: 'warning' })
      .resize({ width: size, height: size, fit: 'fill', kernel: sharp.kernel.lanczos3 })
      .toColourspace('srgb')
      .ensureAlpha()
    if (size <= 96) pipeline = pipeline.sharpen({ sigma: size <= 32 ? 0.5 : 0.35 })
    await pipeline.png({ compressionLevel: 9, progressive: false, adaptiveFiltering: false, palette: false })
      .toFile(join(directory, `${size}x${size}.png`))
  }
}

/**
 * Compile an Apple ICNS from the canonical source. Every modern type carries PNG data,
 * which macOS has accepted since 10.9 and which keeps the file independent of Xcode tooling.
 * @param {string} source - absolute path to the canonical 1024px PNG.
 * @param {string} output - absolute path for the generated ICNS.
 */
async function generateMacIcns(source, output) {
  const sharp = createRequire(join(root, 'dsh-plugin-desktop/package.json'))('sharp')
  // OSType -> pixel size; later entries of the same size reuse the first encoding.
  const types = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['ic12', 64], ['ic07', 128],
    ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]
  const encoded = new Map()
  let chunks = Buffer.alloc(0)
  for (const [type, size] of types) {
    if (!encoded.has(size)) {
      encoded.set(size, await sharp(source, { failOn: 'warning' })
        .resize({ width: size, height: size, fit: 'fill', kernel: sharp.kernel.lanczos3 })
        .png({ compressionLevel: 9 }).toBuffer())
    }
    const data = encoded.get(size)
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(data.length + 8, 4)
    chunks = Buffer.concat([chunks, head, data])
  }
  const container = Buffer.alloc(8)
  container.write('icns', 0, 'ascii')
  container.writeUInt32BE(chunks.length + 8, 4)
  writeFileSync(output, Buffer.concat([container, chunks]))
}

/** Serialize the resource record; Beta also records its Linux set. */
function resourceRecord(buildDirectory, channel) {
  const linux = LINUX_ICON_CHANNELS.has(channel)
  return `${JSON.stringify({
    source: 'app-icon.png', sourceSha256: iconSourceDigest(join(buildDirectory, 'app-icon.png')),
    mac: { input: 'app-icon.icns' },
    png: { platform: 'cross-platform', rendition: 'Default', size: 1024 },
    ...(linux ? { linux: { input: 'app-icon.png', sizes: LINUX_ICON_SIZES } } : {}),
    outputs: Object.fromEntries((linux ? [...outputs, ...linuxOutputs] : outputs).map(name => [name, hash(readFileSync(join(buildDirectory, name)))])),
  }, null, 2)}\n`
}

async function main() {
  const args = process.argv.slice(2)
  const requested = args.includes('--channel') ? args[args.indexOf('--channel') + 1] : 'all'
  if (requested !== 'all' && !Object.hasOwn(ICON_PACKAGES, requested)) throw new Error('Use --channel beta or all')
  const selected = Object.entries(ICON_PACKAGES).filter(([channel]) => requested === 'all' || requested === channel)
  if (args.includes('--check')) {
    for (const [channel, name] of selected) {
      checkIconResources(join(root, name, 'build'), { linux: LINUX_ICON_CHANNELS.has(channel) })
      console.log(`icons: ${channel} source and all platform resources match`)
    }
    return
  }
  for (const [channel, name] of selected) {
    const build = join(root, name, 'build')
    const source = join(build, 'app-icon.png')
    const sourceSha256 = iconSourceDigest(source)
    const { generateMacAppIcon } = await import('../dsh-plugin-desktop/scripts/generate-mac-app-icon.mjs')
    const { generateWindowsAppIcon } = await import('../dsh-plugin-desktop/scripts/generate-windows-app-icon.mjs')
    await generateMacAppIcon(source, join(build, 'app-icon-mac.png'))
    await generateWindowsAppIcon(source, join(build, 'app-icon.ico'))
    await generateMacIcns(source, join(build, 'app-icon.icns'))
    const linux = LINUX_ICON_CHANNELS.has(channel)
    if (linux) await generateLinuxIconSet(source, join(build, 'icons'))
    if (sourceSha256 !== iconSourceDigest(source)) throw new Error('Icon source changed while exporting; save the document and run icons:export again')
    writeFileSync(join(build, 'app-icon.resources.json'), resourceRecord(build, channel))
    checkIconResources(build, { linux })
    console.log(`icons: ${channel} exported macOS PNG and ICNS, Windows ICO${linux ? ', the Linux set' : ''}`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
