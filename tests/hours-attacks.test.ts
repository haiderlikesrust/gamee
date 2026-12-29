import { afterEach, describe, expect, test, vi } from 'vitest'
import { byCalendar, isShort, lengthOf, SHORT } from '../src/lib/limits'
import type { Contest, Economy, Treasury } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, UNIT, wallet } from './kit'

// A launch day with somebody who wants the treasury for themselves: ten wallets, contests of minutes, and all the settings.

const price = vi.hoisted(() => ({ known: true }))
vi.mock('../src/lib/server/chain/price', async (original) => {
  const real = await original<typeof import('../src/lib/server/chain/price')>()
  return { ...real, solUsd: async () => { if (!price.known) throw new Error('nobody knows the price of SOL'); return real.solUsd() } }
})

const k = await kit('hours-attacks')
const { all, get, chain, L, rounds, treasury, games } = k
const creator = await import('../src/lib/server/creator')
const play = await import('../src/lib/server/play')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { payable } = await import('../src/lib/server/earn')
/** What so much SOL out of a pot brings its winners. Buying their coins costs the fee of every trade, and the pages show what is left. */
const brings = (quote: bigint, usd: number) => (Number(payable({ fee_bps: 125 }, { quote, coin: 0n }).quote) / 1e9) * usd
const { taken } = await import('../src/lib/server/rounds')

const MINUTE = 60_000
type Row = { id: string; contest_id: string | null; kind: string; status: string; starts_at: number; ends_at: number; settled_at: number | null; took_quote: string; took_coin: string; created_at: number; rules: string }
const short = (c: Partial<Contest> = {}): Contest => contest({ id: 'half', name: 'Half hour', every: 'minute', step: 30, share: 5, winners: 1, ...c })
const paying = (contests: Contest[], more: Partial<Treasury> = {}): Partial<Economy> => ({ treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more }) })
const rowsOf = (id: string, contestId?: string) => all<Row>(`SELECT * FROM rounds WHERE game_id = ? ${contestId ? 'AND contest_id = ?' : ''} ORDER BY starts_at, id`, ...(contestId ? [id, contestId] : [id]))
const rewards = (id: string) => all<{ id: string; wallet: string; coin: string; round: string; status: string }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY rowid', id)
const save = (g: { id: string; creator: string }, more: Partial<Economy>) => creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...more })
const work = async (id: string) => { await rounds.finishRounds(id); await treasury.payPending() }
const three = () => [wallet(), wallet(), wallet()]
const inPot = (id: string) => L.pots(id).prizes.quote
const allPlay = (id: string, who: string[], top = 100) => who.forEach((w, i) => k.played(id, w, top - i))
const shown = (id: string, contestId: string) => games.gameDetail(k.row(id)).contests.find((c) => c.id === contestId)!
const percent = (part: bigint, whole: bigint) => Number((part * 10_000n + whole / 2n) / whole) / 100
afterEach(() => { vi.restoreAllMocks(); price.known = true })

describe('a creator with ten wallets', () => {
  const coins = (n: number) => rule({ id: 'free', when: { on: 'end' }, then: [{ do: 'coins', coins: n }], limit: { times: 5, per: 'hour' } })
  /** Six hours from the launch. Their wallets are alone on every board and claim every rule. What left each pot, percent of all that was in it. */
  async function sixHours(launchAt: number, economy: Partial<Economy>, step: (g: { id: string; creator: string }, minute: number) => void) {
    vi.setSystemTime(launchAt)
    const mine = Array.from({ length: 10 }, wallet)
    const both = { fees: fees({ prizes: 50, events: 50 }) }
    const g = await k.game({ ...economy, treasury: { ...economy.treasury!, ...both } }, { buyers: mine })
    const start = L.pots(g.id)
    rounds.openRounds(g.id)
    for (let minute = 0; minute < 360; minute += 2) {
      try { step(g, minute) } catch { /* refused, and they try the next thing */ }
      rounds.openRounds(g.id)
      const on = all<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND kind = 'event' AND status = 'running'`, g.id)[0]
      mine.forEach((w, i) => k.played(g.id, w, 100 + minute - i, { event: on?.id }))
      if (minute % 60 === 0) for (const w of mine) noticed(k.row(g.id), w, await standingOf(k.row(g.id), w), { on: 'end', run: `${minute}-${w}`, lasted: 60_000 })
      k.pass(2 * MINUTE)
      await work(g.id)
    }
    await k.walletFits(g.id)
    const left = L.pots(g.id)
    return { prizes: percent(start.prizes.quote - left.prizes.quote, start.prizes.quote), events: percent(start.events.quote - left.events.quote, start.events.quote) }
  }
  const events = (g: { id: string; creator: string }, minute: number, sizes: [number, number][]) => {
    for (const [share, minutes] of sizes) try { creator.planEvent(k.row(g.id), g.creator, event(minutes * MINUTE, minutes * MINUTE, { share, winners: 1 })) } catch { /* too much for 24 hours */ }
    return minute
  }
  const shorts = [short({ id: 'a', step: 10 }), short({ id: 'b', step: 10 }), short({ id: 'c', step: 10 })]
  const days = ['p', 'q', 'r'].map((id) => contest({ id, share: 20, winners: 1 }))
  const week = contest({ id: 'w', every: 'week', share: 50, winners: 1 })

  test.each([
    ['at noon', Date.UTC(2027, 2, 10, 12)], ['two hours before midnight', Date.UTC(2027, 2, 17, 22)], ['on a Sunday evening, when the week ends too', Date.UTC(2027, 2, 21, 20)],
  ])('gets no more out of minutes than out of days and weeks, launched %s', { timeout: 60_000 }, async (_, at) => {
    const calendar = await sixHours(at, { rules: [coins(1_000_000)], ...paying([...days, week], { rulePay: { share: 20, minHold: 0, hours: 24 } as Treasury['rulePay'] }) }, (g, m) => { if (m % 60 === 0) events(g, m, [[50, 60]]) })
    let n = 0
    const all_ = await sixHours(at, { rules: [coins(1_000_000)], ...paying([...shorts, week], { rulePay: { share: 20, minHold: 0, hours: 1 } as Treasury['rulePay'] }) }, (g, m) => {
      events(g, m, [[50, 60], [20, 30], [5, 10]])
      // Contests with new names, new lengths under old names, and everything out and in again.
      const names = m % 20 === 0 ? [short({ id: `n${++n}`, step: 10, winners: 2 })] : [shorts[m % 3]!, { ...week, id: `w${m % 5}` }, short({ id: 'a', every: 'hour', step: 25, share: 20 })]
      save(g, { treasury: { ...games.economyOf(k.row(g.id)).treasury, contests: m % 14 === 0 ? [] : [...names, ...days.slice(0, 2)] } })
    })
    console.info(`${_}: days and weeks ${JSON.stringify(calendar)}, everything ${JSON.stringify(all_)}`)
    expect(all_.prizes).toBeLessThanOrEqual(50)
    expect(all_.events).toBeLessThanOrEqual(50)
  })

  test('cannot let a round begin in the past by taking a contest out and putting it back longer', async () => {
    const mine = three()
    const g = await k.game(paying([short({ step: 10 })]), { buyers: mine })
    rounds.openRounds(g.id)
    save(g, paying([]))
    k.pass(HOUR)
    await work(g.id)
    allPlay(g.id, mine)
    k.pass(23 * HOUR + 40 * MINUTE)
    save(g, paying([short({ every: 'hour', step: 25, share: 20 })]))
    const last = rowsOf(g.id, 'half').at(-1)!
    expect(Date.now() - last.starts_at).toBeLessThanOrEqual(rounds.COUNTED_AFTER)
    expect(last.ends_at - last.starts_at).toBe(25 * HOUR)
    k.pass(25 * HOUR + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(rewards(g.id)).toEqual([])
  })

  test('nor with whole days: they begin at the next midnight', async () => {
    const days3 = contest({ id: 'x', every: 'day', step: 3, share: 20, winners: 1 })
    const g = await k.game(paying([days3]))
    rounds.openRounds(g.id)
    save(g, paying([]))
    k.pass(5 * DAY + 11 * HOUR)
    await work(g.id)
    const now = Date.now()
    save(g, paying([days3]))
    expect(rowsOf(g.id, 'x').filter((r) => r.status !== 'done')).toEqual([])
    const midnight = games.utcDay(now) + DAY
    expect(shown(g.id, 'x')).toMatchObject({ state: 'waiting', startsAt: midnight, endsAt: midnight + 3 * DAY })
    k.nextDay()
    rounds.openRounds(g.id)
    expect(rowsOf(g.id, 'x').at(-1)).toMatchObject({ starts_at: midnight, ends_at: midnight + 3 * DAY })
  })

  test('cannot take the money of a round that others play in with contests that end sooner', async () => {
    const [fair, mine] = [three(), three()]
    const slow = short({ id: 'fair', every: 'hour', step: 4 })
    const g = await k.game(paying([slow]), { buyers: [...fair, ...mine] })
    rounds.openRounds(g.id)
    allPlay(g.id, fair, 5000)
    const promised = shown(g.id, 'fair').prizeUsd
    k.pass(HOUR)
    save(g, { rules: [coins(1_000_000)], ...paying([slow, ...['a', 'b', 'c'].map((id) => short({ id, step: 10 }))], { rulePay: { share: 20, minHold: 0, hours: 1 } as Treasury['rulePay'] }) })
    for (let i = 0; i < 17; i++) {
      allPlay(g.id, mine, 900)
      for (const w of mine) noticed(k.row(g.id), w, await standingOf(k.row(g.id), w), { on: 'end', run: `${i}-${w}`, lasted: 60_000 })
      k.pass(10 * MINUTE)
      await work(g.id)
    }
    const round = rowsOf(g.id, 'fair')[0]!
    k.pass(round.ends_at - 1000 - Date.now())
    const before = shown(g.id, 'fair')
    k.pass(1000 + rounds.COUNTED_AFTER)
    const usd = await chain().solUsd()
    await work(g.id)
    const took = rowsOf(g.id, 'fair')[0]!.took_quote
    // What the page said a moment before, and that is its whole share of what was in the pot when its turn came.
    expect(brings(BigInt(took), usd)).toBeCloseTo(before.prizeUsd, 3)
    expect(before.note).toBeNull()
    expect(rewards(g.id).filter((r) => r.round === round.id).map((r) => r.wallet)).toEqual([fair[0]])
    expect(before.prizeUsd / promised).toBeGreaterThan(0.6)
  })

  test('is not three players with one stack of coins', async () => {
    const [ann, ...others] = [wallet(), wallet(), wallet()]
    const g = await k.game(paying([short({ minHold: 1000 })]), { buyers: [ann!] })
    rounds.openRounds(g.id)
    allPlay(g.id, [ann!, ...others])
    k.pass(30 * MINUTE + rounds.COUNTED_AFTER)
    // The stack is always with whoever is asked last.
    let at = 0
    const real = chain().coinBalance.bind(chain())
    const mine = [ann!, ...others]
    vi.spyOn(chain(), 'coinBalance').mockImplementation(async (who, mint) => (mine.includes(who) ? (mine.indexOf(who) === at++ % 3 ? 5000n * UNIT : 0n) : real(who, mint)))
    await rounds.finishRounds(g.id)
    expect(rewards(g.id)).toEqual([])
    expect(rowsOf(g.id, 'half')[0]).toMatchObject({ status: 'done', took_quote: '0' })
  })
})

describe('rounds that share one pot', () => {
  test('what the page shows for all of them together is what they pay together', async () => {
    const who = three()
    const g = await k.game(paying(['a', 'b', 'c', 'd'].map((id) => contest({ id, name: id, share: 20, winners: 1 }))), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    const d = games.gameDetail(k.row(g.id))
    const told = d.contests.map((c) => c.prizeUsd)
    const usd = await chain().solUsd()
    expect(told.reduce((a, b) => a + b)).toBeCloseTo(brings(BigInt(d.treasury.pots.prizes.quote) / 2n, usd), 6)
    expect(d.contests.map((c) => c.note)).toEqual([null, null, null, 'All contests and rules together pay 50% of the prize pot in 24 hours at most. This round gets what is left of that.'])
    k.nextDay()
    await work(g.id)
    const paid = ['a', 'b', 'c', 'd'].map((id) => brings(BigInt(rowsOf(g.id, id)[0]!.took_quote), usd))
    paid.forEach((p, i) => expect(p).toBeCloseTo(told[i]!, 4))
  })

  test('in any 24 hours no more than half of the pot leaves, whatever is saved and when', { timeout: 60_000 }, async () => {
    let seed = 11
    const pick = <T,>(xs: T[]): T => { seed = (seed * 48_271) % 2_147_483_647; return xs[seed % xs.length]! }
    const who = Array.from({ length: 6 }, wallet)
    const g = await k.game({ rules: [coins()], ...paying([short()]) }, { buyers: who })
    function coins() { return rule({ id: 'free', when: { on: 'end' }, then: [{ do: 'coins', coins: 60_000 }], limit: { times: 5, per: 'hour' } }) }
    const kinds: Partial<Contest>[] = [{ step: 10 }, { step: 30 }, { every: 'hour', step: 1 }, { every: 'hour', step: 25, share: 20 }, { every: 'day', step: 1, share: 20 }, { every: 'day', step: 2, share: 20 }, { every: 'week', step: 1, share: 50 }]
    for (let i = 0; i < 400; i++) {
      if (pick([0, 0, 0, 1])) try {
        save(g, paying(['a', 'b', 'c'].slice(0, pick([0, 1, 2, 3])).map((id) => short({ id, ...pick(kinds) })), { rulePay: { share: pick([0, 5, 20]), minHold: 0, hours: pick([1, 6, 24]) } as Treasury['rulePay'] }))
      } catch { /* too many winners an hour */ }
      if (pick([0, 0, 0, 0, 1])) { await k.trade(g.id, pick(who), 'buy', SOL / 5n); await k.syncGame(g.id); await k.earn(g.id, 5_000_000n) }
      rounds.openRounds(g.id)
      if (pick([0, 1])) allPlay(g.id, who, pick([100, 200, 300]))
      const w = pick(who)
      noticed(k.row(g.id), w, await standingOf(k.row(g.id), w), { on: 'end', run: `r${i}`, lasted: 60_000 })
      k.pass(pick([1, 7, 10, 25, 60]) * MINUTE + pick([0, 1, 9]) * 1000)
      const [before, since] = [inPot(g.id), Date.now()]
      await work(g.id)
      for (const r of all<Row>(`SELECT * FROM rounds WHERE game_id = ? AND settled_at >= ?`, g.id, since)) {
        const took = taken(g.id, r.ends_at)
        // Counted from what is there and what had been there, like the rule says.
        expect(took.all.quote * 100n <= (before + took.all.quote) * 50n + 100n).toBe(true)
        if (r.took_quote !== '0' && r.kind === 'contest' && isShort(JSON.parse(r.rules) as Contest)) expect(took.short.quote * 100n <= (before + took.all.quote) * BigInt(SHORT.aDay) + 100n).toBe(true)
      }
    }
    const every = rowsOf(g.id).filter((r) => r.kind === 'contest')
    expect(every.filter((r) => r.took_quote !== '0').length).toBeGreaterThan(15)
    for (const r of every) {
      const c = JSON.parse(r.rules) as Contest
      // Only a day or a week can begin before somebody opens it, and that is midnight. No two rounds of one contest overlap.
      if (!byCalendar(c)) expect([r.id, r.created_at - r.starts_at <= rounds.COUNTED_AFTER]).toEqual([r.id, true])
      if (isShort(c)) expect(r.ends_at - r.starts_at).toBe(lengthOf(c))
    }
    await k.walletFits(g.id)
  })
})

describe('the last second of a round', () => {
  const open = (id: string, who: string) => play.startSession(k.row(id), who).then((s) => s.sessionId)

  test('a run counts in one round, whichever side of the end it is on', async () => {
    const who = three()
    const g = await k.game(paying([short({ step: 10, measure: 'total' })]), { buyers: who })
    rounds.openRounds(g.id)
    const end = rowsOf(g.id)[0]!.ends_at
    for (const [i, offset] of [[0, -1], [1, 0], [2, 1]] as const) {
      const s = await open(g.id, who[i]!)
      const { runId } = await play.startRun(k.row(g.id), s, who[i]!)
      vi.setSystemTime(end + offset)
      await play.endRun(k.row(g.id), s, runId, { score: 10 })
      vi.setSystemTime(end - MINUTE)
    }
    vi.setSystemTime(end + MINUTE)
    rounds.openRounds(g.id)
    const boards = rowsOf(g.id).slice(0, 2).map((r) => all<{ n: number }>('SELECT COUNT(*) n FROM runs WHERE game_id = ? AND accepted = 1 AND ended_at >= ? AND ended_at < ?', g.id, r.starts_at, r.ends_at)[0]!.n)
    expect(boards).toEqual([1, 2])
  })

  test('a run whose wallet took Solana too long to look up never lands in a round that is counted already', async () => {
    const who = three()
    const g = await k.game(paying([short({ step: 10 })]), { buyers: who })
    rounds.openRounds(g.id)
    const end = rowsOf(g.id)[0]!.ends_at
    const s = await open(g.id, who[0]!)
    vi.setSystemTime(end - 30_000)
    const { runId } = await play.startRun(k.row(g.id), s, who[0]!)
    vi.setSystemTime(end - 1)
    games.forgetBalance(who[0]!, k.row(g.id).mint)
    const real = chain().coinBalance.bind(chain())
    vi.spyOn(chain(), 'coinBalance').mockImplementation(async (...a) => { vi.setSystemTime(end + rounds.COUNTED_AFTER); return real(...a) })
    await play.endRun(k.row(g.id), s, runId, { score: 10 })
    expect(get<{ ended_at: number }>('SELECT ended_at FROM runs WHERE id = ?', runId)!.ended_at).toBeGreaterThanOrEqual(end)
  })
})

describe('money when things go wrong', () => {
  /** A second worker with its own memory, as in another process. */
  async function another() {
    vi.resetModules()
    const [r, t, c] = [await import('../src/lib/server/rounds'), await import('../src/lib/server/treasury'), await import('../src/lib/server/chain')]
    return { finishRounds: r.finishRounds, payPending: t.payPending, chain: c.chain }
  }
  const forgetLocks = () => (globalThis as unknown as { __plootLocks: Map<string, unknown> }).__plootLocks.clear()

  test.each(['spendable', 'quote', 'buyback'] as const)('a worker that fell asleep at %s and wakes up after another one has done its work pays nothing twice', async (step) => {
    const who = three()
    const g = await k.game(paying([short({ step: 10 })]), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    k.pass(10 * MINUTE + rounds.COUNTED_AFTER)
    const other = await another()
    const c = other.chain()
    let wake = () => {}
    const asleep = new Promise<void>((r) => { wake = r })
    const real = (c[step] as (...a: unknown[]) => Promise<unknown>).bind(c)
    let here = false
    vi.spyOn(c, step as 'quote').mockImplementation((async (...a: unknown[]) => { here = true; await asleep; return real(...a) }) as never)
    forgetLocks()
    const slow = other.finishRounds(g.id).catch(() => 'said no')
    while (!here) await new Promise((r) => setTimeout(r, 5))
    forgetLocks()
    const pot = inPot(g.id)
    await work(g.id)
    await work(g.id)
    const after = inPot(g.id)
    wake()
    await slow
    await other.payPending()
    await work(g.id)
    expect(inPot(g.id)).toBe(after)
    if (after !== pot) expect(percent(pot - after, pot)).toBe(5)
    expect(rewards(g.id)).toMatchObject([{ wallet: who[0], status: 'paid' }])
    expect(all(`SELECT 1 FROM kv WHERE key LIKE ?`, `buyback:%${''}`).length).toBeGreaterThan(0)
    await k.walletFits(g.id)
  })

  test('winners get their coins also while nobody knows what SOL costs', async () => {
    const who = three()
    const g = await k.game(paying([short({ step: 10 })]), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    k.pass(10 * MINUTE + rounds.COUNTED_AFTER)
    price.known = false
    await work(g.id)
    expect(rewards(g.id)).toMatchObject([{ wallet: who[0], status: 'paid' }])
    await k.walletFits(g.id)
  })

  test('a clock that jumps back an hour or ahead a week pays no round twice and starts none twice', async () => {
    const who = three()
    const g = await k.game({ rules: [rule({ id: 'free', when: { on: 'end' }, then: [{ do: 'coins', coins: 50_000 }], limit: { times: 5, per: 'hour' } })], ...paying([short({ step: 10 }), contest({ id: 'day', share: 10, winners: 1 })], { rulePay: { share: 20, minHold: 0, hours: 1 } as Treasury['rulePay'] }) }, { buyers: who })
    for (const jump of [0, -HOUR, 0, 2 * HOUR, -2 * DAY, 0, 7 * DAY, -10 * MINUTE, 0, -11 * DAY, 0, 12 * DAY]) {
      vi.setSystemTime(Date.now() + jump)
      for (let i = 0; i < 3; i++) {
        rounds.openRounds(g.id)
        allPlay(g.id, who)
        for (const w of who) noticed(k.row(g.id), w, await standingOf(k.row(g.id), w), { on: 'end', run: `${jump}-${i}-${w}`, lasted: 60_000 })
        k.pass(10 * MINUTE + rounds.COUNTED_AFTER)
        await work(g.id)
        await k.walletFits(g.id)
      }
    }
    k.pass(2 * DAY)
    await work(g.id)
    await work(g.id)
    await k.walletFits(g.id)
    const paid = rewards(g.id)
    expect(paid.length).toBeGreaterThan(5)
    expect(new Set(paid.map((r) => r.id)).size).toBe(paid.length)
    expect(L.done(g.id).prizes).toBe(paid.reduce((a, r) => a + BigInt(r.coin), 0n))
    const rs = rowsOf(g.id, 'half')
    rs.slice(1).forEach((r, i) => expect([r.id, r.starts_at >= rs[i]!.ends_at]).toEqual([r.id, true]))
  })
})
