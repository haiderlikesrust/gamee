import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { BRAND } from '../types'
import { get, kvGet, kvSet, run } from './db'
import { env, isAdmin } from './env'
import { fail } from './http'
import { DAY, HOUR, MINUTE } from './rate'
import { sessionSecret } from './secret'

const COOKIE = 'ploot_session'
const SESSION_MS = 7 * DAY
/** Whoever steals the session of an owner has it for less than a day, and not at all once that owner signs out. */
const ADMIN_MS = 12 * HOUR
/** Counts how often an owner signed out. A session holds the number it began with. */
const signedOut = (wallet: string) => `auth.out.${wallet}`
const outs = (wallet: string) => kvGet<number>(signedOut(wallet)) ?? 0
/** Ends every session of an owner, on every computer. Others only lose their cookie. */
export const endSessions = (wallet: string | null) => { if (isAdmin(wallet)) kvSet(signedOut(wallet!), outs(wallet!) + 1) }
const NONCE_MS = 5 * MINUTE

function bytes(text: string, length: number): Uint8Array | null {
  try {
    const out = bs58.decode(text)
    return out.length === length ? out : null
  } catch {
    return null
  }
}

export const isAddress = (text: string) => text.length <= 44 && bytes(text, 32) !== null

/** The host in the message is what stops a phishing site from replaying a signature here. goal: what else than signing in it is for. */
const signInMessage = (wallet: string, nonce: string, expiresAt: number, goal?: string) => [
  `${new URL(env().SITE_URL).host} wants you to ${goal ? 'sign this' : 'sign in'} with your Solana wallet:`,
  wallet,
  '',
  goal ?? `Signing in to ${BRAND.name} is free. It does not send a transaction or give access to your coins.`,
  '',
  `Nonce: ${nonce}`,
  `Expires: ${new Date(expiresAt).toISOString()}`,
].join('\n')

export function issueNonce(wallet: string, goal?: string): { message: string; nonce: string } {
  if (!isAddress(wallet)) fail(400, 'bad_wallet', 'That is not a Solana wallet address.')
  const nonce = randomBytes(18).toString('base64url')
  const expiresAt = Date.now() + NONCE_MS
  run('INSERT INTO nonces(nonce, wallet, expires_at) VALUES(?,?,?)', nonce, wallet, expiresAt)
  return { message: signInMessage(wallet, nonce, expiresAt, goal), nonce }
}

/** Throws unless the wallet signed exactly the message issued for this nonce. A nonce works once, pass or fail. */
export function verifySignIn(wallet: string, signature: string, nonce: string, goal?: string): void {
  const row = get<{ expires_at: number }>('DELETE FROM nonces WHERE nonce = ? AND wallet = ? RETURNING expires_at', nonce, wallet)
  if (!row || row.expires_at <= Date.now()) fail(401, 'nonce_expired', 'That sign-in request has expired or was already used. Try signing in again.')
  const key = bytes(wallet, 32)
  const sig = bytes(signature, 64)
  const message = new TextEncoder().encode(signInMessage(wallet, nonce, row.expires_at, goal))
  if (!key || !sig || !nacl.sign.detached.verify(message, sig, key)) fail(401, 'bad_signature', 'That signature does not match this wallet. Try signing in again.')
}

const mac = (payload: string) => createHmac('sha256', sessionSecret()).update(`session.v1.${payload}`).digest('base64url')

/** Set-Cookie value for a signed-in wallet. */
export function sessionCookie(wallet: string): string {
  const owner = isAdmin(wallet), lasts = owner ? ADMIN_MS : SESSION_MS
  const payload = Buffer.from(JSON.stringify({ w: wallet, e: Date.now() + lasts, ...(owner ? { n: outs(wallet) } : {}) })).toString('base64url')
  return cookie(`${payload}.${mac(payload)}`, lasts / 1000)
}

export const clearedCookie = () => cookie('', 0)

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${env().SITE_URL.startsWith('https://') ? '; Secure' : ''}`

/** The signed-in wallet, or null. Reads only the cookie, and for an owner one short line of the database, so it is safe on every request. */
export function sessionWallet(req: { headers: Pick<Headers, 'get'> }): string | null {
  const raw = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const [payload, given] = raw?.split('.') ?? []
  if (!payload || !given) return null
  const want = Buffer.from(mac(payload))
  const got = Buffer.from(given)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  const { w, e, n } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { w: string; e: number; n?: number }
  if (e <= Date.now()) return null
  // One that has no number began before this wallet was an owner, or before there were numbers.
  return !isAdmin(w) || n === outs(w) ? w : null
}
