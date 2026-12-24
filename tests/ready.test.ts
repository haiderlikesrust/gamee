import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'

// Whether a web server gets visitors, and how it leaves during an update.

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-ready-'))
const holder = globalThis as { __plootClosing?: boolean }

/** The modules as a new process has them, with these settings. */
async function site(settings: Record<string, string> = {}) {
  vi.resetModules()
  Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', SESSION_SECRET: '', ...settings })
  const { notReady, closeGently } = await import('../src/lib/server/ready')
  const { GET } = await import('../src/app/api/health/route')
  return { notReady, closeGently, ask: async () => { const r = GET(); return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() } } }
}
const closeDb = async () => { (await import('../src/lib/server/db')).db().close(); delete (globalThis as { __plootDb?: unknown }).__plootDb }

beforeEach(() => { holder.__plootClosing = undefined })
afterAll(async () => { holder.__plootClosing = undefined; await closeDb().catch(() => {}); rmSync(DATA, { recursive: true, force: true }) })

test('ready when the database opens, and never from a cache', async () => {
  const { ask } = await site()
  expect(await ask()).toEqual({ status: 200, cache: 'no-store', body: { ready: true } })
})

test('a public site with a short key for sign-ins gets no visitors, and says so without giving anything away', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const short = await site({ SITE_URL: 'https://example.com', SESSION_SECRET: 'short' })
  expect(await short.ask()).toMatchObject({ status: 503, body: { ready: false, why: 'settings' } })
  await short.ask()
  // Asked every few seconds, but the log hears each reason once.
  expect(log).toHaveBeenCalledTimes(1)
  const { ask } = await site({ SITE_URL: 'https://example.com', SESSION_SECRET: 'x'.repeat(32) })
  expect((await ask()).status).toBe(200)
  log.mockRestore()
})

test('with play money a public site makes its own key, and with real money it does not get ready without one', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const demo = await site({ SITE_URL: 'https://example.com' })
  expect((await demo.ask()).status).toBe(200)
  expect(existsSync(path.join(DATA, 'session.key'))).toBe(true)
  writeFileSync(path.join(DATA, 'session.key'), 'half of it')
  const broken = await site({ SITE_URL: 'https://example.com' })
  expect(await broken.ask()).toMatchObject({ status: 503, body: { ready: false, why: 'data' } })
  rmSync(path.join(DATA, 'session.key'))
  const real = await site({ SITE_URL: 'https://example.com', CHAIN_MODE: 'devnet' })
  expect(await real.ask()).toMatchObject({ status: 503, body: { ready: false, why: 'settings' } })
  expect(existsSync(path.join(DATA, 'session.key'))).toBe(false)
  log.mockRestore()
})

test('not ready when the data folder cannot be used', async () => {
  await closeDb()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  // A file where the folder should be: the same as a folder of somebody else, and it works on Windows.
  const { ask } = await site({ DATA_DIR: import.meta.filename })
  expect(await ask()).toMatchObject({ status: 503, body: { ready: false, why: 'data' } })
  expect(log).toHaveBeenCalledTimes(1)
  log.mockRestore()
  expect((await (await site()).ask()).status).toBe(200)
})

test('asked to stop: says so at once, answers for a while, and leaves when the last answer is out', async () => {
  const { closeGently, ask } = await site()
  const before = process.listeners('SIGTERM')
  const say = vi.spyOn(console, 'log').mockImplementation(() => {})
  const server = http.createServer((req, res) => { setTimeout(() => res.end(req.url), req.url === '/slow' ? 900 : 0) })
  server.keepAliveTimeout = 60_000
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), other = new http.Agent({ keepAlive: true })
  const get = (url: string, a = agent) => new Promise<{ text: string; connection?: string; reused: boolean }>((done, no) => {
    const q = http.get({ port: (server.address() as AddressInfo).port, path: url, agent: a }, (res) => { let text = ''; res.on('data', (d) => { text += d }).on('end', () => done({ text, connection: res.headers.connection, reused: q.reusedSocket })) }).on('error', no)
  })
  try {
    process.removeAllListeners('SIGTERM')
    // What Next does when it hears the signal.
    const left = new Promise<number>((done) => process.on('SIGTERM', () => server.close(() => done(Date.now()))))
    const exit = vi.fn()
    closeGently({ serving: 400, atMost: 5000, exit })
    expect(await get('/a')).toEqual({ text: '/a', connection: 'keep-alive', reused: false })
    const slow = get('/slow', other)
    await new Promise((r) => setTimeout(r, 50))
    process.emit('SIGTERM')
    process.emit('SIGTERM')
    expect(await ask()).toMatchObject({ status: 503, body: { ready: false, why: 'closing' } })
    // Over the connection that was open before, and it is the last request on it.
    expect(await get('/b')).toEqual({ text: '/b', connection: 'close', reused: true })
    expect(await get('/c')).toEqual({ text: '/c', connection: 'close', reused: false })
    expect((await slow).text).toBe('/slow')
    const answered = Date.now()
    // Not a minute later, although these connections could have stayed open for as long.
    expect(await left - answered).toBeLessThan(500)
    expect(exit).not.toHaveBeenCalled()
  } finally {
    process.removeAllListeners('SIGTERM')
    for (const f of before) process.on('SIGTERM', f)
    agent.destroy(); other.destroy(); server.closeAllConnections(); server.close(); say.mockRestore()
  }
})

test('a connection that the proxy keeps is never closed before its last answer', async () => {
  const { closeGently } = await site()
  const before = process.listeners('SIGTERM')
  const say = vi.spyOn(console, 'log').mockImplementation(() => {})
  const server = http.createServer((req, res) => { req.resume().on('end', () => res.end('kept')) })
  server.keepAliveTimeout = 60_000
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  /** One connection of the proxy. Resolves with what came back, or with nothing when it was closed instead. */
  const connect = async () => {
    const s = net.connect((server.address() as AddressInfo).port, '127.0.0.1')
    await new Promise<void>((r) => s.on('connect', () => r()))
    let gone = 0
    s.on('close', () => { gone = Date.now() }).on('error', () => {})
    return {
      gone: () => gone,
      end: () => s.destroy(),
      post: () => new Promise<string>((r) => { s.once('data', (d) => r(String(d))).once('close', () => r('')); s.write('POST /score HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n42') }),
    }
  }
  try {
    process.removeAllListeners('SIGTERM')
    let left = 0
    process.on('SIGTERM', () => { left = Date.now(); server.close() })
    closeGently({ serving: 100, proxyKeeps: 1500, atMost: 9000, exit: vi.fn() })
    const many = await Promise.all(Array.from({ length: 20 }, connect)), quiet = await connect()
    for (const c of [...many, quiet]) expect(await c.post()).toMatch(/kept$/)
    process.emit('SIGTERM')
    const asked = Date.now()
    // Long after no new connection can come any more, a score arrives on each of the old ones.
    await new Promise((r) => setTimeout(r, 600))
    expect(many.filter((c) => c.gone())).toEqual([])
    const answers = await Promise.all(many.map((c) => c.post()))
    expect(answers.filter((a) => !/^HTTP\/1\.1 200 [^]*connection: close[^]*kept$/i.test(a))).toEqual([])
    // One is still there, so it waits. It would be used the same way, until the proxy surely has let go of it.
    expect(left).toBe(0)
    await vi.waitFor(() => expect(quiet.gone()).toBeGreaterThan(0), { timeout: 4000 })
    expect(left - asked).toBeGreaterThanOrEqual(1500)
    quiet.end()
  } finally {
    process.removeAllListeners('SIGTERM')
    for (const f of before) process.on('SIGTERM', f)
    server.closeAllConnections(); server.close(); say.mockRestore()
  }
})

test('a request that never ends does not keep it for good', async () => {
  const { closeGently } = await site()
  const before = process.listeners('SIGTERM')
  const say = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    process.removeAllListeners('SIGTERM')
    const code = await new Promise((exit) => { closeGently({ serving: 10, atMost: 60, exit }); process.emit('SIGTERM'); setTimeout(() => {}, 1000) })
    expect(code).toBe(143)
  } finally {
    process.removeAllListeners('SIGTERM')
    for (const f of before) process.on('SIGTERM', f)
    say.mockRestore()
  }
})
