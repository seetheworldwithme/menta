/** Owner-only offline issuer. No signing key is imported by the product build. */
import { generateKeyPairSync, sign, randomUUID, createPublicKey } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const keyFile = resolve(root, '.localbuddy-license-keys/private.pem')
const publicFile = resolve(root, 'dsh-plugin-desktop-beta/src/license-public-key.ts')
const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'init') {
    if (existsSync(keyFile) || existsSync(publicFile)) throw new Error('Keys already exist. Restore the original private key; do not replace a released public key.')
    const keys = generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
    mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 })
    writeFileSync(keyFile, keys.privateKey, { mode: 0o600, flag: 'wx' })
    writeFileSync(publicFile, `// Verification key only. Back up the owner-only private key separately.\nexport const LICENSE_PUBLIC_KEY = ${JSON.stringify(keys.publicKey)}\n`, { flag: 'wx' })
    console.log('Created owner signing key in .localbuddy-license-keys/private.pem. Back it up securely; never distribute it.')
  } else if (command === 'issue') {
    const options = Object.fromEntries(Array.from({ length: Math.ceil(args.length / 2) }, (_, i) => [args[i * 2], args[i * 2 + 1]]))
    if (args.length % 2 || Object.keys(options).some(key => !['--device', '--days', '--start', '--key'].includes(key))) throw new Error('Invalid arguments')
    const device = options['--device'], days = Number(options['--days'])
    const startsAt = options['--start'] ? Date.parse(options['--start']) : Date.now()
    if (!/^LB1-[A-F0-9]{64}$/.test(device ?? '') || !Number.isInteger(days) || days <= 0 || days > 36500 || !Number.isSafeInteger(startsAt) || startsAt < 0) throw new Error('Provide --device LB1-… --days 30 [--start ISO-date] [--key private.pem]')
    const privateKey = readFileSync(options['--key'] ? resolve(options['--key']) : keyFile, 'utf8')
    const source = readFileSync(publicFile, 'utf8')
    const publicKey = JSON.parse(source.match(/LICENSE_PUBLIC_KEY = (".*")/)[1])
    if (createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }) !== publicKey) throw new Error('The signing key does not match this application')
    const grant = { version: 1, product: 'localbuddy', device, id: randomUUID(), startsAt, expiresAt: startsAt + days * 86_400_000 }
    const payload = Buffer.from(JSON.stringify(grant))
    console.log(`Device: ${device}\nAdds: ${days} days (stacks with remaining access)\nRedeem from: ${new Date(startsAt).toISOString()}\nRedeem before: ${new Date(grant.expiresAt).toISOString()}\n`)
    console.log(`LB1.${payload.toString('base64url')}.${sign(null, payload, privateKey).toString('base64url')}`)
  } else throw new Error('Usage: node dsh-plugin-desktop-beta/scripts/license.mjs init | issue --device LB1-… --days 30 [--start ISO-date] [--key private.pem]')
} catch (error) { console.error(error.message); process.exitCode = 1 }
