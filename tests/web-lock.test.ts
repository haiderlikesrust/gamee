import http, { type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import { createFront, type Place } from '../web/front'

// The lock in front of the whole site, over real HTTP. The program behind it says what it was asked.

const ends: (() => void)[] = []
afterEach(() => { for (const e of ends.splice(0)) e() })
const PASSWORD = 'a long & odd "pässword"', COIN = 'So11111111111111111111111111111111111111112'

async function site(password: string | undefined, more: { secret?: string; secure?: boolean; now?: () => number } = {}) {
  const asked: string[] = []
  const s = http.createServer((req, res) => { asked.push(`${req.method} ${req.url}`); req.resume(); res.end('inside') })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const back: Place = { name: 'main', main: true, port: (s.address() as AddressInfo).port, up: true, busy: { write: 0, heavy: 0, read: 0, chain: 0 } }
  const front = createFront({ files: null, backs: [back], notReady: () => null, log: () => {}, lock: { password, ...more } })
  await new Promise<void>((r) => front.server.listen(0, '127.0.0.1', r))
  ends.push(() => { for (const x of [s, front.server]) { x.closeAllConnections(); x.close() } })
  /** Like somebody from outside: the proxy says for whom it asks. */
  const ask = (path: string, headers: Record<string, string> = {}, o: { method?: string; body?: string; from?: string | null } = {}) => new Promise<{ status: number; headers: IncomingHttpHeaders; text: string }>((ok, no) => {
    const req = http.request({ host: '127.0.0.1', port: front.port, path, method: o.method ?? 'GET', headers: { accept: 'text/html', ...(o.from !== null && { 'x-forwarded-for': o.from ?? '203.0.113.5' }), ...headers } }, async (r) => { let text = ''; for await (const p of r) text += String(p); ok({ status: r.statusCode!, headers: r.headers, text }) })
    req.on('error', no); req.end(o.body)
  })
  const type = (password: string, to = '/', from?: string) => ask('/unlock', { 'content-type': 'application/x-www-form-urlencoded' }, { method: 'POST', body: new URLSearchParams({ password, to }).toString(), from })
  const passOf = async () => ({ cookie: (await type(PASSWORD)).headers['set-cookie']![0]!.split(';')[0]! })
  return { asked, ask, type, passOf }
}

describe('the lock of the site', () => {
  test('without a password everybody comes in', async () => {
    for (const p of [undefined, '', '   ']) expect((await (await site(p)).ask('/')).text).toBe('inside')
  })

  test('with one, no page and no question gets through', async () => {
    const s = await site(PASSWORD)
    for (const at of ['/', '/explore', '/admin', `/g/${COIN}`, '/api/config', '/api/games', '/_next/static/chunks/a.js', '/brand/clips/fps.mp4', '/api/play/x/1/index.html', '/api/play/try/fps/abc/index.html']) {
      const r = await s.ask(at)
      expect([at, r.status, r.headers['cache-control']]).toEqual([at, 401, 'no-store'])
    }
    for (const method of ['POST', 'PUT', 'DELETE']) expect((await s.ask(`/m/${COIN}`, {}, { method })).status).toBe(401)
    expect((await s.ask('/')).text).toContain('type="password"')
    expect(JSON.parse((await s.ask('/api/games')).text)).toMatchObject({ code: 'locked' })
    expect(JSON.parse((await s.ask('/explore', { rsc: '1' })).text)).toMatchObject({ code: 'locked' })
    expect(s.asked).toEqual([])
  })

  test('what coins on the chain and games in their frame need stays open', async () => {
    const s = await site(PASSWORD)
    for (const at of [`/m/${COIN}`, '/uploads/a1-b_2.webp', '/brand/empty.png', '/engine/v1/engine.js?v=abc', '/game-assets/hunt/tree_01.glb', '/api/play/x/1/main.js', '/api/play/look/t.k-1/assets/a.png']) expect([at, (await s.ask(at)).text]).toEqual([at, 'inside'])
    expect((await s.ask('/api/health')).status).toBe(200)
  })

  test('no way around it through an open place', async () => {
    const s = await site(PASSWORD)
    for (const at of ['/m/../admin', '/uploads/../admin', '/engine/../admin', '/engine/v1/../../admin', '/engine/%2e%2e/admin', '/engine/..%2fadmin', '/engine\\..\\admin', '/engine//admin', '/api/play/../config', '/api/play/x/1/./index.html', '/api/play/x/1/INDEX.HTML', '//engine/a', 'http://x/admin', '/enginex/a', `/m/${COIN}/x`, '/unlock/../admin']) expect([at, (await s.ask(at)).status]).toEqual([at, 401])
    expect(s.asked).toEqual([])
  })

  test('the right password opens everything, and leads to where somebody wanted to go', async () => {
    const s = await site(PASSWORD, { secure: true }), r = await s.type(` ${PASSWORD} `, `/g/${COIN}?tab=a`)
    expect([r.status, r.headers.location]).toEqual([303, `/g/${COIN}?tab=a`])
    expect(r.headers['set-cookie']![0]).toMatch(/^ploot_lock=\d{13}\.[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/)
    const pass = await s.passOf()
    for (const at of ['/', '/api/config', '/api/play/x/1/index.html']) expect((await s.ask(at, { cookie: `a=1; ${pass.cookie}; b=2` })).text).toBe('inside')
    expect((await s.ask('/api/orders', pass, { method: 'POST', body: '{}' })).text).toBe('inside')
    expect((await s.ask('/unlock', pass)).headers.location).toBe('/')
  })

  test('it never leads to another site, and never writes what somebody typed into the page', async () => {
    const s = await site(PASSWORD)
    for (const to of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/a\r\nX: y', '/unlock', '']) expect([to, (await s.type(PASSWORD, to)).headers.location]).toEqual([to, '/'])
    expect((await s.type('no', '/"><script>x</script>')).text).not.toContain('<script')
    expect((await s.ask('/?a="><script>')).text).not.toContain('<script')
  })

  test('a made-up, changed or old cookie does not open, and neither does one of another password or secret', async () => {
    let t = Date.now()
    const s = await site(PASSWORD, { secret: 'one', now: () => t }), pass = await s.passOf(), [until, sign] = pass.cookie.slice('ploot_lock='.length).split('.')
    for (const c of [`${Number(until) + 1}.${sign}`, `${until}.${'A'.repeat(43)}`, `${until}.`, 'yes', '']) expect((await s.ask('/', { cookie: `ploot_lock=${c}` })).status).toBe(401)
    expect((await (await site(`${PASSWORD}2`, { secret: 'one' })).ask('/', pass)).status).toBe(401)
    expect((await (await site(PASSWORD, { secret: 'two' })).ask('/', pass)).status).toBe(401)
    expect((await (await site(PASSWORD, { secret: 'one' })).ask('/', pass)).status).toBe(200)
    t += 31 * 86_400_000
    expect((await s.ask('/', pass)).status).toBe(401)
  })

  test('whoever guesses has to wait, and nobody else does', async () => {
    let t = Date.now()
    const s = await site(PASSWORD, { now: () => t })
    // All at once, so that nobody gets more tries by being quick. What a client writes in front of its address does not help.
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => s.type(`guess ${i}`, '/', `9.9.9.${i}, 203.0.113.5`)))
    expect(all.filter((r) => r.status === 401)).toHaveLength(10)
    expect(all.filter((r) => r.status === 429)).toHaveLength(20)
    expect((await s.type(PASSWORD)).status).toBe(429)
    expect((await s.type(PASSWORD, '/', '203.0.113.6')).status).toBe(303)
    t += 15 * 60_000
    expect((await s.type(PASSWORD)).status).toBe(303)
  })

  test('too much at the door is no password', async () => {
    const s = await site(PASSWORD)
    expect((await s.type(PASSWORD + ' '.repeat(20_000))).status).toBe(401)
  })

  test('the health check of our own container sees the home page, and nobody from outside can pretend to be it', async () => {
    const s = await site(PASSWORD)
    expect((await s.ask('/', {}, { from: null })).text).toBe('inside')
    for (const from of ['127.0.0.1', '::1', '203.0.113.5, 127.0.0.1']) expect((await s.ask('/', {}, { from })).status).toBe(401)
  })
})
