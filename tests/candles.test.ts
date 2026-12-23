import { describe, expect, test } from 'vitest'
import { STEP_MS, type Candle, type CandlesAnswer } from '../src/lib/candles'
import { DAY, HOUR, SOL, kit, wallet } from './kit'

// Candles on the demo chain, from the launch to what the page gets. How a real chain is read is in candles-real.test.ts.

const k = await kit('candles')
const { candlesOf, followTrades, openCandles, stepsOf } = await import('../src/lib/server/candles')
const { demoSwap } = await import('../src/lib/server/chain/demo')
const { GET } = await import('../src/app/api/games/[slug]/candles/route')
const MIN = 60_000

const ask = async (slug: string, query = '') => {
  const res = await GET(new Request(`http://localhost:3101/api/games/${slug}/candles${query}`), { params: Promise.resolve({ slug }) })
  return { status: res.status, body: (await res.json()) as CandlesAnswer & { error?: string; code?: string } }
}
/** A coin that somebody launched and nobody traded, with no worker beside the site. */
async function coin() {
  const creator = wallet()
  const p = await k.chain().prepareLaunch({ gameId: `c${++n}`, creator, name: `Coin ${n}`, symbol: 'COIN', metadataUri: 'http://localhost:3101/api/metadata/', firstBuy: 0n })
  await k.chain().settle(p.signable.intent, `demo:${p.signable.intent}`)
  k.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, mint, pool, config, target_usd, version_n, created_at, launched_at)
         VALUES(?,?,'live','','racer','claude','Coin','COIN','','','{}',?,?,?,?,?,1,1,?,?)`, `c${n}`, `coin-${n}`, creator, p.treasury, p.mint, p.pool, p.config, Date.now(), Date.now())
  await k.syncGame(`c${n}`)
  return { id: `c${n}`, mint: p.mint, slug: `coin-${n}`, creator }
}
let n = 0
const minuteNow = () => Math.floor(Date.now() / MIN) * MIN
const of = (id: string, step: keyof typeof STEP_MS = '1m', before?: number) => candlesOf(k.row(id), step, before)

describe('from the launch on', () => {
  test('a coin that nobody has traded has no candles, a price, and its way to bonding', async () => {
    const c = await coin()
    k.pass(20 * MIN)
    const { status, body } = await ask(c.mint)
    expect(status).toBe(200)
    expect(body).toMatchObject({ step: '1m', candles: [], more: false, launchedAt: k.row(c.id).launched_at, now: Date.now(), steps: ['1m'] })
    expect(body.start * 150).toBeCloseTo(2000, -1)
    expect(body.bond! * 150).toBeCloseTo(30_000, -2)
    expect(body.live).toEqual([minuteNow(), body.start, body.start, body.start, body.start, 150, 0])
    expect(body.rough).toBeUndefined()
  })

  test('a trade through our own page is there at once, also when no worker runs', async () => {
    const c = await coin()
    k.pass(5 * MIN)
    const launch = await import('../src/lib/server/launch')
    for (const [side, amount] of [['buy', SOL], ['buy', SOL / 2n]] as const) {
      const { signable } = await k.chain().prepareSwap(k.games.gameRef(k.row(c.id)), c.creator, side, amount, 500)
      await launch.settleIntent(signable.intent, `demo:${signable.intent}`, c.creator)
    }
    const { body } = await ask(c.mint)
    const [t, o, h, l, close, usd, v] = body.live
    expect([t, o, usd]).toEqual([minuteNow(), body.start, 150])
    expect(v).toBeCloseTo(1.5, 8)
    expect([h, l]).toEqual([close, o])
    expect(close).toBeCloseTo(k.row(c.id).price_quote * 1e9, 4)
    // A minute later it is closed, and the next one is flat at its end.
    k.pass(MIN)
    const next = (await ask(c.mint)).body
    expect(next.candles).toEqual([body.live])
    expect(next.live).toEqual([t + MIN, close, close, close, close, 150, 0])
  })

  test('trades between two looks keep their order, their highs and their minutes', async () => {
    const c = await coin()
    k.pass(2 * MIN)
    const who = wallet()
    const at = minuteNow()
    const price = async () => (await k.chain().pool(k.games.gameRef(k.row(c.id))))!.priceQuote * 1e9
    const seen: number[] = []
    for (const [side, amount, wait] of [['buy', 6n * SOL, 1000], ['sell', 10n ** 15n, 1000], ['buy', SOL, 70_000], ['buy', SOL, 0]] as const) {
      demoSwap(c.mint, who, side, amount)
      seen.push(await price())
      k.pass(wait)
    }
    await k.syncGame(c.id)
    const a = of(c.id)
    const near = (x: Candle, y: number[]) => y.forEach((v, i) => expect(x[i + 1]).toBeCloseTo(v, 4))
    expect(a.candles).toHaveLength(1)
    expect(a.candles[0]![0]).toBe(at)
    // It went up a lot and came all the way back within two seconds.
    near(a.candles[0]!, [a.start, seen[0]!, Math.min(a.start, seen[1]!), seen[2]!])
    near(a.live, [seen[2]!, seen[3]!, seen[2]!, seen[3]!])
    expect(k.get('SELECT fees FROM candle_state WHERE game_id = ?', c.id)).toEqual({ fees: String((await k.chain().pool(k.games.gameRef(k.row(c.id))))!.totalFeesQuote) })
  })

  test('SOL that gets cheaper without a trade moves the dollars and not the candle', async () => {
    const c = await coin()
    demoSwap(c.mint, c.creator, 'buy', SOL)
    await k.syncGame(c.id)
    const first = of(c.id).live
    k.pass(3 * MIN)
    k.kvSet('sol-usd', { usd: 120, ts: Date.now() })
    await k.syncGame(c.id)
    const a = of(c.id)
    expect(a.candles).toEqual([first])
    expect(a.live).toEqual([minuteNow(), first[4], first[4], first[4], first[4], 120, 0])
    expect(k.row(c.id).market_cap_usd).toBeCloseTo(first[4] * 120, 1)
    // A look without a trade writes nothing.
    const rev = k.get('SELECT rev FROM candle_state WHERE game_id = ?', c.id)
    for (let i = 0; i < 5; i++) { k.pass(15_000); k.kvSet('sol-usd', { usd: 100 + i, ts: Date.now() }); await k.syncGame(c.id) }
    expect(k.get('SELECT rev FROM candle_state WHERE game_id = ?', c.id)).toEqual(rev)
    k.run(`DELETE FROM kv WHERE key = 'sol-usd'`)
    k.pass(0)
  })

  test('bonding in the middle of a minute is one candle, and the line to bonding goes away', async () => {
    const c = await coin()
    const whales = [wallet(), wallet(), wallet()]
    for (const w of whales) { k.pass(1000); demoSwap(c.mint, w, 'buy', 99n * SOL) }
    k.pass(1000)
    demoSwap(c.mint, whales[0]!, 'sell', 10n ** 13n)
    await k.syncGame(c.id)
    const a = of(c.id)
    expect(k.row(c.id).graduated_at).not.toBeNull()
    expect(a.bond).toBeNull()
    expect(a.candles).toEqual([])
    expect(a.live[1]).toBe(a.start)
    expect(a.live[2] * 150).toBeGreaterThan(30_000)
    expect(a.live[4]).toBeLessThan(a.live[2])
    expect(a.live[4]).toBeCloseTo(k.row(c.id).price_quote * 1e9, 3)
  })
})

describe('longer times', () => {
  test('bigger steps are made of the minutes, and older pages follow without a hole', async () => {
    const c = await coin()
    const born = Date.now()
    demoSwap(c.mint, c.creator, 'buy', 4n * SOL)
    for (let i = 0; i < 1000; i++) { k.pass(3 * MIN); demoSwap(c.mint, c.creator, i % 3 ? 'buy' : 'sell', i % 3 ? SOL / 100n : 10n ** 12n) }
    await k.syncGame(c.id)
    const minutes: Candle[] = []
    for (let before: number | undefined, more = true; more;) {
      const page = of(c.id, '1m', before)
      expect(page.candles.length).toBeLessThanOrEqual(400)
      minutes.unshift(...page.candles)
      before = page.candles[0]![0]
      more = page.more
    }
    expect(minutes.length + 1).toBe(1001)
    expect(new Set(minutes.map((x) => x[0])).size).toBe(minutes.length)
    for (const step of ['5m', '15m', '1h', '4h', '1d'] as const) {
      const a = of(c.id, step)
      const all = [...minutes, of(c.id).live]
      for (const x of a.candles.slice(1)) {
        const part = all.filter((m) => m[0] >= x[0] && m[0] < x[0] + STEP_MS[step])
        const want = [x[0], part[0]![1], Math.max(...part.map((m) => m[2])), Math.min(...part.map((m) => m[3])), part.at(-1)![4], 150]
        expect(x.slice(0, 6)).toEqual(want)
        expect(x[6]).toBeCloseTo(part.reduce((s, m) => s + m[6], 0), 5)
      }
      expect(a.live[0]).toBe(Math.floor(Date.now() / STEP_MS[step]) * STEP_MS[step])
    }
    expect(of(c.id, '1h').steps).toEqual(['1m', '5m', '15m', '1h', '4h'])
    expect(of(c.id, '1h', born).candles).toEqual([])
    expect(of(c.id, '1m', 0)).toMatchObject({ candles: [], more: false })
    expect(of(c.id, '1m', Date.now() + DAY).candles).toEqual(of(c.id).candles)
  })

  test('old minutes are put together, and hours and days stay what they were', async () => {
    const c = await coin()
    demoSwap(c.mint, c.creator, 'buy', 4n * SOL)
    for (let i = 0; i < 600; i++) { k.pass((i % 2 ? 3 : 25) * MIN); demoSwap(c.mint, c.creator, i % 3 ? 'buy' : 'sell', i % 3 ? SOL / 50n : 10n ** 12n) }
    await k.syncGame(c.id)
    k.pass(DAY)
    const sum = (x: CandlesAnswer) => x.candles.map((y) => y.map((v) => +v.toPrecision(6)))
    const [hours, days] = [sum(of(c.id, '1h')), sum(of(c.id, '1d'))]
    const lines = () => k.get<{ n: number }>('SELECT COUNT(*) n FROM candles WHERE game_id = ?', c.id)!.n
    const before = lines()
    k.pass(20 * DAY)
    await k.syncGame(c.id)
    expect(lines()).toBeLessThan(before)
    expect(k.all('SELECT DISTINCT span FROM candles WHERE game_id = ?', c.id)).toEqual([{ span: 15 }])
    expect(sum(of(c.id, '1h'))).toEqual(hours)
    expect(sum(of(c.id, '1d'))).toEqual(days)
    // Minutes that are gone are not offered, and nothing coarser is sold as one.
    expect(of(c.id).candles).toEqual([])
    expect(of(c.id).steps).toEqual(['15m', '1h', '4h', '1d'])
    k.pass(80 * DAY)
    await k.syncGame(c.id)
    expect(k.all('SELECT DISTINCT span FROM candles WHERE game_id = ?', c.id)).toEqual([{ span: 60 }])
    expect(sum(of(c.id, '1d'))).toEqual(days)
    // And it goes on.
    demoSwap(c.mint, c.creator, 'buy', SOL)
    await k.syncGame(c.id)
    expect(of(c.id).live[6]).toBeCloseTo(1, 6)
  })

  test('a step that does not reach back to the launch says where it begins, and never makes up what was before', async () => {
    const c = await coin()
    demoSwap(c.mint, c.creator, 'buy', 4n * SOL)
    for (let i = 0; i < 24; i++) { k.pass(12 * HOUR); demoSwap(c.mint, c.creator, i % 3 ? 'buy' : 'sell', i % 3 ? SOL / 10n : 10n ** 12n); await k.syncGame(c.id) }
    const { launchedAt } = of(c.id)
    for (const step of ['1m', '5m'] as const) {
      const a = of(c.id, step)
      expect(a.more).toBe(false)
      expect(a.candles.length).toBeGreaterThan(5)
      expect(a.since).toBeGreaterThan(launchedAt + 2 * DAY)
      expect(a.since! % STEP_MS[step]).toBe(0)
      // Every candle is from after it, and the trades before are in the longer steps.
      expect(a.candles[0]![0]).toBeGreaterThanOrEqual(a.since!)
      expect(of(c.id, '15m').candles.filter((x) => x[0] < a.since!).length).toBeGreaterThan(3)
    }
    for (const step of ['15m', '1h', '4h', '1d'] as const) expect(of(c.id, step).since, step).toBeUndefined()
    // Said on the page that holds the oldest candle of the step, also when it is asked for alone.
    const whole = of(c.id)
    expect(of(c.id, '1m', whole.candles[3]![0])).toMatchObject({ since: whole.since, more: false })
  })

  test('which steps make sense', () => {
    expect(stepsOf(0, 1)).toEqual(['1m'])
    expect(stepsOf(31 * MIN, 1)).toEqual(['1m', '5m'])
    expect(stepsOf(7 * HOUR, 1)).toEqual(['1m', '5m', '15m', '1h'])
    expect(stepsOf(10 * DAY, 1)).toEqual(['1m', '5m', '15m', '1h', '4h', '1d'])
    expect(stepsOf(10 * DAY, 60)).toEqual(['1h', '4h', '1d'])
  })
})

describe('a coin from before there were candles', () => {
  test('its old prices are its chart from the first moment, marked as rough, and new trades are exact', async () => {
    const c = await coin()
    k.pass(3 * MIN)
    for (let i = 0; i < 30; i++) { await k.trade(c.id, c.creator, i % 4 < 3 ? 'buy' : 'sell', i % 4 < 3 ? SOL / 2n : 10n ** 12n); await k.syncGame(c.id); k.pass(4 * MIN) }
    const exact = of(c.id, '1h')
    // As an earlier version left it: prices and volume by the hour, no candles, and a chain that tells nothing about old trades.
    k.db().exec(`DELETE FROM candles; DELETE FROM candle_state; DELETE FROM demo_trades`)
    const { body } = await ask(c.mint, '?step=1h')
    expect(body.candles.length).toBe(exact.candles.length)
    expect(body.rough!.length).toBeGreaterThan(0)
    for (const [i, x] of body.candles.entries()) {
      expect(x[0]).toBe(exact.candles[i]![0])
      for (const j of [1, 4]) expect(x[j]! / exact.candles[i]![j]!).toBeCloseTo(1, 2)
      expect(x[6]).toBeCloseTo(exact.candles[i]![6], 5)
    }
    expect(body).toMatchObject({ start: exact.start, bond: exact.bond })
    k.pass(5 * MIN)
    await k.trade(c.id, c.creator, 'buy', SOL)
    await k.syncGame(c.id)
    const now = of(c.id)
    expect(now.live[6]).toBeCloseTo(1, 6)
    expect(now.live[1]).toBeCloseTo(exact.live[4], 5)
    expect(now.live[4]).toBeCloseTo(k.row(c.id).price_quote * 1e9, 4)
    expect(now.rough).not.toContain(now.live[0])
  })

  test('a price that only moved with SOL makes no candle', async () => {
    const c = await coin()
    k.pass(DAY)
    for (let i = 0; i < 20; i++) {
      k.pass(10 * MIN)
      k.run('INSERT OR IGNORE INTO site_hours(hour) VALUES(?)', Math.floor(Date.now() / HOUR) * HOUR)
      k.run('INSERT OR REPLACE INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,?,?)', c.id, minuteNow(), 1, 2000 + i * 3)
    }
    k.run('DELETE FROM candles WHERE game_id = ?', c.id)
    k.run('DELETE FROM candle_state WHERE game_id = ?', c.id)
    expect((await ask(c.mint)).body.candles).toEqual([])
  })
})

test('the route says no to what makes no sense, and finds the coin by its address', async () => {
  const c = await coin()
  for (const q of ['?step=2m', '?step=1m&before=soon', '?before=-5', '?before=1e99']) expect([q, (await ask(c.mint, q)).status]).toEqual([q, 400])
  expect((await ask(wallet())).status).toBe(404)
  expect((await ask(c.mint, '?step=1d&before=99999999999999')).status).toBe(200)
  const old = await ask(c.slug)
  expect(old.body.start).toBeGreaterThan(0)
})

test('numbers that cannot be are left out', async () => {
  const c = await coin()
  const ref = k.games.gameRef(k.row(c.id))
  const state = (await k.chain().pool(ref))!
  openCandles(c.id, state)
  for (const priceQuote of [NaN, Infinity, 0, -1]) await followTrades(ref, { ...state, priceQuote, totalFeesQuote: 999n }, 150, 300)
  await followTrades(ref, state, NaN, 300)
  expect(of(c.id)).toMatchObject({ candles: [] })
  for (const price of [Infinity, 0, -4]) k.run('INSERT INTO demo_trades(mint, price, volume, fee, at) VALUES(?,?,?,?,?)', c.mint, price, '5', '1', Date.now())
  k.run('INSERT INTO demo_trades(mint, price, volume, fee, at) VALUES(?,?,?,?,?)', c.mint, state.priceQuote * 2, '1000000000', '1', Date.now() + DAY)
  await followTrades(ref, { ...state, totalFeesQuote: 4n }, 150, 300)
  const { live } = of(c.id)
  expect(live.every(Number.isFinite)).toBe(true)
  expect(live[0]).toBe(minuteNow())
  expect(live[4]).toBeCloseTo(state.priceQuote * 2e9, 4)
})
