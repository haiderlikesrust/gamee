import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { askLook, askMatches, askStats, socketUrl } from '../rooms/ask'
import { factsOf, pretendSite, type JoinOptions } from '../rooms/kit/bench'
import { last, race } from '../rooms/kit/games'
import { createPlayer, type Player } from '../rooms/kit/player'
import { realTime } from '../rooms/kit/time'
import { toProgram } from '../rooms/kit/wire'
import { macOf, roomsKey } from '../rooms/key'
import { startProgram, type Program } from '../rooms/server'
import { Socket, type WebSocket } from '../rooms/ws'
import { LIMITS, type Facts, type Ticket } from '../src/lib/rooms'
import { freePort } from './port'

// The door of the program, for somebody who wants to keep the others out, and what its owner hears about it. Also a
// program that stands still, and answers that somebody between the two servers has changed.

// rooms-program and rooms-key run at the same time on the three ports before this one.
const PORT = await freePort(), ORIGIN = 'https://site.example', KEY = roomsKey('only for tests'), mac = macOf(KEY)
const at = (port = PORT) => ({ url: `http://127.0.0.1:${port}`, mac })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(what: () => boolean, most = 15_000) { for (const end = Date.now() + most; !what();) { if (Date.now() > end) throw new Error('It never happened'); await wait(10) } }

const undo: (() => unknown)[] = []
afterEach(async () => { for (const f of undo.splice(0).reverse()) await f() })
async function program(): Promise<Program & { lines: string[] }> {
  const lines: string[] = [], p = await startProgram({ key: KEY, origins: [ORIGIN], port: PORT, log: (l) => { lines.push(l) } }), { stop } = p
  let stopped = false
  p.stop = async (...a) => { if (stopped) return 0; stopped = true; return stop(...a) }
  undo.push(() => p.stop(0, undefined, 0))
  return Object.assign(p, { lines })
}
const site = pretendSite(mac, Date.now, Date.now() & 0xffff)
const signed = (o: Partial<Ticket> = {}, facts: Facts = factsOf('race')) => site.seal(site.ticket(facts, o))
interface Raw { ws: WebSocket; texts: any[]; closed: number | null; opened: boolean; error: string }
async function raw(from = '9.9.9.9', origin = ORIGIN): Promise<Raw> {
  const ws = new Socket(`ws://127.0.0.1:${PORT}/rooms`, { origin, perMessageDeflate: false, headers: { 'x-forwarded-for': from } }), c: Raw = { ws, texts: [], closed: null, opened: false, error: '' }
  undo.push(() => ws.terminate())
  ws.on('message', (d, binary) => { if (!binary) c.texts.push(JSON.parse(d.toString())) })
  await new Promise<void>((ok) => { ws.on('open', () => { c.opened = true; ok() }); ws.on('error', (e) => { c.error = e.message; ok() }); ws.on('close', (code) => { c.closed = code; ok() }) })
  return c
}
async function inside(ticket: string, from?: string): Promise<Raw> {
  const c = await raw(from); c.ws.send(JSON.stringify({ t: 'enter', ticket })); await until(() => c.texts.some((m) => m.t === 'load') || c.closed !== null)
  c.ws.send(JSON.stringify({ t: 'ready', load: 1 })); return c
}
/** A connection that keeps to no rule: it reads nothing, answers nothing and never hangs up. */
async function rude(from: string, first?: string): Promise<{ s: net.Socket; status: string; gone: boolean }> {
  const s = net.connect(PORT, '127.0.0.1'), c = { s, status: '', gone: false }; undo.push(() => s.destroy()); s.on('error', () => {}); s.on('close', () => { c.gone = true })
  s.write(`GET /rooms HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nX-Forwarded-For: ${from}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`)
  await new Promise<void>((ok) => { s.once('data', (d) => { c.status = String(d).split(' ')[1]!; ok() }); s.once('close', () => ok()) })
  if (first !== undefined && c.status === '101') { const t = Buffer.from(first); s.write(Buffer.concat([Buffer.from([0x81, 0x80 | t.length, 0, 0, 0, 0]), t])) }
  return c
}
function player(o: JoinOptions = {}): Player {
  const facts = o.facts ?? factsOf(o.kind ?? 'race'), p = o.p ?? `person-${site.word(16)}`
  const me = createPlayer({ loads: 50, game: race(), ...o, time: realTime, connect: toProgram(socketUrl(at().url), ORIGIN, realTime, { ping: 0 }, Math.random() * 1e9), ticket: (room) => signed({ p, room, met: o.met ?? 'open' }, facts) })
  me.enter(o.room ?? null); undo.push(() => me.close()); return me
}

describe('Keeping others out', () => {
  it('connections that say nonsense and never hang up still count, until they are cut 2 s later', async () => {
    const p = await program(), all: Awaited<ReturnType<typeof rude>>[] = []
    for (let i = 0; i < 60; i++) all.push(await rude('6.6.6.6', '{"t":"start"}'))
    expect(p.count.closed[4002]).toBe(LIMITS.program.unknownPerAddress); expect(all.filter((c) => c.status === '101')).toHaveLength(LIMITS.program.unknownPerAddress); expect(all.filter((c) => c.status === '429')).toHaveLength(40)
    await until(() => all.every((c) => c.gone), 5000); expect((await raw('6.6.6.6')).opened).toBe(true)
  })
  it('ten computers that hold every place at the door do not keep the next person out', async () => {
    await program(); const all: Awaited<ReturnType<typeof rude>>[] = []
    for (let i = 0; i < LIMITS.program.unknown; i++) all.push(await rude(`6.6.6.${i % 10}`))
    expect(all.every((c) => c.status === '101')).toBe(true); await wait(1100)
    for (let i = 0; i < 5; i++) expect((await inside(signed(), `7.7.7.${i}`)).closed).toBeNull()
    // The one who had waited longest made room.
    expect(all[0]!.gone).toBe(true); expect(all.slice(5).some((c) => c.gone)).toBe(false)
  })
  it('all addresses of one IPv6 connection are one', async () => {
    await program(); const all = await Promise.all(Array.from({ length: 30 }, (_, i) => raw(`2001:db8:1:${i % 2 ? '2' : '0002'}:${i.toString(16)}::${i + 1}`)))
    expect(all.filter((c) => c.opened)).toHaveLength(LIMITS.program.unknownPerAddress)
    expect((await raw('2001:db8:1:3::1')).opened).toBe(true); expect((await raw('2001:db8::1')).opened).toBe(true)
  })
  it('a flood of answers nobody asked for ends the connection, and what comes after that is not read', async () => {
    const p = await program(), c = await inside(signed({ met: 'link' })), s = (c.ws as unknown as { _socket: net.Socket })._socket, pong = Buffer.from([0x8a, 0x80, 0, 0, 0, 0])
    await wait(200); expect(c.closed).toBeNull(); s.write(Buffer.concat(Array(200).fill(pong) as Buffer[])); await until(() => p.count.closed[4008] === 1); expect(p.lobby.size().people).toBe(0)
  })
  it('a question that comes one letter at a time is cut after ten seconds', async () => {
    await program(); const s = net.connect(PORT, '127.0.0.1'); undo.push(() => s.destroy()); s.on('error', () => {}); let gone = false; s.on('close', () => { gone = true }); s.resume()
    s.write('POST /rooms/matches HTTP/1.1\r\nHost: x\r\n'); const t = Date.now(), drip = setInterval(() => { if (!gone) s.write('x') }, 500); undo.push(() => clearInterval(drip))
    await until(() => gone, 16_000); expect(Date.now() - t).toBeGreaterThan(9000)
  })
})

describe('A program that stands still for eleven seconds', () => {
  it('puts nobody out for it, also not somebody whose connection was gone at that moment', async () => {
    const p = await program(), facts = factsOf('last'), ps = [0, 1, 2].map(() => player({ kind: 'last', facts, game: last({ aims: false }) }))
    await until(() => ps.every((x) => x.room?.phase === 'match')); await wait(500); ps[1]!.cut(300); await wait(100)
    // Everything on this computer sleeps, as when it is moved to another one.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 11_000)
    await wait(2500); expect(ps.map((x) => x.overs)).toEqual([[], [], []]); expect(ps.every((x) => x.connected())).toBe(true)
    expect(ps[0]!.room!.people.map((x) => x.state)).toEqual(['playing', 'playing', 'playing']); expect(p.lobby.size()).toMatchObject({ people: 3, matches: 1 })
  })
})

describe('What the site believes', () => {
  /** Somebody between the two servers. */
  async function between(change: (text: string, headers: Record<string, string>) => { text: string; headers?: Record<string, string> }) {
    const s = http.createServer((req, res) => {
      const parts: Buffer[] = []; req.on('data', (d: Buffer) => parts.push(d)); req.on('end', () => void (async () => {
        const real = await fetch(at().url + req.url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => ['authorization', 'x-rooms-nonce', 'content-type'].includes(k))) as Record<string, string>, body: req.method === 'POST' ? Buffer.concat(parts) : undefined })
        const { text, headers } = change(await real.text(), Object.fromEntries(real.headers)); res.writeHead(200, { 'content-type': 'application/json', ...(headers ?? { 'x-rooms-proof': real.headers.get('x-rooms-proof') ?? '' }) }).end(text)
      })())
    })
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); undo.push(async () => { s.closeAllConnections(); await new Promise((ok) => s.close(ok)) })
    return at((s.address() as net.AddressInfo).port)
  }
  it('an answer that was changed, repeated, or comes from another program is none', async () => {
    const p = await program(), one = player(); await until(() => one.asks.length > 0); const id = one.asks[0]!.match
    let how: (text: string, headers: Record<string, string>) => { text: string; headers?: Record<string, string> } = (text) => ({ text })
    const old: { text: string; headers: Record<string, string> }[] = [], via = await between((text, headers) => { old.push({ text, headers: { 'x-rooms-proof': headers['x-rooms-proof']! } }); return how(text, headers) })
    // As it is, it is believed.
    expect(await askMatches(via, [id])).toMatchObject([{ id }]); expect(await askStats(via)).toMatchObject({ people: 1 })
    how = (text) => ({ text: text.replace('"open"', '"link"') }); expect(await askMatches(via, [id])).toBeNull()
    how = () => ({ text: '{"matches":[null]}' }); expect(await askMatches(via, [id])).toBeNull()
    how = () => old[0]!; expect(await askMatches(via, [id])).toBeNull()
    how = (text) => ({ text, headers: {} }); expect(await askMatches(via, [id])).toBeNull(); expect(await askStats(via)).toBeNull(); expect(await askLook(via, 'pretend', one.code!)).toBeNull()
    await p.stop(0, undefined, 0)
  })
  it('one match that cannot be read does not spoil the answer about the others', async () => {
    const p = await program(), two = [player(), player({ met: 'link', kind: 'race' })]; await until(() => two[0]!.asks.length > 0 && two[1]!.room !== null); two[1]!.say({ t: 'start' }); await until(() => two[1]!.asks.length > 0)
    const ids = two.map((x) => x.asks[0]!.match), real = p.lobby.matches; p.lobby.matches = (i, n) => real(i, n).map((m) => (m && m.id === ids[0] ? { ...m, ms: -1 } : m))
    expect(await askMatches(at(), ids)).toMatchObject([null, { id: ids[1] }]); expect(p.lines.join()).toContain('A match that the site could not read'); p.lobby.matches = real
  })
  it('numbers that make no sense are no answer', async () => {
    const p = await program(); p.lobby.stats = () => ({ people: 'many' }) as never; expect(await askStats(at())).toBeNull()
  })
})

describe('What the owner hears', () => {
  it('that a page of another address, an old ticket or another key was refused, and no address, code or key', async () => {
    const p = await program(); expect(p.hints()).toEqual([])
    for (let i = 0; i < 3; i++) await raw('1.2.3.4', 'https://www.site.example'); await inside(signed({ until: Date.now() - 100_000 })); const other = pretendSite(macOf('x'), Date.now); await inside(other.seal(other.ticket(factsOf('race'))))
    const said = p.hints(); expect(said).toHaveLength(3); expect(said[0]).toMatch(/^3 times a page of another address.*ROOMS_ORIGIN/); expect(said[1]).toMatch(/^1 tickets were too old.*clock/); expect(said[2]).toMatch(/another key/)
    expect(said.join()).not.toMatch(/1\.2\.3\.4|site\.example/); expect(said.join()).not.toContain(KEY); expect(p.hints()).toEqual([])
  })
  it('a fault that is there all the time is not written down without end', async () => {
    const p = await program(); for (let i = 0; i < 500; i++) p.fault('A fault', new Error('x')); expect(p.lines.length).toBeLessThan(10); expect(p.count.faults).toBe(500)
  })
  it('how many results the site has not fetched, when the program ends', async () => {
    const p = await program(), one = player({ game: race(20) }); await until(() => one.asks.length > 1); expect(await p.stop(0, undefined, 200)).toBe(1)
  })
})

describe('As a program of its own', () => {
  interface Child { it: ChildProcess; out: string; code: number | null }
  function run(cwd = '.', env: Record<string, string | undefined> = {}): Child {
    const it = fork(resolve('rooms/index.ts'), { cwd, execArgv: ['--import', pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href, '--import', 'data:text/javascript,process.on("message",(s)=>process.emit(s,Error("a fault for the test")))'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, ROOMS_KEY: KEY, ROOMS_ORIGIN: ORIGIN, ROOMS_PORT: String(PORT), ...env } as unknown as NodeJS.ProcessEnv })
    const c: Child = { it, out: '', code: null }; for (const s of [it.stdout!, it.stderr!]) s.on('data', (d) => { c.out += String(d) })
    it.on('exit', (n) => { c.code = n ?? -1 }); undo.push(async () => { it.kill('SIGKILL'); await until(() => c.code !== null) }); return c
  }
  it('Ctrl+C under npm comes twice and is one press, so matches run on. A fault outside of the rooms ends none either', async () => {
    const one = run(); await until(() => one.out.includes('Rooms are open')); const p = player({ met: 'link', game: race(4000) }); await until(() => p.room !== null); p.say({ t: 'start' }); await until(() => p.room?.phase === 'match')
    one.it.send('uncaughtException'); await until(() => one.out.includes('A fault outside of the rooms: Error: a fault for the test')); expect(one.code).toBeNull()
    one.it.send('SIGINT'); one.it.send('SIGINT'); await until(() => one.out.includes('Stopping. 1 matches run on')); await wait(1500); expect(one.out).not.toContain('Ending the matches'); expect(p.closed).toEqual([]); expect(p.room?.phase).toBe('match')
    one.it.send('SIGINT'); await until(() => one.out.includes('Ending the matches')); await until(() => p.asks.length > 1); await askMatches(at(), [p.asks[0]!.match]); await until(() => one.code !== null); expect(one.code).toBe(0)
  }, 60_000)
  it('says where it has looked for its settings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ploot-door-')); undo.push(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
    const none = run(dir, { ROOMS_KEY: undefined }); await until(() => none.code !== null); expect(none.out).toContain(join(dir, '.env.rooms')); expect(none.out).toContain('ROOMS_KEY is missing')
    // As the text for the owner says it: the three lines in a file, and Windows line ends.
    writeFileSync(join(dir, '.env.rooms'), `ROOMS_KEY=${KEY}\r\nROOMS_ORIGIN=${ORIGIN}/\r\nROOMS_PORT=[::1]:${PORT}\r\n`)
    const there = run(dir, { ROOMS_KEY: undefined, ROOMS_ORIGIN: undefined, ROOMS_PORT: undefined }); await until(() => there.code !== null || there.out.includes('Rooms are open')); expect(there.out).toContain(`Rooms are open on ::1:${PORT} for ${ORIGIN}`)
  })
})
