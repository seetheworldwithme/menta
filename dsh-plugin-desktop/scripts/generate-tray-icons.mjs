/** Generate native tray bitmaps from the committed LocalBuddy master artwork. */

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const packageRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const buildRoot = join(packageRoot, 'build')
/** Rounded-square mascot artwork; replaces the legacy single-glyph tray mark on Windows and Linux. */
const colorMaster = join(buildRoot, 'tray-icon-color.png')
/** Monochrome silhouette of the mascot; macOS renders it through the template-image alpha. */
const templateMaster = join(buildRoot, 'tray-icon-template.png')

const variants = [
  ['tray-iconTemplate.png', templateMaster, 16],
  ['tray-iconTemplate@2x.png', templateMaster, 32],
  ['tray-icon-blue.png', colorMaster, 16],
  ['tray-icon-blue@1.25x.png', colorMaster, 20],
  ['tray-icon-blue@1.5x.png', colorMaster, 24],
  ['tray-icon-blue@2x.png', colorMaster, 32],
]

await Promise.all(variants.map(async ([filename, source, size]) => {
  await sharp(source, { failOn: 'warning' })
    .resize({ width: size, height: size, fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9 })
    .toFile(join(buildRoot, filename))
}))
