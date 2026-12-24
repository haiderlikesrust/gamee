import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { Mac } from '../src/lib/rooms'

const hmac = (key: string, text: string) => createHmac('sha256', key).update(text).digest('base64url')

/**
 * The one key the program gets, made from the site's secret, so nobody has to think of one. It opens tickets and lets the
 * site ask questions, and it cannot be turned back into the secret. Another number makes another key.
 */
export const roomsKey = (secret: string, number = 1): string => hmac(secret, `rooms.v1.${number}`)
export const KEY_SHAPE = /^[\w-]{43}$/
/** For the program next to the site: it finds the key in a file. Nobody ever reads half of one. */
export function keepKey(file: string, key: string): void {
  if (readKey(file) === key) return
  const part = `${file}.${randomBytes(4).toString('hex')}.part`
  writeFileSync(/* turbopackIgnore: true */ part, key, { mode: 0o600 })
  renameSync(part, file)
}
export function readKey(file: string): string | null {
  const key = existsSync(/* turbopackIgnore: true */ file) ? readFileSync(/* turbopackIgnore: true */ file, 'utf8').trim() : ''
  return KEY_SHAPE.test(key) ? key : null
}
export const macOf = (key: string): Mac => (text) => hmac(key, text)

/** The site puts a new number into every question, and the answer proves that it belongs to it. No ticket has a ":" in it, so neither can stand for the other. */
export const NONCE = 'x-rooms-nonce', PROOF = 'x-rooms-proof'
export const proofOf = (mac: Mac, nonce: string, text: string) => mac(`answer:${nonce}:${text}`)
