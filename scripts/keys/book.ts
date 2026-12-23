import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

// A file with keys that only a password opens. Nothing but Node is needed to read it: scrypt makes a key from the
// password, AES-256-GCM locks the text and notices every changed byte.

export interface Entry { name: string; mint: string | null; address: string; key: string }
export interface Book { made: string; entries: Entry[] }

/** Every try takes 128 MB of memory and a good part of a second, so guessing a password of some length takes for ever. */
const COST = { N: 2 ** 17, r: 8, p: 1 }
const FORMAT = 'coinop-keys'
export const MIN_PASSWORD = 12

interface Sealed { format: string; version: 1; howto: string; scrypt: typeof COST; salt: string; iv: string; tag: string; locked: string }
const keyOf = (password: string, salt: Buffer, { N, r, p }: typeof COST) => scryptSync(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r })
/** What is not locked is checked too. */
const outside = ({ format, version, scrypt, salt }: Pick<Sealed, 'format' | 'version' | 'scrypt' | 'salt'>) => Buffer.from(JSON.stringify([format, version, scrypt.N, scrypt.r, scrypt.p, salt]))

export function seal(book: Book, password: string, cost = COST): string {
  if (password.length < MIN_PASSWORD) throw new Error(`Use a password of at least ${MIN_PASSWORD} characters. Four or five random words are good.`)
  const [salt, iv] = [randomBytes(16), randomBytes(12)]
  const head = { format: FORMAT, version: 1 as const, scrypt: cost, salt: salt.toString('base64') }
  const c = createCipheriv('aes-256-gcm', keyOf(password, salt, cost), iv)
  c.setAAD(outside(head))
  const locked = Buffer.concat([c.update(JSON.stringify(book), 'utf8'), c.final()])
  const file: Sealed = { ...head, howto: 'Open with: npm run keys -- open <this file>. Locked with AES-256-GCM, the key is scrypt(password, salt).', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), locked: locked.toString('base64') }
  return `${JSON.stringify(file, null, 1)}\n`
}

export function unseal(text: string, password: string): Book {
  let f: Sealed
  try { f = JSON.parse(text) as Sealed } catch { throw new Error('This is not a file with keys from this command.') }
  if (f?.format !== FORMAT || f.version !== 1) throw new Error('This is not a file with keys from this command.')
  // A file from somebody else must not be able to eat all the memory of this computer.
  if (!Number.isInteger(f.scrypt?.N) || f.scrypt.N > 2 ** 20 || f.scrypt.r !== 8 || f.scrypt.p !== 1) throw new Error('This file is damaged.')
  try {
    const d = createDecipheriv('aes-256-gcm', keyOf(password, Buffer.from(f.salt, 'base64'), f.scrypt), Buffer.from(f.iv, 'base64'), { authTagLength: 16 })
    d.setAAD(outside(f))
    d.setAuthTag(Buffer.from(f.tag, 'base64'))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.locked, 'base64')), d.final()]).toString('utf8')) as Book
  } catch {
    // Which of the two it is cannot be told apart, and the reason must not carry anything from inside.
    throw new Error('The password is wrong, or the file is damaged.')
  }
}
