import http, { type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { createGunzip } from 'node:zlib'
import { addressIn } from '../src/lib/address'
import { SHARE_HEADER } from '../src/lib/share'
import type { Files } from './files'
import { createLine, Full, kindOf, type Back, type Kind, type Seat } from './line'
import { createLock, type LockOptions } from './lock'
import { createShared, DIFFER, handOut, readsGzip, type Copy, type Shared } from './shared'

// The front of the site. Everybody comes in here, and most of what they want is here already: files in files.ts, pages that look
// the same to everybody in shared.ts. The rest goes on to one of the programs behind it, in the order of line.ts. The front
// knows nothing about coins, wallets or money, and it never answers a question that changes something.

/** at: where it listens, only for this computer. */
export interface Place extends Back { port: number; /** When it last answered anything. */ heard?: number }
export interface FrontOptions {
  files: Files | null
  backs: readonly Place[]
  shared?: Shared
  /** null: it can answer. Otherwise one word for whoever asks /api/health. */
  notReady: () => string | null
  log?: (line: string) => void
  patience?: Record<Kind, number>
  sendingMost?: number
  /** Nobody comes in without this password, see lock.ts. Empty: everybody does. */
  lock?: { password?: string } & Pick<LockOptions, 'secret' | 'secure' | 'now'>
}

/** Belongs to one connection and not to the question. */
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'expect'])
/**
 * All that a program hears with a question whose answer others may get too. Next knows more words that change an answer: with
 * "x-middleware-prefetch" it says {} instead of any page, and then everybody would get that.
 */
const PLAIN = new Set<string>(['host', 'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-port', 'x-real-ip', 'user-agent', 'accept', 'accept-language', 'cookie', 'referer', 'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site', ...DIFFER])
const LARGEST_COPY = 12 * 2 ** 20
/** Nobody works that long on one answer. */
const TOO_LONG = 5 * 60_000
/** The proxy before us keeps connections for 90 s. Ours stay a little longer, so that it never writes into one that has just closed. */
const KEEP = 95_000
/** Somebody who begins a run or a match. For the site he plays for TIMES.recent (lib/rooms.ts), and here a little longer. */
const PLAYS = /^\/api\/games\/[^/]+\/(run|rooms)$/, GAME = /^\/api\/games\/[^/]+$/
export const PLAYS_FOR = 11 * 60_000
/** The most that one question may bring: a picture as large as api/upload takes it, and far less everywhere else. And the most for all that still send or wait in line. */
const MB = 2 ** 20, mostFor = (at: string) => (at === '/api/upload' ? 4 * MB + 64 * 1024 : MB), SENDING_MOST = 128 * MB
/** So much of an answer waits here for somebody who reads slowly. */
const HOLDS = MB / 4

const without = (h: IncomingHttpHeaders) => Object.fromEntries(Object.entries(h).filter(([k, v]) => v !== undefined && !HOP.has(k))) as http.OutgoingHttpHeaders

const WAIT = 5
const waitPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="${WAIT}"><meta name="robots" content="noindex"><title>Many people are here right now</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;box-sizing:border-box;text-align:center;font:18px/1.5 ui-rounded,system-ui,sans-serif;background:#f3f5f8;color:#1b1e25}h1{font-size:clamp(30px,8vw,48px);line-height:1.05;letter-spacing:-.02em;margin:0 0 14px}p{margin:0;color:#565d6b}@media(prefers-color-scheme:dark){body{background:#121419;color:#f2f4f8}p{color:#a7afbf}}</style></head>
<body><main><h1>Many people are here right now</h1><p>This page opens by itself in a moment. You do not have to do anything.</p></main></body></html>`

/** Somebody sends more than anybody here takes. */
class TooLarge extends Error {}

export function createFront({ files, backs, shared = createShared(), notReady, log = console.error, patience, sendingMost = SENDING_MOST, lock }: FrontOptions) {
  // The line alone decides how many ask at once. With a limit here too, some would wait a second time and nobody would know.
  const line = createLine(backs, patience), agent = new http.Agent({ keepAlive: true, maxSockets: Infinity, maxFreeSockets: 64, keepAliveMsecs: 5000 })
  const open = new Set<ServerResponse>()
  let closing = false
  /** Addresses that play right now, and until when that counts. The page says how many others play, and never means the one who asks. */
  const playing = new Map<string, number>()
  const addressOf = (req: IncomingMessage) => addressIn(String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? ''))
  const stopped = createLock(lock?.password, { ...lock, addressOf })
  function plays(req: IncomingMessage) {
    playing.delete(addressOf(req))
    playing.set(addressOf(req), Date.now() + PLAYS_FOR)
    for (const [who, until] of playing) { if (until > Date.now() && playing.size < 50_000) break; playing.delete(who) }
  }

  function full(req: IncomingMessage, res: ServerResponse) {
    if (res.headersSent || res.destroyed) return void res.destroy()
    const page = req.method === 'GET' && !req.url!.startsWith('/api/') && !req.headers.rsc && /text\/html/.test(req.headers.accept ?? '')
    const body = page ? waitPage : JSON.stringify({ error: 'Many people are here right now. Try again in a moment.', code: 'busy' })
    res.writeHead(503, { 'Content-Type': page ? 'text/html; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'Retry-After': String(WAIT), 'Content-Length': Buffer.byteLength(body), ...(page && { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'" }) })
    res.end(body)
  }

  /** Everybody who still sends or waits in line with what he has sent. */
  const sent = new Map<IncomingMessage, { size: number; stop: () => void }>()
  let held = 0
  /**
   * Reads what somebody sends to its end, before he stands in line. Otherwise a few dozen who send one letter a minute would
   * have all the places. When it is too much for all of them together, whoever has sent the most has to come again. A play or
   * a trade is a few letters, so it is never one of those.
   */
  function received(req: IncomingMessage, most: number): Promise<{ body: Buffer; stopped: AbortSignal; free: () => void }> {
    const stopped = new AbortController(), me = { size: 0, stop: () => { free(); stopped.abort() } }
    const free = () => { if (sent.delete(req)) held -= me.size }
    sent.set(req, me)
    return new Promise((ok, no) => {
      const parts: Buffer[] = []
      // The rest still comes in and is forgotten. A browser that is cut off in the middle shows an error of its own and not ours.
      const over = (e: Error) => { free(); parts.length = 0; no(e) }
      stopped.signal.addEventListener('abort', () => over(new Full('too much at once')))
      req.on('data', (p: Buffer) => {
        if (!sent.has(req)) return
        me.size += p.length; held += p.length; parts.push(p)
        if (me.size > most) return over(new TooLarge(`That is too large. The limit is ${Math.floor(most / MB)} MB.`))
        while (held > sendingMost) [...sent.values()].reduce((a, b) => (b.size > a.size ? b : a)).stop()
      }).on('end', () => ok({ body: Buffer.concat(parts), stopped: stopped.signal, free }))
        .on('error', over).on('close', () => { if (!req.complete) over(new Error('gone')) })
      if (Number(req.headers['content-length'] ?? 0) > most) over(new TooLarge(`That is too large. The limit is ${Math.floor(most / MB)} MB.`))
    })
  }

  /** Asks one program. told: the head of its answer. Rejects when there was none. */
  function put(b: Place, req: { method: string; url: string; headers: http.OutgoingHttpHeaders }, body: Buffer | null, signal: AbortSignal | undefined): Promise<IncomingMessage> {
    return new Promise((ok, no) => {
      const out = http.request({ host: '127.0.0.1', port: b.port, method: req.method, path: req.url, headers: req.headers, agent, signal, timeout: TOO_LONG }, (r) => { b.heard = Date.now(); ok(r) })
      out.on('error', no).on('timeout', () => out.destroy(new Error('timeout')))
      if (body?.length) out.end(body); else out.end()
    })
  }

  /** What the program behind us gets to see. It counts people by the last address in x-forwarded-for, which only the proxy before us writes. */
  function headersFor(req: IncomingMessage, forAll: boolean): http.OutgoingHttpHeaders {
    const h = without(req.headers)
    // Said anew for what is really sent on. A program that waits for more takes the question of the next person for it.
    delete h['content-length']
    h['x-forwarded-for'] ??= req.socket.remoteAddress ?? ''
    if (!forAll) return h
    // A copy is packed once, in the way everybody can read. And it must not be "nothing new", because it is for others too.
    for (const k of Object.keys(h)) if (!PLAIN.has(k)) delete h[k]
    return { ...h, 'accept-encoding': 'gzip' }
  }

  const give = (res: ServerResponse, c: Copy, headers: IncomingHttpHeaders) => {
    if (res.destroyed) return
    const o = handOut(c, headers)
    res.writeHead(o.status, o.headers)
    res.end(o.body ?? undefined)
  }

  /** Reads an answer to its end. */
  const whole = async (r: IncomingMessage) => { const parts: Buffer[] = []; let n = 0; for await (const p of r) { n += (p as Buffer).length; if (n > LARGEST_COPY) throw new Error('too large'); parts.push(p as Buffer) } return Buffer.concat(parts) }

  /** A question that changes nothing is asked again when its program went away before it said a word. Give the place back when the answer is read. */
  async function look(req: IncomingMessage, kind: Kind, headers = headersFor(req, true), gone?: AbortSignal): Promise<{ seat: Seat; r: IncomingMessage }> {
    for (let tries = 0; ; tries++) {
      const seat = await line.enter(kind, gone, addressOf(req))
      try { return { seat, r: await put(seat.back as Place, { method: req.method!, url: req.url!, headers }, null, gone) } } catch (e) {
        seat.leave()
        if (tries >= 2 || gone?.aborted) throw e
        await new Promise((ok) => setTimeout(ok, 200))
      }
    }
  }

  /**
   * Asks a program once for everybody who waits for the same. res: who asked first. He gets the answer in any case, also when
   * nobody else can have it. Without him it is made anew for the next ones.
   */
  async function make(req: IncomingMessage, res: ServerResponse | null, key: string, kind: Kind): Promise<Copy | null> {
    const say = shared.begin(key), asked = { method: 'GET', url: req.url!, headers: req.headers }
    let copy: Copy | null = null
    try {
      const { seat, r } = await look(req, kind)
      try {
        const ok = shared.judge(req.url!, r.statusCode!, r.headers)
        if (ok) copy = shared.keep(asked, r.statusCode!, r.headers, await whole(r), ok)
        else {
          if (r.statusCode! < 500) shared.forget(key)
          // The others need not wait until the last byte of something they cannot have.
          say(null)
          const last = r.statusCode! >= 500 ? shared.inNeed(key, req.headers) : null
          if (res && !last) await pass(r, res, seat, req.headers); else r.resume()
          if (res && last) give(res, last, req.headers)
        }
      } finally { seat.leave() }
      return copy
    } finally { say(copy) }
  }

  /** Passes an answer on while it arrives. Whoever reads slowly keeps nobody out: the place is free again when the program is done, or when it would have to wait for him. */
  function pass(r: IncomingMessage, res: ServerResponse, seat: Seat, asker: IncomingHttpHeaders): Promise<void> {
    return new Promise((done) => {
      const h = without(r.headers)
      delete h[SHARE_HEADER]
      if (res.destroyed) { r.destroy(); return done() }
      let from: NodeJS.ReadableStream = r
      // It was asked for in the way that a copy is packed, and he cannot read that.
      if (h['content-encoding'] === 'gzip' && !readsGzip(asker)) {
        delete h['content-encoding']; delete h['content-length']
        from = r.pipe(createGunzip()).on('error', () => res.destroy())
      }
      res.writeHead(r.statusCode!, h)
      from.on('data', (p: Buffer) => { if (!res.write(p) && res.writableLength > HOLDS) { seat.leave(); from.pause(); res.once('drain', () => from.resume()) } })
        .on('end', () => { seat.leave(); res.end() })
      r.on('error', () => res.destroy())
      res.on('close', () => { if (!r.complete) r.destroy(); done() })
    })
  }

  /** Only for this person. */
  async function own(req: IncomingMessage, res: ServerResponse, kind: Kind, at: string) {
    const gone = new AbortController(), { signal } = gone
    res.on('close', () => { if (!res.writableFinished) gone.abort() })
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const { seat, r } = await look(req, kind, headersFor(req, false), signal)
        try { return await pass(r, res, seat, req.headers) } finally { seat.leave() }
      }
      const { body, stopped, free } = await received(req, mostFor(at))
      try {
        for (let tries = 0; ; tries++) {
          let seat: Seat
          try { seat = await line.enter(kind, AbortSignal.any([signal, stopped]), addressOf(req)) } catch (e) { throw stopped.aborted ? new Full('too much at once') : e }
          // Something that changes the books is never sent twice. When nobody opens at all, nothing was sent, and he waits until the program is there again.
          try { return await pass(await put(seat.back as Place, { method: req.method!, url: req.url!, headers: headersFor(req, false) }, body, signal), res, seat, req.headers) } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ECONNREFUSED' || tries >= 5) throw e
          } finally { seat.leave() }
          await new Promise((ok) => setTimeout(ok, 200 * (tries + 1)))
        }
      } finally { free() }
    } catch (e) { if (!signal.aborted) throw e }
  }

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const url = req.url ?? '/', [at, query] = [url.split('?', 1)[0]!, url.includes('?') ? url.slice(url.indexOf('?')) : '']
    if (at === '/api/health') {
      const why = closing ? 'closing' : notReady(), body = JSON.stringify(why ? { ready: false, why } : { ready: true })
      res.writeHead(why ? 503 : 200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': body.length }).end(body)
      return
    }
    if (stopped && await stopped(req, res, at)) return
    if (files?.serve(req, res, at, query)) return
    const kind = kindOf(req.method ?? 'GET', at), asked = { method: req.method, url, headers: req.headers }, key = kind === 'heavy' ? null : shared.keyOf(asked)
    if (kind === 'write' && PLAYS.test(at)) plays(req)
    if (key === null || (GAME.test(at) && (playing.get(addressOf(req)) ?? 0) > Date.now())) return own(req, res, kind, at)
    const known = shared.find(key, req.headers)
    if (known) {
      give(res, known.copy, req.headers)
      if (known.old && !shared.coming(key)) make(req, null, key, kind).catch(() => { /* The old one stays, and the next person tries again. */ })
      return
    }
    if (!shared.maybe(url, req.headers)) return own(req, res, kind, at)
    try {
      const waits = shared.coming(key), made = waits ? await waits : await make(req, res, key, kind), copy = made ?? (waits ? shared.inNeed(key, req.headers) : null)
      // Only the first answer says which cookie makes a difference, and his can be another one than that of whoever asked first.
      if (waits && made && made.key !== shared.keyOf(asked)) return answer(req, res)
      if (copy && !res.headersSent) return give(res, copy, req.headers)
      // Somebody else has asked the same and got something that is only his.
      if (!copy && !res.headersSent && !res.destroyed) return own(req, res, kind, at)
    } catch (e) {
      const last = shared.inNeed(key, req.headers)
      if (last && !res.headersSent) return give(res, last, req.headers)
      throw e
    }
  }

  const server = http.createServer((req, res) => {
    open.add(res)
    res.on('close', () => open.delete(res))
    if (closing) res.setHeader('Connection', 'close')
    answer(req, res).catch((e: unknown) => {
      if (e instanceof TooLarge && !res.headersSent && !res.destroyed) {
        res.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error: e.message, code: 'too_large' }))
        return
      }
      if (!(e instanceof Full) && !res.destroyed) log(`[web] ${req.method} ${(req.url ?? '').split('?')[0]}: ${(e as Error).message}`)
      full(req, res)
    })
  })
  server.keepAliveTimeout = KEEP
  // A launch waits in line, and a phone on a bad line sends slowly.
  server.requestTimeout = TOO_LONG
  server.headersTimeout = KEEP + 5000
  server.on('upgrade', (_, socket: Socket) => socket.destroy())
  server.on('clientError', (e: NodeJS.ErrnoException, socket) => { if (e.code === 'ECONNRESET' || !socket.writable) socket.destroy(); else socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n') })

  return {
    server, line, shared,
    get port() { return (server.address() as AddressInfo).port },
    /** Like closeGently() in ready.ts, and for the same reasons: no connection is closed that the proxy may still use. */
    async leave({ serving = 5000, proxyKeeps = KEEP } = {}) {
      closing = true
      for (const r of open) if (!r.headersSent) r.setHeader('Connection', 'close')
      const from = Date.now(), count = () => new Promise<number>((ok) => { server.getConnections((_, n) => ok(n ?? 0)) })
      while (Date.now() - from < serving || (Date.now() - from < proxyKeeps && await count() > 0)) await new Promise((ok) => setTimeout(ok, 100))
      server.close()
      server.closeIdleConnections()
      agent.destroy()
    },
  }
}
export type Front = ReturnType<typeof createFront>
