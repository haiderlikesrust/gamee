import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { BRAND } from '../types'
import { get, run } from './db'
import { env, sessionSecret } from './env'
import { fail, siteIsLocal } from './http'
import { DAY, MINUTE } from './rate'

const COOKIE = 'coinop_session'
const SESSION_MS = 7 * DAY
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

/** The host in the message is what stops a phishing site from replaying a signature here. */
const signInMessage = (wallet: string, nonce: string, expiresAt: number) => [
  `${new URL(env().SITE_URL).host} wants you to sign in with your Solana wallet:`,
  wallet,
  '',
  `Signing in to ${BRAND.name} is free. It does not send a transaction or give access to your coins.`,
  '',
  `Nonce: ${nonce}`,
  `Expires: ${new Date(expiresAt).toISOString()}`,
].join('\n')

export function issueNonce(wallet: string): { message: string; nonce: string } {
  if (!isAddress(wallet)) fail(400, 'bad_wallet', 'That is not a Solana wallet address.')
  const nonce = randomBytes(18).toString('base64url')
  const expiresAt = Date.now() + NONCE_MS
  run('INSERT INTO nonces(nonce, wallet, expires_at) VALUES(?,?,?)', nonce, wallet, expiresAt)
  return { message: signInMessage(wallet, nonce, expiresAt), nonce }
}

/** Throws unless the wallet signed exactly the message issued for this nonce. A nonce works once, pass or fail. */
export function verifySignIn(wallet: string, signature: string, nonce: string): void {
  const row = get<{ expires_at: number }>('DELETE FROM nonces WHERE nonce = ? AND wallet = ? RETURNING expires_at', nonce, wallet)
  if (!row || row.expires_at <= Date.now()) fail(401, 'nonce_expired', 'That sign-in request has expired or was already used. Try signing in again.')
  const key = bytes(wallet, 32)
  const sig = bytes(signature, 64)
  const message = new TextEncoder().encode(signInMessage(wallet, nonce, row.expires_at))
  if (!key || !sig || !nacl.sign.detached.verify(message, sig, key)) fail(401, 'bad_signature', 'That signature does not match this wallet. Try signing in again.')
}

function mac(payload: string) {
  // Demo mode falls back to a key that is in the source code. That is fine on
  // your own machine, but on a public address anyone could sign in as anyone.
  if (!env().SESSION_SECRET && !siteIsLocal()) throw new Error('SESSION_SECRET is not set. Coinop needs 32 or more random characters there before it can run on a public address.')
  return createHmac('sha256', sessionSecret()).update(`session.v1.${payload}`).digest('base64url')
}

/** Set-Cookie value for a signed-in wallet. */
export function sessionCookie(wallet: string): string {
  const payload = Buffer.from(JSON.stringify({ w: wallet, e: Date.now() + SESSION_MS })).toString('base64url')
  return cookie(`${payload}.${mac(payload)}`, SESSION_MS / 1000)
}

export const clearedCookie = () => cookie('', 0)

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${env().SITE_URL.startsWith('https://') ? '; Secure' : ''}`

/** The signed-in wallet, or null. Reads only the cookie, so it is safe on every request. */
export function sessionWallet(req: { headers: Pick<Headers, 'get'> }): string | null {
  const raw = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const [payload, given] = raw?.split('.') ?? []
  if (!payload || !given) return null
  const want = Buffer.from(mac(payload))
  const got = Buffer.from(given)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  const { w, e } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { w: string; e: number }
  return e > Date.now() ? w : null
}
