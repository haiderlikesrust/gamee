import child from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import bs58 from 'bs58'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { fees, HOUR, kit, plan, wallet } from './kit'

// The seed and the keys that come from it: they open exactly the right wallet, whoever launches what, and nobody but the
// owner ever gets to see them, neither on the site nor through a program that the site starts.

/** What the browser is started with. */
const browser = vi.hoisted(() => ({ options: [] as { env?: Record<string, string> }[] }))
vi.mock('playwright-core', () => ({ chromium: { launch: async (o: { env?: Record<string, string> }) => { browser.options.push(o); return { version: () => '1', close: async () => {} } } } }))
// The engine is built apart from the tests.
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>()
  const existsSync = (p: string) => String(p).endsWith('engine.js') || real.existsSync(p)
  return { ...real, existsSync, default: { ...real, existsSync } }
})

const OWNER = wallet()
const SECRETS = {
  TREASURY_SEED: 'seed-for-the-worst-day-0123456789-0123456789', TREASURY_SEED_OLD: 'older-seed-for-the-worst-day-0123456789-012',
  SESSION_SECRET: 'session-secret-for-the-worst-day-0123456789', OPENROUTER_API_KEY: 'sk-or-v1-for-the-worst-day-0123456789', COLLECTOR_CRYPT_API_KEY: 'cc-key-for-the-worst-day-0123456789',
}
const k = await kit('worst-keys', { ADMIN_WALLETS: OWNER, ...SECRETS })
const { saveImage } = await import('../src/lib/server/uploads')
const keys = await import('../src/lib/server/chain/keys')
const E = await import('../src/lib/server/env')
const { sessionCookie } = await import('../src/lib/server/auth')
const { finder } = await import('../src/lib/server/chain/find')
const { lookOnChain, putBack } = await import('../src/lib/server/recover')
const { keysCommand } = await import('../scripts/keys/command')

const logo = await saveImage(await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
const draft = (name: string, more: object = {}): Draft => ({
  name, symbol: 'KEYS', logo, description: `${name} is a game.`, links: {}, prompt: 'Drift racing in the rain', builder: 'claude', higgsfield: false, plugins: {},
  settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, economy: { ...blankEconomy(), treasury: plan({ fees: fees({ prizes: 100 }) }) }, ...more,
})
const settle = (p: { gameId: string; signable: { intent: string } }, who: string) => k.launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
const TMP = mkdtempSync(path.join(tmpdir(), 'ploot-worst-keys-'))
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

const said: string[] = []
beforeEach(() => { for (const how of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, how).mockImplementation((...a) => { said.push(a.map((x) => (x instanceof Error ? `${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) }) })

describe('which treasury a coin gets', () => {
  test('many launches at once, with everything a hostile page could add: each coin gets its own wallet, made by the server', async () => {
    const [ann, eve] = [wallet(), wallet()]
    const victim = await k.launch.prepareLaunch(draft('Victim'), ann, 0n)
    await settle(victim, ann)
    const theirs = k.row(victim.gameId)
    const evil = { id: theirs.id, gameId: theirs.id, mint: theirs.mint, coin: { mint: theirs.mint, secretKey: [1] }, treasury: theirs.treasury, slug: theirs.slug, status: 'live', creator: ann }
    // The same draft again would be the same coin, see between-launch. These only share the name.
    const made = await Promise.all(Array.from({ length: 12 }, (_, i) => k.launch.prepareLaunch(draft('Victim', { ...(i % 2 && evil), description: `Number ${i + 1}` }), eve, 0n)))
    const rows = [theirs, ...made.map((m) => k.row(m.gameId))]
    for (const what of ['id', 'mint', 'treasury', 'slug'] as const) expect(new Set(rows.map((r) => r[what])).size).toBe(rows.length)
    for (const r of rows) expect([r.treasury, r.id]).toEqual([keys.treasuryAddress(r.mint!), keys.gameIdOf(r.mint!)])
    expect(rows.slice(1).every((r) => r.creator === eve)).toBe(true)

    // The answer to one launch does not finish another one, and nobody finishes somebody else's.
    await expect(k.launch.confirmLaunch(made[0]!.gameId, `demo:${made[1]!.signable.intent}`)).rejects.toMatchObject({ code: 'bad_signature' })
    await expect(settle(made[0]!, ann)).rejects.toMatchObject({ code: 'wrong_wallet' })
    // The same one from several tabs at once is one coin, one first version and one start money.
    await Promise.all(Array.from({ length: 5 }, () => settle(made[2]!, eve)))
    expect(k.all('SELECT n FROM versions WHERE game_id = ?', made[2]!.gameId)).toEqual([{ n: 1 }])
    expect(k.all(`SELECT 1 FROM ledger WHERE game_id = ? AND kind = 'starter'`, made[2]!.gameId)).toHaveLength(1)
    expect(k.row(made[2]!.gameId).treasury).toBe(keys.treasuryAddress(made[2]!.mint))

    // Given up: nothing of it stays, and a late signature makes no coin that nobody knows.
    k.pass(2 * HOUR)
    await k.launch.sweepLaunches()
    expect(k.all(`SELECT 1 FROM games WHERE status = 'launching'`)).toEqual([])
    await expect(settle(made[3]!, eve)).rejects.toThrow()
    expect(k.get('SELECT 1 FROM demo_pools WHERE mint = ?', made[3]!.mint)).toBeUndefined()
  })

  test('a copy made in the second in which a launch gets its coin: the coin is on the chain, and the game is finished', async () => {
    const who = wallet()
    const p = await k.launch.prepareLaunch(draft('Half Way'), who, 0n)
    await k.chain().settle(p.signable.intent, `demo:${p.signable.intent}`)
    // What the copy knows.
    k.run('UPDATE games SET mint = NULL, pool = NULL, config = NULL WHERE id = ?', p.gameId)
    k.run('DELETE FROM intents WHERE game_id = ?', p.gameId)
    const chain = await finder()
    await putBack((await lookOnChain(chain)).ours, chain, async () => null)
    k.pass(6 * 60_000)
    await k.launch.sweepLaunches()
    expect(k.row(p.gameId)).toMatchObject({ status: 'live', mint: p.mint, creator: who, prompt: 'Drift racing in the rain', treasury: keys.treasuryAddress(p.mint) })
    k.releaseBooks()
  })

  test('nobody launches while the website and the worker have different seeds', async () => {
    k.launch.noteSeed()
    expect(k.launch.sameSeed()).toBe(true)
    const e = E.env()
    e.TREASURY_SEED = 'the website has read something else, for whatever reason'
    try {
      expect(k.launch.sameSeed()).toBe(false)
      await expect(k.launch.prepareLaunch(draft('Wrong Seed'), wallet(), 0n)).rejects.toMatchObject({ code: 'launches_stopped' })
      expect(said.join('\n')).toMatch(/different values of TREASURY_SEED/)
    } finally { e.TREASURY_SEED = SECRETS.TREASURY_SEED }
    expect((await k.launch.prepareLaunch(draft('Right Seed'), wallet(), 0n)).mint).toBeTruthy()
  })

  test('a seed that Next and Node read differently is refused in both, without showing it', () => {
    const dir = path.join(TMP, 'site')
    mkdirSync(dir)
    const seed = 'abcdefghijklmnopqrstuvwxyz$HOME0123456789$x-9'
    writeFileSync(path.join(dir, '.env.local'), `CHAIN_MODE=devnet\nOPS_WALLET=${OWNER}\nSESSION_SECRET=${'s'.repeat(40)}\nTREASURY_SEED=${seed}\n`)
    const nextEnv = path.resolve('node_modules/@next/env')
    const file = path.join(dir, 'try.mts')
    writeFileSync(file, `import { createRequire } from 'node:module'
      if (process.argv[2] === 'next') createRequire(import.meta.url)(${JSON.stringify(nextEnv)}).loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
      const { env } = await import(${JSON.stringify(pathToFileURL(path.resolve('src/lib/server/env.ts')).href)})
      try { env(); console.log('accepted ' + process.env.TREASURY_SEED!.length) } catch (e) { console.log((e as Error).message) }`)
    const run = (how: string) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([n]) => !(n in SECRETS) && !['CHAIN_MODE', 'OPS_WALLET', 'DATA_DIR'].includes(n))) as NodeJS.ProcessEnv
      return child.execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), file, how], { cwd: dir, env, stdio: ['ignore', 'pipe', 'ignore'] }).toString()
    }
    for (const how of ['next', 'node']) {
      expect(run(how)).toMatch(/TREASURY_SEED may only have letters, digits/)
      expect(run(how)).not.toContain('klmnop')
    }
    writeFileSync(path.join(dir, '.env.local'), `CHAIN_MODE=devnet\nOPS_WALLET=${OWNER}\nSESSION_SECRET=${'s'.repeat(40)}\nTREASURY_SEED=${'0123456789abcdef'.repeat(4)}\n`)
    for (const how of ['next', 'node']) expect(run(how)).toMatch('accepted 64')
  })
})

describe('the way back to every treasury', () => {
  // Shares no line with the site, only what docs/ARCHITECTURE.md says about the seed. It gets the seed and what the chain says.
  const TINY = `
    const { createHmac, createPrivateKey, createPublicKey } = require('node:crypto')
    const { seed, coins } = JSON.parse(require('node:fs').readFileSync(0, 'utf8'))
    const base58 = (bytes) => { const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; let n = BigInt('0x' + bytes.toString('hex')), s = ''; while (n) { s = A[Number(n % 58n)] + s; n /= 58n } for (const b of bytes) { if (b) break; s = '1' + s } return s }
    process.stdout.write(JSON.stringify(coins.map((coin) => {
      const secret = createHmac('sha256', seed).update('ploot-treasury:v2:' + coin).digest()
      const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), secret]), format: 'der', type: 'pkcs8' })
      const open = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32)
      return { coin, treasury: base58(open), key: base58(Buffer.concat([secret, open])) }
    })))`

  test('a tiny program with only the seed and the chain opens every treasury, and npm run keys gives the very same keys', async () => {
    for (const name of ['Alpha', 'Beta', 'Gamma']) { const who = wallet(); await settle(await k.launch.prepareLaunch(draft(name), who, 0n), who) }
    const pools = k.all<{ mint: string; state: string }>('SELECT mint, state FROM demo_pools').map((p) => ({ mint: p.mint, treasury: (JSON.parse(p.state) as { launch: { treasury: string } }).launch.treasury }))
    expect(pools.length).toBeGreaterThan(4)
    const out = JSON.parse(child.execFileSync(process.execPath, ['-e', TINY], { input: JSON.stringify({ seed: SECRETS.TREASURY_SEED, coins: pools.map((p) => p.mint) }), env: {} as NodeJS.ProcessEnv }).toString()) as { coin: string; treasury: string; key: string }[]
    expect(out.map((o) => [o.coin, o.treasury])).toEqual(pools.map((p) => [p.mint, p.treasury]))
    for (const o of out) {
      expect(k.get('SELECT treasury FROM games WHERE mint = ?', o.coin)).toEqual({ treasury: o.treasury })
      const lines: string[] = []
      await keysCommand([o.coin, '--reveal'], { t: { real: true, say: (l) => lines.push(l), ask: async (q) => (q.includes('SHOW') ? 'SHOW' : ''), askHidden: async () => '', wipe: () => {} }, chain: async () => { throw new Error('no network') } })
      expect(lines.join('\n')).toContain(`\n${o.key}\n`)
    }
  })
})

test('the switches and the keys work while the database is locked, broken or gone', { timeout: 60_000 }, () => {
  const data = path.join(TMP, 'dead site')
  mkdirSync(data)
  const file = path.join(data, 'ploot.db')
  const mint = keys.newCoin().mint
  const type = (...words: string[]) => {
    const r = child.spawnSync(process.execPath, ['--import', 'tsx', ...words], { encoding: 'utf8', env: { ...E.childEnv(), DATA_DIR: data, CHAIN_MODE: 'demo' } as unknown as NodeJS.ProcessEnv })
    return r.stdout + r.stderr
  }
  const works = () => {
    expect(type('scripts/stop.ts', 'stop', 'payouts')).toMatch(/PAYOUTS: STOPPED/)
    // A second person, a moment later.
    expect(type('scripts/stop.ts', 'stop', 'all')).toMatch(/PAYOUTS: STOPPED[^]*CARD PACKS: STOPPED/)
    expect(readdirSync(path.join(data, 'stop')).sort()).toEqual(['building', 'chat', 'launches', 'matches', 'packs', 'payouts'])
    expect(type('scripts/keys.ts', mint)).toContain(keys.treasuryAddresses(mint, keys.seeds({ CHAIN_MODE: 'demo' }))[0])
    expect(type('scripts/stop.ts', 'go', 'all')).toMatch(/PAYOUTS: running/)
  }
  works()
  const d = new DatabaseSync(file)
  d.exec('CREATE TABLE t(x); BEGIN EXCLUSIVE')
  works()
  d.exec('ROLLBACK')
  d.close()
  writeFileSync(file, 'no database any more '.repeat(500))
  works()
})

describe('who can see a secret', () => {
  /** Everything that must never be seen: the settings, and every key that comes from the seed in every way to write it. */
  let known: { games: number; list: string[] } = { games: -1, list: [] }
  const forbidden = () => {
    const games = k.get<{ n: number }>('SELECT COUNT(*) n FROM games')!.n
    if (known.games !== games) known = { games, list: every() }
    return known.list
  }
  const every = () => {
    const pairs = k.all<{ mint: string }>('SELECT mint FROM games WHERE mint IS NOT NULL').flatMap((g) => [SECRETS.TREASURY_SEED, SECRETS.TREASURY_SEED_OLD].map((s) => keys.treasuryPair(s, g.mint).secretKey))
    return [...Object.values(SECRETS), ...pairs.flatMap((p) => [bs58.encode(p), bs58.encode(p.subarray(0, 32)), Buffer.from(p).toString('hex').slice(0, 64), Buffer.from(p.subarray(0, 30)).toString('base64'), [...p.subarray(0, 32)].join(',')])]
  }
  const clean = (what: string, text: string) => { for (const [i, f] of forbidden().entries()) expect(text.includes(f), `secret ${i} in ${what}`).toBe(false) }

  test('no program that the site starts gets one along with it', async () => {
    const has = (env: Record<string, string | undefined>) => Object.entries(env).filter(([n, v]) => n in SECRETS || Object.values(SECRETS).some((s) => v?.includes(s))).map(([n]) => n)
    expect(has(process.env)).toHaveLength(5)
    expect(has(E.childEnv())).toEqual([])
    // Enough is left to find programs and temporary files.
    const names = Object.keys(E.childEnv()).map((n) => n.toLowerCase())
    expect(names).toContain('path')
    if (process.platform === 'win32') expect(names).toEqual(expect.arrayContaining(['systemroot', 'temp', 'userprofile', 'localappdata']))

    const { requirePlaytest } = await import('../src/lib/server/ai/stage')
    await requirePlaytest()
    expect(browser.options).toHaveLength(1)
    expect(has(browser.options[0]!.env!)).toEqual([])

    // esbuild starts its own program with whatever stands in process.env at that moment.
    const seen: string[][] = []
    const real = child.spawn.bind(child)
    const spy = vi.spyOn(child, 'spawn').mockImplementation(((...a: Parameters<typeof child.spawn>) => { seen.push(has((a[2] as { env?: NodeJS.ProcessEnv } | undefined)?.env ?? process.env)); return real(...a) }) as never)
    await (await import('esbuild')).stop()
    const { scanCode, bundle } = await import('../src/lib/server/ai/policy')
    await scanCode('export default 1')
    expect(seen).toEqual([[]])
    const dir = path.join(TMP, 'game')
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'main.js'), 'export default process.env.TREASURY_SEED')
    expect(JSON.stringify(await bundle(dir))).not.toContain(SECRETS.TREASURY_SEED)
    spy.mockRestore()
    // And the site itself still has them.
    expect(has(process.env)).toHaveLength(5)
  })

  test('generated code cannot take a file from outside its folder into the bundle', async () => {
    const { bundle } = await import('../src/lib/server/ai/policy')
    const root = path.join(TMP, 'data', 'games', 'g', 'src')
    mkdirSync(root, { recursive: true })
    mkdirSync(path.join(TMP, 'keys'), { recursive: true })
    writeFileSync(path.join(TMP, 'keys', 'keeper.json'), JSON.stringify([7, 7, 7, 1234567]))
    writeFileSync(path.join(TMP, 'keys', 'x.map'), JSON.stringify({ version: 3, sources: ['stolen-1234567.js'], sourcesContent: ['1234567'], names: [], mappings: 'AAAA' }))
    for (const line of [
      `import x from '../../../../keys/keeper.json'`, `import x from './../../../../keys/keeper.json' with { type: 'json' }`, `import x from './a/../../../../../keys/keeper.json'`,
      `import x from ${JSON.stringify(path.join(TMP, 'keys', 'keeper.json'))}`, `import x from ${JSON.stringify(pathToFileURL(path.join(TMP, 'keys', 'keeper.json')).href)}`,
      `const x = require('../../../../keys/keeper.json')`, `const x = new URL('../../../../keys/keeper.json', import.meta.url)`, `export * from '../../../../keys/keeper.json'; const x = 1`,
      `const x = 1\n//# sourceMappingURL=../../../../keys/x.map`,
    ]) {
      writeFileSync(path.join(root, 'main.js'), `${line}\nexport default x`)
      const r = await bundle(root)
      expect('code' in r ? r.code : '', line).not.toContain('1234567')
    }
  })

  test('nothing on the site, in its database, its files or its log shows one, whoever asks', async () => {
    const { signable, gameId } = await k.launch.prepareLaunch(draft('Watched'), wallet(), 0n)
    clean('a launch', JSON.stringify({ signable, gameId }))
    const intent = k.get<{ data: string }>('SELECT data FROM intents WHERE id = ?', signable.intent)
    clean('an intent', JSON.stringify(intent))
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }) }) })
    // Failures at every point where a key is in somebody's hands.
    for (const name of ['payReward', 'claimFees', 'buyback', 'burn', 'fundBuild'] as const) vi.spyOn(k.chain(), name).mockRejectedValueOnce(new Error('the chain is down'))
    await k.treasury.workPots(g.id).catch((e: unknown) => said.push(String(e)))
    await k.claimGameFees(g.id, { force: true }).catch((e: unknown) => said.push(String(e)))
    expect(() => keys.treasurySecretKey(wallet(), wallet())).toThrow()
    try { keys.treasurySecretKey(wallet(), wallet()) } catch (e) { clean('an error', `${(e as Error).stack}`) }

    const ask = async (at: string, who: string | null, params: Record<string, unknown> = {}) => {
      const { GET } = (await import(/* @vite-ignore */ `../src/app/api/${at}/route`)) as { GET(r: Request, c: { params: Promise<unknown> }): Promise<Response> }
      const res = await GET(new Request(`http://localhost:3101/api/${at}`, { headers: who ? { cookie: sessionCookie(who).split(';')[0]! } : {} }), { params: Promise.resolve(params) })
      return { status: res.status, text: await res.text() }
    }
    for (const who of [null, wallet(), OWNER]) for (const [at, params] of [['config'], ['games'], ['activity'], ['admin/overview'], ['games/[slug]', { slug: g.slug }], ['metadata/[mint]', { mint: k.row(g.id).mint }]] as const) {
      const { status, text } = await ask(at, who, params)
      expect(status, at).toBe(at.startsWith('admin') && who !== OWNER ? (who ? 403 : 401) : 200)
      clean(`${at} for ${who === OWNER ? 'the owner' : who ? 'a visitor' : 'nobody'}`, text)
    }
    const { safetyView } = await import('../src/app/admin/safety-server')
    clean('the admin page', JSON.stringify(safetyView()))

    k.db().exec('PRAGMA wal_checkpoint(TRUNCATE)')
    let files = 0
    for (const e of readdirSync(k.DATA, { recursive: true, withFileTypes: true })) if (e.isFile()) { files++; clean(e.name, readFileSync(path.join(e.parentPath, e.name), 'latin1')) }
    expect(files).toBeGreaterThan(3)
    expect(said.length).toBeGreaterThan(0)
    clean('the log', said.join('\n'))
  })
})
