import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, type AddressInfo, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { TIME_HEADER } from '../src/lib/clock'
import { share } from '../src/lib/share'
import { TIMES } from '../src/lib/rooms'
import { engineTag, loadFiles, packedDir, packedName, readRange } from '../web/files'
import { createFront, PLAYS_FOR, type FrontOptions, type Place } from '../web/front'
import { AT_ONCE, createLine, Full, kindOf, type Back, type Seat } from '../web/line'

// The front of the site, over real HTTP, with small programs behind it that say what they were asked.

const ROOT = mkdtempSync(path.join(tmpdir(), 'ploot-front-')), PUBLIC = path.join(ROOT, 'public'), DIST = path.join(ROOT, '.next')
const SCRIPT = 'const a = 1;\n'.repeat(300)
beforeAll(() => {
  for (const [f, body] of [['engine/v1/engine.js', SCRIPT], ['brand/clip.mp4', '0123456789'], ['robots.txt', 'User-agent: *']] as const) { mkdirSync(path.dirname(path.join(PUBLIC, f)), { recursive: true }); writeFileSync(path.join(PUBLIC, f), body) }
  mkdirSync(path.join(DIST, 'static/chunks/[slug]'), { recursive: true }); mkdirSync(packedDir(DIST), { recursive: true })
  writeFileSync(path.join(DIST, 'static/chunks/[slug]/page.js'), SCRIPT)
  const name = path.join(packedDir(DIST), packedName(Buffer.from(SCRIPT)))
  writeFileSync(`${name}.br`, brotliCompressSync(SCRIPT)); writeFileSync(`${name}.gz`, gzipSync(SCRIPT))
})
afterAll(() => rmSync(ROOT, { recursive: true, force: true }))

const ends: (() => void)[] = []
afterEach(() => { for (const e of ends.splice(0)) e() })
type Answer = (req: IncomingMessage, res: ServerResponse, body: string) => void
/** A site: its programs, and the front before them. */
async function site(answers: Answer[], o: Partial<FrontOptions> = {}) {
  const asked: string[] = [], backs: Place[] = []
  for (const [i, answer] of answers.entries()) {
    // Like Next, it answers a look without reading what may come with it.
    const s = http.createServer(async (req, res) => { let body = ''; if (req.method !== 'GET') for await (const p of req) body += String(p); asked.push(`${i} ${req.method} ${req.url}`); answer(req, res, body) })
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    ends.push(() => { s.closeAllConnections(); s.close() })
    backs.push({ name: `b${i}`, main: i === 0, port: (s.address() as AddressInfo).port, up: true, busy: { write: 0, heavy: 0, read: 0, chain: 0 } })
  }
  const front = createFront({ files: null, backs, notReady: () => null, log: () => {}, ...o })
  await new Promise<void>((r) => front.server.listen(0, '127.0.0.1', r))
  ends.push(() => { front.server.closeAllConnections(); front.server.close() })
  // Like the proxy before us, it keeps its connections.
  const agent = new http.Agent({ keepAlive: true })
  ends.push(() => agent.destroy())
  const get = (at: string, headers: Record<string, string> = {}, more: { method?: string; body?: string } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; raw: Buffer; text: string }>((ok, no) => {
    const req = http.request({ host: '127.0.0.1', port: front.port, path: at, method: more.method ?? 'GET', headers, agent }, async (r) => { const parts: Buffer[] = []; try { for await (const p of r) parts.push(p as Buffer) } catch (e) { return no(e) } const raw = Buffer.concat(parts); ok({ status: r.statusCode!, headers: r.headers, raw, text: raw.toString() }) })
    req.on('error', no); req.end(more.body)
  })
  /** A visitor who writes what he likes and reads only when he is told to. */
  const raw = (text: string) => new Promise<Socket>((ok) => { const c = connect(front.port, '127.0.0.1', () => { c.write(text); ok(c) }); c.on('error', () => {}).pause(); ends.push(() => c.destroy()) })
  return { asked, backs, front, get, raw }
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
let made = 0
const shared: Answer = (req, res) => setTimeout(() => res.writeHead(200, { 'content-type': 'text/plain', ...share(1) }).end(`${req.headers.cookie ?? 'nobody'} ${++made}`), 30)

describe('answers that are the same for many', () => {
  test('two hundred people who open one page at once are one question', async () => {
    const s = await site([shared]), all = await Promise.all(Array.from({ length: 200 }, () => s.get('/g/x')))
    expect(new Set(all.map((r) => r.text)).size).toBe(1)
    expect(s.asked).toHaveLength(1)
    // Nobody outside hears how this works.
    expect(all[0]!.headers).not.toHaveProperty('x-ploot-share')
  })

  test('whoever is signed in never gets a copy, and nobody gets his', async () => {
    const s = await site([shared]), me = { cookie: 'ploot_session=me' }
    expect((await s.get('/g/x', me)).text).toMatch(/^ploot_session=me/)
    expect((await s.get('/g/x')).text).toMatch(/^nobody/)
    expect((await s.get('/g/x', { cookie: 'a=1; ploot_session=me' })).text).toMatch(/me/)
    const at = await Promise.all([s.get('/g/y'), s.get('/g/y', me), s.get('/g/y'), s.get('/g/y', me)])
    expect(at.map((r) => /me/.test(r.text))).toEqual([false, true, false, true])
    expect(s.asked.filter((a) => a.endsWith('/g/y'))).toHaveLength(3)
  })

  test('an answer that gives somebody a cookie, or that says nothing about sharing, is only his', async () => {
    let n = 0
    const s = await site([(req, res) => setTimeout(() => res.writeHead(200, req.url === '/a' ? { ...share(5), 'set-cookie': 'x=1' } : {}).end(String(++n)), 10)])
    for (const at of ['/a', '/b']) expect(new Set((await Promise.all([s.get(at), s.get(at), s.get(at)])).map((r) => r.text)).size, at).toBe(3)
  })

  test('a cookie that a page goes by makes copies of its own', async () => {
    const s = await site([(req, res) => res.writeHead(200, share(5, 'look')).end(req.headers.cookie ?? 'none')])
    expect((await s.get('/explore')).text).toBe('none')
    expect((await s.get('/explore', { cookie: 'look=list' })).text).toBe('look=list')
    expect((await s.get('/explore', { cookie: 'look=list; other=2' })).text).toBe('look=list')
    expect((await s.get('/explore')).text).toBe('none')
    expect(s.asked).toHaveLength(2)
  })

  test('an old copy is handed out while one new one is made, and when the program is gone', async () => {
    const s = await site([shared])
    const one = (await s.get('/p')).text
    await wait(1050)
    const later = await Promise.all(Array.from({ length: 20 }, () => s.get('/p')))
    expect(later.every((r) => r.text === one)).toBe(true)
    await wait(80)
    expect((await s.get('/p')).text).not.toBe(one)
    expect(s.asked).toHaveLength(2)
  })

  test('an error is not kept, and a failing page falls back to the last good copy', async () => {
    let broken = false
    const s = await site([(_, res) => (broken ? res.destroy() : res.writeHead(200, share(1)).end('good'))])
    await s.get('/p')
    broken = true
    // Longer than old copies are handed out by themselves.
    s.front.shared.find(s.front.shared.keyOf({ method: 'GET', url: '/p', headers: { host: `127.0.0.1:${s.front.port}` } })!, {})!.copy.fresh -= 60_000
    expect(await s.get('/p')).toMatchObject({ status: 200, text: 'good' })
    expect((await s.get('/other')).status).toBe(503)
  })

  test('the clock in a copy is the time of now, and what a browser has already is not sent again', async () => {
    const s = await site([(_, res) => res.writeHead(200, { ...share(5), etag: '"a"', [TIME_HEADER]: '1' }).end('x')])
    await s.get('/p')
    expect(Math.abs(Number((await s.get('/p')).headers[TIME_HEADER]) - Date.now())).toBeLessThan(2000)
    expect(await s.get('/p', { 'if-none-match': 'W/"a"' })).toMatchObject({ status: 304, text: '' })
  })

  test('somebody who plays is not told that he is one of the others', async () => {
    let n = 0
    const s = await site([(_, res) => res.writeHead(200, share(5)).end(String(++n))]), who = { 'x-forwarded-for': '9.9.9.9' }
    expect((await s.get('/api/games/x', who)).text).toBe((await s.get('/api/games/x')).text)
    await s.get('/api/games/x/run', who, { method: 'POST' })
    expect((await s.get('/api/games/x', who)).text).not.toBe((await s.get('/api/games/x')).text)
    // The site counts him for so long, so the front has to remember him for longer.
    expect(PLAYS_FOR).toBeGreaterThan(TIMES.recent)
  })

  test('nobody can change what the others get with a word that only Next knows', async () => {
    const s = await site([(req, res) => res.writeHead(200, share(5)).end(req.headers['x-middleware-prefetch'] || req.headers['x-odd'] ? '{}' : 'page')])
    for (const h of ['x-middleware-prefetch', 'x-odd']) { await s.get(`/g/${h}`, { [h]: '1' }); expect((await s.get(`/g/${h}`)).text).toBe('page') }
  })

  test('an answer that hangs on something else is not kept, and one for another address of the site is another one', async () => {
    let n = 0
    const s = await site([(req, res) => res.writeHead(200, { ...share(5), ...(req.url === '/odd' && { vary: 'rsc, x-odd' }) }).end(`${req.headers.host} ${++n}`)])
    expect((await s.get('/odd')).text).not.toBe((await s.get('/odd')).text)
    expect((await s.get('/p', { host: 'evil.example' })).text).toMatch(/^evil/)
    expect((await s.get('/p', { host: 'here.example' })).text).toMatch(/^here/)
  })

  test('who asks together with others gets the view of his own cookie, also the first time', async () => {
    const s = await site([(req, res) => setTimeout(() => res.writeHead(200, share(5, 'look')).end(req.headers.cookie ?? 'none'), 30)])
    const all = ['look=list', 'look=grid', 'look=list', undefined], got = await Promise.all(all.map((cookie) => s.get('/explore', cookie ? { cookie } : {})))
    expect(got.map((r) => r.text)).toEqual(['look=list', 'look=grid', 'look=list', 'none'])
    expect(s.asked).toHaveLength(3)
  })

  test('whoever cannot read gzip gets plain text, also when he is the first', async () => {
    const packed = gzipSync('hello'), s = await site([(req, res) => (/gzip/.test(String(req.headers['accept-encoding'])) ? res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': packed.length }).end(packed) : res.end('hello'))])
    const r = await s.get('/api/auth/me')
    expect([r.text, r.headers['content-encoding']]).toEqual(['hello', undefined])
    expect((await s.get('/api/earned', { 'accept-encoding': 'gzip' })).headers['content-encoding']).toBe('gzip')
  })

  test('the first one gets the last good copy too when the program says that it is broken', async () => {
    let broken = false
    const s = await site([(_, res) => (broken ? res.writeHead(500).end('oh') : res.writeHead(200, share(1)).end('good'))])
    await s.get('/p')
    broken = true
    s.front.shared.find(s.front.shared.keyOf({ method: 'GET', url: '/p', headers: { host: `127.0.0.1:${s.front.port}` } })!, {})!.copy.fresh -= 60_000
    expect(await s.get('/p')).toMatchObject({ status: 200, text: 'good' })
  })
})

describe('somebody who means harm, or has a bad line', () => {
  test('a look that says it brings something does not spoil the question of the next one', async () => {
    const s = await site([(req, res) => res.end(req.url)])
    for (const [n, more] of [['a', 10], ['b', 700]] as const) {
      await s.raw(`GET /api/orders/${n} HTTP/1.1\r\nHost: x\r\nContent-Length: ${more}\r\n\r\n0123456789`)
      await wait(60)
      const next = await Promise.race([Promise.all([1, 2, 3].map((i) => s.get(`/api/orders/${i}`))), wait(800)])
      expect(next && next.map((r) => [r.status, r.text]), n).toEqual([1, 2, 3].map((i) => [200, `/api/orders/${i}`]))
    }
  })

  test('forty who send one letter a minute keep nobody from launching', async () => {
    const s = await site([(_, res, body) => res.end(`plan ${body.length}`)])
    for (let i = 0; i < 40; i++) await s.raw('POST /api/plan HTTP/1.1\r\nHost: x\r\nContent-Length: 500\r\n\r\n{')
    await wait(50)
    const r = await Promise.race([s.get('/api/plan', {}, { method: 'POST', body: 'x'.repeat(300) }), wait(900)])
    expect(r && r.text).toBe('plan 300')
    expect(s.asked).toHaveLength(1)
  })

  test('whoever reads slowly gives his place back', async () => {
    const s = await site([(_, res) => res.end(Buffer.alloc(20 * 2 ** 20))])
    for (let i = 0; i < 2; i++) await s.raw('POST /api/ask HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}')
    await wait(400)
    expect(s.asked).toHaveLength(2)
    expect(s.backs[0]!.busy.heavy).toBe(0)
  })

  test('too much for one is said in words, and too much for all sends away whoever sent the most', async () => {
    const s = await site([(_, res, body) => res.end(String(body.length))], { sendingMost: 700_000 })
    const large = await s.get('/api/launch', {}, { method: 'POST', body: 'x'.repeat(1_100_000) })
    expect([large.status, JSON.parse(large.text)]).toEqual([413, { error: 'That is too large. The limit is 1 MB.', code: 'too_large' }])
    const waits = await s.raw(`POST /api/launch HTTP/1.1\r\nHost: x\r\nContent-Length: 700000\r\n\r\n${'x'.repeat(600_000)}`)
    await wait(80)
    expect((await s.get('/api/launch', {}, { method: 'POST', body: 'x'.repeat(200_000) })).text).toBe('200000')
    let said = ''
    waits.on('data', (p) => { said += String(p) }).resume()
    await wait(50)
    expect(said).toMatch(/^HTTP\/1\.1 503 .*"code":"busy"/s)
    expect(s.asked).toHaveLength(1)
  })

  test('a picture may be as large as the site takes it', async () => {
    const s = await site([(_, res, body) => res.end(String(body.length))])
    expect((await s.get('/api/upload', {}, { method: 'POST', body: 'x'.repeat(4 * 2 ** 20) })).text).toBe(String(4 * 2 ** 20))
    expect(JSON.parse((await s.get('/api/upload', {}, { method: 'POST', body: 'x'.repeat(5 * 2 ** 20) })).text).error).toBe('That is too large. The limit is 4 MB.')
  })
})

describe('questions that change something', () => {
  test('go to the main program only, once, with every byte', async () => {
    const s = await site([(_, res, body) => res.end(`main ${body.length}`), (_, res) => res.end('reader')])
    expect((await s.get('/api/launch', {}, { method: 'POST', body: 'x'.repeat(100_000) })).text).toBe('main 100000')
    expect((await s.get('/g/x')).text).toBe('reader')
    expect((await s.get('/api/orders')).text).toBe('main 0')
  })

  test('are never sent twice, also when the program dies in the middle', async () => {
    const s = await site([(_, res) => void res.destroy()]), r = await s.get('/api/launch', {}, { method: 'POST', body: '{}' })
    expect(r.status).toBe(503)
    expect(JSON.parse(r.text)).toMatchObject({ code: 'busy' })
    expect(s.asked).toHaveLength(1)
  })

  test('wait for a program that is just gone, because nothing of them has arrived there', async () => {
    let heard = 0
    const s = await site([(_, res) => res.end('x')]), late = http.createServer((_, res) => { heard++; res.end('launched') })
    await new Promise<void>((r) => late.listen(0, '127.0.0.1', r))
    const { port } = late.address() as AddressInfo
    await new Promise((r) => late.close(r))
    s.backs[0]!.port = port
    const all = Promise.all(Array.from({ length: 5 }, () => s.get('/api/launch/prepare', {}, { method: 'POST', body: '{}' })))
    await wait(100)
    // Now the front knows that it is gone, and then it is there again.
    s.backs[0]!.up = false
    await wait(300)
    late.listen(port, '127.0.0.1')
    ends.push(() => { late.closeAllConnections(); late.close() })
    await wait(100)
    s.backs[0]!.up = true; s.front.line.next()
    expect((await all).map((r) => r.text)).toEqual(Array(5).fill('launched'))
    expect(heard).toBe(5)
  })

  test('while somebody who only looks is answered by another try', async () => {
    let n = 0
    const s = await site([(_, res) => (++n < 3 ? res.destroy() : res.end('here'))])
    expect((await s.get('/api/games/x/runs')).text).toBe('here')
  })
})

describe('when it is full', () => {
  const never: Answer = () => {}
  const patience = { write: 40, heavy: 40, read: 40, chain: 40 }
  test('a page says so and opens by itself, and a program gets a word it knows', async () => {
    const s = await site([never], { patience })
    s.backs[0]!.busy = { ...AT_ONCE }
    const page = await s.get('/g/x', { accept: 'text/html' })
    expect(page).toMatchObject({ status: 503, headers: { 'retry-after': '5', 'cache-control': 'no-store' } })
    expect(page.text).toContain('Many people are here right now'); expect(page.text).toContain('http-equiv="refresh"')
    expect(JSON.parse((await s.get('/api/games')).text).code).toBe('busy')
  })

  test('health says whether it can answer, and goes on in a rush', async () => {
    let why: string | null = 'starting'
    const s = await site([never], { notReady: () => why })
    expect(await s.get('/api/health')).toMatchObject({ status: 503, text: '{"ready":false,"why":"starting"}' })
    why = null
    s.backs[0]!.busy = { ...AT_ONCE }
    expect(await s.get('/api/health')).toMatchObject({ status: 200, text: '{"ready":true}' })
    expect(s.asked).toHaveLength(0)
  })

  test('an update lets everybody finish and takes nobody new', async () => {
    const s = await site([(_, res) => setTimeout(() => res.end('done'), 150)]), open = s.get('/api/launch', {}, { method: 'POST' })
    await wait(30)
    const left = s.front.leave({ serving: 60, proxyKeeps: 2000 })
    await wait(10)
    expect(await s.get('/api/health')).toMatchObject({ status: 503, headers: { connection: 'close' } })
    expect((await open).text).toBe('done')
    await left
    await expect(s.get('/g/x')).rejects.toThrow()
  })
})

describe('the line', () => {
  const back = (main = true): Back => ({ name: 'x', main, up: true, busy: { write: 0, heavy: 0, read: 0, chain: 0 } })
  test('looks go to the reader with the least to do, everything else to the main program', async () => {
    const [m, a, b] = [back(), back(false), back(false)], line = createLine([m, a, b])
    a.busy.read = 2
    const at = async (kind: 'read' | 'write' | 'heavy') => (await line.enter(kind)).back
    expect(await at('read')).toBe(b)
    expect(await at('write')).toBe(m)
    expect(await at('heavy')).toBe(m)
    a.up = b.up = false
    expect(await at('read')).toBe(m)
  })
  test('more launches than it can do at once wait in their order, and one that hangs up leaves the line', async () => {
    const m = back(), line = createLine([m]), went: number[] = [], gone = new AbortController()
    const seats = [await line.enter('heavy'), await line.enter('heavy')]
    const rest = [1, 2, 3].map((n) => line.enter('heavy', n === 2 ? gone.signal : undefined).then(() => { went.push(n) }, () => { went.push(-n) }))
    expect(line.waiting()).toEqual({ write: 0, heavy: 3, read: 0, chain: 0 })
    // Plays and trades do not wait for launches.
    expect((await line.enter('write')).back).toBe(m)
    gone.abort()
    for (const s of seats) { s.leave(); s.leave() }
    await Promise.all(rest)
    expect(went).toEqual([-2, 1, 3])
  })
  test('a launch that waits for an AI model or for Solana does not hold up the next one', async () => {
    const m = back(), line = createLine([m], undefined, { ms: 20, most: { write: 9, heavy: 3, read: 9, chain: 9 } }), went: Seat[] = []
    for (let n = 0; n < 9; n++) void line.enter('heavy').then((s) => { went.push(s) })
    await wait(10)
    expect(went).toHaveLength(2)
    // Two more begin, and those become the third and fourth that wait for somebody else. That is enough of them.
    await wait(90)
    expect(went).toHaveLength(4)
    went[0]!.leave(); went[1]!.leave()
    await wait(5)
    expect(went).toHaveLength(6)
    for (let n = 0; n < 9; n++) { went.forEach((s) => s.leave()); await wait(2) }
    expect(went).toHaveLength(9)
    expect(m.busy.heavy).toBe(0)
  })
  test('a launch that keeps the processor busy is not taken for one that waits', async () => {
    const m = { ...back(), lag: 2000 }, line = createLine([m], undefined, { ms: 10, most: { write: 9, heavy: 9, read: 9, chain: 9 } })
    let went = 0
    for (let n = 0; n < 6; n++) void line.enter('heavy').then(() => { went++ })
    await wait(60)
    expect(went).toBe(2)
    // It answers quickly again, so those two do wait for somebody else.
    m.lag = 5
    await wait(40)
    expect(went).toBeGreaterThan(2)
  })
  test('one program that is stuck, or a slow Solana, does not stop the pages', async () => {
    const most = { write: 9, heavy: 9, read: 30, chain: 30 }, [m, a, b] = [back(), back(false), back(false)], line = createLine([m, a, b], undefined, { ms: 10, most })
    b.up = false
    for (let n = 0; n < 60; n++) { void line.enter('read'); void line.enter('chain'); if (n % 20 === 0) await wait(15) }
    await wait(60)
    b.up = true
    expect((await line.enter('read')).back).toBe(b)
    const quote = createLine([back()], undefined, { ms: 10, most })
    for (let n = 0; n < 90; n++) void quote.enter('chain')
    await wait(60)
    expect(quote.waiting().chain).toBeGreaterThan(0)
    expect((await quote.enter('read')).back.main).toBe(true)
  })
  test('one address cannot have a line for itself', async () => {
    const line = createLine([back()]), went: string[] = [], first = [await line.enter('heavy', undefined, 'much'), await line.enter('heavy', undefined, 'much')]
    const many = Array.from({ length: 150 }, () => line.enter('heavy', undefined, 'much').then((s) => { went.push('much'); return s }, () => null))
    expect(line.waiting().heavy).toBe(100)
    void line.enter('heavy', undefined, 'one').then(() => went.push('one'))
    first[0]!.leave()
    await wait(1)
    expect(went).toEqual(['one'])
    first[1]!.leave()
    await wait(1)
    expect(went).toEqual(['one', 'much'])
    void many
  })
  test('nobody waits longer than he would', async () => {
    const line = createLine([{ ...back(), up: false }], { write: 10, heavy: 10, read: 10, chain: 10 })
    await expect(line.enter('read')).rejects.toBeInstanceOf(Full)
    expect(line.waiting().read).toBe(0)
  })
  test('what counts as looking', () => {
    for (const at of ['/', '/g/x', '/explore', '/api/games', '/api/games/x', '/api/games/x/feed', '/api/config', '/api/play/x/1/index.html', '/api/stats']) expect(kindOf('GET', at), at).toBe('read')
    // A tape, an order or an admin page belongs to one person, and a name that nobody knows could be anything.
    for (const at of ['/api/games/x/runs', '/api/games/x/feed/more', '/api/admin/overview', '/api/orders/1', '/api/new']) expect(kindOf('GET', at), at).toBe('write')
    for (const at of ['/api/launch/prepare', '/api/plan', '/api/ask', '/api/upload']) expect(kindOf('POST', at), at).toBe('heavy')
    for (const at of ['/api/launch', '/api/games/x/run', '/api/games', '/']) expect(kindOf('POST', at), at).toBe('write')
  })
})

describe('files', () => {
  const load = () => loadFiles(ROOT, DIST)
  const none: Answer = (_, res) => res.writeHead(404).end('next')
  test('come packed in the best way that a browser reads', async () => {
    const s = await site([none], { files: await load() }), at = '/_next/static/chunks/%5Bslug%5D/page.js'
    const br = await s.get(at, { 'accept-encoding': 'gzip, br' }), gz = await s.get(at, { 'accept-encoding': 'gzip' }), plain = await s.get(at)
    expect([br, gz, plain].map((r) => r.headers['content-encoding'])).toEqual(['br', 'gzip', undefined])
    expect([brotliDecompressSync(br.raw), gunzipSync(gz.raw), plain.raw].map(String)).toEqual([SCRIPT, SCRIPT, SCRIPT])
    expect(br.headers).toMatchObject({ 'cache-control': 'public, max-age=31536000, immutable', vary: 'Accept-Encoding', 'x-content-type-options': 'nosniff' })
    expect(await s.get(at, { 'if-none-match': String(br.headers.etag) })).toMatchObject({ status: 304 })
    expect(s.asked).toEqual([])
  })
  test('an engine is kept for ever only under the name of what is in it', async () => {
    const s = await site([none], { files: await load() }), tag = engineTag(path.join(PUBLIC, 'engine/v1/engine.js'))
    const kept = async (q: string) => (await s.get(`/engine/v1/engine.js${q}`)).headers['cache-control']
    expect([await kept(`?v=${tag}`), await kept(''), await kept('?v=old')]).toEqual(['public, max-age=31536000, immutable', 'public, max-age=0', 'public, max-age=0'])
    expect((await s.get('/engine/v1/engine.js')).headers).toMatchObject({ 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' })
  })
  test('a film can be asked for in parts', async () => {
    const s = await site([none], { files: await load() })
    expect(await s.get('/brand/clip.mp4', { range: 'bytes=2-4' })).toMatchObject({ status: 206, text: '234', headers: { 'content-range': 'bytes 2-4/10' } })
    expect((await s.get('/brand/clip.mp4', { range: 'bytes=20-' })).status).toBe(416)
    expect([readRange('bytes=-3', 10), readRange('bytes=0-99', 10), readRange('items=1', 10), readRange(undefined, 10)]).toEqual([{ from: 7, to: 9 }, { from: 0, to: 9 }, null, null])
  })
  test('nothing but the public folder and the scripts of the site can be asked for', async () => {
    const s = await site([none], { files: await load() })
    for (const at of ['/../package.json', '/%2e%2e/.env', '/engine/../../.env', '/_next/static/../server/x.js', '/packed/x.br', '/nothing.js']) expect((await s.get(at)).text, at).toBe('next')
  })
})
