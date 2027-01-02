import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { createPass } from '../src/lib/site-pass'

// What /api/production says about the settings of the site and the worker, and who may read it.

const address = () => bs58.encode(nacl.sign.keyPair().publicKey)
const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-production-')), owner = address(), ops = address()
const SECRET = 'session-secret-0123456789-0123456789', SEED = 'treasury-seed-0123456789-0123456789', KEY = 'sk-or-very-secret', HIDDEN = 'hidden-rpc-key'
const GOOD: Record<string, string> = {
  CHAIN_MODE: 'mainnet', AI_MODE: 'openrouter', SITE_URL: 'https://example.com', SESSION_SECRET: SECRET, TREASURY_SEED: SEED, OPS_WALLET: ops, OPENROUTER_API_KEY: KEY, ADMIN_WALLETS: owner,
  RPC_URL: `https://rpc.example.com/${HIDDEN}/`, BROWSER_RPC_URL: 'https://open.example.com', PAYOUTS_ENABLED: 'true', ROOMS_URL: 'https://example.com', ROOMS_KEY_FILE: '/rooms-key/key', BACKUP_MIRROR: './mirror',
}
const ALL = [...Object.keys(GOOD), 'SITE_PASSWORD', 'STARTER_BUDGET_USD', 'MODEL_FIXER', 'TREASURY_SEED_OLD', 'PLOOT_TEST_GAMES', 'FAIR_PLAY', 'PARTS']

/** A new process with these settings. */
async function as(settings: Record<string, string>) {
  await (await import('../src/lib/server/db')).db().close()
  delete (globalThis as { __plootDb?: unknown }).__plootDb
  vi.resetModules()
  for (const name of ALL) process.env[name] = ''
  Object.assign(process.env, { DATA_DIR: DATA, ...settings })
  return { ...(await import('../src/lib/server/production')), kv: await import('../src/lib/server/db') }
}
const withWorker = async (worker: Record<string, string> = GOOD) => {
  const w = await as(worker)
  ;(await import('../src/lib/server/launch')).noteSeed()
  w.noteSettings()
  w.kv.kvSet('worker.lease', { until: Date.now() + 60_000, startedAt: Date.now() })
  w.kv.kvSet('keeper', { address: owner, sol: 0.1, at: Date.now() })
}
const names = (l: { setting: string; where: string }[]) => l.map((x) => `${x.setting} ${x.where}`).sort()

process.env.DATA_DIR = DATA
beforeEach(async () => { const { kv } = await as({}); kv.run('DELETE FROM kv') })
afterAll(async () => { (await import('../src/lib/server/db')).db().close(); rmSync(DATA, { recursive: true, force: true }) })

test('with everything in place it is ready', async () => {
  await withWorker()
  const v = (await as(GOOD)).productionView()
  expect(v).toMatchObject({ ready: true, summary: 'Ready.', missing: [], better: [], last: [], alsoNeeded: [], worker: { running: true } })
  expect(v.fine).toEqual(expect.arrayContaining(['CHAIN_MODE', 'SESSION_SECRET', 'TREASURY_SEED', 'ADMIN_WALLETS', 'BACKUP_MIRROR']))
  const locked = (await as({ ...GOOD, SITE_PASSWORD: 'open sesame' })).productionView()
  expect(locked).toMatchObject({ ready: true, summary: 'Ready. Only the last step is left.', last: [{ setting: 'SITE_PASSWORD', where: 'site' }] })
})

test('with an empty file it names everything that real money needs', async () => {
  const v = (await as({})).productionView()
  expect(v.ready).toBe(false)
  expect(v.missing.map((l) => l.setting).sort()).toEqual(['ADMIN_WALLETS', 'AI_MODE', 'BROWSER_RPC_URL', 'CHAIN_MODE', 'OPENROUTER_API_KEY', 'OPS_WALLET', 'RPC_URL', 'SESSION_SECRET', 'SITE_URL', 'TREASURY_SEED'])
  expect(v.better.map((l) => l.setting)).toEqual(['PAYOUTS_ENABLED', 'ROOMS_URL'])
  expect(v.alsoNeeded[0]).toContain('worker is not running')
})

test('the worker has settings of its own: a missing line, a different value, another seed', async () => {
  await withWorker({ ...GOOD, SESSION_SECRET: `${SECRET}x`, TREASURY_SEED: `${SEED}x`, STARTER_BUDGET_USD: '0.5', BACKUP_MIRROR: '', MODEL_FIXER: 'some/model' })
  const v = (await as(GOOD)).productionView()
  expect(names(v.missing)).toEqual(['SESSION_SECRET worker', 'TREASURY_SEED worker'])
  expect(v.missing[0]!.todo).toContain('different values')
  expect(names(v.better)).toEqual(['BACKUP_MIRROR worker', 'MODEL_FIXER worker', 'STARTER_BUDGET_USD worker'])
  expect(v.fine).not.toContain('SESSION_SECRET')
  // The same value written in another way is the same.
  await withWorker({ ...GOOD, STARTER_BUDGET_USD: '1.00' })
  expect((await as(GOOD)).productionView().ready).toBe(true)
  await withWorker({ ...GOOD, PAYOUTS_ENABLED: '', STARTER_BUDGET_USD: '0.5' })
  const both = (await as({ ...GOOD, PAYOUTS_ENABLED: '', STARTER_BUDGET_USD: '0.5' })).productionView()
  expect(names(both.better)).toEqual(['PAYOUTS_ENABLED site and worker', 'STARTER_BUDGET_USD site and worker'])
})

test('visitors need a connection without a key, and the keeper needs SOL', async () => {
  await withWorker()
  const s = await as({ ...GOOD, BROWSER_RPC_URL: '' })
  s.kv.kvSet('keeper', { address: owner, sol: 0.01, at: Date.now() })
  const v = s.productionView()
  expect(names(v.missing)).toEqual(['BROWSER_RPC_URL site'])
  expect(v.alsoNeeded).toEqual([expect.stringContaining(owner)])
  expect(v.summary).toBe('Not ready: 2 things are missing.')
  const open = (await as({ ...GOOD, BROWSER_RPC_URL: `https://rpc.example.com/${HIDDEN}/` })).productionView()
  expect(names(open.better)).toEqual(['BROWSER_RPC_URL site'])
})

test('no value ever gets into the answer or into what the worker writes down', async () => {
  await withWorker({ ...GOOD, SESSION_SECRET: `${SECRET}x`, TREASURY_SEED: `${SEED}x` })
  const s = await as({ ...GOOD, SITE_PASSWORD: 'open sesame', BROWSER_RPC_URL: `https://rpc.example.com/${HIDDEN}/`, MODEL_FIXER: 'some/model' })
  const all = JSON.stringify(s.productionView()) + JSON.stringify(s.kv.all('SELECT value FROM kv'))
  for (const secret of [SECRET, SEED, KEY, HIDDEN, 'open sesame', 'some/model', ops]) expect(all).not.toContain(secret)
})

test('only whoever has typed the password or is an admin may read it', async () => {
  const ask = async (settings: Record<string, string>, cookie?: (c: typeof import('../src/lib/server/auth')) => string) => {
    await as(settings)
    const { GET } = await import('../src/app/api/production/route')
    const r = await GET(new Request('https://example.com/api/production', { headers: cookie ? { cookie: cookie(await import('../src/lib/server/auth')) } : {} }), { params: Promise.resolve({}) })
    return { status: r.status, cache: r.headers.get('cache-control'), text: await r.text() }
  }
  const signed = (w: string) => (a: typeof import('../src/lib/server/auth')) => a.sessionCookie(w).split(';')[0]!
  const locked = { ...GOOD, SITE_PASSWORD: 'open sesame' }
  const { createFront } = await import('../web/front'), http = await import('node:http')
  const front = createFront({ files: null, backs: [], notReady: () => null, log: () => {}, lock: { password: 'open sesame', secret: SECRET } })
  await new Promise<void>((r) => front.server.listen(0, '127.0.0.1', r))
  const pass = await new Promise<string>((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port: front.port, path: '/unlock', method: 'POST', headers: { 'x-forwarded-for': '203.0.113.5', 'content-type': 'application/x-www-form-urlencoded' } }, (r) => { r.resume(); ok(r.headers['set-cookie']![0]!.split(';')[0]!) })
    q.on('error', no); q.end('password=open+sesame')
  })
  front.server.closeAllConnections(); front.server.close()

  for (const [settings, who] of [[locked, undefined], [GOOD, undefined], [GOOD, () => pass], [GOOD, signed(address())], [locked, signed(address())], [{ ...locked, SITE_PASSWORD: 'another one' }, () => pass], [locked, () => `ploot_lock=${Date.now() + 1e6}.${'a'.repeat(43)}`]] as const) {
    const r = await ask(settings, who)
    expect([r.status, r.text.includes('missing')]).toEqual([401, false])
  }
  for (const [settings, who] of [[locked, () => pass], [GOOD, signed(owner)], [locked, signed(owner)]] as const) {
    const r = await ask(settings, who)
    expect([r.status, r.cache]).toEqual([200, 'no-store'])
    expect(JSON.parse(r.text)).toHaveProperty('missing')
    expect(r.text).toContain('\n  "missing"')
  }
  expect(createPass('')).toBeNull()
})
