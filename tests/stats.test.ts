import { afterEach, describe, expect, test, vi } from 'vitest'
import { barTime, axisTime, exactUsd } from '../src/components/stats/words'
import { contest, DAY, fees, HOUR, kit, plan, SOL, wallet } from './kit'

const k = await kit('stats')
const { all, db, get, L, pass, played, row, rounds, run, treasury } = k
const S = await import('../src/lib/server/stats')
const { hourOf, recordTrades, volumeOf } = await import('../src/lib/server/traded')
const { coinPriceUsd, solPriceUsd, worthUsd } = await import('../src/lib/server/lookup')
const { tradeFees } = await import('../src/lib/server/fees')
const { env } = await import('../src/lib/server/env')
const { GET } = await import('../src/app/api/stats/route')

const MINUTE = 60_000
/** As if the site had been started again: nothing is remembered but the database. */
const fresh = async () => { S.forgetStats(); run(`DELETE FROM kv WHERE key LIKE 'stats%'`); return (await S.prepareStats()).spans }
const lines = (id: string) => all<{ hour: number; quote: string }>('SELECT hour, quote FROM traded WHERE game_id = ? ORDER BY hour', id)
const sum = (rows: { quote: string }[]) => rows.reduce((n, r) => n + BigInt(r.quote), 0n)
const add = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const until = (id: string) => BigInt(get<{ quote: string }>('SELECT quote FROM traded_until WHERE game_id = ?', id)!.quote)
const ask = (query: string) => GET(new Request(`http://localhost:3101/api/stats${query}`) as never, { params: Promise.resolve({}) } as never)
afterEach(() => { vi.restoreAllMocks() })

// The order matters: the site begins empty and grows.

test('an empty site has nothing to show and says so', async () => {
  const { all: s, '24h': day } = await fresh()
  expect(s.began).toBeNull()
  expect([s.traded.total, s.players.total, s.launched.total, s.treasuries.usd, s.top.traded.length, day.starts.length]).toEqual([0, 0, 0, 0, 0, 1])
  expect(JSON.stringify(s)).not.toMatch(/null,null|NaN|Infinity/)
})

describe('the hours of trading', () => {
  const T0 = Date.UTC(2020, 0, 1, 10, 20)
  const wipe = () => db().exec('DELETE FROM site_hours; DELETE FROM traded; DELETE FROM traded_until')
  const look = (id: string, volume: bigint, at: number, launched = T0) => recordTrades(id, launched, volume / 50n, 200, at)

  test('add up to all that was ever traded, also with looks that were missed', () => {
    wipe()
    look('a', 0n, T0)
    look('a', 100n * SOL, T0 + 5 * MINUTE)
    look('a', 130n * SOL, T0 + 10 * MINUTE)
    // Two hours without a look. What came in between belongs to the look that found it.
    look('a', 200n * SOL, T0 + 3 * HOUR)
    look('a', 200n * SOL, T0 + 4 * HOUR)
    expect(lines('a')).toEqual([{ hour: hourOf(T0), quote: String(130n * SOL) }, { hour: hourOf(T0 + 3 * HOUR), quote: String(70n * SOL) }])
    expect(sum(lines('a'))).toBe(200n * SOL)
    // The hours without a look can be told from the hours without a trade.
    expect(all<{ hour: number }>('SELECT hour FROM site_hours ORDER BY hour').map((h) => (h.hour - hourOf(T0)) / HOUR)).toEqual([0, 3, 4])
  })
  test('a node that is behind takes nothing away, and nothing counts twice', () => {
    look('a', 150n * SOL, T0 + 4 * HOUR + MINUTE)
    look('a', 210n * SOL, T0 + 4 * HOUR + 2 * MINUTE)
    look('a', 210n * SOL, T0 + 4 * HOUR + 2 * MINUTE)
    expect(sum(lines('a'))).toBe(210n * SOL)
  })
  test('a coin from before the recording brings one number without a time, a new one starts at zero', () => {
    look('old', 900n * SOL, T0 + 5 * HOUR, T0 - 30 * DAY)
    look('new', 40n * SOL, T0 + 5 * HOUR, T0 + 4 * HOUR)
    look('old', 903n * SOL, T0 + 6 * HOUR, T0 - 30 * DAY)
    expect([lines('old').map((l) => l.quote), until('old')]).toEqual([[String(3n * SOL)], 903n * SOL])
    expect(sum(lines('new'))).toBe(40n * SOL)
    const hours = sum(all<{ quote: string }>('SELECT quote FROM site_hours'))
    expect(hours).toBe(sum(all<{ quote: string }>('SELECT quote FROM traded')))
  })
  test('a backup from yesterday catches up with the next look and leaves the lost hours open', () => {
    wipe()
    look('a', 10n * SOL, T0)
    const [h, t, u] = ['site_hours', 'traded', 'traded_until'].map((name) => all<Record<string, string | number>>(`SELECT * FROM ${name}`))
    for (let i = 1; i <= 24; i++) look('a', BigInt(10 + i) * SOL, T0 + i * HOUR)
    wipe()
    for (const [name, rows] of [['site_hours', h], ['traded', t], ['traded_until', u]] as const) for (const r of rows!) run(`INSERT INTO ${name}(${Object.keys(r).join()}) VALUES(${Object.keys(r).map(() => '?').join()})`, ...Object.values(r))
    look('a', 35n * SOL, T0 + 25 * HOUR)
    expect(sum(lines('a'))).toBe(35n * SOL)
    expect(lines('a').map((l) => l.hour)).toEqual([hourOf(T0), hourOf(T0 + 25 * HOUR)])
    expect(all('SELECT hour FROM site_hours')).toHaveLength(2)
    wipe()
  })
  test('a fee with a fraction of a hundredth of a percent', () => {
    expect(volumeOf(25n, 250)).toBe(1000n)
    expect(volumeOf(125n, 12.5)).toBe(100_000n)
  })
})

describe('bars', () => {
  const now = Date.UTC(2027, 0, 13, 11, 30)
  test.each([
    ['24h', 400 * DAY, 'hour', 24], ['7d', 400 * DAY, 'quarter', 28], ['30d', 400 * DAY, 'day', 30], ['all', 400 * DAY, 'week', 58], ['all', 900 * DAY, 'month', 31],
    // A young site never shows time in which it was not there.
    ['30d', 50 * MINUTE, 'hour', 2], ['7d', 5 * HOUR, 'hour', 6], ['all', 5 * DAY, 'quarter', 21], ['all', 20 * DAY, 'day', 21],
  ] as const)('%s of a site that is %d ms old', (span, age, step, n) => {
    const b = S.barsFor(span, now - age, now)
    expect([b.step, b.starts.length]).toEqual([step, n])
    expect(b.starts.at(-1)! <= now && b.starts.every((s, i) => i === 0 || s > b.starts[i - 1]!)).toBe(true)
  })
  test('hours are told in the time of the reader, days in UTC, and it says which', () => {
    const at = Date.UTC(2026, 11, 22, 23)
    expect(barTime('hour', at, 'Asia/Karachi')).toMatch(/^Wed,? 23 Dec, 04:00 to 05:00$/)
    expect(barTime('day', Date.UTC(2026, 11, 22), 'America/Los_Angeles')).toMatch(/^Tue,? 22 Dec, UTC$/)
    expect(barTime('week', Date.UTC(2026, 11, 21), 'America/Los_Angeles')).toBe('21 Dec to 27 Dec, UTC')
    expect([axisTime('hour', at, 'UTC'), axisTime('month', Date.UTC(2026, 11, 1))]).toEqual(['23:00', 'Dec 2026'])
    expect([exactUsd(0), exactUsd(0.00042), exactUsd(1234.5)]).toEqual(['$0.00', '$0.00042', '$1,234.50'])
  })
})

describe('the whole site', () => {
  const paying = { treasury: plan({ fees: fees({ prizes: 60, burn: 40 }), contests: [contest({ share: 20 })] }) }
  const ids: string[] = []
  const work = async () => { for (const id of ids) { await k.syncGame(id); await k.claimGameFees(id); await rounds.finishRounds(id); await treasury.payPending(); await treasury.workPots(id); await k.syncGame(id) } }

  test('four coins live for some days', async () => {
    const people = Array.from({ length: 6 }, wallet)
    for (let i = 0; i < 4; i++) {
      ids.push((await k.game(paying, { buyers: people.slice(0, 2) })).id)
      rounds.openRounds(ids[i]!)
      pass(HOUR)
    }
    for (let day = 0; day < 9; day++) {
      for (const [i, id] of ids.entries()) {
        await k.trade(id, people[(i + day) % 6]!, 'buy', BigInt(1 + ((i * 5 + day) % 7)) * SOL)
        for (let p = 0; p <= i; p++) for (let r = 0; r <= day % 3; r++) played(id, people[(p + day) % 6]!, 100 + p + r)
        // Somebody without a wallet, with another name every day.
        run(`INSERT INTO sessions(id, game_id, version_n, visitor, tier, started_at, last_seen, runs) VALUES(?,?,1,?,'everyone',?,?,1)`, `v${id}${day}`, id, `${Math.floor(Date.now() / DAY)}.somebody`, Date.now(), Date.now())
        run('INSERT INTO runs(id, session_id, game_id, started_at) VALUES(?,?,?,?)', `v${id}${day}`, `v${id}${day}`, id, Date.now())
        L.recordSpend(id, null, `spend-${id}-${day}`, 0.0123 * (i + 1), 'model')
        pass(2 * HOUR)
      }
      await work()
      k.nextDay(3)
      await work()
      // The first look finds the round over, the next one pays.
      await work()
    }
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM rewards WHERE status = 'paid'`)!.n).toBeGreaterThan(10)
    expect(get<{ n: number }>(`SELECT COUNT(*) n FROM ledger WHERE kind = 'burn'`)!.n).toBeGreaterThan(3)
  })

  test('the totals are the sum over all games, and the money is the ledger to the last unit', async () => {
    const { all: s } = await fresh()
    const rows = ids.map(row)
    const each = (f: (r: (typeof rows)[number]) => number) => add(rows.map(f))
    expect(s.launched.total).toBe(4)
    // What the page of each coin says, added up.
    expect(s.traded.total).toBeCloseTo(each((r) => r.volume_usd), 2)
    expect(s.treasuries.usd).toBeCloseTo(each((r) => worthUsd(r, L.treasury(r.id))), 6)
    expect(BigInt(s.treasuries.quote)).toBe(rows.reduce((n, r) => n + L.treasury(r.id).quote, 0n))

    // The ledger itself, line by line.
    const ledger = all<{ game_id: string; kind: string; usd: number; quote: string; coin: string }>('SELECT * FROM ledger')
    const of = (kind: string, field: 'quote' | 'coin') => ledger.filter((l) => l.kind === kind).reduce((n, l) => n + BigInt(l[field]), 0n)
    expect([s.fee.treasury, s.fee.building].map(BigInt)).toEqual([of('treasury_fee', 'quote'), of('ops_fee', 'quote')])
    expect([s.earned.coins.total, s.burned.coins.total].map(BigInt)).toEqual([-of('reward', 'coin'), -of('burn', 'coin')])
    expect(Math.round(s.ai.total * 1e6)).toBe(-add(ledger.filter((l) => l.kind === 'ai_spend').map((l) => l.usd)))
    // Everything a trader paid is somewhere, to the last lamport.
    const { total, treasury: t, building, meteora, waiting } = s.fee
    expect(BigInt(t) + BigInt(building) + BigInt(meteora) + BigInt(waiting)).toBe(BigInt(total))
    expect(BigInt(total)).toBe(rows.reduce((n, r) => n + BigInt(get<{ fees: string }>('SELECT fees FROM traded_until WHERE game_id = ?', r.id)!.fees), 0n))

    // Coins that players got, by the list of payments and at the price of each coin.
    const paid = all<{ game_id: string; wallet: string; coin: string }>(`SELECT game_id, wallet, coin FROM rewards WHERE status = 'paid'`)
    expect(BigInt(s.earned.coins.total)).toBe(paid.reduce((n, r) => n + BigInt(r.coin), 0n))
    expect(s.earned.total).toBeCloseTo(add(paid.map((r) => (Number(r.coin) * coinPriceUsd(row(r.game_id))) / 1e6)), 6)
    expect(s.earned.wallets.total).toBe(new Set(paid.map((r) => r.wallet)).size)

    expect(s.runs.total).toBe(get<{ n: number }>('SELECT COUNT(*) n FROM runs')!.n)
    // Five or six wallets, and one person without a wallet on nine days.
    expect(s.players.total).toBe(get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE runs > 0')!.n)
  })

  test('the bars add up to the number above them, in every span', async () => {
    const spans = await fresh()
    for (const span of S.SPANS) {
      const s = spans[span]
      const from = s.starts[0]! <= s.began! ? 0 : s.starts[0]!
      expect(add(s.traded.bars) + (from ? 0 : s.traded.early)).toBeCloseTo(s.traded.now, 6)
      expect(add(s.earned.bars)).toBeCloseTo(s.earned.now, 6)
      expect(add(s.launched.bars)).toBe(s.launched.now)
      // All four coins came after the recording began, so there is nothing without a time.
      expect(s.traded.early).toBeCloseTo(0, 6)
      expect(s.traded.now).toBeCloseTo((Number(sum(all<{ quote: string }>('SELECT quote FROM traded WHERE hour >= ?', from))) / 1e9) * s.solUsd, 6)
      expect(s.players.now).toBe(get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(s.wallet, s.visitor, s.id)) n FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.started_at >= ?', from)!.n)
      for (const [i, start] of s.starts.entries()) {
        expect(s.players.bars[i]).toBe(get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(s.wallet, s.visitor, s.id)) n FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.started_at >= ? AND r.started_at < ?', start, s.starts[i + 1] ?? Date.now() + 1)!.n)
      }
    }
    expect(spans['24h'].traded.now).toBeLessThan(spans['7d'].traded.now)
    expect(spans['7d'].runs.now).toBeLessThan(spans.all.runs.now)
  })

  test('hours without a look are marked where they were', async () => {
    const s = (await fresh())['7d']
    const seen = new Set(all<{ hour: number }>('SELECT hour FROM site_hours').map((h) => h.hour))
    const missing = s.starts.map((start, i) => { let n = 0; for (let h = start; h < Math.min(s.starts[i + 1] ?? Infinity, hourOf(Date.now())); h += HOUR) if (!seen.has(h)) n++; return n })
    expect(s.traded.gaps).toEqual(missing)
    expect(add(missing)).toBeGreaterThan(0)
  })

  test('the lists are true, and the coin of the site is not moved up', async () => {
    const before = (await fresh()).all.top
    const own = ids.map(row).find((r) => r.mint === before.traded.at(-1)!.mint)!
    env().PLATFORM_MINT = own.mint!
    try {
      const { all: s } = await fresh()
      const order = (top: typeof before) => Object.values(top).map((list) => list.map((r) => r.mint))
      expect(order(s.top)).toEqual(order(before))
      expect(s.top.traded.map((r) => r.mint)).toEqual(ids.map(row).sort((a, b) => b.volume_usd - a.volume_usd).map((r) => r.mint))
      for (const list of Object.values(s.top)) {
        expect(list.map((r) => r.value)).toEqual(list.map((r) => r.value).sort((a, b) => b - a))
        expect(list.filter((r) => r.platform).map((r) => r.mint)).toEqual([own.mint])
      }
      expect(s.top.traded.at(-1)!.platform).toBe(true)
      expect(add(s.top.played.map((r) => Number(r.more)))).toBe(s.runs.total)
      expect(add(s.top.earned.map((r) => r.value))).toBeCloseTo(s.earned.total, 6)
      expect(s.top.earned.reduce((n, r) => n + BigInt(r.more), 0n)).toBe(BigInt(s.earned.coins.total))
    } finally { env().PLATFORM_MINT = undefined }
  })

  test('reading only what is new gives the same as reading everything, also after months', async () => {
    await fresh()
    for (let month = 0; month < 3; month++) {
      for (let i = 0; i < 4; i++) {
        const who = i % 2 ? wallet() : null
        run(`INSERT INTO sessions(id, game_id, version_n, wallet, visitor, tier, started_at, last_seen, runs) VALUES(?,?,1,?,?,'everyone',?,?,1)`, `m${month}${i}`, ids[i]!, who, who ? null : `${Math.floor(Date.now() / DAY)}.late`, Date.now(), Date.now())
        run('INSERT INTO runs(id, session_id, game_id, started_at) VALUES(?,?,?,?)', `m${month}${i}`, `m${month}${i}`, ids[i]!, Date.now())
      }
      await k.trade(ids[month]!, row(ids[month]!).creator, 'buy', SOL)
      await work()
      await S.prepareStats()
      pass(20 * DAY)
      await S.prepareStats()
    }
    const kept = (await S.prepareStats()).spans
    expect(kept).toEqual(await fresh())
    // The visitors of long ago are only a number by now, and it is still the right one.
    expect(kept.all.players.total).toBe(get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE runs > 0')!.n)
    expect(kept.all.top.played.length).toBe(4)
    for (const [i, start] of kept.all.starts.entries()) {
      expect(kept.all.players.bars[i]).toBe(get<{ n: number }>('SELECT COUNT(DISTINCT COALESCE(s.wallet, s.visitor, s.id)) n FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.started_at >= ? AND r.started_at < ?', start, kept.all.starts[i + 1] ?? Date.now() + 1)!.n)
    }
  })

  test('a site that is older than its recording says how much has no time, and counts it only where it belongs', async () => {
    const kept = (['site_hours', 'traded'] as const).map((t) => [t, all<Record<string, string | number>>(`SELECT * FROM ${t}`)] as const)
    const lost = hourOf(Date.now()) - 45 * DAY
    for (const [t] of kept) run(`DELETE FROM ${t} WHERE hour < ?`, lost)
    const spans = await fresh()
    const { all: s, '7d': week } = spans
    expect(s.traded.early).toBeGreaterThan(1)
    expect(s.traded.now).toBe(s.traded.total)
    expect(add(s.traded.bars) + s.traded.early).toBeCloseTo(s.traded.total, 6)
    expect(add(week.traded.bars)).toBeCloseTo(week.traded.now, 6)
    for (const [t, rows] of kept) { run(`DELETE FROM ${t}`); for (const r of rows) run(`INSERT INTO ${t}(${Object.keys(r).join()}) VALUES(${Object.keys(r).map(() => '?').join()})`, ...Object.values(r)) }
  })

  test('a coin that was not looked at since the recording began counts with what its page says', async () => {
    const id = ids[3]!
    const kept = get<{ quote: string; fees: string }>('SELECT quote, fees FROM traded_until WHERE game_id = ?', id)!
    run('DELETE FROM traded_until WHERE game_id = ?', id)
    const { all: s } = await fresh()
    run('INSERT INTO traded_until(game_id, quote, fees) VALUES(?,?,?)', id, kept.quote, kept.fees)
    expect(s.traded.total).toBeCloseTo(add(ids.map((x) => row(x).volume_usd)), 2)
    expect(Number(s.fee.total)).toBeCloseTo((s.traded.total / solPriceUsd(row(id))) * 1e9 * (tradeFees().totalBps / 10_000), -3)
  })
})

describe('one answer for everybody', () => {
  test('is worked out once and then only read', async () => {
    const { all: first } = await fresh()
    pass(30_000)
    k.played('game1', wallet(), 5)
    expect((await S.siteStats('all')).at).toBe(first.at)
    const other = await S.siteStats('24h')
    expect([other.at, other.span]).toEqual([first.at, '24h'])
    // The next one of the worker reaches a server that only reads.
    const made = (await S.prepareStats()).at
    S.forgetStats()
    expect((await S.siteStats('all')).at).toBe(made)
    // Ten people at the same moment are one piece of work.
    run(`DELETE FROM kv WHERE key LIKE 'stats%'`)
    S.forgetStats()
    const ten = await Promise.all(Array.from({ length: 10 }, () => S.siteStats('7d')))
    expect(new Set(ten).size).toBe(1)
  })
  test('without the worker an old answer is given at once and made new behind it', async () => {
    const { at } = await S.siteStats('all')
    pass(10 * MINUTE)
    expect((await S.siteStats('all')).at).toBe(at)
    await S.prepareStats()
    expect((await S.siteStats('all')).at).toBe(Date.now())
  })
  test('an answer from the future or with another shape is thrown away', async () => {
    k.kvSet('stats.2', { at: Date.now() + DAY, spans: { all: {} } })
    S.forgetStats()
    expect((await S.siteStats('all')).at).toBe(Date.now())
  })
  test('the address takes four spans, shows no secrets and has a limit', async () => {
    const ok = await ask('?span=30d')
    expect([ok.status, ((await ok.json()) as { span: string }).span]).toEqual([200, '30d'])
    expect(((await (await ask('')).json()) as { span: string }).span).toBe('7d')
    for (const bad of ['?span=1y', '?span=', '?span[]=all']) expect((await ask(bad)).status === 200 ? 'default' : (await ask(bad)).status).toEqual(bad.includes('[]') ? 'default' : 400)
    const text = JSON.stringify(await (await ask('?span=all')).json())
    for (const id of ['game1', row('game1').creator, row('game1').treasury]) expect(text).not.toContain(`"${id}"`)
    // A demo allows ten times as much as the real site.
    let last = 200
    for (let i = 0; i < 12_010 && last === 200; i++) last = (await ask('')).status
    expect(last).toBe(429)
  }, 120_000)
})
