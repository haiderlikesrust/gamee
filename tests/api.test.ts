import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bs58 from 'bs58'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft, Item, PublicConfig } from '../src/lib/types'

const DATA = mkdtempSync(path.join(tmpdir(), 'ploot-api-'))
Object.assign(process.env, { DATA_DIR: DATA, CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', STARTER_BUDGET_USD: '0.5', TARGET_BUDGET_USD: '100' })

const { all, db, get, kvSet, run } = await import('../src/lib/server/db')
const auth = await import('../src/lib/server/auth')
const games = await import('../src/lib/server/games')
const store = await import('../src/lib/server/shop')
const owner = await import('../src/lib/server/creator')
const boards = await import('../src/lib/server/boards')
const launch = await import('../src/lib/server/launch')
const play = await import('../src/lib/server/play')
const L = await import('../src/lib/server/ledger')
const { REAL_LAUNCH_COST, chain } = await import('../src/lib/server/chain')
const { SEEN_RULES } = await import('../src/lib/server/chain/pump-math')
const { termsOf } = await import('../src/lib/server/chain/settings')
const keys = await import('../src/lib/server/chain/keys')
const { imageFile, saveImage } = await import('../src/lib/server/uploads')
const { clientIp, issueText, redact } = await import('../src/lib/server/http')
const { draftSchema } = await import('../src/lib/types')
const { POST: settleRoute } = await import('../src/app/api/settle/route')
const { POST: planRoute } = await import('../src/app/api/plan/route')
const { POST: uploadRoute } = await import('../src/app/api/upload/route')
const { GET: uploadedRoute } = await import('../src/app/api/uploads/[file]/route')
const { GET: metadataRoute } = await import('../src/app/m/[mint]/route')

const person = () => {
  const keys = nacl.sign.keyPair()
  return { wallet: bs58.encode(keys.publicKey), sign: (m: string) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(m), keys.secretKey)) }
}
const creator = person()
const player = person()
const stranger = person()

const picture = (width: number, height: number, background = '#ff3864') => sharp({ create: { width, height, channels: 3, background } })
const logo = await saveImage(await picture(300, 200).png().toBuffer(), { width: 512, height: 512 })

const draft: Draft = {
  name: 'Neon Arena', symbol: 'NEON', logo, description: 'Waves of robots.', links: { x: '@neon' },
  prompt: 'A neon arena shooter with waves of robots', builder: 'claude', higgsfield: true, plugins: {},
  settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' },
  economy: {
    ...blankEconomy(),
    items: [
      { id: 'gold-gun', name: 'Gold gun', description: '', price: 100, kind: 'unlock', effect: { key: 'damage', value: 1.25 } },
      { id: 'medkit', name: 'Medkit', description: '', price: 10, kind: 'consumable', effect: { key: 'lives', value: 1 } },
    ],
    tiers: [
      { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } },
      { id: 'holder', name: 'Holder', minHold: 1000, perks: { scoreMultiplier: 1, extraLives: 1, discount: 15, unlocks: [], items: [] } },
    ],
  },
}

const failure = async (fn: () => unknown): Promise<{ status?: number; code?: string; message: string }> => {
  try { await fn() } catch (e) { return e as Error }
  throw new Error('expected a failure')
}
const REAL_AI = { AI_MODE: 'openrouter', OPENROUTER_API_KEY: 'test-key-not-real', SESSION_SECRET: 'x'.repeat(40) }

/** Runs something against freshly loaded modules with other settings, then puts everything back. */
async function withEnv<T>(vars: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const saved = { ...process.env }
  Object.assign(process.env, vars)
  vi.resetModules()
  try {
    return await fn()
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]
    Object.assign(process.env, saved)
    vi.resetModules()
  }
}
const sig = (intent: string) => `demo:${intent}`

/** The same draft twice within an hour is one coin. These tests want a new one each time. */
const hourLater = () => run(`UPDATE intents SET created_at = 1 WHERE kind = 'launch'`)
/** A wallet gets the starter money at once for two coins a day only, so what it got before counts as older here. */
const dayLater = () => run(`UPDATE ledger SET created_at = created_at - 90000000 WHERE kind = 'starter'`)
async function launchGame(d: Draft = draft) {
  hourLater()
  dayLater()
  const p = await launch.prepareLaunch(d, creator.wallet, 0n)
  await launch.settleIntent(p.signable.intent, sig(p.signable.intent), creator.wallet)
  firstJobs = all('SELECT kind, milestone, status, budget_usd FROM jobs WHERE game_id = ?', p.gameId)
  // The worker is not running here, so the first build would stand in the way for ever.
  run('DELETE FROM jobs WHERE game_id = ?', p.gameId)
  return games.gameById(p.gameId)!
}
/** What the last launch has put in line by itself. */
let firstJobs: unknown[] = []

async function buy(row: { slug: string; id: string }, wallet: string, lamports: bigint) {
  const { signable } = await chain().prepareSwap(games.gameRef(games.gameById(row.id)!), wallet, 'buy', lamports, 500)
  await launch.settleIntent(signable.intent, sig(signable.intent), wallet)
}

let game: NonNullable<ReturnType<typeof games.gameById>>
beforeAll(async () => {
  game = await launchGame()
  await buy(game, player.wallet, 500_000_000n)
}, 60_000)
afterAll(() => {
  db().close()
  rmSync(DATA, { recursive: true, force: true })
})

describe('sign-in', () => {
  test('works once per nonce and never again', () => {
    const { message, nonce } = auth.issueNonce(player.wallet)
    expect(message).toContain('localhost:3101')
    expect(message).toContain(player.wallet)
    expect(message).toContain(nonce)
    const signature = player.sign(message)
    auth.verifySignIn(player.wallet, signature, nonce)
    expect(() => auth.verifySignIn(player.wallet, signature, nonce)).toThrow(/already used/)
  })

  test('refuses another wallet, a wrong signature and an old nonce', () => {
    const a = auth.issueNonce(player.wallet)
    expect(() => auth.verifySignIn(stranger.wallet, stranger.sign(a.message), a.nonce)).toThrow()
    expect(() => auth.verifySignIn(player.wallet, stranger.sign(a.message), a.nonce)).toThrow(/does not match/)
    expect(() => auth.verifySignIn(player.wallet, player.sign(a.message), a.nonce)).toThrow(/already used/)
    const b = auth.issueNonce(player.wallet)
    run('UPDATE nonces SET expires_at = 1 WHERE nonce = ?', b.nonce)
    expect(() => auth.verifySignIn(player.wallet, player.sign(b.message), b.nonce)).toThrow(/expired/)
    expect(() => auth.issueNonce('not-a-wallet')).toThrow(/not a Solana wallet/)
  })

  test('the session cookie cannot be edited', () => {
    const cookie = auth.sessionCookie(player.wallet).split(';')[0]!
    const read = (value: string) => auth.sessionWallet({ headers: new Headers({ cookie: value }) })
    expect(read(cookie)).toBe(player.wallet)
    const [payload, mac] = cookie.slice('ploot_session='.length).split('.')
    const forged = Buffer.from(JSON.stringify({ w: stranger.wallet, e: Date.now() + 1e9 })).toString('base64url')
    expect(read(`ploot_session=${forged}.${mac}`)).toBeNull()
    expect(read(`ploot_session=${payload}`)).toBeNull()
    expect(auth.sessionCookie(player.wallet)).toMatch(/HttpOnly; SameSite=Lax/)
  })
})

describe('launch', () => {
  test('goes live with a playable version and the starter budget, once', async () => {
    expect(game.status).toBe('live')
    expect(game.version_n).toBe(1)
    expect(game.launched_at).toBeGreaterThan(0)
    expect(existsSync(path.join(DATA, 'games', game.id, 'v1', 'main.js'))).toBe(true)
    expect(L.budget(game.id).earned).toBe(500_000)
    // The first build is in line at once and not with the next look of the worker.
    expect(firstJobs).toEqual([{ kind: 'milestone', milestone: 'playable', status: 'queued', budget_usd: 500_000 }])
    await launch.confirmLaunch(game.id, 'anything')
    expect(all('SELECT id FROM jobs WHERE game_id = ?', game.id)).toEqual([])
    expect(L.budget(game.id).earned).toBe(500_000)
    expect(all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'launch'`, game.id)).toHaveLength(1)
    expect(JSON.parse(game.links)).toEqual({ x: 'https://x.com/neon' })
    const detail = games.gameDetail(game)
    expect(detail).toMatchObject({ slug: game.slug, status: 'live', versionN: 1, creator: creator.wallet, logo, cover: `/covers/${game.id}-1.1.webp`, coverComing: null, higgsfield: true, activeJob: null })
    expect(detail.controls.length).toBeGreaterThan(0)
  })

  test('the platform picks the base, says so once, and ignores one sent by the page', async () => {
    expect(game.template).toBe('fps')
    expect(all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'base'`, game.id).map((e) => e.message)).toEqual(['This game starts from the Modern shooter base, the closest match to its prompt.'])
    const sly = await launch.prepareLaunch({ ...draft, prompt: 'Drift racing in the rain', template: 'fps' }, creator.wallet, 0n)
    expect(games.gameById(sly.gameId)).toMatchObject({ template: 'racer', cover: null, higgsfield: 1 })
    // None of ours plays like that, so nothing is picked before the creator says which one it should start from.
    const odd = { ...draft, prompt: 'A walk with my aunt', higgsfield: false }
    expect(await failure(() => launch.prepareLaunch(odd, creator.wallet, 0n))).toMatchObject({ status: 409, code: 'open_words' })
    expect(games.gameById((await launch.prepareLaunch({ ...odd, start: 'runner' }, creator.wallet, 0n)).gameId)).toMatchObject({ template: 'runner', higgsfield: 0 })
  })

  test('Higgsfield without keys is refused before anything is made', async () => {
    const before = get<{ n: number }>('SELECT COUNT(*) n FROM games')!.n
    await withEnv(REAL_AI, async () => {
      const fresh = await import('../src/lib/server/launch')
      hourLater()
      expect(await failure(() => fresh.prepareLaunch(draft, creator.wallet, 0n))).toMatchObject({ status: 409, code: 'no_higgsfield', message: expect.stringContaining('Untick') })
    })
    expect(get<{ n: number }>('SELECT COUNT(*) n FROM games')!.n).toBe(before)
  })

  test('slugs stay readable and never collide', async () => {
    const again = await launchGame()
    expect(game.slug).toBe('neon-arena')
    expect(again.slug).toMatch(/^neon-arena-\d$/)
    expect(launch.freeSlug('Übermäßig Ñandú!', 'UBR')).toBe('ubermaßig-nandu'.replace('ß', '-'))
    expect(launch.freeSlug('游戏', 'PLAY')).toBe('play')
  })

  test('the page hears what the first buy brings, also when it asks for the same launch again', async () => {
    hourLater()
    run('INSERT INTO demo_balances(owner, mint, amount) VALUES(?,?,?) ON CONFLICT DO UPDATE SET amount = excluded.amount', creator.wallet, 'SOL', '9000000000')
    const p = await launch.prepareLaunch(draft, creator.wallet, 1_000_000_000n)
    // The buy after the first moment is cheaper, so it brings more coins.
    expect(BigInt(p.firstBuy!.amountOut)).toBeGreaterThan(0n)
    expect(p.firstBuy!.fees.totalBps).toBe((await chain().launchTerms()).fees.totalBps + (await chain().launchTerms()).firstSlotTaxBps)
    expect((await launch.prepareLaunch(draft, creator.wallet, 1_000_000_000n)).firstBuy).toEqual(p.firstBuy)
    hourLater()
    expect((await launch.prepareLaunch(draft, creator.wallet, 0n)).firstBuy).toBeNull()
  })

  test('only the wallet that prepared a launch can finish it', async () => {
    hourLater()
    const p = await launch.prepareLaunch(draft, creator.wallet, 0n)
    expect(await failure(() => launch.settleIntent(p.signable.intent, sig(p.signable.intent), stranger.wallet))).toMatchObject({ status: 403 })
    expect(games.gameById(p.gameId)?.status).toBe('launching')
  })

  test('a paid launch that was cut off is finished, an unsigned one is removed', async () => {
    hourLater()
    dayLater()
    const paid = await launch.prepareLaunch(draft, creator.wallet, 0n)
    const done = await chain().settle(paid.signable.intent, sig(paid.signable.intent))
    const idle = await launch.prepareLaunch({ ...draft, description: 'Another coin.' }, creator.wallet, 0n)
    run('UPDATE games SET created_at = created_at - 7200000 WHERE id IN (?, ?)', paid.gameId, idle.gameId)
    await launch.sweepLaunches()
    expect(games.gameById(paid.gameId)?.status).toBe('launching')
    await launch.sweepLaunches()
    expect(games.gameById(paid.gameId)).toMatchObject({ status: 'live', version_n: 1 })
    expect(done.signature).toBeTruthy()
    expect(L.budget(paid.gameId).earned).toBe(500_000)
    expect(games.gameById(idle.gameId)).toBeUndefined()
    expect(all('SELECT 1 FROM events WHERE game_id = ?', idle.gameId)).toEqual([])
  })

  test('the treasury and the id of a game follow from the coin, and every try has a coin of its own', async () => {
    const [one, two] = [await launch.prepareLaunch({ ...draft, description: 'One.' }, creator.wallet, 0n), await launch.prepareLaunch({ ...draft, description: 'Two.' }, creator.wallet, 0n)]
    expect(new Set([one.mint, two.mint]).size).toBe(2)
    for (const p of [one, two]) {
      const row = games.gameById(p.gameId)!
      const signed = JSON.parse(get<{ data: string }>('SELECT data FROM intents WHERE id = ?', p.signable.intent)!.data) as { treasury: string; mint: string }
      expect(row.treasury).toBe(keys.treasuryAddress(row.mint!))
      expect([signed.treasury, signed.mint]).toEqual([row.treasury, row.mint])
      expect(row.id).toBe(keys.gameIdOf(row.mint!))
      expect(row.id).toMatch(/^[0-9a-z]{16}$/)
    }
  })

  test('a demo wallet that is short of SOL hears what to do, for a first buy and for a trade', async () => {
    const short = { code: 'low_balance', message: 'This demo wallet does not hold that much SOL. Enter a smaller amount.' }
    expect(await failure(() => launch.prepareLaunch(draft, person().wallet, 101_000_000_000n))).toMatchObject(short)
    const { wallet } = person()
    run('INSERT INTO demo_balances(owner, mint, amount) VALUES(?,?,?)', wallet, 'SOL', '1000')
    expect(await failure(() => chain().prepareSwap(games.gameRef(game), wallet, 'buy', 1_000_000_000n, 100))).toMatchObject(short)
  })

  test('refuses pictures outside our folders and links that are not web addresses', async () => {
    expect(await failure(() => launch.prepareLaunch({ ...draft, logo: '/brand/../../package.json' }, creator.wallet, 0n))).toMatchObject({ status: 400 })
    expect(await failure(() => launch.prepareLaunch({ ...draft, logo: '/uploads/not-there.webp' }, creator.wallet, 0n))).toMatchObject({ code: 'no_logo' })
    expect(await failure(() => launch.prepareLaunch({ ...draft, links: { website: 'javascript:alert(1)' } }, creator.wallet, 0n))).toMatchObject({ code: 'bad_link' })
    expect(await failure(() => launch.prepareLaunch({ ...draft, links: { x: 'https://evil.example/neon' } }, creator.wallet, 0n))).toMatchObject({ code: 'bad_link' })
  })
})

describe('pictures', () => {
  test('are cropped to the exact size, stripped and kept in the data folder', async () => {
    const withExif = await picture(900, 300).withExif({ IFD0: { Copyright: 'somebody at home' } }).jpeg().toBuffer()
    const saved = await saveImage(withExif, { width: 1200, height: 800 })
    expect(saved).toMatch(/^\/uploads\/[a-f0-9]{24}\.webp$/)
    const file = imageFile(saved)!
    expect(file.startsWith(path.join(DATA, 'uploads'))).toBe(true)
    const meta = await sharp(readFileSync(file)).metadata()
    expect(meta).toMatchObject({ width: 1200, height: 800, format: 'webp' })
    expect(meta.exif).toBeUndefined()
    expect(await saveImage(withExif, { width: 1200, height: 800 })).toBe(saved)
    expect(readdirSync(path.join(DATA, 'uploads')).filter((f) => f.endsWith('.part'))).toEqual([])
  })

  test('only our own folders can be read', () => {
    expect(imageFile('/brand/covers/fps.png')).toBe(path.join(process.cwd(), 'public', 'brand', 'covers', 'fps.png'))
    for (const bad of ['/brand/../../package.json', '/uploads/../../.env.example', '/uploads/..\\ploot.db', '/uploads/a/b.webp', '/uploads/x.png', '/uploads/', 'https://evil.example/a.webp', '/etc/passwd']) {
      expect(imageFile(bad), bad).toBeNull()
    }
  })

  const upload = async (bytes: Buffer, type = 'image/png') => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(bytes)], 'logo.png', { type }))
    const packed = new Response(form)
    return uploadRoute(new Request('http://localhost:3101/api/upload', { method: 'POST', body: await packed.arrayBuffer(), headers: { 'content-type': packed.headers.get('content-type')!, origin: 'http://localhost:3101', cookie: auth.sessionCookie(creator.wallet).split(';')[0]! } }), { params: Promise.resolve({}) })
  }

  test('a logo becomes 512 x 512 and is served back, a tiny or fake one is refused', async () => {
    const good = await upload(await picture(640, 200, '#2a9fd6').png().toBuffer())
    const { path: saved } = await good.json() as { path: string }
    expect(await sharp(readFileSync(imageFile(saved)!)).metadata()).toMatchObject({ width: 512, height: 512 })
    const served = await uploadedRoute(new Request('http://localhost:3101' + saved), { params: Promise.resolve({ file: path.basename(saved) }) })
    expect(served.headers.get('content-type')).toBe('image/webp')
    expect(Buffer.from(await served.arrayBuffer())).toEqual(readFileSync(imageFile(saved)!))

    const tiny = await upload(await picture(400, 100).png().toBuffer())
    expect(tiny.status).toBe(400)
    expect(await tiny.json()).toEqual({ error: 'That picture is 400 x 100 pixels. Use one that is at least 128 x 128.', code: 'small_image' })
    expect((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>'), 'image/svg+xml')).status).toBe(415)
    expect((await upload(Buffer.from('not a picture'))).status).toBe(415)
  })

  test('a logo that is hidden because its coin was taken off is refused at the upload, with the reason', async () => {
    const bytes = await picture(300, 300, '#7a2fd6').png().toBuffer()
    const { path: saved } = await (await upload(bytes)).json() as { path: string }
    const before = games.gameDetail(game).logo
    run('UPDATE games SET logo = ?, off_at = 1, off_why = ? WHERE id = ?', saved, 'test', game.id)
    try {
      const again = await upload(bytes)
      expect(again.status).toBe(409)
      expect(await again.json()).toEqual({ error: 'This picture belongs to a coin that was taken off this site. Use another one.', code: 'picture_off' })
    } finally { run('UPDATE games SET logo = ?, off_at = NULL, off_why = NULL WHERE id = ?', before, game.id) }
    expect((await upload(bytes)).status).toBe(200)
  })

  test('wallets and home screens get the logo', async () => {
    const res = await metadataRoute(new Request('http://localhost:3101/m/' + game.mint), { params: Promise.resolve({ mint: game.mint }) })
    const url = `http://localhost:3101${logo}`
    expect(await res.json()).toMatchObject({ symbol: 'NEON', image: url, properties: { files: [{ uri: url, type: 'image/webp' }] } })
    expect(await sharp(await play.appIcon(game, 192)).metadata()).toMatchObject({ width: 192, height: 192, format: 'png' })
  })
})

describe('milestones', () => {
  test('one is only failed after its last try, and waits for the next one until then', () => {
    const state = () => games.gameDetail(game).milestones[0]!.state
    const fail = (n: number) => run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at, finished_at) VALUES(?,?,'milestone','playable','failed',1,?,?)`, `fail${n}`, game.id, n, n)
    fail(1)
    expect(state()).toBe('queued')
    fail(2)
    expect(state()).toBe('queued')
    run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES('now', ?, 'milestone', 'playable', 'running', 1, 3)`, game.id)
    expect(state()).toBe('building')
    expect(games.gameDetail(game).activeJob).toMatchObject({ id: 'now', kind: 'milestone', milestone: 'playable', status: 'running' })
    run(`DELETE FROM jobs WHERE id = 'now'`)
    fail(3)
    expect(state()).toBe('failed')
    run(`DELETE FROM jobs WHERE id LIKE 'fail%'`)
    expect(games.gameDetail(game).activeJob).toBeNull()
  })

  test('one whose version was taken down is not done until it is repaired', async () => {
    const g = await launchGame()
    const state = () => games.gameDetail(g).milestones.find((m) => m.id === 'core')!.state
    const job = (id: string, status: string, at: number) => run(`INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, created_at) VALUES(?,?,'milestone','core',?,1,?)`, id, g.id, status, at)
    const version = (n: number, jobId: string) => run(`INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES(?,?,?,'live','',?)`, g.id, n, jobId, n)
    const takeDown = (n: number) => run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = ?`, g.id, n)
    expect(state()).toBe('locked')
    job('core1', 'passed', 1)
    version(2, 'core1')
    expect(state()).toBe('done')
    takeDown(2)
    expect(state()).toBe('queued')
    expect(games.gameCard(g).milestone).toMatchObject({ id: 'core', state: 'building' })
    job('core2', 'running', 2)
    expect(state()).toBe('building')
    run(`UPDATE jobs SET status = 'passed' WHERE id = 'core2'`)
    version(3, 'core2')
    expect(state()).toBe('done')
    // The scheduler does not build it a third time.
    takeDown(3)
    expect(state()).toBe('failed')
  })
})

describe('purchases', () => {
  test('price, discount and tier come from the server', async () => {
    const state = await games.playerState(game, player.wallet)
    expect(state.balance).toBeGreaterThan(1000)
    expect(state.tier.id).toBe('holder')
    const { price } = await store.preparePurchase(game, player.wallet, 'gold-gun')
    expect(price).toBe('85000000')
    expect(await failure(() => store.preparePurchase(game, stranger.wallet, 'gold-gun'))).toMatchObject({ code: 'not_enough' })
    expect(await failure(() => store.preparePurchase(game, player.wallet, 'free-money'))).toMatchObject({ status: 404 })
  })

  test('nobody can settle for somebody else', async () => {
    const { signable } = await store.preparePurchase(game, player.wallet, 'medkit')
    expect(await failure(() => launch.settleIntent(signable.intent, sig(signable.intent), stranger.wallet))).toMatchObject({ status: 403, code: 'wrong_wallet' })
    expect((await games.playerState(game, stranger.wallet)).inventory).toEqual({})
  })

  test('settling twice delivers and charges once', async () => {
    const held = await chain().coinBalance(player.wallet, game.mint!)
    const before = L.treasury(game.id).coin
    const { signable } = await store.preparePurchase(game, player.wallet, 'medkit')
    const [a, b] = await Promise.all([1, 2].map(() => launch.settleIntent(signable.intent, sig(signable.intent), player.wallet)))
    const c = await launch.settleIntent(signable.intent, sig(signable.intent), player.wallet)
    expect(new Set([a!.signature, b!.signature, c.signature]).size).toBe(1)
    expect(L.treasury(game.id).coin - before).toBe(8_500_000n)
    expect(held - (await chain().coinBalance(player.wallet, game.mint!))).toBe(8_500_000n)
    expect(await games.playerState(game, player.wallet)).toMatchObject({ inventory: { medkit: 1 } })
  })

  test('a payment recorded halfway is completed by the next try', async () => {
    const { signable } = await store.preparePurchase(game, player.wallet, 'medkit')
    await chain().settle(signable.intent, sig(signable.intent))
    expect((await games.playerState(game, player.wallet)).inventory.medkit).toBe(1)
    await launch.settleIntent(signable.intent, sig(signable.intent), player.wallet)
    expect((await games.playerState(game, player.wallet)).inventory.medkit).toBe(2)
  })

  test('unlocks can be owned once, even when two are prepared at the same time', async () => {
    const one = await store.preparePurchase(game, player.wallet, 'gold-gun')
    const two = await store.preparePurchase(game, player.wallet, 'gold-gun')
    const results = await Promise.allSettled([one, two].map((p) => launch.settleIntent(p.signable.intent, sig(p.signable.intent), player.wallet)))
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await failure(() => store.preparePurchase(game, player.wallet, 'gold-gun'))).toMatchObject({ code: 'owned' })
    expect((await games.playerState(game, player.wallet)).inventory['gold-gun']).toBe(1)
  })
})

describe('runs', () => {
  const open = (wallet: string | null) => play.startSession(game, wallet)
  /** Starts a run and pretends it has lasted a while. */
  const running = async (sessionId: string, wallet: string | null, seconds: number) => {
    const { runId } = await play.startRun(game, sessionId, wallet)
    run('UPDATE runs SET started_at = started_at - ? WHERE id = ?', seconds * 1000, runId)
    return runId
  }

  test('scores must fit the time played and the limits of the published version', async () => {
    const { scoring } = games.publishedManifest(game.id, 1)
    const { sessionId } = await open(player.wallet)
    expect(await play.endRun(game, sessionId, await running(sessionId, player.wallet, 1), { score: 1 })).toMatchObject({ accepted: false, reason: expect.stringContaining('too short') })
    const perSecond = Math.floor(scoring.maxPerSecond * 13)
    expect(await play.endRun(game, sessionId, await running(sessionId, player.wallet, 10), { score: perSecond + 1 })).toMatchObject({ accepted: false, reason: expect.stringContaining('higher') })
    expect(await play.endRun(game, sessionId, await running(sessionId, player.wallet, 1e7), { score: scoring.maxPerRun + 1 })).toMatchObject({ accepted: false })
    const good = await running(sessionId, player.wallet, 20)
    expect(await play.endRun(game, sessionId, good, { score: 10 })).toEqual({ accepted: true, rank: 1 })
    expect(await play.endRun(game, sessionId, good, { score: 11 })).toMatchObject({ accepted: false, reason: expect.stringContaining('already ended') })
    expect(games.gameDetail(game).leaderboard).toMatchObject([{ wallet: player.wallet, score: 10, tier: 'Holder' }])
  })

  test('a consumable is gone once it is used, and only inside a run of its owner', async () => {
    const count = async () => (await games.playerState(game, player.wallet)).inventory.medkit
    expect(await count()).toBe(2)
    const { sessionId } = await open(player.wallet)
    const runId = await running(sessionId, player.wallet, 10)
    const use = (item = 'medkit', s = sessionId, r = runId) => play.consumeItem(game, s, r, item)
    expect((await use()).player.inventory).toEqual({ medkit: 1, 'gold-gun': 1 })
    expect(await count()).toBe(1)

    expect(await failure(() => use('gold-gun'))).toMatchObject({ code: 'not_consumable' })
    expect(await failure(() => use('free-money'))).toMatchObject({ status: 404 })
    expect(await failure(() => use('medkit', sessionId, 'nope'))).toMatchObject({ code: 'no_run' })
    const thief = await open(stranger.wallet)
    expect(await failure(() => use('medkit', thief.sessionId))).toMatchObject({ code: 'no_run' })
    const guest = await open(null)
    expect(await failure(async () => use('medkit', guest.sessionId, await running(guest.sessionId, null, 1)))).toMatchObject({ status: 401 })

    // Two taps at once on the last one.
    const both = await Promise.allSettled([use(), use()])
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await count()).toBeUndefined()
    expect(await failure(() => use())).toMatchObject({ code: 'none_left', message: 'You have no Medkit left.' })
    await play.endRun(game, sessionId, runId, { score: 1 })
    expect(await failure(() => use())).toMatchObject({ code: 'run_over' })
  })

  test('one run uses ten items at most', async () => {
    const { sessionId } = await open(player.wallet)
    const runId = await running(sessionId, player.wallet, 10)
    for (let i = 0; i < 12; i++) run(`INSERT INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at) VALUES(?,?,?,'medkit','1',?,1)`, `gift${i}`, game.id, player.wallet, `gift${i}`)
    for (let i = 0; i < 10; i++) await play.consumeItem(game, sessionId, runId, 'medkit')
    expect(await failure(() => play.consumeItem(game, sessionId, runId, 'medkit'))).toMatchObject({ code: 'too_many_uses' })
    expect((await games.playerState(game, player.wallet)).inventory.medkit).toBe(2)
  })

  test('starting a new run closes the old one', async () => {
    const { sessionId } = await open(player.wallet)
    const old = await running(sessionId, player.wallet, 1000)
    await play.startRun(game, sessionId, player.wallet)
    expect(await play.endRun(game, sessionId, old, { score: 5 })).toMatchObject({ accepted: false })
  })

  test('signed-out runs and borrowed sessions are never ranked', async () => {
    const guest = await open(null)
    expect(await play.endRun(game, guest.sessionId, await running(guest.sessionId, null, 20), { score: 9 })).toMatchObject({ accepted: false, reason: expect.stringContaining('Sign in') })
    const mine = await open(player.wallet)
    expect(await play.endRun(game, mine.sessionId, await running(mine.sessionId, stranger.wallet, 20), { score: 9 })).toMatchObject({ accepted: false })
    const other = await open(stranger.wallet)
    expect((await failure(async () => play.endRun(game, other.sessionId, await running(mine.sessionId, player.wallet, 20), { score: 9 }))).message).toMatch(/never started/)
    expect(boards.leaderboard(game, games.utcDay(Date.now()), 10).map((r) => r.wallet)).toEqual([player.wallet])
  })
})

describe('bug reports', () => {
  test('the same crash counts up, and a fixed one reopens only on a newer version', async () => {
    const { sessionId } = await play.startSession(game, null)
    const stack = (line: number) => `TypeError: x\n    at update (http://localhost:3101/api/play/${game.id}/1/main.js:${line}:7)\n    at loop (engine.js:1:1)`
    play.reportBug(game, sessionId, 'auto', "Cannot read 'hp' of enemy 12", stack(10))
    play.reportBug(game, sessionId, 'auto', "Cannot read 'hp' of enemy 7", stack(99))
    const bug = () => get<{ id: string; count: number; status: string }>('SELECT id, count, status FROM bugs WHERE game_id = ?', game.id)!
    expect(bug()).toMatchObject({ count: 2, status: 'open' })
    expect(get('SELECT sessions, crashed_sessions c FROM versions WHERE game_id = ? AND n = 1', game.id)).toMatchObject({ c: 1 })

    run(`UPDATE bugs SET status = 'fixed', fixed_in = 2 WHERE id = ?`, bug().id)
    play.reportBug(game, sessionId, 'auto', "Cannot read 'hp' of enemy 1", stack(10))
    expect(bug()).toMatchObject({ count: 3, status: 'fixed' })
    run('UPDATE sessions SET version_n = 2 WHERE id = ?', sessionId)
    play.reportBug(game, sessionId, 'auto', "Cannot read 'hp' of enemy 1", stack(12))
    expect(bug()).toMatchObject({ count: 4, status: 'open' })
  })

  describe('who counts as a witness', () => {
    const id = (message: string) => get<{ id: string }>('SELECT id FROM bugs WHERE game_id = ? AND message = ?', game.id, message)!.id
    const credible = (message: string) => play.bugIsCredible(id(message))
    /** One browser tab that reports something. */
    const tab = async (source: 'auto' | 'player', message: string, address: string | null, wallet: string | null = null, plays = false) => {
      const { sessionId } = await play.startSession(game, wallet, address)
      if (plays) await play.startRun(game, sessionId, wallet)
      play.reportBug(game, sessionId, source, message)
      return sessionId
    }

    test.each(['auto', 'player'] as const)('%s: one person with many tabs is one person, signed in or not', async (source) => {
      const bug = `One tab too many ${source}`
      for (let i = 0; i < 8; i++) await tab(source, bug, '203.0.113.7')
      expect(credible(bug)).toBe(false)
      const { wallet } = person()
      for (let i = 0; i < 4; i++) await tab(source, bug, '203.0.113.7', wallet, true)
      expect(credible(bug)).toBe(false)
      expect(all('SELECT 1 FROM bug_reports WHERE bug_id = ?', id(bug))).toHaveLength(2)
    })

    test.each(['auto', 'player'] as const)('%s: two people are enough, by address or by wallet', async (source) => {
      const away = `Seen from two places ${source}`
      await tab(source, away, '203.0.113.7')
      expect(credible(away)).toBe(false)
      await tab(source, away, '203.0.113.8')
      expect(credible(away)).toBe(true)

      // One of them signed in, the other did not.
      const mixed = `Seen by a holder and a guest ${source}`
      await tab(source, mixed, '203.0.113.7', person().wallet, true)
      expect(credible(mixed)).toBe(false)
      await tab(source, mixed, '203.0.113.8')
      expect(credible(mixed)).toBe(true)

      // Two players behind one address, for example at home.
      const home = `Seen by two players at home ${source}`
      await tab(source, home, '203.0.113.7', person().wallet, true)
      await tab(source, home, '203.0.113.7', person().wallet, true)
      expect(credible(home)).toBe(true)
    })

    test('a wallet counts once it has started a run here, making new ones is not enough', async () => {
      const bug = 'My gun is upside down'
      const wallets = [person().wallet, person().wallet, person().wallet]
      for (const w of wallets) await tab('player', bug, '203.0.113.7', w)
      expect(credible(bug)).toBe(false)
      // Playing later is enough, the report does not have to be sent again.
      for (const [i, w] of wallets.entries()) {
        const { sessionId } = await play.startSession(game, w, '203.0.113.7')
        await play.startRun(game, sessionId, w)
        expect(credible(bug)).toBe(i > 0)
      }
    })

    test('one wallet on two networks is one person, whatever was signed in when', async () => {
      const [wifi, mobile, elsewhere] = ['198.51.100.1', '198.51.100.2', '198.51.100.3']
      const { wallet } = person()
      const both = 'The bridge has no floor'
      await tab('auto', both, wifi, wallet, true)
      await tab('auto', both, mobile, wallet, true)
      expect(all('SELECT 1 FROM bug_reports WHERE bug_id = ?', id(both))).toHaveLength(3)
      expect(credible(both)).toBe(false)
      // The same person again, signed out this time.
      await tab('auto', both, wifi)
      await tab('auto', both, mobile)
      expect(credible(both)).toBe(false)
      await tab('auto', both, elsewhere)
      expect(credible(both)).toBe(true)

      // Reported as a guest from both places. The wallet was only seen there while playing.
      const guest = 'The bridge has no railing'
      await tab('player', guest, wifi)
      await tab('player', guest, mobile)
      expect(credible(guest)).toBe(false)

      // Many networks do not help either.
      const more = ['198.51.100.4', '198.51.100.5', '198.51.100.6']
      const tour = 'The bridge is upside down'
      for (const place of more) await tab('player', tour, place, wallet)
      expect(credible(tour)).toBe(false)
    })

    test('two people stay two people when both have been in the same place', async () => {
      const [annsHome, cafe, bensHome] = ['198.51.100.21', '198.51.100.22', '198.51.100.23']
      const [ann, ben] = [person().wallet, person().wallet]
      const bug = 'The boss is stuck in a wall'
      await tab('player', bug, annsHome, ann)
      await tab('player', bug, bensHome, ben)
      expect(credible(bug)).toBe(true)
      await tab('player', bug, cafe, ann)
      await play.startSession(game, ben, cafe)
      expect(credible(bug)).toBe(true)
    })

    test('coming back the next day does not make a second person', async () => {
      const bug = 'Still broken after midnight'
      const midnight = games.utcDay(Date.now()) + 86_400_000
      vi.useFakeTimers({ toFake: ['Date'], now: midnight - 60_000 })
      try {
        await tab('auto', bug, '203.0.113.7')
        vi.setSystemTime(midnight + 60_000)
        await tab('auto', bug, '203.0.113.7')
        expect(all('SELECT 1 FROM bug_reports WHERE bug_id = ?', id(bug))).toHaveLength(2)
        expect(credible(bug)).toBe(false)
        await tab('auto', bug, '203.0.113.8')
        expect(credible(bug)).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })

    test('a visitor whose address is not known is nobody', async () => {
      for (let i = 0; i < 4; i++) await tab('auto', 'No idea who this is', null)
      expect(credible('No idea who this is')).toBe(false)
      expect(play.bugIsCredible('nope')).toBe(false)
    })

    test('a fixed bug that comes back needs fresh witnesses', async () => {
      const bug = 'The door exploded'
      await tab('auto', bug, '203.0.113.7')
      await tab('auto', bug, '203.0.113.8')
      expect(credible(bug)).toBe(true)
      run(`UPDATE bugs SET status = 'fixed', fixed_in = 1 WHERE id = ?`, id(bug))
      await tab('auto', bug, '203.0.113.9')
      expect(get('SELECT status FROM bugs WHERE id = ?', id(bug))).toEqual({ status: 'open' })
      expect(credible(bug)).toBe(false)
      await tab('auto', bug, '203.0.113.8')
      expect(credible(bug)).toBe(true)
    })

    test('no address is stored, only a value that changes every day', async () => {
      const address = '198.51.100.23'
      const visitor = (sessionId: string) => get<{ visitor: string }>('SELECT visitor FROM sessions WHERE id = ?', sessionId)!.visitor
      const [a, b, other] = [await tab('auto', 'Where am I', address), await tab('auto', 'Where am I', address), await tab('auto', 'Where am I', '198.51.100.24')]
      expect(visitor(a)).toMatch(/^\d+\.[\w-]{22}$/)
      expect(visitor(b)).toBe(visitor(a))
      expect(visitor(other)).not.toBe(visitor(a))
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 })
      try {
        const next = visitor((await play.startSession(game, null, address)).sessionId)
        expect(next.split('.')[1]).not.toBe(visitor(a).split('.')[1])
      } finally {
        vi.useRealTimers()
      }
      for (const { name } of all<{ name: string }>(`SELECT name FROM sqlite_schema WHERE type = 'table'`)) {
        expect(JSON.stringify(all(`SELECT * FROM "${name}"`)), name).not.toContain('198.51.100')
      }
    })
  })

  test('who starts a run is one player today, however often they reload', async () => {
    const other = await launchGame()
    const players = () => games.gameCard(games.gameById(other.id)!).players24h
    const plays = async (who: string | null, address: string) => play.startRun(other, (await play.startSession(other, who, address)).sessionId, who)
    // Looking at the page loads the game. That is not playing it.
    await play.startSession(other, null, '203.0.113.49')
    expect(players()).toBe(0)
    for (let i = 0; i < 5; i++) await plays(null, '203.0.113.50')
    expect(players()).toBe(1)
    await plays(null, '203.0.113.51')
    expect(players()).toBe(2)
    for (let i = 0; i < 2; i++) await plays(player.wallet, '203.0.113.52')
    expect(players()).toBe(3)
  })

  test('reports are capped in size and per session', async () => {
    const { sessionId } = await play.startSession(game, null)
    play.reportBug(game, sessionId, 'player', `Door\u0000\u202e stuck ${'x'.repeat(5000)}`, 'y'.repeat(9000))
    const row = get<{ message: string; detail: string }>(`SELECT message, detail FROM bugs WHERE source = 'player' ORDER BY length(message) DESC`)!
    expect(row.message).toHaveLength(300)
    expect(row.message).toMatch(/^Door {3}stuck x/)
    expect(row.detail).toHaveLength(2000)
    expect(() => { for (let i = 0; i < 20; i++) play.reportBug(game, sessionId, 'player', `Another problem ${'abcdefghijklmnopqrst'[i]}`) }).toThrow(/enough reports/)
  })
})

describe('creator controls', () => {
  test('only the creator can change the economy, and it is validated', () => {
    expect(() => owner.updateEconomy(game, stranger.wallet, draft.economy)).toThrow(/Only the wallet/)
    expect(() => owner.updateEconomy(game, creator.wallet, { ...draft.economy, tiers: [] })).toThrow()
    expect(owner.updateEconomy(game, creator.wallet, draft.economy)).toEqual(draft.economy)
  })

  test('what players paid for stays in the shop and never gets weaker', async () => {
    const shop = (items: Draft['economy']['items']) => owner.updateEconomy(game, creator.wallet, { ...draft.economy, items })
    const [gun, medkit] = draft.economy.items as [Item, Item]
    const extra: Item = { id: 'boots', name: 'Boots', description: '', price: 5, kind: 'unlock', effect: { key: 'speed', value: 1.1 } }
    // The tests above left the player with one gold gun and some medkits.
    expect((await games.playerState(game, player.wallet)).inventory['gold-gun']).toBe(1)
    expect(() => shop([medkit])).toThrow('"Gold gun" belongs to a player who paid for it or earned it, so it cannot be removed or made weaker. You can change its name and price.')
    expect(() => shop([{ ...gun, effect: { key: 'damage', value: 1.1 } }, medkit])).toThrow(/made weaker/)
    expect(() => shop([{ ...gun, effect: { key: 'speed', value: 1.25 } }, medkit])).toThrow(/made weaker/)
    expect(() => shop([gun])).toThrow(/"Medkit" belongs to a player/)
    const better = [{ ...gun, name: 'Golden gun', price: 250, effect: { key: 'damage', value: 1.4 } }, medkit]
    expect(shop(better).items).toEqual(better)

    // Nobody owns the boots, so they may come and go, but not while a payment for them is on its way.
    shop([...better, extra])
    shop(better)
    shop([...better, extra])
    const { signable } = await store.preparePurchase(games.gameById(game.id)!, player.wallet, 'boots')
    expect(() => shop(better)).toThrow(/Somebody is buying "Boots"/)
    run('UPDATE intents SET expires_at = ? WHERE id = ?', Date.now() - 6 * 60_000, signable.intent)
    expect(shop(better).items).toEqual(better)
  })

  test('a purchase that started before the shop changed does not go ahead', async () => {
    const stale = games.gameById(game.id)!
    const gone: Item = { id: 'hat', name: 'Hat', description: '', price: 5, kind: 'cosmetic', effect: { key: 'skin', value: 1 } }
    stale.economy = JSON.stringify({ ...draft.economy, items: [...draft.economy.items, gone] })
    expect(await failure(() => store.preparePurchase(stale, player.wallet, 'hat'))).toMatchObject({ status: 409, code: 'shop_changed' })
  })

  test('nobody can sell what games do not understand, at launch or later', async () => {
    const selling = (kind: 'unlock' | 'consumable', key: string, value: number) => ({ ...draft.economy, items: [{ ...draft.economy.items[0]!, kind, effect: { key, value } }] })
    for (const [economy, message] of [
      [selling('unlock', 'fly', 1), '"Gold gun" has the effect "fly", which games do not know. Use one of: More damage, Faster movement, More health, Extra lives, Score boost, Look only.'],
      [selling('unlock', 'constructor', 1), /which games do not know/],
      [selling('unlock', 'damage', 50), '"Gold gun" has "More damage" set to 50. It must be from 1.05 to 1.5.'],
      [selling('consumable', 'damage', 1.2), '"Gold gun" has the effect "More damage", which players keep. It must be bought once and kept.'],
      [selling('unlock', 'lives', 1), '"Gold gun" has the effect "Extra lives", which lasts for one run. It must be used up in one run.'],
    ] as const) {
      expect(() => owner.updateEconomy(game, creator.wallet, economy)).toThrow(message)
      const refused = await failure(() => launch.prepareLaunch({ ...draft, economy }, creator.wallet, 0n))
      expect(refused).toMatchObject({ status: 400, code: 'bad_effect' })
      expect(refused.message).toMatch(message)
    }
  })

  test('a change request needs budget and an idle builder', () => {
    expect(() => owner.requestChange(game, stranger.wallet, 'Make it rain', 1)).toThrow(/Only the wallet/)
    expect(() => owner.requestChange(game, creator.wallet, 'Make it rain', 0.9)).toThrow(/at least \$1.00/)
    expect(() => owner.requestChange(game, creator.wallet, 'Make it rain', 5)).toThrow(/ready to spend/)
    run(`INSERT INTO ledger(game_id, account, kind, usd, ref, created_at) VALUES(?, 'ops', 'ops_fee', 500000, 'rain', ?)`, game.id, Date.now())
    const id = owner.requestChange(game, creator.wallet, 'Make it rain', 1)
    expect(get('SELECT kind, status, budget_usd b FROM jobs WHERE id = ?', id)).toMatchObject({ kind: 'request', status: 'queued', b: 1_000_000 })
    expect(() => owner.requestChange(game, creator.wallet, 'Make it snow', 1)).toThrow(/already working/)
  })
})

describe('game files', () => {
  test('nothing outside the public files of a version can be read', async () => {
    const root = path.join(DATA, 'games', game.id)
    mkdirSync(path.join(root, 'v1', 'assets'), { recursive: true })
    writeFileSync(path.join(root, 'v1', 'assets', 'ok.png'), 'png')
    writeFileSync(path.join(root, 'v1', 'assets', 'page.html'), '<script>1</script>')
    writeFileSync(path.join(root, 'v1', 'assets', '.env'), 'SECRET=1')
    const file = (...parts: string[]) => play.resolveGameFile(game.id, 1, parts)
    expect(await file('main.js')).toBeTruthy()
    expect(await file('assets', 'ok.png')).toBeTruthy()
    for (const parts of [
      ['..', 'src', 'main.js'], ['assets', '..', '..', 'src', 'main.js'], ['assets', '../../../../ploot.db'], ['..\\..\\ploot.db'], ['assets', '..\\main.js'],
      ['src', 'main.js'], ['assets', 'page.html'], ['assets', '.env'], ['main.js::$DATA'], ['main.js.'], ['C:', 'Windows', 'win.ini'], ['assets'], ['%2e%2e', 'main.js'], ['assets', ''], [],
    ]) expect(await file(...parts), parts.join('/')).toBeNull()
    expect(await play.resolveGameFile('../' + game.id, 1, ['main.js'])).toBeNull()
    expect(await play.resolveGameFile(game.id, 0, ['main.js'])).toBeNull()
  })

  test('a link inside a build cannot point outside it', async () => {
    const root = path.join(DATA, 'games', game.id, 'v1', 'assets')
    mkdirSync(path.join(DATA, 'outside'), { recursive: true })
    writeFileSync(path.join(DATA, 'outside', 'secret.png'), 'secret')
    symlinkSync(path.join(DATA, 'outside'), path.join(root, 'link'), 'junction')
    expect(await play.resolveGameFile(game.id, 1, ['assets', 'link', 'secret.png'])).toBeNull()
  })

  test('every response is sandboxed and every page gets its own nonce', async () => {
    const page = await play.servePlay('https://ploot.test', game.id, '1', ['index.html'])
    const csp = page.headers.get('content-security-policy')!
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
    expect(csp).toContain('sandbox allow-scripts allow-pointer-lock;')
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain('frame-ancestors https://ploot.test')
    expect(csp).not.toContain('allow-same-origin')
    const html = await page.text()
    expect(html).toContain(`nonce="${nonce}"`)
    // Browsers keep main.js for a year. After a restore the same number can be another version, so the time is in its address.
    expect(html).toContain(`import('./main.js?${get<{ at: number }>('SELECT created_at at FROM versions WHERE game_id = ? AND n = 1', game.id)!.at}')`)
    expect(page.headers.get('cache-control')).toBe('no-store')
    const again = await play.servePlay('https://ploot.test', game.id, '1', ['index.html'])
    expect(again.headers.get('content-security-policy')).not.toContain(nonce)

    const code = await play.servePlay('https://ploot.test', game.id, '1', ['main.js'])
    expect(code.headers.get('content-type')).toMatch(/javascript/)
    expect(code.headers.get('cache-control')).toMatch(/immutable/)
    expect(code.headers.get('access-control-allow-origin')).toBe('*')
    expect(code.headers.get('content-security-policy')).toContain('sandbox')
    expect(await failure(() => play.servePlay('https://ploot.test', game.id, '9', ['index.html']))).toMatchObject({ status: 404 })
    expect(await failure(() => play.servePlay('https://ploot.test', game.id, '1', ['..', 'main.js']))).toMatchObject({ status: 404 })
  })

  test('the look in the manifest picks the engine, and a damaged manifest still opens the page', async () => {
    const old = JSON.parse(readFileSync(path.join(DATA, 'games', game.id, 'v1', 'manifest.json'), 'utf8')) as object
    const engineOf = async (n: number, manifest: object) => {
      mkdirSync(path.join(DATA, 'games', game.id, `v${n}`), { recursive: true })
      writeFileSync(path.join(DATA, 'games', game.id, `v${n}`, 'manifest.json'), JSON.stringify(manifest))
      run(`INSERT INTO versions(game_id, n, status, notes, created_at) VALUES(?,?,'rolled_back','',1)`, game.id, n)
      const html = await (await play.servePlay('https://ploot.test', game.id, String(n), ['index.html'])).text()
      return /engine\/v1\/([\w-]+\.js)/.exec(html)?.[1]
    }
    expect(await engineOf(901, { ...old, look: undefined })).toBe('engine.js')
    expect(await engineOf(902, { ...old, look: 'blocky' })).toBe('engine-blocky.js')
    expect(await engineOf(903, { ...old, look: 'real' })).toBe('engine-real.js')
    // The engine itself then says what is wrong with it, in the game's own window.
    expect(await engineOf(904, { ...old, look: 'photo' })).toBe('engine.js')
    run('DELETE FROM versions WHERE game_id = ? AND n > 900', game.id)
  })

  test('whatever a game does, Tab leads out of its menu', async () => {
    // Menu keys of a careless engine: Tab goes round in circles.
    const engine = `
      const menu = document.createElement('div')
      menu.innerHTML = '<button>Play</button><button hidden>Later</button><button>Sound</button>'
      export const boot = async () => {
        document.body.append(menu)
        addEventListener('keydown', (e) => {
          const all = [...menu.querySelectorAll('button:not([hidden])')], i = all.indexOf(document.activeElement)
          if (e.code !== 'Tab') return
          if (playing || (e.shiftKey ? i <= 0 : i === all.length - 1)) e.preventDefault()
          if (!playing) all.at(e.shiftKey ? 0 : -1) === document.activeElement && all.at(e.shiftKey ? -1 : 0).focus()
        })
        let playing = false
        addEventListener('message', (e) => { playing = true; menu.remove(); document.body.tabIndex = -1; document.body.focus() })
      }`
    const origin = 'https://ploot.test', dir = `${origin}/api/play/${game.id}/1/`
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
      const page = await browser.newPage()
      await page.route('**/*', async (route) => {
        const url = route.request().url()
        if (url === `${origin}/`) return route.fulfill({ contentType: 'text/html', body: `<button>Before</button><iframe sandbox="allow-scripts" src="${dir}index.html"></iframe><button>After</button>` })
        if (/\/engine(-\w+)?\.js(\?v=\w+)?$/.test(url)) return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: engine })
        if (!url.startsWith(dir)) return route.fulfill({ status: 404 })
        const r = await play.servePlay(origin, game.id, '1', [new URL(url).pathname.slice(new URL(dir).pathname.length)])
        await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) })
      })
      await page.goto(origin)
      const frame = page.frames().find((f) => f.url() === `${dir}index.html`)!
      await frame.getByText('Play').waitFor()
      const at = async () => {
        const here = await page.evaluate(() => document.activeElement!.textContent)
        return here || frame.evaluate(() => document.activeElement!.textContent)
      }
      const press = async (key: string) => { await page.keyboard.press(key); return at() }
      const walk = async (key: string, n: number) => { const seen: (string | null)[] = []; for (let i = 0; i < n; i++) seen.push(await press(key)); return seen }

      await page.getByText('Before').focus()
      expect(await walk('Tab', 3)).toEqual(['Play', 'Sound', 'After'])
      expect(await walk('Shift+Tab', 3)).toEqual(['Sound', 'Play', 'Before'])

      // During a run Tab stays with the game, or one wrong key would take the controls away.
      await page.evaluate(() => document.querySelector('iframe')!.contentWindow!.postMessage('run', '*'))
      await frame.getByText('Play').waitFor({ state: 'detached' })
      await page.locator('iframe').focus()
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => document.activeElement!.tagName)).toBe('IFRAME')
    } finally {
      await browser.close()
    }
  }, 60_000)
})

describe('routes', () => {
  const call = (body: unknown, headers: Record<string, string> = {}) =>
    settleRoute(new Request('http://localhost:3101/api/settle', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3101', cookie: auth.sessionCookie(player.wallet).split(';')[0]!, ...headers } }), { params: Promise.resolve({}) })

  test('other sites, signed-out callers and bad input are turned away in plain words', async () => {
    expect((await call({ intent: 'x', signature: 'y' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await call({ intent: 'x', signature: 'y' }, { origin: 'null' })).status).toBe(403)
    expect((await call({ intent: 'x', signature: 'y' }, { cookie: '' })).status).toBe(401)
    expect((await call({ intent: 'x' })).status).toBe(400)
    const gone = await call({ intent: 'x', signature: 'y' })
    expect(gone.status).toBe(404)
    expect(await gone.json()).toEqual({ error: 'This request has expired. Start again.', code: 'no_intent' })
  })

  test('planning is open to everyone and never names a coin', async () => {
    const plan = (body: unknown) => planRoute(new Request('http://localhost:3101/api/plan', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3101' } }), { params: Promise.resolve({}) })
    const res = await plan({ prompt: 'Drift racing in the rain' })
    expect(res.status).toBe(200)
    const { plan: got } = await res.json() as { plan: Record<string, unknown> }
    expect(Object.keys(got).sort()).toEqual(['dials', 'economy', 'fit', 'moments', 'ours', 'packs', 'rooms', 'said', 'template', 'timed', 'together', 'without'])
    expect(got).toMatchObject({ template: 'racer', fit: 'good' })
    expect((await plan({ prompt: 'short' })).status).toBe(400)
  })

  test('the page learns what works here, and a keyed RPC address stays on the server', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let said: string[] = []
    vi.stubGlobal('fetch', async (url: string) => Response.json(url.includes('coinbase') ? { data: { amount: '150' } } : url.includes('binance') ? { price: '150' } : {}))
    // As the server does it: register() once at the start, then the visits. Only the start may say anything.
    const config = (vars: Record<string, string>) => withEnv({ ...vars, NEXT_RUNTIME: 'nodejs' }, async () => {
      delete (globalThis as { __plootRpcSaid?: true }).__plootRpcSaid
      warn.mockClear()
      const { register } = await import('../src/instrumentation')
      await register()
      said = warn.mock.calls.map((c) => String(c[0]))
      warn.mockClear()
      const { GET } = await import('../src/app/api/config/route')
      const ask = async () => (await GET(new Request('http://localhost:3101/api/config'), { params: Promise.resolve({}) })).json() as Promise<PublicConfig>
      await ask()
      return ask()
    })
    const real = { ...REAL_AI, CHAIN_MODE: 'devnet', TREASURY_SEED: 'y'.repeat(40), OPS_WALLET: stranger.wallet }
    try {
      expect(await config({})).toMatchObject({ chainMode: 'demo', higgsfield: true, launch: { launchCost: '0' }, rpcUrl: null })
      expect(said).toEqual([])

      // The network does not answer in this test, so the page gets what was read last.
      kvSet('launch-terms:devnet', termsOf(SEEN_RULES, REAL_LAUNCH_COST))
      expect(await config({ ...real, RPC_URL: 'https://rpc.example/v2/KEY123' })).toMatchObject({ chainMode: 'devnet', higgsfield: false, launch: { launchCost: '7000000', fees: { totalBps: 125 } }, fees: { toBuilding: 50 }, rpcUrl: null })
      expect(said).toEqual(['[chain] RPC_URL contains a key, so it is kept from browsers. Wallets cannot connect until there is an address for browsers. Set BROWSER_RPC_URL to one that is safe to publish and restart.'])
      expect(warn).not.toHaveBeenCalled()
      await config(real)
      expect(said).toEqual([expect.stringMatching(/^\[chain\] RPC_URL is not set\. Wallets cannot connect/)])

      expect(await config({ ...real, RPC_URL: 'https://rpc.example/v2/KEY123', BROWSER_RPC_URL: 'https://public.example/abc', HIGGSFIELD_KEY_ID: 'id', HIGGSFIELD_KEY_SECRET: 'secret' })).toMatchObject({ rpcUrl: 'https://public.example/abc', higgsfield: true })
      expect(said).toEqual([])
      expect(await config({ ...real, RPC_URL: 'https://api.devnet.solana.com' })).toMatchObject({ rpcUrl: 'https://api.devnet.solana.com' })
      expect(said).toEqual([])
    } finally {
      vi.unstubAllGlobals()
      warn.mockRestore()
    }
  })

  test('only the program that takes runs says that the site is there', async () => {
    const alive = () => get<{ value: string }>(`SELECT value FROM kv WHERE key = 'fair.alive'`)
    const start = (behind: Record<string, string>) => withEnv({ NEXT_RUNTIME: 'nodejs', FAIR_PLAY: 'on', ...behind }, async () => { run(`DELETE FROM kv WHERE key = 'fair.alive'`); await (await import('../src/instrumentation')).register(); return alive() !== undefined })
    // A reader is there while the main program starts again. If it said so, whoever plays right then would lose his prize for it.
    expect([await start({ WEB_BEHIND: 'reader' }), await start({ WEB_BEHIND: 'main' }), await start({})]).toEqual([false, true, true])
  })

  test('each wallet has a limit', async () => {
    let last = 200
    // 40 a minute, and ten times that in full demo mode. Changing address does not help.
    for (let i = 0; i < 401; i++) last = (await call({ intent: 'x', signature: 'y' }, { 'x-forwarded-for': `10.0.0.${i}` })).status
    expect(last).toBe(429)
  })

  test('addresses come from the nearest proxy, and one home connection is one address', () => {
    const ip = (value: string) => clientIp(new Request('http://x', { headers: { 'x-forwarded-for': value } }))
    expect(ip('1.1.1.1, 203.0.113.9')).toBe('203.0.113.9')
    expect(ip('::ffff:203.0.113.9')).toBe('203.0.113.9')
    expect(ip('2001:db8:1:2:aaaa::1')).toBe(ip('2001:db8:1:2:bbbb:cccc:dddd:eeee'))
    expect(ip('2001:db8::1')).toBe('2001:db8:0:0::/64')
  })

  test('keyed addresses never reach the log', () => {
    expect(redact('failed https://user:pw@rpc.example/v2/KEY123?api-key=SECRET now')).toBe('failed https://rpc.example now')
  })

  test('validation problems read like sentences', () => {
    const bad = draftSchema.safeParse({ ...draft, prompt: 'x', economy: { ...draft.economy, tiers: [draft.economy.tiers[0], { ...draft.economy.tiers[1], minHold: 0 }] } })
    expect(issueText(bad.error!)).toBe('Check prompt: say a little more about the game.')
  })
})
