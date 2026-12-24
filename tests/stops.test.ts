import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { afterEach, describe, expect, test } from 'vitest'
import type { PublicConfig } from '../src/lib/types'
import { contest, fees, HOUR, kit, plan, SOL, wallet } from './kit'

// The switches the owner throws by hand: what stands still, what goes on, and that nothing owed gets lost.

const pair = nacl.sign.keyPair()
const owner = bs58.encode(pair.publicKey)
const k = await kit('stops', { ADMIN_WALLETS: owner, PAYOUTS_ENABLED: 'true' })
const S = await import('../src/lib/server/stops')
const { siteStates } = await import('../src/lib/server/plugins/settings')
const { aiPaused } = await import('../src/lib/server/ai/openrouter')
const { sessionCookie, sessionWallet, issueNonce } = await import('../src/lib/server/auth')
const { POST } = await import('../src/app/api/admin/stops/route')
const { POST: logout } = await import('../src/app/api/auth/logout/route')
const { GET: config } = await import('../src/app/api/config/route')

afterEach(() => { for (const id of S.STOPS) S.go(id) })
const code = (p: Promise<unknown>) => p.then(() => 'accepted', (e: { code?: string }) => e.code)

describe('a switch is a file', () => {
  test('it says since when and what helps, and a second stop keeps the first one', () => {
    expect(S.stopStates().every((s) => s.since === null)).toBe(true)
    S.stop('payouts', 'the command')
    const file = path.join(k.DATA, 'stop', 'payouts')
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('npm run go -- payouts')
    S.stop('payouts', 'somebody else')
    expect(readFileSync(file, 'utf8')).toBe(text)
    expect(S.stopStates().filter((s) => s.since !== null).map((s) => s.id)).toEqual(['payouts'])
    S.go('payouts')
    expect(existsSync(file)).toBe(false)
    S.go('payouts')
    expect(S.stopped('payouts')).toBe(false)
  })

  test('anything with that name counts, also an empty file or a folder somebody made by hand', () => {
    mkdirSync(path.join(k.DATA, 'stop', 'launches'), { recursive: true })
    writeFileSync(path.join(k.DATA, 'stop', 'packs'), '')
    expect(S.stopped('launches') && S.stopped('packs')).toBe(true)
    rmSync(path.join(k.DATA, 'stop'), { recursive: true })
    expect(S.stopped('launches') || S.stopped('packs')).toBe(false)
  })
})

describe('payouts', () => {
  const daily = { treasury: plan({ fees: fees({ prizes: 60, build: 20, burn: 20 }), contests: [contest({ share: 20, winners: 1, split: 'even' })] }) }

  test('nothing leaves a treasury while they are stopped, and everything owed is paid after go', async () => {
    const g = await k.game(daily)
    const [ref, me] = [k.games.gameRef(k.row(g.id)), wallet()]
    k.rounds.openRounds(g.id)
    k.played(g.id, me, 500)
    const before = await k.chain().quoteBalance(ref.treasury)
    k.nextDay()

    S.stop('payouts', 'a test')
    await k.rounds.finishRounds(g.id)
    await k.treasury.workPots(g.id)
    await k.treasury.payPending()
    expect(await k.chain().quoteBalance(ref.treasury)).toBe(before)
    // The new day has its contest although nothing is paid, so nobody plays for nothing.
    expect(k.all(`SELECT status FROM rounds WHERE game_id = ? AND kind = 'contest' ORDER BY starts_at`, g.id)).toEqual([{ status: 'running' }, { status: 'running' }])
    // Straight at the chain it is the same, for each of the four ways out.
    for (const p of [k.chain().payReward(ref, me, 1n, 'r'), k.chain().burn(ref, 1n, 'b'), k.chain().buyback(ref, 1000n, 'c'), k.chain().fundBuild(ref, 1000n, 'd')]) expect(await code(p)).toBe('payouts_stopped')

    k.pass(5 * HOUR)
    await k.rounds.finishRounds(g.id)
    S.go('payouts')
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    await k.treasury.workPots(g.id)
    const prize = BigInt(k.get<{ coin: string }>(`SELECT coin FROM rewards WHERE game_id = ? AND status = 'paid'`, g.id)!.coin)
    expect(prize > 0n).toBe(true)
    expect(await k.chain().coinBalance(me, ref.mint)).toBe(prize)
    await k.walletFits(g.id)
  })

  test('a stop in the middle of a purchase keeps the move and the prize', async () => {
    const g = await k.game(daily)
    const me = wallet()
    k.rounds.openRounds(g.id)
    k.played(g.id, me, 500)
    k.nextDay()
    // The switch is thrown after the winners are fixed and before the coins are bought.
    const chain = k.chain()
    const real = chain.buyback
    chain.buyback = async (...a) => { S.stop('payouts', 'a test'); return real(...a) }
    try {
      await expect(k.rounds.finishRounds(g.id)).rejects.toMatchObject({ code: 'payouts_stopped' })
    } finally {
      chain.buyback = real
    }
    expect(k.get(`SELECT status, quote <> '0' money FROM rounds WHERE game_id = ? AND status = 'paying'`, g.id)).toEqual({ status: 'paying', money: 1 })
    expect(k.all('SELECT kind FROM moves WHERE game_id = ?', g.id)).toEqual([{ kind: 'buy' }])
    k.pass(9 * HOUR)
    // While it stands still the wait does not count.
    await k.rounds.finishRounds(g.id)
    expect(k.get<{ since: number }>(`SELECT json_extract(plan, '$.since') since FROM rounds WHERE game_id = ? AND status = 'paying'`, g.id)!.since).toBe(Date.now())
    S.go('payouts')
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    expect(await k.chain().coinBalance(me, k.row(g.id).mint!)).toBeGreaterThan(0n)
    await k.walletFits(g.id)
  })
})

test('launches, building and card packs', async () => {
  S.stop('launches', 'a test')
  expect(await code(k.launch.prepareLaunch({}, wallet(), 0n))).toBe('launches_stopped')
  S.go('launches')
  expect(await code(k.launch.prepareLaunch({}, wallet(), 0n))).toBe('invalid')

  expect(aiPaused()).toBeNull()
  S.stop('building', 'a test')
  expect(aiPaused()).toMatchObject({ cause: 'owner', reason: expect.stringContaining('paused building') })
  // It is not written down anywhere, so it ends together with the file.
  S.go('building')
  expect(aiPaused()).toBeNull()

  expect(siteStates()['collector-crypt'].mode).toBe('demo')
  S.stop('packs', 'a test')
  expect(Object.values(siteStates()).map((p) => p.mode)).toEqual(['off', 'off'])
})

describe('the same switches on the admin page', () => {
  const press = (who: string | null, body: unknown, origin = 'http://localhost:3101') => POST(new Request('http://localhost:3101/api/admin/stops', {
    method: 'POST', body: JSON.stringify(body), headers: { origin, ...(who ? { cookie: sessionCookie(who).split(';')[0]! } : {}) },
  }), { params: Promise.resolve({}) })
  const flags = async () => ((await (await config(new Request('http://localhost:3101/api/config'), { params: Promise.resolve({}) })).json()) as PublicConfig).paused

  test('only a signed-in wallet on the list can press them, and only from this site', async () => {
    expect((await press(null, { what: ['payouts'], on: false })).status).toBe(401)
    expect((await press(wallet(), { what: ['payouts'], on: false })).status).toBe(403)
    expect((await press(owner, { what: ['payouts'], on: false }, 'https://elsewhere.example')).status).toBe(403)
    for (const body of [{ what: ['../keys'], on: false }, { what: [], on: false }, { what: ['payouts'] }]) expect((await press(owner, body)).status).toBe(400)
    expect(S.stopStates().every((s) => s.since === null)).toBe(true)
  })

  test('what is pressed there is the file of the command, and visitors are told', async () => {
    expect(await flags()).toEqual({ payouts: false, launches: false, building: false })
    expect((await press(owner, { what: ['payouts', 'launches'], on: false })).status).toBe(200)
    expect(readFileSync(path.join(k.DATA, 'stop', 'payouts'), 'utf8')).toContain(owner)
    expect(await flags()).toEqual({ payouts: true, launches: true, building: false })
    await signed(['payouts'])
    expect(await flags()).toEqual({ payouts: false, launches: true, building: false })
  })

  const sign = (message: string) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), pair.secretKey))
  async function signed(what: string[], use = what) {
    const { sign: s } = await (await press(owner, { what, on: true })).json() as { sign: { message: string; nonce: string } }
    return press(owner, { what: use, on: true, nonce: s.nonce, signature: sign(s.message) })
  }

  test('a stolen session cannot let anything go on: that needs a signature of the wallet, for exactly this', async () => {
    S.stop('payouts', `${S.BY_PAGE}, wallet ${owner},`)
    S.stop('packs', `${S.BY_PAGE}, wallet ${owner},`)
    expect((await press(owner, { what: ['payouts'], on: true })).status).toBe(200)
    expect(S.stopped('payouts')).toBe(true)
    // Neither a signature for something else nor one that was given for signing in.
    expect((await signed(['packs'], ['payouts'])).status).toBe(401)
    const login = issueNonce(owner)
    expect((await press(owner, { what: ['payouts'], on: true, nonce: login.nonce, signature: sign(login.message) })).status).toBe(401)
    expect(S.stopped('payouts')).toBe(true)
    expect((await signed(['payouts'])).status).toBe(200)
    expect(S.stopped('payouts')).toBe(false)
  })

  test('what was stopped on the server goes on only there, also when the page had stopped it before', async () => {
    S.stop('payouts', `${S.BY_PAGE}, wallet ${owner},`)
    S.stop('payouts', 'the command on this computer')
    mkdirSync(path.join(k.DATA, 'stop'), { recursive: true })
    writeFileSync(path.join(k.DATA, 'stop', 'launches'), '')
    expect(S.stopStates().filter((s) => !s.byPage).map((s) => s.id)).toEqual(['payouts', 'launches'])
    const r = await press(owner, { what: ['payouts', 'launches'], on: true })
    expect([r.status, ((await r.json()) as { error: string }).error]).toEqual([409, 'This was stopped on the server, so it goes on only there: npm run go -- payouts launches'])
    // Pressing stop once more does not make it the page's own.
    await press(owner, { what: ['payouts'], on: false })
    expect(S.stoppedByPage('payouts')).toBe(false)
  })

  test('the session of an owner ends after half a day, and at once on every computer when the owner signs out', async () => {
    const [cookie, other] = [sessionCookie(owner).split(';')[0]!, wallet()]
    const who = (c: string) => sessionWallet({ headers: new Headers({ cookie: c }) })
    const theirs = sessionCookie(other).split(';')[0]!
    expect(who(cookie)).toBe(owner)
    await logout(new Request('http://localhost:3101/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost:3101', cookie } }), { params: Promise.resolve({}) })
    expect([who(cookie), who(theirs)]).toEqual([null, other])
    const next = sessionCookie(owner).split(';')[0]!
    expect(who(next)).toBe(owner)
    k.pass(13 * HOUR)
    expect([who(next), who(theirs)]).toEqual([null, other])
  })
})
