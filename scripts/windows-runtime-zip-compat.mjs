/** Opt-in build-only workaround for extract-zip's unsettled-await failure on Windows. */
import { mkdirSync, readFileSync, realpathSync, lstatSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

const require = createRequire(new URL('../dsh-plugin-desktop-beta/package.json', import.meta.url))
const { unzipSync } = require('fflate')

/** Extract only hash-verified runtime ZIPs/wheels; retain the caller's wheel-layout validation. */
export default async function extractRuntimeZip(archive, options) {
  if (!isAbsolute(options.dir)) throw new Error('Runtime ZIP target must be absolute')
  mkdirSync(options.dir, { recursive: true })
  const base = realpathSync(options.dir)
  const files = unzipSync(readFileSync(archive))
  for (const [fileName, bytes] of Object.entries(files)) {
    if (fileName.startsWith('__MACOSX/')) continue
    if (fileName.includes('\\') || fileName.split('/').includes('..') || /^[a-z]:|^\//iu.test(fileName)) {
      throw new Error(`Unsafe runtime ZIP path: ${fileName}`)
    }
    options.onEntry?.({ fileName })
    const destination = join(base, fileName)
    const parent = fileName.endsWith('/') ? destination : dirname(destination)
    mkdirSync(parent, { recursive: true })
    const canonical = relative(base, realpathSync(parent))
    if (isAbsolute(canonical) || canonical.split(sep).includes('..')) throw new Error(`Runtime ZIP path escapes target: ${fileName}`)
    if (!fileName.endsWith('/')) {
      if (existsSync(destination) && lstatSync(destination).isSymbolicLink()) throw new Error(`Runtime ZIP target is a symlink: ${fileName}`)
      writeFileSync(destination, bytes)
    }
  }
}

// Only intercept the desktop-owned runtime assembler. Never intercept upstream or product imports.
if (process.platform === 'win32') registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'extract-zip' && /\/dsh-plugin-desktop(?:-beta)?\/scripts\/primary-runtime\.ts$/u.test(context.parentURL ?? '')) {
      return { url: import.meta.url, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
