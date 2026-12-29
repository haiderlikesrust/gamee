import { timingSafeEqual } from 'node:crypto'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import type { Duplex } from 'node:stream'
import { performance } from 'node:perf_hooks'
import { WebSocketServer, type WebSocket } from './ws'
import { z } from 'zod'
import { CHAT_OFF } from '../src/lib/chat-wire'
import { CLOSED, LIMITS, matchesBody, meter, PROGRAM_PATHS, readToProgram, roomMatchSchema, TIMES, type CloseCode } from '../src/lib/rooms'
import { TRY_LIMITS } from '../src/lib/try-rooms'
import { macOf, NONCE, PROOF, proofOf } from './key'
import { createLobby, type Guest } from './lobby'

// The network around the rooms: connections of pages, and questions of our site. What happens in a room is in room.ts.

export interface ProgramOptions {
  key: string
  /** Pages of these addresses may connect. A game in its sandboxed frame has the origin "null" and never gets in. */
  origins: readonly string[]
  port: number
  host?: string
  log?: (line: string) => void
  /** Part of the time in which this program has something to do, 0 to 1. Only tests give their own. */
  busy?: () => number
}
interface Conn {
  ws: WebSocket; from: string; guest: Guest | null; born: number
  /** Has shown a good ticket at some time. */
  known: boolean
  /** When something last came from it. When it was asked for a sign of life, whether it still owes the answer, and how long that takes. */
  sign: number; asked: number; owes: boolean; ping: number
  pings: ReturnType<typeof meter>
}

const BINARY = { binary: true, compress: false } as const
/** Not measured yet: nobody becomes host because of it. */
const UNKNOWN_PING = 999
/** Above this part of its time the program takes nobody new. Fewer people who play well are better than many who all lag. */
const MOST_BUSY = 0.8
/** Largest question of our site: 50 matches. */
const QUESTION = 8192
/** How long to wait at the end until the site has asked for the last results. It asks every TIMES.askAgain. */
const LAST_WORD = 30_000
/** So long nothing at all happened in here: the program itself stood still, because its computer slept, was moved or had no memory. */
const FROZEN = 1000
/** Somebody honest shows his ticket at once. After this he makes room for the next one, when too many wait. */
const PATIENT = 1000
/** Connections from one address that are no player yet. Our own web server is not counted. */
const RAW = 60
/** Faults that are written down in full, in one minute. */
const FAULTS = 5

/** Whether the last part of x-forwarded-for can be believed: only when our own proxy is the one who talks to us. */
const NEAR = /^(::1|127\.|::ffff:127\.|10\.|::ffff:10\.|192\.168\.|::ffff:192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:172\.(1[6-9]|2\d|3[01])\.|f[cd])/
function addressOf(req: IncomingMessage): string {
  const direct = req.socket.remoteAddress ?? '', told = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim()
  return NEAR.test(direct) && told ? told : direct
}
/** With IPv6 everybody has more addresses than there are players, and the first half says whose they are. */
const homeOf = (address: string) => {
  if (!address.includes(':') || address.includes('.')) return address
  const [front = '', back] = address.toLowerCase().split('::'), a = front ? front.split(':') : [], b = back ? back.split(':') : []
  return [...a, ...Array<string>(back === undefined ? 0 : Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')
}

export type Program = Awaited<ReturnType<typeof startProgram>>
export async function startProgram({ key, origins, port, host = '127.0.0.1', log = () => {}, busy }: ProgramOptions) {
  const mac = macOf(key), allowed = new Set(origins), limits = LIMITS.program
  /** Those we listen to, and all whose connection is not closed yet. */
  const conns = new Set<Conn>(), open = new Set<Conn>()
  // Over the last seconds, so that one slow moment sends nobody away.
  let load = 0, before = performance.eventLoopUtilization()
  const count = { in: 0, out: 0, inBytes: 0, outBytes: 0, refused: 0, closed: {} as Record<number, number>, faults: 0 }
  /** What went wrong at the door since hints() was asked the last time. */
  let odd = { address: 0, old: 0, key: 0, used: 0 }
  const written = meter(FAULTS / 60, FAULTS)
  /** A fault that is there all the time must not fill the disk. */
  const fault = (what: string, e: unknown) => { count.faults++; if (written(performance.now())) log(`${what}: ${e instanceof Error ? e.stack : String(e)}`) }
  const above = (part: number) => (busy?.() ?? load) > part
  const lobby = createLobby({ mac, today: Date.now, crowded: () => above(MOST_BUSY), loaded: () => above(TRY_LIMITS.load), oops: (e) => fault('A room broke and was closed', e), odd: (what) => { odd[what]++ } })
  /**
   * The clock of all rooms. It only goes forward, and while this program stands still it stands still too. Else everybody
   * would have been silent for so long, and after ten seconds all of them would be out at once.
   */
  let still = 0, last = performance.now()
  const now = () => { const t = performance.now(); if (t - last > FROZEN) still += t - last; last = t; return t - still }
  let resting = false

  // ---- Questions of our site ------------------------------------------------------------------

  const reply = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json', 'Cache-Control': 'no-store' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  /** With a proof that this answer is ours, and that it is the one to this question. Between two servers somebody could repeat an old one. */
  const tell = (req: IncomingMessage, res: ServerResponse, body: unknown) => {
    const text = JSON.stringify(body), nonce = String(req.headers[NONCE] ?? '').slice(0, 64)
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', [PROOF]: proofOf(mac, nonce, text) }).end(text)
  }
  const asks = (req: IncomingMessage, what: string) => { const ok = same(req.headers.authorization ?? '', `Bearer ${mac(what)}`); if (!ok) odd.key++; return ok }
  /** Whatever is wrong with one match, the others still get their answer: the site throws a list away in which it cannot read one of them. */
  const readable = (m: unknown) => { const ok = m === null || roomMatchSchema.safeParse(m).success; if (!ok) fault('A match that the site could not read', 'its answer was "not known"'); return ok ? m : null }
  const lookBody = z.object({ code: z.string().max(40), game: z.string().max(64) })
  async function body(req: IncomingMessage): Promise<unknown> {
    let text = ''
    for await (const part of req) { text += String(part); if (text.length > QUESTION) return null }
    try { return JSON.parse(text) } catch { return null }
  }
  async function answer(req: IncomingMessage, res: ServerResponse) {
    const path = req.url?.split('?', 1)[0], route = `${req.method} ${path}`
    if (path === PROGRAM_PATHS.health) return reply(res, resting ? 503 : 200, resting ? 'restarting' : 'ok')
    if (route === `GET ${PROGRAM_PATHS.stats}`) {
      if (!asks(req, 'stats')) return reply(res, 401, 'no')
      // Our site asks every few seconds and says with it whether the owner has switched the chat off. So it holds in every room at once, and also after this program has started again.
      lobby.chatOff(req.url!.split('?')[1] === CHAT_OFF)
      return tell(req, res, lobby.stats(now()))
    }
    if (route === `POST ${PROGRAM_PATHS.report}`) {
      const ask = z.object({ id: z.string().max(40) }).safeParse(await body(req))
      return ask.success && asks(req, `report:${ask.data.id}`) ? tell(req, res, lobby.report(ask.data.id, now())) : reply(res, 401, 'no')
    }
    if (route === `POST ${PROGRAM_PATHS.matches}`) {
      if (!asks(req, 'matches')) return reply(res, 401, 'no')
      const ask = matchesBody.safeParse(await body(req))
      return ask.success ? tell(req, res, { matches: lobby.matches(ask.data.ids, now()).map(readable) }) : reply(res, 400, 'not a question')
    }
    if (route === `POST ${PROGRAM_PATHS.look}`) {
      const ask = lookBody.safeParse(await body(req))
      if (!ask.success || !asks(req, `look:${ask.data.code}`)) return reply(res, 401, 'no')
      return tell(req, res, lobby.look(ask.data.game, ask.data.code, now()))
    }
    reply(res, 404, 'nothing here')
  }

  // Node looks after slow ones only every 30 s when nobody says something else.
  const server = http.createServer({ headersTimeout: 10_000, requestTimeout: 10_000, connectionsCheckingInterval: 2000 }, (req, res) => { answer(req, res).catch(() => { res.destroy() }) })
  server.maxConnections = limits.people + TRY_LIMITS.people + limits.unknown + 100
  // Whoever gets at this port past the web server could take all of these.
  const raw = new Map<string, Set<Socket>>()
  server.on('connection', (socket) => {
    const from = socket.remoteAddress ?? ''
    if (NEAR.test(from)) return
    const all = raw.get(from) ?? new Set()
    if (all.size >= RAW) return socket.destroy()
    raw.set(from, all.add(socket))
    socket.once('close', () => { all.delete(socket); if (!all.size) raw.delete(from) })
  })

  // ---- Connections of pages ------------------------------------------------------------------------

  // Larger than LIMITS.frame: ws closes with 1009 before the message is complete. No compression: it costs more than it saves.
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.frame, maxFragments: 64, perMessageDeflate: false, clientTracking: false, closeTimeout: 2000 })
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const refuse = (status: string) => { count.refused++; socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`, () => socket.destroy()) }
    socket.on('error', () => socket.destroy())
    const from = homeOf(addressOf(req))
    if (req.url?.split('?', 1)[0] !== PROGRAM_PATHS.socket) return refuse('404 Not Found')
    if (!allowed.has(req.headers.origin ?? '')) { odd.address++; return refuse('403 Forbidden') }
    // Also those that are being closed: whoever sends nonsense and never hangs up still holds a connection.
    const strangers = [...open].filter((c) => !c.known)
    if (strangers.filter((c) => c.from === from).length >= limits.unknownPerAddress) return refuse('429 Too Many Requests')
    if (strangers.length >= limits.unknown) {
      // The one who has waited longest goes, or a few computers could keep everybody out.
      const oldest = strangers[0]!
      if (now() - oldest.born < PATIENT) return refuse('429 Too Many Requests')
      conns.delete(oldest); open.delete(oldest); oldest.ws.terminate()
    }
    raw.get(req.socket.remoteAddress ?? '')?.delete(req.socket)
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, from))
  })

  function shut(c: Conn, no: CloseCode) {
    c.guest = null; conns.delete(c)
    count.closed[no] = (count.closed[no] ?? 0) + 1
    c.ws.close(no, CLOSED[no].name)
    // Nobody reads any more what he still sends. The connection is cut 2 s later.
    if (no === 4008) c.ws.pause()
  }
  function connect(ws: WebSocket, from: string) {
    const c: Conn = { ws, from, guest: null, known: false, born: now(), sign: now(), asked: now(), owes: false, ping: UNKNOWN_PING, pings: meter(1, 20) }
    conns.add(c); open.add(c)
    const line = {
      text(m: object) { send(c, JSON.stringify(m)) },
      binary(b: Uint8Array) { send(c, b) },
      close(no: CloseCode) { shut(c, no) },
      behind: () => ws.bufferedAmount,
      ping: () => c.ping,
    }
    const alive = () => { c.sign = now() }
    // Too large, or not a WebSocket at all. ws closes it, and he is gone at once.
    ws.on('error', () => { if (conns.delete(c)) { c.guest?.lost(now()); c.guest = null } })
    ws.on('close', () => { open.delete(c); if (!conns.delete(c)) return; c.guest?.lost(now()); c.guest = null })
    const often = () => { if (conns.has(c) && !c.pings(now())) { c.guest?.lost(now()); shut(c, 4008) } }
    ws.on('ping', () => { alive(); often() })
    // Nobody has to answer what he was not asked.
    ws.on('pong', () => { alive(); if (c.owes) { c.ping = c.sign - c.asked; c.owes = false } else often() })
    ws.on('message', (data: Buffer, binary: boolean) => {
      if (!conns.has(c)) return
      alive(); count.in++; count.inBytes += data.length
      const { guest } = c
      if (guest && binary) return guest.binary(data, c.sign)
      const m = binary ? null : readToProgram(data.toString())
      if (guest) {
        if (!m) { guest.lost(c.sign); return shut(c, 4002) }
        if (!guest.text(m, c.sign)) { conns.delete(c); c.guest = null; ws.close(1000) }
        return
      }
      // The first message is the ticket. It never stands in the address, because addresses end up in logs.
      if (m?.t !== 'enter') return shut(c, 4002)
      ask(c)
      const got = lobby.enter(m.ticket, m.back, line, c.sign)
      if ('no' in got) return shut(c, got.no)
      c.known = true
      if (conns.has(c)) c.guest = got
    })
  }
  function send(c: Conn, data: string | Uint8Array) {
    if (c.ws.readyState !== c.ws.OPEN) return
    count.out++; count.outBytes += data.length
    if (typeof data === 'string') c.ws.send(data); else c.ws.send(data, BINARY)
  }
  function ask(c: Conn) { c.asked = now(); c.owes = true; c.ws.ping() }

  const beat = setInterval(() => { try { lobby.tick(now()) } catch (e) { fault('A fault outside of the rooms', e) } }, 5)
  const watch = setInterval(() => {
    const t = now(), sofar = performance.eventLoopUtilization()
    load += (performance.eventLoopUtilization(sofar, before).utilization - load) / 5
    before = sofar
    // Matches that can bring something come first. A quarter of the rooms of try pages a second, until there is less to do.
    if (above(MOST_BUSY)) lobby.shed(1 / 4)
    for (const c of conns) {
      if (!c.guest) { if (t - c.born > TIMES.enter) shut(c, 4000); continue }
      if (c.owes) {
        // Nobody becomes host with an answer that is still on its way.
        c.ping = Math.max(c.ping, t - c.asked)
        // His connection was gone since his last word, not since now.
        if (t - Math.max(c.asked, c.sign) >= TIMES.silent) { conns.delete(c); c.guest.lost(c.sign); c.guest = null; c.ws.terminate() }
      } else if (t - c.asked >= TIMES.ping) ask(c)
    }
  }, 1000)

  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, host, () => { server.off('error', no); ok() }) })
  // For example no more connections from the system. That is no reason to end every match.
  server.on('error', (e) => fault('The door', e))

  return {
    port: (server.address() as AddressInfo).port, lobby, count, load: () => load, fault,
    /** What the owner should look at, in plain sentences without a name or an address. Then it counts from 0 again. */
    hints(): string[] {
      const { address, old, key } = odd
      odd = { address: 0, old: 0, key: 0, used: 0 }
      return [
        address && `${address} times a page of another address was refused. ROOMS_ORIGIN has to be exactly the address of your site in the browser, with https:// and with or without www`,
        old && `${old} tickets were too old. Look whether the clocks of this computer and of the computer of the site are right`,
        key && `${key} times a ticket or a question was made with another key. If players cannot get in, type "npm run rooms:key" on the computer of the site and compare ROOMS_KEY`,
      ].filter((x) => typeof x === 'string')
    },
    /**
     * Nobody new comes in, and nothing begins. Matches that run may go on for `patience`, then they end without a winner.
     * The program waits until the site has every result, so a planned restart costs nobody a prize. The answer is how many it has not fetched.
     */
    async stop(patience = 0, hurry?: AbortSignal, lastWord = LAST_WORD): Promise<number> {
      resting = true
      lobby.rest()
      const until = now() + patience, pause = () => new Promise((r) => setTimeout(r, 50))
      while (lobby.left(now()).running && now() < until && !hurry?.aborted) await pause()
      lobby.halt(now())
      while (lobby.left(now()).running) await pause()
      for (const end = now() + lastWord; lobby.left(now()).untold && now() < end;) await pause()
      const { untold } = lobby.left(now())
      clearInterval(beat); clearInterval(watch)
      for (const c of conns) shut(c, 1012)
      server.closeAllConnections()
      await new Promise((r) => server.close(r))
      return untold
    },
  }
}

function same(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}
