import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, expect, test, vi } from 'vitest'

// The program that lends its browsers to the worker, over real HTTP. The browser behind it is a small server that answers.

const ROOT = mkdtempSync(path.join(tmpdir(), 'ploot-testers-')), KEY = 'k'.repeat(40)
Object.assign(process.env, { DATA_DIR: path.join(ROOT, 'data'), CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', TESTERS_KEY: KEY })

const world = { opens: true, kit: 'same', closed: 0, dirs: [] as string[] }
const browser: Server = createServer()
browser.on('upgrade', (req, line) => { line.on('error', () => {}); line.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: upgrade\r\nx-path: ${req.url}\r\nx-key: ${req.headers.authorization ?? 'none'}\r\n\r\n`); line.on('data', (b) => line.write(`echo ${b}`)) })
await new Promise<void>((r) => browser.listen(0, '127.0.0.1', r))
vi.mock('../src/lib/server/ai/stage', () => ({
  drawsInSoftware: async () => { if (!world.opens) throw new Error('No usable sandbox!'); return true },
  openForOthers: async (dir: string) => {
    if (!world.opens) throw new Error('No usable sandbox!')
    world.dirs.push(dir)
    return { name: 'Chrome', origin: 'http://127.0.0.1:1', software: true, port: (browser.address() as AddressInfo).port, path: '/secret', close: async () => { world.closed++ } }
  },
}))
const { pack, unpack } = await import('../src/lib/server/ai/parcel')
const { allTesters, kitHash, lookAtTesters, testers, testersKey } = await import('../src/lib/server/ai/testers')
const { startTester } = await import('../tester/server')
const { kvGet, db } = await import('../src/lib/server/db')

const game = path.join(ROOT, 'game'), dir = path.join(ROOT, 'builds')
for (const [f, text] of [['main.js', 'export {}'], ['test.js', 'test'], ['manifest.json', '{}'], ['assets/sky one.webp', 'x'.repeat(5000)], ['src/main.js', 'source'], ['main.js.map', '{}']] as const) { mkdirSync(path.dirname(path.join(game, f)), { recursive: true }); writeFileSync(path.join(game, f), text) }
mkdirSync(dir)
const open: Awaited<ReturnType<typeof startTester>>[] = []
const start = async (o: Partial<Parameters<typeof startTester>[0]> = {}) => { const t = await startTester({ key: KEY, places: 1, port: 0, dir, ...o }); open.push(t); return { t, url: `http://127.0.0.1:${t.port}` } }
const auth = { authorization: `Bearer ${KEY}` }
const send = (url: string, body: Buffer = pack(game, { game: 'g1', sharp: 1, args: [] }), headers: Record<string, string> = auth) => fetch(`${url}/stage`, { method: 'POST', headers, body: new Uint8Array(body) })
const until = async (ok: () => boolean) => { for (let n = 0; !ok() && n < 200; n++) await new Promise((r) => setTimeout(r, 10)); expect(ok()).toBe(true) }
/** Opens the line to the browser by hand, and says what came back. */
const dial = (port: number, at: string, key = KEY) => new Promise<{ head: string; say: (s: string) => Promise<string>; end: () => void }>((ok) => {
  const line = connect(port, '127.0.0.1', () => line.write(`GET ${at} HTTP/1.1\r\nhost: x\r\nconnection: upgrade\r\nupgrade: websocket\r\nauthorization: Bearer ${key}\r\n\r\n`))
  line.on('error', () => {})
  line.once('data', (b) => ok({ head: String(b), say: (s) => new Promise((r) => { line.once('data', (x) => r(String(x))); line.write(s) }), end: () => line.destroy() }))
})

afterEach(async () => { await Promise.all(open.splice(0).map((t) => t.stop(0))); Object.assign(world, { opens: true, closed: 0, dirs: [] }) })
afterAll(() => { browser.close(); db().close(); rmSync(ROOT, { recursive: true, force: true }) })

test('a build arrives whole, without its source, and no name leads out of the folder', () => {
  const to = path.join(ROOT, 'there')
  expect(unpack(pack(game, { game: 'g1', sharp: 1.5, args: ['--x'] }), to)).toEqual({ game: 'g1', sharp: 1.5, args: ['--x'] })
  expect(readdirSync(to, { recursive: true }).map(String).map((f) => f.replaceAll('\\', '/')).sort()).toEqual(['assets', 'assets/sky one.webp', 'main.js', 'manifest.json', 'test.js'])
  const bad = (p: string) => { const h = Buffer.from(JSON.stringify({ game: 'g', sharp: 1, args: [], files: [{ path: p, bytes: 1 }] })), size = Buffer.alloc(4); size.writeUInt32LE(h.length); return Buffer.concat([size, h, Buffer.from('x')]) }
  for (const p of ['../x.js', 'a/../../x.js', '/etc/x', 'C:/x', '..\\x', '.hidden', 'a//b']) expect(() => unpack(bad(p), to), p).toThrow('not a build')
  expect(() => unpack(Buffer.from('nonsense'), to)).toThrow()
})

test('nobody gets in without the key, and the health check says nothing else', async () => {
  const { url } = await start()
  expect(await (await fetch(`${url}/health`)).json()).toEqual({ ok: true })
  for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(40)}` }] as Record<string, string>[]) {
    expect((await fetch(`${url}/about`, { headers })).status).toBe(401)
    expect((await send(url, undefined, headers)).status).toBe(401)
  }
  expect(world.dirs).toEqual([])
  expect(await (await fetch(`${url}/about`, { headers: auth })).json()).toEqual({ kit: kitHash(), places: 1, trouble: null })
})

test('it opens a build, passes the words on without its key, and is empty when the worker hangs up', async () => {
  const { t, url } = await start(), says = await (await send(url)).json() as { id: string; software: boolean }
  expect(says).toMatchObject({ name: 'Chrome', software: true })
  expect(readdirSync(world.dirs[0]!)).toContain('main.js')
  // Only so many at once.
  expect((await send(url)).status).toBe(409)
  expect((await dial(t.port, `/stage/${says.id}`, 'y'.repeat(40))).head).toMatch(/^HTTP\/1.1 404/)
  const line = await dial(t.port, `/stage/${says.id}`)
  expect(line.head).toContain('x-path: /secret')
  expect(line.head).toContain('x-key: none')
  expect(await line.say('hello')).toBe('echo hello')
  expect((await dial(t.port, `/stage/${says.id}`)).head).toMatch(/^HTTP\/1.1 404/)
  line.end()
  await until(() => t.count().open === 0)
  expect(world.closed).toBe(1)
  expect(readdirSync(dir)).toEqual([])
  expect((await send(url)).status).toBe(200)
})

test('a build that nobody comes for is closed again, and one that is given back too', async () => {
  const { t, url } = await start({ waitMs: 30 })
  await send(url)
  await until(() => t.count().open === 0)
  const { url: next } = await start(), { id } = await (await send(next)).json() as { id: string }
  await fetch(`${next}/stage/${id}`, { method: 'DELETE', headers: auth })
  expect(readdirSync(dir)).toEqual([])
  expect(world.closed).toBe(2)
})

test('the worker finds them, and says why one is of no use', async () => {
  const { url } = await start({ places: 2 }), wrong = await start({ key: 'z'.repeat(40) })
  const { env } = await import('../src/lib/server/env')
  Object.assign(env(), { TESTERS: `${url}, ${wrong.url}/, http://127.0.0.1:1234` })
  await lookAtTesters()
  expect(testers().map((t) => [t.url, t.most])).toEqual([[url, 2]])
  expect(allTesters().map((t) => t.why)).toEqual([null, expect.stringContaining('another key'), expect.stringContaining('does not answer')])
  expect(kvGet<{ why: string | null }[]>('testers')!.map((t) => t.why === null)).toEqual([true, false, false])
  Object.assign(env(), { TESTERS: undefined })
  await lookAtTesters()
  expect(kvGet('testers')).toBeUndefined()
})

test('where no browser opens nobody is sent, and it says so', async () => {
  world.opens = false
  const { url } = await start()
  expect((await fetch(`${url}/health`)).status).toBe(503)
  expect(await (await fetch(`${url}/about`, { headers: auth })).json()).toMatchObject({ trouble: 'No usable sandbox!' })
  expect((await send(url)).status).toBe(500)
  expect(readdirSync(dir)).toEqual([])
})

test('the worker writes the key once, for test programs on the same server', async () => {
  const { env } = await import('../src/lib/server/env'), file = path.join(ROOT, 'testers.key')
  Object.assign(env(), { TESTERS_KEY: undefined, TESTERS_KEY_FILE: file })
  expect(testersKey()).toBeNull()
  const key = testersKey(true)
  expect(key).toMatch(/^[\w-]{43}$/)
  expect(testersKey(true)).toBe(key)
  Object.assign(env(), { TESTERS_KEY: KEY, TESTERS_KEY_FILE: undefined })
})
