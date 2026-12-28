import { fork, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { askLook, askMatches, askStats, socketUrl, urlProblem } from '../rooms/ask'
import { factsOf, pretendSite, type JoinOptions } from '../rooms/kit/bench'
import { last, race, team } from '../rooms/kit/games'
import { createPlayer, type Player } from '../rooms/kit/player'
import { realTime } from '../rooms/kit/time'
import { toProgram } from '../rooms/kit/wire'
import { macOf, roomsKey } from '../rooms/key'
import { startProgram, type Program } from '../rooms/server'
import { Socket, type WebSocket } from '../rooms/ws'
import { LIMITS, readDown, sealTicket, TO_ALL, writeUp, type Facts, type Ticket } from '../src/lib/rooms'
import { freePort } from './port'

// The program itself, over real connections on this computer: its door, floods, the questions of the site, a stop, a
// crash, and two of them. What happens inside a room is in rooms-room.test.ts and rooms-last.test.ts.

const PORT = await freePort(1), ORIGIN = 'https://site.example', KEY = roomsKey('only for tests'), mac = macOf(KEY)
const at = (port = PORT) => ({ url: `http://127.0.0.1:${port}`, mac })
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(what: () => boolean, most = 15_000) { for (const end = Date.now() + most; !what();) { if (Date.now() > end) throw new Error('It never happened'); await wait(10) } }

const undo: (() => unknown)[] = []
afterEach(async () => { for (const f of undo.splice(0).reverse()) await f() })
async function program(port = PORT, busy?: () => number): Promise<Program> {
  const p = await startProgram({ key: KEY, origins: [ORIGIN], port, busy })
  const { stop } = p
  let stopped = false
  p.stop = async (...a) => { if (stopped) return 0; stopped = true; return stop(...a) }
  // At the end of a test nobody asks for the results any more, and nobody waits for that.
  undo.push(async () => { const t = setInterval(() => p.lobby.matches([...p.lobby.known()], performance.now()), 20); await p.stop(0); clearInterval(t) })
  return p
}
const site = pretendSite(mac, Date.now, Date.now() & 0xffff)
const signed = (o: Partial<Ticket> = {}, facts: Facts = factsOf('race')) => site.seal(site.ticket(facts, o))

/** One connection by hand. */
interface Raw { ws: WebSocket; texts: any[]; bin: Uint8Array[]; closed: number | null; opened: boolean; error: string }
async function raw(o: { origin?: string; path?: string; headers?: Record<string, string>; port?: number } = {}): Promise<Raw> {
  const ws = new Socket(`ws://127.0.0.1:${o.port ?? PORT}${o.path ?? '/rooms'}`, { origin: o.origin ?? ORIGIN, perMessageDeflate: false, headers: o.headers })
  const c: Raw = { ws, texts: [], bin: [], closed: null, opened: false, error: '' }
  undo.push(() => ws.terminate())
  ws.on('message', (d, binary) => { if (binary) c.bin.push(d); else c.texts.push(JSON.parse(d.toString())) })
  await new Promise<void>((ok) => { ws.on('open', () => { c.opened = true; ok() }); ws.on('error', (e) => { c.error = e.message; ok() }); ws.on('close', (code) => { c.closed = code; ok() }) })
  return c
}
async function inside(ticket: string, o: Parameters<typeof raw>[0] = {}): Promise<Raw & { seat: number }> {
  const c = await raw(o)
  c.ws.send(JSON.stringify({ t: 'enter', ticket }))
  await until(() => c.texts.some((m) => m.t === 'load') || c.closed !== null)
  c.ws.send(JSON.stringify({ t: 'ready', load: 1 }))
  return Object.assign(c, { seat: c.texts[0]?.seat ?? -1 })
}
function player(o: JoinOptions & { port?: number } = {}): Player {
  const facts = o.facts ?? factsOf(o.kind ?? 'race'), p = o.p ?? `person-${site.word(16)}`
  const me = createPlayer({ loads: 50, game: race(), ...o, time: realTime, connect: toProgram(socketUrl(at(o.port).url), ORIGIN, realTime, o.wire ?? { ping: 0 }, Math.random() * 1e9), ticket: (room) => signed({ p, room, met: o.met ?? 'open' }, facts) })
  me.enter(o.room ?? null)
  undo.push(() => me.close())
  return me
}
const code = () => randomBytes(5).toString('hex').toUpperCase()

describe('The door', () => {
  it('only pages of our site get in, and only at the right address', async () => {
    await program()
    for (const origin of ['null', 'https://evil.example', `${ORIGIN}.evil.example`, 'http://site.example']) expect(await raw({ origin }), origin).toMatchObject({ opened: false, error: expect.stringContaining('403') })
    expect(await raw({ path: '/' })).toMatchObject({ opened: false, error: expect.stringContaining('404') })
    expect((await raw()).opened).toBe(true)
  })
  it('a ticket: with another key, changed, too old, used before, or none at all', async () => {
    await program()
    const other = sealTicket(site.ticket(factsOf('race')), macOf(roomsKey('another secret'))), good = signed()
    const [body, stamp] = signed().split('.') as [string, string], changed = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), game: 'x' })).toString('base64url')}.${stamp}`
    // Half a minute more than it says, because two clocks never agree.
    for (const t of [other, changed, signed({ until: Date.now() - 31_000 }), 'x', '', '..']) expect((await inside(t)).closed, t.slice(0, 20)).toBe(4003)
    expect((await inside(good)).closed).toBeNull(); expect((await inside(good)).closed).toBe(4003)
    const none = await raw(); none.ws.send(JSON.stringify({ t: 'start' })); await until(() => none.closed !== null); expect(none.closed).toBe(4002)
    const bin = await raw(); bin.ws.send(writeUp({ k: 'state', body: new Uint8Array(3) })); await until(() => bin.closed !== null); expect(bin.closed).toBe(4002)
  })
  it('the same run with a fresh ticket comes back to its seat', async () => {
    await program(); const t = site.ticket(factsOf('race')), one = await inside(site.seal(t)); await wait(5)
    const two = await inside(site.seal({ ...t, until: t.until + 10, room: one.texts[0].code }))
    expect(two.seat).toBe(one.seat); await until(() => one.closed !== null); expect(one.closed).toBe(4001)
  })
  it('who says nothing is put out after 5 s, and a crowd without tickets is not even let in', async () => {
    const p = await program(), many: Raw[] = []
    // Not all at once, or Windows itself refuses some.
    for (let i = 0; i < 300; i += 50) many.push(...await Promise.all(Array.from({ length: 50 }, (_, k) => raw({ headers: { 'x-forwarded-for': `1.2.3.4, 10.0.0.${(i + k) % 4}` } }))))
    const inn = many.filter((c) => c.opened); expect(inn).toHaveLength(80); expect(many.find((c) => !c.opened)!.error).toContain('429')
    // Somebody else still gets in.
    const other = await inside(signed(), { headers: { 'x-forwarded-for': '9.9.9.9' } }); expect(other.closed).toBeNull()
    await until(() => inn.every((c) => c.closed === 4000), 8000); expect(p.count.refused).toBe(220)
  })
  it('at most 32 seats for one address, in all rooms together', async () => {
    await program(); const a = 'the-same-address', cs = await Promise.all(Array.from({ length: 34 }, (_, i) => inside(signed({ a, met: 'link', room: code() }), { headers: { 'x-forwarded-for': `10.1.1.${i}` } })))
    expect(cs.filter((c) => c.closed === null)).toHaveLength(32); expect(cs.filter((c) => c.closed === 1013)).toHaveLength(2)
  })
})

describe('When the computer has too much to do', () => {
  it('nobody new comes in, and whoever is in stays and can come back', async () => {
    let busy = 0.5; await program(PORT, () => busy)
    const p = player({ kind: 'race', met: 'link' }); await until(() => p.room?.people[0]?.state === 'here'); busy = 0.9
    expect((await inside(signed())).closed).toBe(1013); p.cut(100); await wait(1000); expect(p.connected()).toBe(true); expect(p.closed).toEqual([])
    busy = 0.5; expect((await inside(signed())).closed).toBeNull()
  })
})

describe('In the program', () => {
  /** Three connections by hand in a match that runs. */
  async function three() {
    const room = code(), p = await program(), facts = factsOf('fight'), c = [] as (Raw & { seat: number })[]
    for (let i = 0; i < 3; i++) c.push(await inside(signed({ met: 'link', room }, facts)))
    c[0]!.ws.send(JSON.stringify({ t: 'start' })); await until(() => c.every((x) => x.texts.some((m) => m.t === 'go'))); await wait(3200)
    return { p, room, facts, c: c as [typeof c[0], typeof c[0], typeof c[0]] }
  }
  const items = (c: Raw) => c.bin.flatMap((b) => readDown(b)!.items)
  const event = (n: number) => writeUp({ k: 'event', to: TO_ALL, as: null, era: 0, open: null, body: new Uint8Array(n).fill(7) })

  it('says who sent it, in which order and when, and another room hears nothing', async () => {
    const { c } = await three(), spy = await inside(signed({ met: 'link', room: code() }))
    c[1].ws.send(event(3)); c[2].ws.send(event(4)); await until(() => items(c[0]).filter((i) => i.k === 'event').length === 2)
    const got = items(c[0]).filter((i) => i.k === 'event'); expect(got.map((i) => i.n)).toEqual([1, 2]); expect(got.map((i) => i.from).toSorted()).toEqual([1, 2]); expect(got[0]!.at).toBeGreaterThan(0)
    expect(items(c[1]).filter((i) => i.k === 'event')).toEqual(got); expect(spy.bin).toEqual([])
  })
  it('broken, unknown, too large and huge messages end the connection they came from, and nothing else', async () => {
    const { c, room, facts } = await three(), bad: [string, string | Uint8Array, number][] = [
      ['an unknown kind', new Uint8Array([9, 1, 1]), 4002], ['nothing', new Uint8Array(), 4002],
      ['a state above every size', new Uint8Array(8000).fill(1), 4002], ['more than a frame', new Uint8Array(LIMITS.frame + 1), 1009], ['a megabyte', new Uint8Array(2 ** 20), 1009],
      ['no JSON', '{"t":', 4002], ['an unknown word', '{"t":"win"}', 4002], ['a long text', JSON.stringify({ t: 'start', fill: 'x'.repeat(LIMITS.text) }), 4002], ['a score that is none', '{"t":"score","score":-1}', 4002],
    ]
    for (const [what, data, no] of bad) {
      const x = await inside(signed({ met: 'link', room, p: 'the-same-bad-one' }, facts)); expect(x.closed, what).toBeNull(); x.ws.send(data); await until(() => x.closed !== null, 5000); expect(x.closed, what).toBe(no)
    }
    expect(c.map((x) => x.closed)).toEqual([null, null, null])
    // What a host may send is too large for a person.
    c[1].ws.send(writeUp({ k: 'state', body: new Uint8Array(LIMITS.state.person + 1) })); await until(() => c[1].closed !== null); expect(c[1].closed).toBe(4002); expect(c[0].closed).toBeNull()
  })
  it('a flood of 20,000 small messages, and one of pings', async () => {
    const { p, c } = await three(), before = items(c[0]).length, cpu = process.cpuUsage()
    for (let i = 0; i < 20_000 && c[1].closed === null; i++) { c[1].ws.send(event(1)); if (i % 500 === 0) await wait(1) }
    await until(() => c[1].closed !== null); expect(c[1].closed).toBe(4008); await wait(200); expect(items(c[0]).length - before).toBeLessThanOrEqual(330)
    for (let i = 0; i < 2000 && c[2].closed === null; i++) { c[2].ws.ping(); if (i % 100 === 0) await wait(1) }
    await until(() => c[2].closed !== null); expect(c[2].closed).toBe(4008); expect(c[0].closed).toBeNull()
    expect(process.cpuUsage(cpu).user).toBeLessThan(5e6); expect(p.lobby.size().people).toBe(1)
  })
  it('one who stops reading does not make the program grow, and the others play on', async () => {
    const { p, c, room, facts } = await three(), s = net.connect(PORT, '127.0.0.1')
    undo.push(() => s.destroy()); s.on('error', () => {})
    await new Promise((ok) => s.once('connect', ok))
    s.write(`GET /rooms HTTP/1.1\r\nHost: x\r\nOrigin: ${ORIGIN}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`)
    await new Promise((ok) => s.once('data', ok))
    const say = (m: object) => { const t = Buffer.from(JSON.stringify(m)), head = Buffer.from([0x81, 0xfe, t.length >> 8, t.length & 255, 0, 0, 0, 0]); s.write(Buffer.concat([head, t])) }
    say({ t: 'enter', ticket: signed({ met: 'link', room }, facts) }); say({ t: 'ready', load: 1 }); await wait(100); s.pause()
    expect(p.lobby.size().people).toBe(4)
    // He gets the match like somebody late, and from then on everything the others do.
    const need = () => c[0].texts.find((m) => m.t === 'need'); await until(() => !!need())
    c[0].ws.send(writeUp({ k: 'parcel', era: c[0].texts.findLast((m) => m.t === 'room').room.era, to: need().seat, part: 0, parts: 1, body: new Uint8Array(3) })); const old = process.memoryUsage().rss
    const n = setInterval(() => { for (const x of c) x.ws.send(writeUp({ k: 'state', body: new Uint8Array(1024) })); c[0].ws.send(event(2048)); c[1].ws.send(event(512)) }, 50)
    // He still talks, or he would be out after ten seconds of silence.
    const talks = setInterval(() => say({ t: 'fit', hidden: false, slow: false }), 1000); undo.push(() => clearInterval(talks))
    undo.push(() => clearInterval(n)); await until(() => p.count.closed[4009] === 1, 25_000)
    expect(c.map((x) => x.closed)).toEqual([null, null, null]); expect(p.lobby.size().people).toBe(3); expect((process.memoryUsage().rss - old) / 2 ** 20).toBeLessThan(40)
  })
  it('a pulled cable is noticed, and he was gone since his last word', async () => {
    const { p, c } = await three(), s = (c[1].ws as unknown as { _socket: net.Socket })._socket
    // Nothing is read and nothing is said any more, but the connection is never closed.
    s.pause(); expect(p.lobby.size().people).toBe(3); const t = Date.now(); await until(() => p.lobby.size().people === 2, 20_000); expect(Date.now() - t).toBeGreaterThan(9000); expect(c[0].closed).toBeNull()
  })
})

describe('What the site asks', () => {
  it('a whole match over real connections, and the result eight times the same', async () => {
    await program(); const facts = factsOf('last'), ps = [0, 1, 2].map(() => player({ kind: 'last', facts, game: last({ deadly: 60 }), wire: { ping: 60, loss: 0.01, jitter: 0.2 } }))
    await until(() => ps.every((p) => p.asks.length > 0)); const id = ps[0]!.asks[0]!.match
    // On a busy computer the third one can come a moment late. Then the match runs already, and he is in the next one or came in midway.
    const began = expect.stringMatching(/^(countdown|match)$/), [now] = await askMatches(at(), [id]) ?? []
    expect(now).toMatchObject({ phase: began, met: 'open', receipt: null }); expect(now!.runs.length).toBeGreaterThan(1)
    expect(await askStats(at())).toEqual({ people: 3, tries: true, games: { pretend: 3 }, open: { pretend: 3 }, lobbies: { pretend: [expect.objectContaining({ way: 'versus', people: 3, most: 8 })] } })
    expect(await askLook(at(), 'pretend', ps[0]!.code!)).toMatchObject({ people: 3, most: 8, way: 'versus', phase: began })
    await until(() => ps.every((p) => p.asks.length > 1), 25_000)
    const all = await Promise.all(Array.from({ length: 8 }, () => askMatches(at(), [id, 'nobody-knows-this-match'])))
    for (const a of all) { expect(a![1]).toBeNull(); expect(a![0]!.receipt).toEqual(all[0]![0]!.receipt) }
    expect(all[0]![0]!.receipt).toMatchObject({ why: 'last' }); expect(all[0]![0]!.receipt!.seats.filter((s) => s.done === null).length).toBeLessThanOrEqual(1)
    expect(new Set(ps.map((p) => p.overs[0]!.digest)).size).toBe(1)
  })
  it('without the right key, with a broken question, and about a room nobody is in', async () => {
    await program(); const wrong = { ...at(), mac: macOf('x') }, id = 'nobody-knows-this-match', post = (path: string, body: string, key: string) => fetch(`${at().url}${path}`, { method: 'POST', body, headers: { Authorization: `Bearer ${key}` } }).then((r) => r.status)
    expect(await askMatches(at(), [id])).toEqual([null]); expect(await askMatches(wrong, [id])).toBeNull(); expect(await askStats(wrong)).toBeNull(); expect(await askLook(wrong, 'pretend', 'K7Q2M9XWTB')).toBeNull()
    // A key for one question is none for another.
    expect(await post('/rooms/matches', JSON.stringify({ ids: [id] }), mac('stats'))).toBe(401); expect(await post('/rooms/look', JSON.stringify({ code: 'K7Q2M9XWTB', game: 'pretend' }), mac('look:0000000000'))).toBe(401)
    for (const body of ['', '{', '{"ids":[]}', '{"ids":["x"]}', JSON.stringify({ ids: Array(51).fill(id) }), 'x'.repeat(100_000)]) expect(await post('/rooms/matches', body, mac('matches'))).toBe(400)
    expect(await askLook(at(), 'pretend', 'K7Q2M9XWTB')).toEqual({ names: [], people: 0, most: 0, way: null, phase: 'waiting', left: null })
    expect((await fetch(`${at().url}/rooms/health`)).status).toBe(200); expect((await fetch(`${at().url}/`)).status).toBe(404); expect((await fetch(`${at().url}/rooms`)).status).toBe(404)
  })
  it('no program, one that hangs, and one that talks nonsense: that is no answer, and never "I do not know this match"', async () => {
    const id = 'nobody-knows-this-match'; expect(await askMatches(at(), [id])).toBeNull()
    for (const say of [null, 'hello', '{"matches":[]}', '{"matches":[{"id":"another"}]}']) {
      const s = http.createServer((_, res) => { if (say !== null) res.end(say) }); await new Promise<void>((ok) => s.listen(PORT, '127.0.0.1', ok))
      expect(await askMatches({ ...at(), patience: 300 }, [id])).toBeNull(); s.closeAllConnections(); await new Promise((ok) => s.close(ok))
    }
  })
  it('the address of the program has to be https, except on the same computer', () => {
    expect(['https://rooms.example.com', 'http://localhost:3400', 'http://127.0.0.1:3400/'].map(urlProblem)).toEqual([null, null, null])
    for (const u of ['http://rooms.example.com', 'rooms.example.com', 'wss://rooms.example.com', 'https://example.com/rooms', '']) expect(urlProblem(u), u).not.toBeNull()
    expect(socketUrl('https://rooms.example.com/')).toBe('wss://rooms.example.com/rooms')
  })
})

describe('Stopping', () => {
  it('nobody comes in, the match may end, the site gets the result, and then it is gone', async () => {
    const p = await program(), ps = [0, 1].map(() => player({ kind: 'race', game: race(60) })), idle = player({ kind: 'race', met: 'link' })
    await until(() => ps.every((x) => x.room?.phase === 'match')); const id = ps[0]!.asks[0]!.match
    let gone = false; const stop = p.stop(30_000).then(() => { gone = true }); await wait(200)
    expect((await fetch(`${at().url}/rooms/health`)).status).toBe(503); expect((await inside(signed())).closed).toBe(1012); await until(() => idle.closed.length > 0); expect(idle.closed[0]).toBe(1012)
    // One of them loses his connection just now, and still gets back in.
    ps[1]!.cut(200); await wait(500); expect(ps.map((x) => x.connected() && x.closed.length === 0)).toEqual([true, true]); await until(() => ps.every((x) => x.asks.length > 1)); expect(ps[0]!.overs).toMatchObject([{ why: 'done' }]); await wait(500); expect(gone).toBe(false)
    expect(await askMatches(at(), [id])).toMatchObject([{ phase: 'over', receipt: { why: 'done' } }]); await stop; await until(() => ps[0]!.closed.length > 0); expect(ps[0]!.closed[0]).toBe(1012)
  })
  it('without patience the match ends at once, and nobody has won it', async () => {
    const p = await program(), ps = [0, 1].map(() => player({ kind: 'last', game: last({ aims: false }), facts: factsOf('last') })); await until(() => ps.every((x) => x.room?.phase === 'match')); await wait(300)
    const stop = p.stop(0); await until(() => ps[0]!.asks.length > 1); expect(await askMatches(at(), [ps[0]!.asks[0]!.match])).toMatchObject([{ receipt: { why: 'restart' } }]); await stop
  })
})

describe('As a program of its own', () => {
  interface Child { it: ChildProcess; out: string; code: number | null }
  function run(port: number, env: Record<string, string | undefined> = {}): Child {
    // Windows cannot send a signal to another program, so the child gives them to itself.
    const it = fork('rooms/index.ts', { execArgv: ['--import', 'tsx', '--import', 'data:text/javascript,process.on("message",(s)=>process.emit(s))'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, ROOMS_KEY: KEY, ROOMS_ORIGIN: ORIGIN, ROOMS_PORT: String(port), ...env } as unknown as NodeJS.ProcessEnv })
    const c: Child = { it, out: '', code: null }
    for (const s of [it.stdout!, it.stderr!]) s.on('data', (d) => { c.out += String(d) })
    it.on('exit', (n) => { c.code = n ?? -1 }); undo.push(async () => { it.kill('SIGKILL'); await until(() => c.code !== null) })
    return c
  }
  it('says in plain words what is missing, and writes no secret into its log', async () => {
    const [none, bad] = [run(PORT, { ROOMS_KEY: undefined, ROOMS_ORIGIN: undefined }), run(PORT, { ROOMS_KEY: 'short', ROOMS_ORIGIN: 'site.example', ROOMS_PORT: 'x' })]
    await until(() => none.code !== null && bad.code !== null); expect([none.code, bad.code]).toEqual([1, 1])
    expect(none.out).toContain('npm run rooms:key'); expect(bad.out).toMatch(/ROOMS_KEY is not a key[\s\S]*ROOMS_ORIGIN has to be[\s\S]*ROOMS_PORT has to be/); expect(bad.out).not.toContain('    at ')
  })
  it('killed in the middle of a match: the match is not known any more, and the friends meet again in the same room', async () => {
    const one = run(PORT); await until(() => one.out.includes('Rooms are open')); const room = code(), facts = factsOf('last'), ps = [0, 1].map(() => player({ kind: 'last', met: 'link', room, facts, game: last({ aims: false }) }))
    await until(() => ps.every((p) => p.room?.people.length === 2 && p.room.people.every((x) => x.state === 'here'))); ps[0]!.say({ t: 'start' }); await until(() => ps.every((p) => p.room?.phase === 'match')); const id = ps[0]!.asks[0]!.match
    expect(await askMatches(at(), [id])).toMatchObject([{ phase: 'match' }])
    one.it.kill('SIGKILL'); await until(() => one.code !== null); expect(await askMatches(at(), [id])).toBeNull(); expect(ps.map((p) => p.code)).toEqual([room, room])
    const two = run(PORT); await until(() => two.out.includes('Rooms are open')); expect(await askMatches(at(), [id])).toEqual([null])
    await until(() => ps.every((p) => p.connected() && p.room?.phase === 'waiting' && p.room.people.every((x) => x.state === 'here')), 20_000); ps[1]!.say({ t: 'start' }); await until(() => ps.every((p) => p.room?.phase === 'match')); expect(ps[0]!.asks.at(-1)!.match).not.toBe(id)
    expect(two.out).not.toContain(KEY); expect(two.out).not.toContain(room)
  }, 60_000)
  it('a second one on the same port does not start, and one on another port knows only its own matches', async () => {
    const one = run(PORT), other = run(PORT + 1); await until(() => one.out.includes('Rooms are open') && other.out.includes('Rooms are open'))
    const two = run(PORT); await until(() => two.code !== null); expect(two.code).toBe(1); expect(two.out).toContain(`something else uses port ${PORT}`); expect(one.code).toBeNull()
    const [a, b] = [player(), player({ port: PORT + 1 })]; await until(() => a.asks.length > 0 && b.asks.length > 0); const ids = [a.asks[0]!.match, b.asks[0]!.match]
    expect(await askMatches(at(), ids)).toMatchObject([{ id: ids[0] }, null]); expect(await askMatches(at(PORT + 1), ids)).toMatchObject([null, { id: ids[1] }])
  }, 60_000)
  it('the first signal lets matches end, the second one does not', async () => {
    const one = run(PORT); await until(() => one.out.includes('Rooms are open')); const p = player({ kind: 'team', facts: factsOf('team'), game: team(50) }); await until(() => p.room?.phase === 'match'); const id = p.asks[0]!.match
    one.it.send('SIGTERM'); await until(() => one.out.includes('Stopping. 1 matches run on')); await wait(1200); expect(p.closed).toEqual([])
    one.it.send('SIGTERM'); await until(() => p.asks.length > 1); expect(p.overs).toMatchObject([{ why: 'restart' }]); expect(await askMatches(at(), [id])).toMatchObject([{ receipt: { why: 'restart' } }])
    await until(() => one.code !== null); expect(one.code).toBe(0); expect(one.out).toContain('Stopped')
  }, 60_000)
})
