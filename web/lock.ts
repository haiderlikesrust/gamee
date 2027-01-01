import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

// The lock in front of the whole site. It is on while SITE_PASSWORD has a value, and off when it is empty or gone.
// Whoever types the password gets a cookie for 30 days. Another password makes every cookie worthless at once.

const COOKIE = 'ploot_lock', DOOR = '/unlock', DAYS = 30, DAY = 86_400_000
/** So many wrong passwords in this time from one address, then it has to wait. */
const WRONG_MOST = 10, WRONG_FOR = 15 * 60_000
/** A password and an address fit in here many times. */
const BODY_MOST = 8 * 1024

/**
 * What stays open. A coin on the chain points to /m/<coin> and its picture for good, and pump.fun and wallets may read them only
 * once. A game runs in a frame that has no cookies, so its files come without one, but its first page, index.html, does not.
 * Every part has to begin with a letter or a number: "/m/../admin" is the admin page for the program behind us.
 */
const OPEN = [/^\/m\/[1-9A-HJ-NP-Za-km-z]{32,44}$/, /^\/(api\/)?uploads\/[\w-]+\.\w+$/, /^\/brand\/empty\.png$/, /^\/(engine|game-assets|api\/play)(\/[\w@+~-][\w.@+~-]*)+$/]
const isOpen = (at: string) => OPEN.some((o) => o.test(at)) && !/\/index\.html$/i.test(at)

const safe = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Only a place on this site. A browser reads "//other.com" and "/\other.com" as another one. */
const placeOn = (to: string) => (/^\/(?![/\\])[\x21-\x7e]*$/.test(to) && to.length < 2000 && !to.startsWith(DOOR) ? to : '/')

const LOGO = '<svg width="172" height="75" viewBox="0 0 311 135" role="img" aria-label="Ploot"><g fill="none" stroke="currentColor" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"><path d="M12 65V123"/><circle cx="37" cy="65" r="25"/><path d="M91 12V90"/><path d="M279 18V73Q279 90 296 90H299"/><path d="M267 41H299"/></g><circle cx="143" cy="65" r="36" fill="#ffcf4a"/><circle cx="154" cy="68" r="15.5" fill="#2e2200"/><circle cx="218" cy="65" r="36" fill="#ffcf4a"/><circle cx="229" cy="68" r="15.5" fill="#2e2200"/></svg>'
const pageOf = (to: string, wrong: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Ploot is locked</title>
<style>:root{color-scheme:light dark;--bg:#f3f5f8;--card:#fff;--ink:#17191f;--ink2:#505866;--line:#8b94a3;--bad:#b3261e}@media(prefers-color-scheme:dark){:root{--bg:#121419;--card:#1b1e25;--ink:#f1f3f6;--ink2:#aeb6c3;--line:#727b8a;--bad:#ff9c92}}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;font:18px/1.5 ui-rounded,system-ui,sans-serif;background:var(--bg);color:var(--ink)}main{width:min(380px,calc(100vw - 48px))}h1{font-size:34px;line-height:1.1;letter-spacing:-.02em;margin:28px 0 8px}p{margin:0 0 24px;color:var(--ink2)}label{display:block;font-weight:600;font-size:16px;margin-bottom:6px}input,button{width:100%;height:52px;border-radius:14px;font:inherit}input{border:1.5px solid var(--line);background:var(--card);color:var(--ink);padding:0 16px}button{margin-top:12px;border:0;background:#ffcf4a;color:#17191f;font-weight:700;cursor:pointer}input:focus-visible,button:focus-visible{outline:3px solid var(--ink);outline-offset:2px}.bad{color:var(--bad);margin:8px 0 0;font-size:16px}</style></head>
<body><main>${LOGO}<h1>Not open yet</h1><p>Ploot is locked for now. With the password you can come in.</p>
<form method="post" action="${DOOR}"><input type="hidden" name="to" value="${safe(to)}"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus${wrong ? ' aria-describedby="e" aria-invalid="true"' : ''}>${wrong ? `<p class="bad" id="e" role="alert">${safe(wrong)}</p>` : ''}<button>Open</button></form></main></body></html>`

export interface LockOptions {
  /** Makes cookies that nobody can work out from the password alone. */
  secret?: string
  /** The site runs on https, so the cookie never goes over anything else. */
  secure?: boolean
  addressOf: (req: IncomingMessage) => string
  now?: () => number
}

/** password: null or empty is no lock. The answer says whether somebody was stopped here; then he has his answer already. */
export function createLock(password: string | undefined, { secret = '', secure = false, addressOf, now = Date.now }: LockOptions) {
  const right = password?.trim()
  if (!right) return null
  const key = scryptSync(right, `ploot-lock ${secret}`, 32), sign = (what: string) => createHmac('sha256', key).update(what).digest()
  const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b)
  const tries = new Map<string, { wrong: number; until: number }>()

  function hasPass(req: IncomingMessage): boolean {
    for (const c of (req.headers.cookie ?? '').split(';')) {
      const m = /^\s*ploot_lock=(\d{13})\.([\w-]{43})\s*$/.exec(c)
      if (m && Number(m[1]) > now() && same(Buffer.from(m[2]!, 'base64url'), sign(`pass ${m[1]}`))) return true
    }
    return false
  }

  function say(res: ServerResponse, status: number, page: boolean, body: string, more: Record<string, string> = {}) {
    res.writeHead(status, {
      'Content-Type': page ? 'text/html; charset=utf-8' : 'application/json', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
      ...(page && { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'" }), ...more,
    }).end(body)
  }

  /** null: more than anybody types. */
  async function read(req: IncomingMessage): Promise<URLSearchParams | null> {
    const parts: Buffer[] = []; let n = 0
    for await (const p of req) { n += (p as Buffer).length; if (n <= BODY_MOST) parts.push(p as Buffer); else parts.length = 0 }
    return n > BODY_MOST ? null : new URLSearchParams(Buffer.concat(parts).toString('utf8'))
  }

  async function door(req: IncomingMessage, res: ServerResponse) {
    const form = await read(req), to = placeOn(form?.get('to') ?? '/'), who = addressOf(req), t = now()
    for (const [a, v] of tries) if (v.until <= t) tries.delete(a)
    const mine = tries.get(who) ?? { wrong: 0, until: t + WRONG_FOR }
    if (mine.wrong >= WRONG_MOST) return say(res, 429, true, pageOf(to, 'Too many wrong passwords. Try again in 15 minutes.'), { 'Retry-After': String(Math.ceil((mine.until - t) / 1000)) })
    if (!same(sign(`typed ${(form?.get('password') ?? '').trim()}`), sign(`typed ${right}`))) {
      tries.set(who, { wrong: mine.wrong + 1, until: mine.until })
      return say(res, 401, true, pageOf(to, 'That is not the password.'))
    }
    tries.delete(who)
    const until = String(t + DAYS * DAY)
    res.writeHead(303, { Location: to, 'Cache-Control': 'no-store', 'Content-Length': 0, 'Set-Cookie': `${COOKIE}=${until}.${sign(`pass ${until}`).toString('base64url')}; Path=/; Max-Age=${DAYS * DAY / 1000}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}` }).end()
  }

  return async function stopped(req: IncomingMessage, res: ServerResponse, at: string): Promise<boolean> {
    // The health check in our own container. Whoever comes from outside comes through the proxy, which always says for whom it asks.
    if (!req.headers['x-forwarded-for'] && /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress ?? '')) return false
    const look = req.method === 'GET' || req.method === 'HEAD'
    if (at === DOOR) {
      if (req.method === 'POST') await door(req, res)
      else if (hasPass(req)) res.writeHead(303, { Location: '/', 'Cache-Control': 'no-store', 'Content-Length': 0 }).end()
      else say(res, 401, true, pageOf('/', ''))
      return true
    }
    if (hasPass(req) || (look && isOpen(at))) return false
    const page = look && !at.startsWith('/api/') && !req.headers.rsc && /text\/html/.test(req.headers.accept ?? 'text/html')
    say(res, 401, page, page ? pageOf(placeOn(req.url ?? '/'), '') : JSON.stringify({ error: 'Ploot is locked right now. Load the page again and type the password.', code: 'locked' }))
    return true
  }
}
export type Lock = ReturnType<typeof createLock>
