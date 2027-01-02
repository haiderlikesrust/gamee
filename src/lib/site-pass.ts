import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto'

// The pass that the lock in front of the site gives to whoever has typed its password, see web/lock.ts.

export const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b)
/** Takes a moment on purpose, so that nobody tries many passwords on a stolen cookie. */
export function signer(right: string, secret: string) {
  const key = scryptSync(right, `ploot-lock ${secret}`, 32)
  return (what: string) => createHmac('sha256', key).update(what).digest()
}

/** Says whether a Cookie header holds a pass that is still good. Null: there is no lock. For the lock and for the program behind it. */
export function createPass(password: string | undefined, secret = '', now = Date.now, sign = password?.trim() ? signer(password.trim(), secret) : null) {
  if (!sign) return null
  return (cookies: string): boolean => {
    for (const c of cookies.split(';')) {
      const m = /^\s*ploot_lock=(\d{13})\.([\w-]{43})\s*$/.exec(c)
      if (m && Number(m[1]) > now() && same(Buffer.from(m[2]!, 'base64url'), sign(`pass ${m[1]}`))) return true
    }
    return false
  }
}
