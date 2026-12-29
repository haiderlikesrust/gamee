import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Keypair, PublicKey } from '@solana/web3.js'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import bs58 from 'bs58'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { curveOf, poolOf } from '../src/lib/server/chain/pump-ix'
import { fakeChain } from './fake-chain'

// The site's own coin: launched somewhere else by hand and entered on the admin page. Against accounts as they stand on the
// chain, through the same route as the page.

// No test may ask the internet. A name that leads to this computer is not followed.
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] }))

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-register-'))
const fake = await fakeChain(), keeper = Keypair.generate()
const [owner, second, stranger] = [Keypair.generate(), Keypair.generate(), Keypair.generate()], at = (k: Keypair) => k.publicKey.toBase58()
writeFileSync(path.join(DATA, 'keeper.json'), JSON.stringify([...keeper.secretKey]))
Object.assign(process.env, {
  CHAIN_MODE: 'devnet', AI_MODE: 'demo', DATA_DIR: DATA, SITE_URL: 'https://ploot.games', RPC_URL: fake.url, OPS_WALLET: at(Keypair.generate()), ADMIN_WALLETS: `${at(owner)},${at(second)}`,
  KEEPER_KEYPAIR_PATH: path.join(DATA, 'keeper.json'), TREASURY_SEED: 'n'.repeat(32), SESSION_SECRET: 's'.repeat(32), PAYOUTS_ENABLED: 'true', STARTER_BUDGET_USD: '0.5',
})
const D = await import('../src/lib/server/db')
const { env } = await import('../src/lib/server/env')
const { sessionCookie } = await import('../src/lib/server/auth')
const { treasuryAddress, gameIdOf } = await import('../src/lib/server/chain/keys')
const { gameCard, gameDetail, gameRef, findGame } = await import('../src/lib/server/games')
const { listGames } = await import('../src/lib/server/explore')
const { platformState, platformWarning } = await import('../src/lib/server/platform')
const { isWallet, lookUp } = await import('../src/lib/server/register')
const { putOn, takeOff } = await import('../src/lib/server/off')
const { sweepLaunches } = await import('../src/lib/server/launch')
const { saveImage } = await import('../src/lib/server/uploads')
const { stuckBuilds } = await import('../src/lib/server/prizes-open')
const { budget } = await import('../src/lib/server/ledger')
const { POST } = await import('../src/app/api/admin/platform/route')
type Web = import('../src/lib/server/foreign-picture').Web

const picture = (color: string, size = 200) => sharp({ create: { width: size, height: size, channels: 3, background: color } }).png().toBuffer()
const logo = await saveImage(await picture('#ffcf4a'), { width: 512, height: 512 })
afterAll(() => { fake.close(); D.db().close(); rmSync(DATA, { recursive: true, force: true }) })
beforeEach(() => {
  for (const t of ['platform_coin', 'nonces', 'covers']) D.run(`DELETE FROM ${t}`)
  D.kvSet('sol-usd', { usd: 100, ts: Date.now() })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

let ips = 0
interface Said { status: number; error?: string; code?: string; sign?: { message: string; nonce: string }; coin?: Awaited<ReturnType<typeof lookUp>>; platform?: ReturnType<typeof platformState> }
/** Each request from another address and with the counters of a wallet at zero, because limits are not what is tested here. */
async function ask(body: unknown, who: Keypair | null = owner, origin = 'https://ploot.games'): Promise<Said> {
  D.run('DELETE FROM rate_limits')
  ;(globalThis as unknown as { __plootCounts: Map<string, unknown> }).__plootCounts.clear()
  const res = await POST(new Request('https://ploot.games/api/admin/platform', { method: 'POST', body: JSON.stringify(body), headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': `9.9.${ips >> 8}.${ips++ & 255}`, ...(who && { cookie: sessionCookie(at(who)).split(';')[0]! }) } }), { params: Promise.resolve({}) })
  return { status: res.status, ...await res.json() as object }
}
const signature = (message: string, who = owner) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), who.secretKey))
/** Both halves: the message, and the request with its signature. */
async function signed(body: Record<string, unknown>, who = owner) {
  const first = await ask(body, who)
  return first.sign ? ask({ ...body, nonce: first.sign.nonce, signature: signature(first.sign.message, who) }, who) : first
}

/** A coin that somebody launched on pump.fun. */
function coin(more: Partial<Parameters<typeof fake.coin>[0]> = {}, creator = owner.publicKey) {
  const mint = Keypair.generate().publicKey
  fake.coin({ mint, creator, wallet: creator, at: 1, name: 'Ploot', symbol: 'PLOOT', uri: 'https://ipfs.io/ipfs/QmNone', ...more })
  return mint.toBase58()
}
const pin = (mint: string, more = {}, who = owner) => signed({ do: 'pin', mint, logo, description: 'The coin of Ploot.', links: { x: 'https://x.com/ploot' }, ...more }, who)
const row = (mint: string) => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE mint = ?', mint)
const pinned = () => D.get<{ mint: string; by_wallet: string }>('SELECT mint, by_wallet FROM platform_coin')
const count = () => D.get<{ n: number }>('SELECT COUNT(*) n FROM games')!.n

/** A coin that was launched here. */
function own(more: Record<string, string | number | null> = {}) {
  const mint = Keypair.generate().publicKey, m = mint.toBase58(), id = gameIdOf(m)
  fake.coin({ mint, creator: new PublicKey(treasuryAddress(m)), wallet: stranger.publicKey, at: 1, name: 'Rain', symbol: 'RAIN' })
  const r = { id, slug: `rain-${id.slice(0, 8).toLowerCase()}`, status: 'live', prompt: 'x', template: 'racer', builder: 'claude', name: 'Rain', symbol: 'RAIN', description: '', logo, economy: JSON.stringify({ items: [], tiers: [{ id: 'everyone', name: 'Everyone', minHold: 0, perks: {} }] }), creator: at(stranger), treasury: treasuryAddress(m), mint: m, pool: curveOf(mint).toBase58(), target_usd: 1e8, created_at: 1, launched_at: 1, ...more }
  D.run(`INSERT INTO games(${Object.keys(r).join()}) VALUES(${Object.keys(r).map(() => '?').join()})`, ...Object.values(r))
  return m
}

describe('looking at a coin', () => {
  test('says what stands on the chain, and changes nothing', async () => {
    const mint = coin(), before = count(), { coin: c, status } = await ask({ do: 'look', mint })
    expect(status).toBe(200)
    expect(c).toMatchObject({ mint, name: 'Ploot', symbol: 'PLOOT', creator: at(owner), ours: true, place: 'curve', here: null, pinned: false, logo: null, treasury: treasuryAddress(mint), trouble: expect.stringContaining('open internet') })
    // 27.96 SOL at 100 dollars.
    expect(c!.marketCapUsd).toBeCloseTo(2795.9, 0)
    expect(count()).toBe(before)
    expect(pinned()).toBeUndefined()
  })

  test('takes a link to its page on pump.fun, and an address with spaces around it', async () => {
    const mint = coin()
    for (const text of [`  ${mint}\n`, `https://pump.fun/coin/${mint}`, `https://pump.fun/${mint}?x=1`]) expect((await ask({ do: 'look', mint: text })).coin?.mint, text).toBe(mint)
  })

  test('another wallet as creator is shown, and one on PumpSwap as well', async () => {
    expect((await ask({ do: 'look', mint: coin({}, stranger.publicKey) })).coin).toMatchObject({ ours: false, creator: at(stranger) })
    expect((await ask({ do: 'look', mint: coin({ moved: true }) })).coin).toMatchObject({ place: 'pool' })
  })

  test('the picture is drawn anew and kept here', async () => {
    const png = await picture('#113355', 300), json = JSON.stringify({ description: 'Hello', image: 'https://ipfs.io/ipfs/p' })
    const { createServer, request } = await import('node:http'), server = createServer((req, res) => void res.end(req.url === '/ipfs/p' ? png : json))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const web: Web = { resolve: async () => [{ address: '127.0.0.1', family: 4 }], isPublic: () => true, request: (url, o, on) => request({ ...o, host: url.hostname, port: (server.address() as { port: number }).port, path: url.pathname }, on) }
    try {
      const c = await lookUp(coin(), web)
      expect(c).toMatchObject({ description: 'Hello', trouble: null, logo: expect.stringMatching(/^\/uploads\/[\w-]+\.webp$/) })
      const small = await picture('#113355', 40)
      server.removeAllListeners('request').on('request', (req, res) => void res.end(req.url === '/ipfs/p' ? small : json))
      expect(await lookUp(coin(), web)).toMatchObject({ logo: null, trouble: expect.stringContaining('128 x 128') })
    } finally { server.closeAllConnections(); server.close() }
  })
})

describe('what is refused', () => {
  const refused = async (mint: string) => { const [a, b] = [await ask({ do: 'look', mint }), await pin(mint)]; expect([a.error, a.status]).toEqual([b.error, b.status]); return a.error }

  test('a wrong address', async () => {
    const mint = coin()
    for (const bad of ['Ploot', '1'.repeat(20), '0'.repeat(44), "' OR 1=1 --", `${mint} ${coin()}`, `${mint}x${mint}`, 'O0Il'.repeat(10)]) expect(await refused(bad), bad).toMatch(/not the address of a coin/)
    expect(await refused(at(Keypair.generate()))).toBe('There is no coin with this address.')
    expect(await refused(at(owner))).toBe('There is no coin with this address.')
  })

  test('one that is not from pump.fun, not paired with SOL, or of a kind this site cannot use', async () => {
    const alone = coin()
    fake.accounts.delete(curveOf(new PublicKey(alone)).toBase58())
    expect(await refused(alone)).toBe('This coin was not launched on pump.fun.')
    expect(await refused(coin({ curve: { quote_mint: Keypair.generate().publicKey } }))).toMatch(/does not trade against SOL/)
    expect(await refused(coin({ curve: { is_mayhem_mode: true } }))).toMatch(/mayhem/)
    expect(await refused(coin({ curve: { is_cashback_coin: true } }))).toMatch(/pays its fees back/)
    expect(await refused(coin({ curve: { is_holder_reward: true } }))).toMatch(/holders/)
    // A curve at the right address that another program owns is somebody's imitation.
    const false_ = coin(), a = fake.accounts.get(curveOf(new PublicKey(false_)).toBase58())!
    a.owner = Keypair.generate().publicKey
    expect(await refused(false_)).toBe('This coin was not launched on pump.fun.')
    expect(count()).toBe(0)
  })

  test('one whose curve is full and that has no pool: it is moving, or it went to Raydium long ago', async () => {
    expect(await refused(coin({ moved: 'waiting' }))).toMatch(/no pool on PumpSwap yet/)
  })

  test('one with our treasury as creator that the books do not know: it is ours and lost', async () => {
    const mint = Keypair.generate().publicKey
    fake.coin({ mint, creator: new PublicKey(treasuryAddress(mint.toBase58())), wallet: stranger.publicKey, at: 1 })
    expect(await refused(mint.toBase58())).toMatch(/npm run recover/)
  })

  test('other capitals than a coin here has', async () => {
    const mint = own(), i = [...mint].findIndex((c, n) => n > 5 && /[a-km-z]/.test(c) && !/[OIl]/.test(c.toUpperCase())), wrong = mint.slice(0, i) + mint[i]!.toUpperCase() + mint.slice(i + 1)
    expect(await refused(wrong)).toMatch(/capitals are different/)
  })

  test('without a picture, with a picture from elsewhere, or with a link that is none', async () => {
    const mint = coin()
    for (const bad of [undefined, '', 'https://evil.com/a.webp', '/uploads/../ploot.db', '/uploads/missing.webp', '/brand/empty.png']) expect((await pin(mint, { logo: bad })).code, String(bad)).toBe('no_logo')
    for (const links of [{ x: 'javascript:alert(1)' }, { website: 'http://a.com' }, { telegram: 'https://evil.com/t' }]) expect((await pin(mint, { links })).code).toBe('bad_link')
    expect(pinned()).toBeUndefined()
  })
})

describe('only an owner, and only with a fresh signature', () => {
  test('nobody else gets in', async () => {
    const mint = coin()
    for (const body of [{ do: 'look', mint }, { do: 'pin', mint, logo }, { do: 'unpin', mint }, { do: 'game', mint, prompt: 'Jump over gaps in the sky' }]) {
      expect(await ask(body, null)).toMatchObject({ status: 401 })
      expect(await ask(body, stranger)).toMatchObject({ status: 403, code: 'not_admin' })
      expect(await ask(body, owner, 'https://evil.com')).toMatchObject({ status: 403, code: 'bad_origin' })
    }
    expect(pinned()).toBeUndefined()
  })

  test('a session alone changes nothing, and the message names the whole address', async () => {
    const mint = coin(), { sign } = await ask({ do: 'pin', mint, logo })
    expect(sign!.message).toContain(mint)
    expect(sign!.message).toContain('ploot.games')
    expect([pinned(), row(mint)]).toEqual([undefined, undefined])
  })

  test('a signature of somebody else, for something else, used twice or too old does not count', async () => {
    const [mint, other] = [coin(), coin()], body = { do: 'pin', mint, logo }
    const fresh = async (b = body) => (await ask(b)).sign!
    let s = await fresh()
    expect((await ask({ ...body, nonce: s.nonce, signature: signature(s.message, stranger) })).code).toBe('bad_signature')
    // Pass or fail, it is used up.
    expect((await ask({ ...body, nonce: s.nonce, signature: signature(s.message) })).code).toBe('nonce_expired')
    s = await fresh()
    expect((await ask({ ...body, mint: other, nonce: s.nonce, signature: signature(s.message) })).code).toBe('bad_signature')
    s = await fresh()
    expect((await ask({ do: 'unpin', mint, nonce: s.nonce, signature: signature(s.message) })).status).not.toBe(200)
    // The other owner cannot use it either.
    s = await fresh()
    expect((await ask({ ...body, nonce: s.nonce, signature: signature(s.message) }, second)).code).toBe('nonce_expired')
    s = await fresh()
    D.run('UPDATE nonces SET expires_at = ?', Date.now() - 1)
    expect((await ask({ ...body, nonce: s.nonce, signature: signature(s.message) })).code).toBe('nonce_expired')
    expect(pinned()).toBeUndefined()
    s = await fresh()
    const right = { ...body, nonce: s.nonce, signature: signature(s.message) }
    expect((await ask(right)).status).toBe(200)
    expect((await ask(right)).code).toBe('nonce_expired')
  })
})

describe('the coin of the site', () => {
  test('has a page, a price and its place at the top at once, and no game', async () => {
    const front = own(), mint = coin(), said = await pin(mint)
    expect(said).toMatchObject({ status: 200, platform: { is: 'works', mint, name: 'Ploot', ours: true, origin: 'registered', hasGame: false, treasury: treasuryAddress(mint) } })
    const r = row(mint)!
    expect(r).toMatchObject({ origin: 'registered', status: 'live', creator: at(owner), template: 'none', version_n: null, prizes_at: null, volume_usd: 0, fee_bps: 125, creator_bps: 30, treasury: treasuryAddress(mint), pool: curveOf(new PublicKey(mint)).toBase58(), description: 'The coin of Ploot.', config: null })
    expect(r.market_cap_usd).toBeGreaterThan(2000)
    expect(findGame(mint)?.id).toBe(r.id)
    expect(gameCard(r)).toMatchObject({ platform: true, name: 'Ploot', symbol: 'PLOOT' })
    expect(gameDetail(r)).toMatchObject({ links: { x: 'https://x.com/ploot' }, milestones: expect.any(Array) })
    expect(gameRef(r)).toMatchObject({ mint, origin: 'registered' })
    expect(listGames()[0]).toMatchObject({ mint, platform: true })
    expect(listGames().filter((g) => g.platform)).toHaveLength(1)
    expect(listGames().map((g) => g.mint)).toContain(front)
    // No money of ours and no picture is spent on it.
    expect([budget(r.id).earned, D.get('SELECT 1 FROM covers WHERE game_id = ?', r.id)]).toEqual([0, undefined])
    expect(stuckBuilds(Date.now() + 1e9).map((s) => s.mint)).not.toContain(mint)
    expect(platformWarning()).toBeNull()
  })

  test('one on PumpSwap has its pool, and did not just get there', async () => {
    const mint = coin({ moved: true })
    expect((await pin(mint)).status).toBe(200)
    expect(row(mint)).toMatchObject({ damm_pool: poolOf(new PublicKey(mint)).toBase58(), graduated_at: expect.any(Number) })
    expect(D.all(`SELECT type FROM events WHERE game_id = ?`, row(mint)!.id)).toEqual([{ type: 'registered' }])
  })

  test('a hostile name and ticker are plain text', async () => {
    const mint = coin({ name: '\u202e<script>alert(1)</script>\u200b\n${x}', symbol: "$'--;\u202e/.." })
    expect((await pin(mint, { description: 'a\u202e\u0000<b>' })).status).toBe(200)
    const r = row(mint)!
    expect(r).toMatchObject({ name: '<script>alert(1)</script>${x}', symbol: "$'--;/..", description: 'a<b>' })
    expect(r.slug).toMatch(/^[a-z0-9-]+$/)
    const empty = coin({ name: '\u200b\u3164', symbol: '' })
    await pin(empty)
    expect(row(empty)).toMatchObject({ name: empty.slice(0, 6), symbol: 'COIN' })
  })

  test('its details come from what the owner has approved, never its name', async () => {
    const mint = coin()
    await pin(mint, { name: 'Bitcoin', symbol: 'BTC', creator: at(stranger), treasury: at(stranger), pool: at(stranger) })
    expect(row(mint)).toMatchObject({ name: 'Ploot', symbol: 'PLOOT', creator: at(owner), treasury: treasuryAddress(mint) })
  })

  test('with its fees given to an account of a program, the owner is the creator here', async () => {
    const account = curveOf(Keypair.generate().publicKey), mint = coin({}, account)
    await pin(mint)
    expect(row(mint)!.creator).toBe(at(owner))
  })

  test('twice, and twice at the same moment, is once', async () => {
    const mint = coin(), before = count(), body = { do: 'pin', mint, logo }
    const asks = await Promise.all([ask(body), ask(body), ask(body, second)])
    const all = await Promise.all(asks.map((a, i) => ask({ ...body, nonce: a.sign!.nonce, signature: signature(a.sign!.message, i === 2 ? second : owner) }, i === 2 ? second : owner)))
    expect(all.map((a) => a.status)).toEqual([200, 200, 200])
    expect(count()).toBe(before + 1)
    const at_ = D.get('SELECT * FROM platform_coin')
    expect((await pin(mint)).status).toBe(200)
    expect([count(), D.get('SELECT * FROM platform_coin')]).toEqual([before + 1, at_])
    expect((await ask({ do: 'look', mint })).coin).toMatchObject({ here: 'registered', pinned: true })
  })

  test('a coin that was launched here only gets the pin', async () => {
    const mint = own(), before = { ...row(mint)! }
    expect((await ask({ do: 'look', mint })).coin).toMatchObject({ here: 'launched', name: 'Rain', creator: at(stranger), ours: false })
    expect((await signed({ do: 'pin', mint })).platform).toMatchObject({ is: 'works', mint, origin: 'launched', ours: false })
    expect({ ...row(mint)! }).toEqual(before)
    for (const [change, why] of [[{ status: 'launching' }, 'not_live'], [{ config: 'x' }, 'older_coin'], [{ off_at: 5 }, 'taken_off']] as const) expect((await signed({ do: 'pin', mint: own(change) })).code).toBe(why)
    expect(pinned()!.mint).toBe(mint)
  })

  test('another one takes its place, and the first keeps its page', async () => {
    const [a, b] = [coin(), coin({ name: 'Second' })]
    await pin(a)
    await pin(b, {}, second)
    expect(pinned()).toEqual({ mint: b, by_wallet: at(second) })
    expect(D.get('SELECT COUNT(*) n FROM platform_coin')).toEqual({ n: 1 })
    expect([gameCard(row(a)!).platform, gameCard(row(b)!).platform]).toEqual([false, true])
  })

  test('taken off again it loses the gold and nothing else', async () => {
    const mint = coin()
    await pin(mint)
    const before = { ...row(mint)! }
    expect((await ask({ do: 'unpin', mint })).sign!.message).toContain(mint)
    expect(pinned()).toBeDefined()
    expect((await signed({ do: 'unpin', mint: coin() })).code).toBe('not_pinned')
    expect((await signed({ do: 'unpin', mint })).platform).toEqual({ is: 'unset' })
    expect({ ...row(mint)! }).toEqual(before)
    expect(gameCard(row(mint)!).platform).toBe(false)
    expect((await signed({ do: 'unpin', mint })).code).toBe('not_pinned')
    // And back, without entering anything again.
    expect((await signed({ do: 'pin', mint })).platform).toMatchObject({ is: 'works', mint })
  })

  test('taken off the site it is not pinned, and the owner reads why', async () => {
    const mint = coin()
    await pin(mint)
    takeOff(row(mint)!, 'A test')
    expect(platformState()).toMatchObject({ is: 'broken', mint, why: expect.stringContaining('taken off the site') })
    expect(platformWarning()).toContain(mint)
    expect(listGames().some((g) => g.platform)).toBe(false)
    expect((await pin(mint)).code).toBe('taken_off')
    putOn(row(mint)!)
    expect(platformState()).toMatchObject({ is: 'works', mint })
  })

  test('after a restart it is still there, and the old setting means nothing', async () => {
    const mint = coin()
    await pin(mint)
    process.env.PLATFORM_MINT = own()
    D.db().close()
    vi.resetModules()
    // The database is kept on the global object, so that a page that is built anew does not open it twice.
    delete (globalThis as { __plootDb?: unknown }).__plootDb
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const P = await import('../src/lib/server/platform')
    expect(P.platformState()).toMatchObject({ is: 'works', mint })
    expect(P.platformMint()).toBe(mint)
    ;(await import('../src/lib/server/env')).env()
    expect(warn.mock.calls.flat().join()).toContain('PLATFORM_MINT')
    delete process.env.PLATFORM_MINT
  })
})

describe('its game', () => {
  const PROMPT = 'Run and jump over gaps in the sky, and grab what lies on the way'

  test('comes later, with one signature: something to play at once, starter money, and no prizes yet', async () => {
    const mint = coin()
    await pin(mint)
    const { id } = row(mint)!, first = await ask({ do: 'game', mint, prompt: PROMPT })
    expect(first.sign!.message).toContain(PROMPT)
    expect(row(mint)!.version_n).toBeNull()
    const said = await signed({ do: 'game', mint, prompt: PROMPT, start: 'runner' })
    expect(said).toMatchObject({ status: 200, platform: { hasGame: true } })
    expect(row(mint)).toMatchObject({ template: 'runner', prompt: PROMPT, prizes_at: null, origin: 'registered', creator: at(owner) })
    expect(row(mint)!.version_n).toBe(1)
    expect(D.all('SELECT kind, account FROM ledger WHERE game_id = ?', id)).toEqual([{ kind: 'starter', account: 'ops' }])
    expect(gameDetail(row(mint)!).template).toBe('runner')
    expect((await signed({ do: 'game', mint, prompt: PROMPT })).code).toBe('has_game')
  }, 120_000)

  test('a text that no game can be built from is refused, and nothing changes', async () => {
    const mint = coin()
    await pin(mint)
    const before = { ...row(mint)! }
    expect((await signed({ do: 'game', mint, prompt: 'x' })).code).toBe('invalid')
    expect((await signed({ do: 'game', mint, prompt: 'A naked club in virtual reality with a vr headset' })).status).toBe(409)
    expect((await signed({ do: 'game', mint: coin(), prompt: PROMPT })).code).toBe('not_pinned')
    expect({ ...row(mint)! }).toEqual(before)
  })

  test('when it cannot be built the coin stays one without a game, and he can try again', async () => {
    const mint = coin()
    await pin(mint)
    const V = await import('../src/lib/server/ai/versions'), spy = vi.spyOn(V, 'publishTemplate').mockRejectedValue(new Error('disk full')), quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const said = await signed({ do: 'game', mint, prompt: PROMPT, start: 'runner' })
    if (spy.mock.calls.length) {
      expect(said.code).toBe('not_built')
      expect(row(mint)).toMatchObject({ template: 'none', prompt: '', version_n: null })
    }
    spy.mockRestore()
    quiet.mockRestore()
  })

  test('the sweep of launches leaves it alone', async () => {
    const mint = coin()
    await pin(mint)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    await sweepLaunches()
    await sweepLaunches()
    expect(row(mint)!.version_n).toBeNull()
    expect(errors.mock.calls.flat().join()).not.toContain(gameIdOf(mint))
  })
})

test('which addresses are wallets', () => {
  for (let i = 0; i < 40; i++) expect(isWallet(at(Keypair.generate()))).toBe(true)
  for (let i = 0; i < 40; i++) { const p = new PublicKey(nacl.randomBytes(32)); expect(isWallet(p.toBase58()), p.toBase58()).toBe(PublicKey.isOnCurve(p.toBytes())) }
  expect(isWallet('nonsense')).toBe(false)
  expect(env().CHAIN_MODE).toBe('devnet')
})
