import { afterEach, describe, expect, test, vi } from 'vitest'
import { EVENT_STEPS, eventNeeds, POT_A_DAY, SHORT, shareAround } from '../src/lib/limits'
import { TREASURY_PLANS } from '../src/lib/rules'
import { contestSchema, economySchema, launchCupSchema, treasurySchema, type Contest, type Economy, type Rule } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, UNIT, wallet } from './kit'

// Contests of minutes and hours, events right after the launch, coins from rules by the hour, and what keeps all of
// it from emptying a treasury in one evening. See docs/CREATOR-RULES.md, "Minutes and hours".

const k = await kit('hours')
const { all, get, chain, L, rounds, treasury, games } = k
const creator = await import('../src/lib/server/creator')
const { noticed, reportRule, rulesLeft, settleHits } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { payable } = await import('../src/lib/server/earn')
/** What so much SOL out of a pot brings its winners. Buying their coins costs the fee of every trade, and the pages show what is left. */
const brings = (quote: bigint, usd: number) => (Number(payable({ fee_bps: 125 }, { quote, coin: 0n }).quote) / 1e9) * usd

afterEach(() => { vi.restoreAllMocks() })

const MINUTE = 60_000
const half = (c: Partial<Contest> = {}): Contest => contest({ id: 'half', name: 'Half hour', every: 'minute', step: 30, share: 5, winners: 1, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const roundsOf = (id: string, contestId = 'half') => all<{ id: string; status: string; starts_at: number; ends_at: number; passed: number; took_quote: string }>('SELECT * FROM rounds WHERE game_id = ? AND contest_id = ? ORDER BY starts_at', id, contestId)
const rewards = (id: string) => all<{ wallet: string; round: string; coin: string; status: string; paid_at: number; rank: number }>('SELECT * FROM rewards WHERE game_id = ? ORDER BY rowid', id)
const refused = (fn: () => unknown) => { try { fn() } catch (e) { return (e as { code?: string }).code ?? String(e) } return 'accepted' }
const work = async (id: string) => { await rounds.finishRounds(id); await treasury.payPending() }
const three = () => [wallet(), wallet(), wallet()]
const allPlay = (id: string, who: string[]) => who.forEach((w, i) => k.played(id, w, 100 - i))
const inPot = (id: string) => L.pots(id).prizes.quote

describe('contests of minutes and hours', () => {
  test('one starts with the coin, the next one where it ended, and midnight changes nothing', async () => {
    const who = three()
    const g = await k.game(paying([half({ step: 45 })]), { buyers: who })
    const start = Date.now()
    rounds.openRounds(g.id)
    expect(roundsOf(g.id)).toMatchObject([{ status: 'running', starts_at: start, ends_at: start + 45 * MINUTE }])
    for (let i = 0; i < 18; i++) {
      allPlay(g.id, who)
      k.pass(45 * MINUTE)
      await work(g.id)
    }
    const rs = roundsOf(g.id)
    // From 11:30 to one in the morning, without a gap and without two that overlap.
    expect(rs).toHaveLength(19)
    rs.slice(1).forEach((r, i) => expect(r.starts_at).toBe(rs[i]!.ends_at))
    expect(new Set(rs.map((r) => r.id)).size).toBe(19)
    expect(rs.at(-1)!.starts_at).toBeGreaterThan(Date.UTC(2027, 0, 14))
    expect(rewards(g.id).length).toBeGreaterThan(3)
    await k.walletFits(g.id)
  })

  test('one that is added later starts when it is saved, and a daily one still waits for midnight', async () => {
    const g = await k.game(paying([]))
    rounds.openRounds(g.id)
    k.pass(7 * MINUTE)
    const save = (contests: Contest[]) => creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying(contests) })
    save([half(), contest()])
    expect(roundsOf(g.id)).toMatchObject([{ starts_at: Date.now() }])
    expect(roundsOf(g.id, 'day')).toEqual([])
    const views = games.gameDetail(k.row(g.id)).contests
    expect(views.map((v) => [v.id, v.state, v.startsAt])).toEqual([['half', 'running', Date.now()], ['day', 'waiting', games.utcDay(Date.now()) + DAY]])
    k.nextDay()
    rounds.openRounds(g.id)
    expect(roundsOf(g.id, 'day')).toMatchObject([{ id: `${g.id}-c-day-${new Date().toISOString().slice(0, 10)}`, status: 'running', ends_at: games.utcDay(Date.now()) + DAY }])
  })

  test('every two days and every two weeks begin at midnight and go on from there', async () => {
    const g = await k.game(paying([contest({ id: 'two', every: 'day', step: 2 }), contest({ id: 'fort', every: 'week', step: 2, share: 40 })]))
    const start = Date.now(), midnight = games.utcDay(start)
    rounds.openRounds(g.id)
    expect(roundsOf(g.id, 'two')).toMatchObject([{ starts_at: start, ends_at: midnight + 2 * DAY }])
    expect(roundsOf(g.id, 'fort')).toMatchObject([{ starts_at: start, ends_at: rounds.utcWeek(start) + 14 * DAY }])
    creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying([contest({ id: 'late', every: 'day', step: 3 })]) })
    expect(roundsOf(g.id, 'late')).toEqual([])
    k.nextDay()
    await rounds.finishRounds(g.id)
    const next = games.utcDay(Date.now())
    expect(roundsOf(g.id, 'late')).toMatchObject([{ starts_at: next, ends_at: next + 3 * DAY }])
    k.pass(3 * DAY)
    await rounds.finishRounds(g.id)
    expect(roundsOf(g.id, 'late')[1]).toMatchObject({ starts_at: next + 3 * DAY, ends_at: next + 6 * DAY })
  })

  test('a change counts from the next round, also from minutes to a day and when the contest is taken away', async () => {
    const who = three()
    const g = await k.game(paying([half({ share: 5 })]), { buyers: who })
    rounds.openRounds(g.id)
    const pot = inPot(g.id)
    k.pass(10 * MINUTE)
    allPlay(g.id, who)
    const save = (contests: Contest[]) => creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying(contests) })
    // Less money, more winners, longer rounds: nothing of it may touch the round that runs.
    save([half({ share: 0.5, winners: 3, minHold: 900_000_000, every: 'hour', step: 2 })])
    expect(roundsOf(g.id)).toHaveLength(1)
    k.pass(20 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(rewards(g.id)).toMatchObject([{ wallet: who[0], rank: 1, status: 'paid' }])
    expect(BigInt(roundsOf(g.id)[0]!.took_quote)).toBe(pot * 5n / 100n)
    const [first, second] = roundsOf(g.id)
    expect(second).toMatchObject({ starts_at: first!.ends_at, ends_at: first!.ends_at + 2 * HOUR })
    // To a daily one: the two hours are played to their end, and the day begins at midnight.
    save([contest({ id: 'half' })])
    expect(roundsOf(g.id)).toHaveLength(2)
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(roundsOf(g.id).at(-1)).toMatchObject({ starts_at: games.utcDay(Date.now()), ends_at: games.utcDay(Date.now()) + DAY })
    save([])
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(roundsOf(g.id).at(-1)!.status).toBe('done')
    expect(roundsOf(g.id)).toHaveLength(3)
  })

  test('a worker that was away for three hours pays every round somebody played in, once, and none of them began in the past', async () => {
    const who = three()
    const g = await k.game(paying([half({ share: 2 })]), { buyers: who })
    rounds.openRounds(g.id)
    const start = Date.now()
    // The site opens rounds by itself when somebody plays: a run that starts and a run that ends.
    for (const at of [5, 65, 100, 170]) {
      k.pass(start + at * MINUTE - Date.now())
      rounds.openRounds(g.id)
      allPlay(g.id, who)
    }
    k.pass(start + 200 * MINUTE - Date.now())
    await work(g.id)
    const rs = roundsOf(g.id).filter((r) => r.status === 'done')
    // A run is written down a little after it ended, so a round reaches back that far.
    const late = rounds.COUNTED_AFTER / MINUTE
    expect(rs.map((r) => [(r.starts_at - start) / MINUTE, r.status])).toEqual([[0, 'done'], [65 - late, 'done'], [100 - late, 'done'], [170 - late, 'done']])
    expect(rewards(g.id).map((r) => r.wallet)).toEqual([who[0], who[0], who[0], who[0]])
    await work(g.id)
    expect(rewards(g.id)).toHaveLength(4)
    await k.walletFits(g.id)
  })

  test('sitting out counts rounds', async () => {
    const who = three()
    const g = await k.game(paying([half({ sitOut: 1, share: 2 })]), { buyers: who })
    rounds.openRounds(g.id)
    for (let i = 0; i < 4; i++) { allPlay(g.id, who); k.pass(30 * MINUTE + rounds.COUNTED_AFTER); await work(g.id) }
    expect(rewards(g.id).map((r) => who.indexOf(r.wallet))).toEqual([0, 1, 0, 1])
  })

  test('swapping contests all the time gives a creator no more rounds and winners', async () => {
    const g = await k.game(paying([]))
    const swap = (id: string) => creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...paying([half({ id, step: 10, winners: 5 })]) })
    for (let i = 0; i < 6; i++) { swap(`c${i}`); k.pass(1000) }
    // Five winners every ten minutes are thirty an hour, and that is all there is.
    expect(all(`SELECT 1 FROM rounds WHERE game_id = ? AND kind = 'contest'`, g.id)).toHaveLength(1)
    k.pass(10 * MINUTE)
    rounds.openRounds(g.id)
    expect(all<{ contest_id: string }>(`SELECT contest_id FROM rounds WHERE game_id = ? AND kind = 'contest' ORDER BY starts_at`, g.id).map((r) => r.contest_id)).toEqual(['c0', 'c5'])
  })
})

describe('a round that cannot pay', () => {
  test('passes its prize on, the next one shows and pays more, and then it starts again', async () => {
    const who = three()
    const g = await k.game(paying([half({ share: 2 })]), { buyers: who })
    rounds.openRounds(g.id)
    const pot = inPot(g.id)
    const prize = () => games.gameDetail(k.row(g.id)).contests[0]!
    const usual = prize().prizeUsd
    // Two players are too few, and nobody at all is too few.
    allPlay(g.id, who.slice(0, 2))
    k.pass(30 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect([rewards(g.id), inPot(g.id)]).toEqual([[], pot])
    expect(prize()).toMatchObject({ passed: 1, note: 'The last round passed the prize on, so this one is bigger.' })
    k.pass(30 * MINUTE)
    await work(g.id)
    const third = prize()
    expect(third.note).toBe('The last 2 rounds passed the prize on, so this one is bigger.')
    expect(third.prizeUsd).toBeCloseTo(usual * 3, 6)
    allPlay(g.id, who)
    k.pass(30 * MINUTE)
    await work(g.id)
    expect(BigInt(roundsOf(g.id)[2]!.took_quote)).toBe(pot * 6n / 100n)
    expect(rewards(g.id)).toHaveLength(1)
    expect(prize()).toMatchObject({ passed: 0, note: null })
    // However many rounds were empty, one never pays more than all of them could in a day.
    for (let i = 0; i < 40; i++) { k.pass(30 * MINUTE); await work(g.id) }
    const left = inPot(g.id)
    allPlay(g.id, who)
    k.pass(30 * MINUTE)
    await work(g.id)
    expect(BigInt(roundsOf(g.id).filter((r) => r.took_quote !== '0').at(-1)!.took_quote)).toBeLessThanOrEqual(left * 20n / 100n)
    await k.walletFits(g.id)
  })

  test('the creator does not count as a player, and neither does somebody without enough coins', async () => {
    const who = three()
    const g = await k.game(paying([half({ minHold: 1000 })]), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, [g.creator, wallet(), wallet(), who[0]!, who[1]!])
    k.pass(30 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(rewards(g.id)).toEqual([])
    allPlay(g.id, who)
    k.pass(30 * MINUTE)
    await work(g.id)
    expect(rewards(g.id)).toHaveLength(1)
  })

  test('a prize that is not worth sending waits, and the page says so', async () => {
    const who = three()
    const g = await k.game({ treasury: plan({ fees: fees({ events: 100 }), contests: [half({ winners: 3 })] }) }, { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    k.pass(30 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(rewards(g.id)).toEqual([])
    expect(games.gameDetail(k.row(g.id)).contests[0]).toMatchObject({ passed: 1, prizeUsd: 0, note: 'The prize pot is still small. Rounds pass their prize on until it is worth sending.' })
  })
})

// ---- Limits --------------------------------------------------------------------------

/** What left the prize pot, and what came in, minute by minute. The books are all there is to it. */
function flows(id: string) {
  return all<{ ts: number; quote: string }>(`SELECT l.created_at ts, p.quote FROM pots p JOIN ledger l ON l.id = p.ledger_id WHERE p.game_id = ? AND p.pot = 'prizes' AND p.quote <> '0' ORDER BY l.id`, id).map((f) => ({ ts: f.ts, quote: BigInt(f.quote) }))
}
/** The most that left in any 24 hours, as a part of what was there when they began and what came in during them. */
function worstDay(id: string): number {
  const f = flows(id)
  let worst = 0
  f.forEach((from, i) => {
    const had = f.slice(0, i).reduce((n, x) => n + x.quote, 0n)
    const day = f.slice(i).filter((x) => x.ts < from.ts + DAY)
    const [came, went] = [day.reduce((n, x) => n + (x.quote > 0n ? x.quote : 0n), 0n), day.reduce((n, x) => n - (x.quote < 0n ? x.quote : 0n), 0n)]
    if (had + came > 0n) worst = Math.max(worst, Number(went * 1_000_000n / (had + came)) / 1_000_000)
  })
  return worst
}
/** Trading that puts money into the treasury and takes the coins away again, so the price stays where it is. */
async function trading(id: string, who: string, sol: bigint) {
  await k.trade(id, who, 'buy', sol)
  const has = await chain().coinBalance(who, k.row(id).mint!)
  await k.trade(id, who, 'sell', has / 2n)
  await k.syncGame(id)
  await k.claimGameFees(id, { force: true })
}
const coinRule = (more: Partial<Rule> = {}) => rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 40_000_000 }], limit: { times: 5, per: 'day' }, ...more })
const claim = async (id: string, w: string) => noticed(k.row(id), w, await standingOf(k.row(id), w), { on: 'end', run: `r${Math.random()}`, lasted: MINUTE })

describe('what can leave the prize pot in 24 hours', () => {
  test.each([
    ['four contests of ten minutes at their highest', [1, 2, 3, 4].map((n) => half({ id: `c${n}`, step: 10, share: 5, winners: 1 })), {}, SHORT.aDay],
    ['one of ten minutes and one of an hour', [half({ step: 10, share: 5, winners: 3 }), half({ id: 'hour', every: 'hour', step: 1, share: 5, winners: 10 })], {}, SHORT.aDay],
    ['everything at once', [half({ step: 10, share: 5, winners: 3 }), contest({ id: 'a', share: 20 }), contest({ id: 'b', share: 20 }), contest({ id: 'w', every: 'week', share: 50 })], { rules: [coinRule()], rulePay: { share: 20, minHold: 0, hours: 1 } }, POT_A_DAY],
    ['only daily and weekly ones, which could take nearly everything before', [...['a', 'b', 'c'].map((id) => contest({ id, share: 20 })), contest({ id: 'w', every: 'week', share: 50 })], {}, POT_A_DAY],
  ] as [string, Contest[], { rules?: Rule[]; rulePay?: Economy['treasury']['rulePay'] }, number][])('%s stay below their limit from the launch on', { timeout: 120_000 }, async (_, contests, { rules, rulePay }, limit) => {
    const who = [...three(), wallet()]
    const g = await k.game({ rules: rules ?? [], treasury: treasurySchema.parse(plan({ fees: fees({ prizes: 100 }), contests: [...contests], ...(rulePay ? { rulePay } : {}) })) }, { buyers: who })
    rounds.openRounds(g.id)
    const start = Date.now()
    // A busy first hour, a day with a little, and then nothing for more than a day, over a Monday.
    for (let step = 1; step <= 6 * 24 * 6; step++) {
      if (step <= 6) await trading(g.id, who[3]!, 20n * SOL)
      else if (step < 140 && step % 12 === 0) await trading(g.id, who[3]!, SOL)
      allPlay(g.id, who.slice(0, 3))
      if (rules && step % 5 === 0) for (const w of who) await claim(g.id, w)
      k.pass(start + step * 10 * MINUTE + rounds.COUNTED_AFTER - Date.now())
      await work(g.id)
    }
    const worst = worstDay(g.id)
    expect(worst * 100).toBeLessThanOrEqual(limit + 0.01)
    // And it is a limit that is used, not one that never lets anything out.
    expect(worst * 100).toBeGreaterThan(limit * 0.7)
    await k.walletFits(g.id)
  })

  test('the limit holds across a night in which the worker was away', async () => {
    const who = three()
    const g = await k.game(paying([half({ step: 10, share: 5 })]), { buyers: who })
    rounds.openRounds(g.id)
    const pot = inPot(g.id)
    for (let i = 0; i < 5; i++) { allPlay(g.id, who); k.pass(10 * MINUTE + rounds.COUNTED_AFTER); await work(g.id) }
    for (let i = 0; i < 200; i++) { rounds.openRounds(g.id); allPlay(g.id, who); k.pass(10 * MINUTE) }
    await work(g.id)
    expect(inPot(g.id)).toBeGreaterThanOrEqual(pot * 64n / 100n)
    expect(worstDay(g.id)).toBeLessThanOrEqual(0.2001)
  })

  test('a daily contest that is counted a second earlier than yesterday loses nothing', async () => {
    const who = three()
    const g = await k.game(paying([contest({ share: 20 })]), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    k.nextDay()
    k.pass(20 * MINUTE)
    await work(g.id)
    allPlay(g.id, who)
    const pot = inPot(g.id)
    k.nextDay()
    await work(g.id)
    expect(inPot(g.id)).toBe(pot - pot * 20n / 100n)
  })

  test('what is shown for a round is what is paid when it ends now', async () => {
    const who = three()
    const g = await k.game(paying([half({ step: 10, share: 5 })]), { buyers: who })
    rounds.openRounds(g.id)
    for (let i = 0; i < 8; i++) {
      allPlay(g.id, who)
      const running = () => games.gameDetail(k.row(g.id)).contests.find((c) => c.state === 'running')!
      k.pass(running().endsAt - 1000 - Date.now())
      const before = inPot(g.id)
      const { prizeUsd, dayUsd, note } = running()
      const price = await chain().solUsd()
      k.pass(1000)
      rounds.openRounds(g.id)
      expect(games.gameDetail(k.row(g.id)).counting).toMatchObject([{ name: 'Half hour', endedAt: Date.now() }])
      k.pass(rounds.COUNTED_AFTER)
      await work(g.id)
      expect(games.gameDetail(k.row(g.id)).counting).toEqual([])
      const paid = brings(before - inPot(g.id), price)
      if (i < 4) expect(paid).toBeCloseTo(prizeUsd, 4)
      expect(paid).toBeLessThanOrEqual(dayUsd!)
      if (i > 5) expect([paid, note]).toEqual([0, 'Short contests pay 20% of the prize pot in 24 hours at most, and that is used up. What comes in now fills the next prizes.'])
    }
  })
})

describe('events in minutes', () => {
  const saving = { treasury: plan({}) }
  const add = (id: string, creatorOf: string, ahead: number, lasts: number, c = {}) => creator.planEvent(k.row(id), creatorOf, event(ahead * MINUTE, lasts * MINUTE, c))

  test('the more one pays, the earlier it is announced and the longer it lasts', async () => {
    const g = await k.game(saving)
    const code = (ahead: number, lasts: number, share: number) => refused(() => {
      const { id } = add(g.id, g.creator, ahead, lasts, { share })
      creator.callOffEvent(k.row(g.id), g.creator, id)
    })
    for (const { share, minutes } of EVENT_STEPS) {
      expect([share, code(minutes, minutes, share)]).toEqual([share, 'accepted'])
      expect([share, code(minutes - 2, minutes, share)]).toEqual([share, 'too_soon'])
      expect([share, code(minutes, minutes - 1, share)]).toEqual([share, 'bad_length'])
    }
    // Half the savings, ten minutes ahead, for ten minutes: only the creator's friends would know.
    expect([code(10, 10, 50), code(10, 10, 5.5), code(30, 30, 21)]).toEqual(['too_soon', 'too_soon', 'too_soon'])
    expect([5, 5.1, 20, 20.1, 50].map(eventNeeds)).toEqual([10, 30, 30, 60, 60])
  })

  test('many small ones count together, so they cannot do what one big one may not', async () => {
    const g = await k.game(saving)
    add(g.id, g.creator, 10, 10, { share: 5 })
    expect(refused(() => add(g.id, g.creator, 25, 10, { share: 5 }))).toBe('too_soon')
    expect(refused(() => add(g.id, g.creator, 40, 10, { share: 5 }))).toBe('bad_length')
    add(g.id, g.creator, 40, 30, { share: 5 })
    add(g.id, g.creator, 120, 60, { share: 40 })
    expect(refused(() => add(g.id, g.creator, 300, 60, { share: 1 }))).toBe('too_much')
    // A day after the first ones there is room again, and not before.
    expect(refused(() => add(g.id, g.creator, 24 * 60 + 30, 60, { share: 5 }))).toBe('accepted')
    expect(refused(() => add(g.id, g.creator, 24 * 60 + 100, 60, { share: 50 }))).toBe('too_much')
    expect(shareAround({ startsAt: 0, share: 25 }, [{ startsAt: -20 * HOUR, share: 25 }, { startsAt: 20 * HOUR, share: 25 }])).toBe(50)
  })

  test('one that is shorter than an hour needs three players, or the prize goes back', async () => {
    const who = three()
    const g = await k.game(saving, { buyers: who })
    const { id } = add(g.id, g.creator, 10, 10, { share: 5, winners: 1 })
    const pot = L.pots(g.id).events.quote
    k.pass(10 * MINUTE)
    rounds.openRounds(g.id)
    for (const w of who.slice(0, 2)) k.played(g.id, w, 50, { event: id })
    k.pass(10 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect([rewards(g.id), treasury.free(g.id, 'events').quote]).toEqual([[], pot])
    expect(all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'round' ORDER BY id DESC LIMIT 1`, g.id)[0]!.message).toBe('The event “Boss weekend” is over. It had fewer than 3 players who could win, so its prize goes back into the savings for events.')
    const next = add(g.id, g.creator, 30, 30, { share: 5, winners: 1 })
    k.pass(30 * MINUTE)
    rounds.openRounds(g.id)
    who.forEach((w, i) => k.played(g.id, w, 50 - i, { event: next.id }))
    k.pass(30 * MINUTE + rounds.COUNTED_AFTER)
    await work(g.id)
    expect(rewards(g.id)).toMatchObject([{ wallet: who[0], status: 'paid' }])
    await k.walletFits(g.id)
  })

  test('events planned with the coin get their times when the launch goes through', async () => {
    const cup = (more: object) => launchCupSchema.safeParse({ name: 'First hour', winners: 3, share: 20, after: 30, lasts: 60, ...more })
    expect([cup({}).success, cup({ after: 10 }).success, cup({ lasts: 10 }).success, cup({ share: 5, after: 10, lasts: 10 }).success, cup({ share: 50 }).success]).toEqual([true, false, false, true, false])
    const dials = [{ key: 'speed', label: 'Speed', hint: '', min: 0.5, max: 2, step: 0.5, start: 1 }]
    const cups = [cup({ twist: { dials: { speed: 1.4 }, look: {} } }).data!, cup({ name: 'Second hour', after: 90, share: 20 }).data!]
    const checked = creator.checkLaunchEvents(cups, dials)
    expect(checked[0]!.twist.dials).toEqual({ speed: 1.5 })
    expect(refused(() => creator.checkLaunchEvents([cups[0]!, cup({ after: 45, lasts: 60 }).data!], dials))).toBe('too_soon')
    expect(refused(() => creator.checkLaunchEvents([...cups, cup({ after: 100, name: 'Third', share: 5 }).data!], dials))).toBe('overlap')
    expect(refused(() => creator.checkLaunchEvents([...cups, cup({ after: 200, share: 11 }).data!], dials))).toBe('too_much')
    expect(refused(() => creator.checkLaunchEvents([cup({ name: 'Free coins at rain.com' }).data!], dials))).toBe('bad_words')
    const g = await k.game(saving)
    k.run('UPDATE games SET launch_events = ? WHERE id = ?', JSON.stringify(checked), g.id)
    const launched = k.row(g.id).launched_at!
    creator.startLaunchEvents(g.id, launched)
    expect(games.gameDetail(k.row(g.id)).contests).toMatchObject([
      { name: 'First hour', state: 'waiting', startsAt: launched + 30 * MINUTE, endsAt: launched + 90 * MINUTE }, { name: 'Second hour', startsAt: launched + 90 * MINUTE },
    ])
  })
})

describe('rules by the hour', () => {
  const hat = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }
  const withRule = (r: Partial<Rule>, rulePay: Partial<Economy['treasury']['rulePay']> = {}): Partial<Economy> =>
    ({ items: [hat], rules: [coinRule(r)], treasury: treasurySchema.parse(plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0, ...rulePay } })) })

  test('once an hour is an hour after the last time, over midnight too, and still five times a day at most', async () => {
    const [ann] = [wallet()]
    const g = await k.game(withRule({ limit: { times: 1, per: 'hour' } }), { buyers: [ann] })
    k.nextDay(23)
    const left = async () => rulesLeft(k.row(g.id), ann!, await standingOf(k.row(g.id), ann!)).end ?? 0
    expect(await left()).toBe(1)
    expect(await claim(g.id, ann!)).toHaveLength(1)
    expect(await left()).toBe(0)
    k.pass(59 * MINUTE)
    expect(await claim(g.id, ann!)).toEqual([])
    k.pass(MINUTE)
    expect(await claim(g.id, ann!)).toHaveLength(1)
    for (let i = 0; i < 6; i++) { k.pass(HOUR); await claim(g.id, ann!) }
    // One before midnight and five after it.
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted'`, g.id).length).toBeLessThanOrEqual(6)
    expect(await left()).toBe(0)
  })

  test('three times in thirty minutes', async () => {
    const ann = wallet()
    const g = await k.game(withRule({ then: [{ do: 'badge', name: 'Fast' }], limit: { times: 3, per: 'minute', step: 30 } }), { buyers: [ann] })
    const got = async () => (await claim(g.id, ann)).length
    expect([await got(), await got()]).toEqual([1, 1])
    k.pass(20 * MINUTE)
    expect([await got(), await got()]).toEqual([1, 0])
    k.pass(10 * MINUTE)
    // The first two are half an hour old now. After them the wall of five a day stands.
    expect([await got(), await got(), await got()]).toEqual([1, 1, 0])
  })

  test('a rule for the first hour after the launch, and one until a moment, close by themselves', async () => {
    const ann = wallet()
    const g = await k.game({ rules: [
      rule({ id: 'first', when: { on: 'end' }, then: [{ do: 'badge', name: 'Early' }], limit: { times: 5, per: 'day' }, time: { first: 60 } }),
      rule({ id: 'until', when: { on: 'end' }, then: [{ do: 'badge', name: 'Quick' }], limit: { times: 5, per: 'day' }, time: { until: Date.now() + 2 * HOUR } }),
      rule({ id: 'told', when: { on: 'start' }, then: [{ do: 'badge', name: 'Told' }], limit: { times: 5, per: 'day' }, time: { first: 60 } }),
    ] }, { buyers: [ann] })
    const open = async () => Object.keys(rulesLeft(k.row(g.id), ann, await standingOf(k.row(g.id), ann))).sort()
    expect(await open()).toEqual(['first', 'told', 'until'])
    k.pass(59.5 * MINUTE)
    const run = { id: 'run-x', wallet: ann, startedAt: Date.now(), reach: 0, open: 0 }
    k.pass(MINUTE)
    expect(await open()).toEqual(['until'])
    // A run counts by its start, so what the game promised at its start still holds at its end.
    expect(reportRule(k.row(g.id), run, 'told', await standingOf(k.row(g.id), ann))).toHaveLength(1)
    expect(reportRule(k.row(g.id), { ...run, id: 'run-y', startedAt: Date.now() }, 'told', await standingOf(k.row(g.id), ann))).toEqual([])
    expect((await claim(g.id, ann)).map((h) => h.rule).sort()).toEqual(['first', 'until'])
    k.pass(2 * HOUR)
    expect(await claim(g.id, ann)).toEqual([])
    settleHits(k.row(g.id), 'run-x', true, MINUTE)
  })

  test('coins from rules are paid every hour, a quarter of the limit at a time, and never more than the limit in 24 hours', async () => {
    const who = three()
    const g = await k.game(withRule({}, { hours: 1 }), { buyers: who })
    rounds.openRounds(g.id)
    const pot = inPot(g.id)
    const [first] = all<{ id: string; ends_at: number }>(`SELECT id, ends_at FROM rounds WHERE game_id = ? AND kind = 'rules'`, g.id)
    expect(first).toMatchObject({ id: `${g.id}-r-${new Date().toISOString().slice(0, 13)}00`, ends_at: Math.ceil(Date.now() / HOUR) * HOUR })
    await claim(g.id, who[0]!)
    expect((await games.playerState(k.row(g.id), who[0]!)).coming).toMatchObject([{ at: first!.ends_at, upTo: true }])
    k.pass(first!.ends_at + rounds.COUNTED_AFTER - Date.now())
    await work(g.id)
    expect(rewards(g.id)).toMatchObject([{ wallet: who[0], status: 'paid', rank: 0, paid_at: Date.now() }])
    expect(inPot(g.id)).toBe(pot - pot * 5n / 100n)
    for (let i = 0; i < 30; i++) { for (const w of who) await claim(g.id, w); k.pass(HOUR); await work(g.id) }
    expect(worstDay(g.id)).toBeLessThanOrEqual(0.2001)
    expect(worstDay(g.id)).toBeGreaterThan(0.17)
    await k.walletFits(g.id)
  })

  test('too little to send waits for a later payment of the same day, and the last one of the day pays it', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const small = coinRule({ id: 'small', then: [{ do: 'coins', coins: 50 }] })
    const g = await k.game({ ...withRule({}, { hours: 4 }), rules: [small] }, { buyers: [ann!, bob!] })
    rounds.openRounds(g.id)
    await claim(g.id, ann!)
    for (let i = 0; i < 3; i++) {
      k.pass(4 * HOUR)
      await work(g.id)
      if (new Date().getUTCDate() === 13) expect(rewards(g.id)).toEqual([])
      if (i === 0) await claim(g.id, ann!)
    }
    k.nextDay()
    await work(g.id)
    expect(rewards(g.id)).toMatchObject([{ wallet: ann, coin: String(100n * UNIT), status: 'paid' }])
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted'`, g.id)).toEqual([])
  })

  test('changing from a day to hours and back leaves no claim behind and counts none twice', async () => {
    const who = three()
    const g = await k.game(withRule({}), { buyers: who })
    rounds.openRounds(g.id)
    const save = (hours?: number) => creator.updateEconomy(k.row(g.id), g.creator, { ...games.economyOf(k.row(g.id)), ...withRule({}, hours ? { hours: hours as 1 } : {}) })
    const spans = () => all<{ starts_at: number; ends_at: number }>(`SELECT starts_at, ends_at FROM rounds WHERE game_id = ? AND kind = 'rules' ORDER BY starts_at`, g.id)
    await claim(g.id, who[0]!)
    save(1)
    // The day that runs was promised as a day.
    await claim(g.id, who[1]!)
    expect(spans()).toHaveLength(1)
    k.nextDay()
    await work(g.id)
    expect(rewards(g.id).map((r) => r.wallet).sort()).toEqual([who[0], who[1]].sort())
    await claim(g.id, who[2]!)
    k.pass(HOUR)
    await work(g.id)
    await claim(g.id, who[2]!)
    save()
    k.pass(HOUR)
    await work(g.id)
    await claim(g.id, who[0]!)
    const all_ = spans()
    all_.slice(1).forEach((s, i) => expect(s.starts_at).toBeGreaterThanOrEqual(all_[i]!.ends_at))
    expect(all_.at(-1)!.ends_at % DAY).toBe(0)
    k.nextDay()
    await work(g.id)
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted'`, g.id)).toEqual([])
    expect(new Set(all<{ day: number }>(`SELECT DISTINCT day FROM rule_hits WHERE game_id = ?`, g.id).map((h) => h.day)).size).toBeGreaterThan(2)
    await k.walletFits(g.id)
  })
})

describe('what a creator can set', () => {
  const ok = (c: object) => contestSchema.safeParse({ id: 'x', name: 'X', every: 'day', share: 5, ...c }).error?.issues[0]?.message ?? 'accepted'
  test.each([
    [{ every: 'minute', step: 10, winners: 5 }, 'accepted'],
    [{ every: 'minute', step: 9 }, 'A round lasts at least 10 minutes'],
    [{ every: 'minute' }, 'A round lasts at least 10 minutes'],
    [{ every: 'hour', share: 5 }, 'accepted'],
    [{ every: 'hour', share: 6 }, 'A contest every hour can pay out 5% of the prize pot at most'],
    [{ every: 'hour', step: 24, share: 20, winners: 50 }, 'accepted'],
    [{ every: 'hour', step: 23, share: 5, winners: 11 }, 'A contest shorter than a day can have 10 winners at most'],
    [{ every: 'minute', step: 1440, share: 21 }, 'A daily contest can pay out 20% of the prize pot at most'],
    [{ every: 'day', share: 20.5 }, 'A daily contest can pay out 20% of the prize pot at most'],
    [{ every: 'day', step: 3, share: 25 }, 'A contest every 3 days can pay out 20% of the prize pot at most'],
    [{ every: 'week', share: 50, winners: 50 }, 'accepted'],
    [{ every: 'week', step: 5 }, 'A round lasts 4 weeks at most'],
  ])('%o: %s', (c, said) => expect(ok(c)).toBe(said))

  test('winners an hour are counted over all short contests', () => {
    const with_ = (contests: Contest[]) => treasurySchema.safeParse(plan({ contests })).success
    expect(with_([half({ step: 10, winners: 5 }), contest({ winners: 50 })])).toBe(true)
    expect(with_([half({ step: 10, winners: 5 }), half({ id: 'more', every: 'hour', step: 12 })])).toBe(false)
  })

  test('every plan that is suggested can be saved', () => {
    for (const p of TREASURY_PLANS) expect([p.id, economySchema.shape.treasury.safeParse(p.treasury).success]).toEqual([p.id, true])
  })
})

describe('the work behind it', () => {
  test('a game sends so many payments in 24 hours, winners first, and the rest the day after', async () => {
    const who = three()
    const g = await k.game(paying([half()]), { buyers: who })
    const owe = (n: number, rank: number, paid = false) => { for (let i = 0; i < n; i++) k.run(`INSERT INTO rewards(id, game_id, round, wallet, rank, coin, status, created_at, paid_at) VALUES(?,?,?,?,?,'1',?,?,?)`, `${g.id}-x-${rank}-${paid}-${i}`, g.id, `x-${rank}-${paid}-${i}`, who[0]!, rank, paid ? 'paid' : 'pending', Date.now(), paid ? Date.now() : null) }
    owe(1999, 0, true)
    owe(3, 0)
    // A winner is not one of the 2,000 and never waits for them.
    owe(1, 1)
    vi.spyOn(chain(), 'payReward').mockImplementation(async (_, __, ___, id) => ({ signature: id }))
    // All of it is there, in the books and in the wallet.
    L.post({ gameId: g.id, account: 'treasury', kind: 'purchase', usd: 0, coin: 10n, ref: 'coins', to: 'prizes' })
    vi.spyOn(chain(), 'coinBalance').mockResolvedValue(10n)
    await treasury.payPending()
    const sent = () => all<{ rank: number }>(`SELECT rank FROM rewards WHERE game_id = ? AND status = 'paid' AND id NOT LIKE '%-true-%'`, g.id).map((r) => r.rank)
    expect(sent().sort()).toEqual([0, 1])
    k.pass(DAY + 1)
    await treasury.payPending()
    expect(sent().sort()).toEqual([0, 0, 0, 1])
  })

  test('the worker only gets the games that have something to do', async () => {
    const g = await k.game(paying([half()]), { buyers: three() })
    const due = () => rounds.dueGames().filter((r) => r.id === g.id).length
    expect(due()).toBe(1)
    await rounds.finishRounds(g.id)
    expect(due()).toBe(0)
    k.pass(29 * MINUTE)
    expect(due()).toBe(0)
    k.pass(MINUTE)
    expect(due()).toBe(1)
    rounds.openRounds(g.id)
    expect(due()).toBe(0)
    k.pass(rounds.COUNTED_AFTER)
    expect(due()).toBe(1)
    await rounds.finishRounds(g.id)
    expect(due()).toBe(0)
    creator.planEvent(k.row(g.id), g.creator, event(HOUR, HOUR))
    expect(due()).toBe(0)
    k.pass(HOUR)
    expect(due()).toBe(1)
  })

  test('what is owed does not grow without an end: the biggest claims first, and everybody hears it', async () => {
    const who = Array.from({ length: 1003 }, wallet)
    k.nextDay()
    const g = await k.game({ rules: [coinRule()], treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0, hours: 12 } }) }, { buyers: who.slice(0, 60) })
    rounds.openRounds(g.id)
    const { starts_at: day } = get<{ starts_at: number }>(`SELECT starts_at FROM rounds WHERE game_id = ? AND kind = 'rules'`, g.id)!
    const claims = (at: number) => k.tx(() => who.forEach((w, i) => k.run(`INSERT INTO rule_hits(game_id, rule_id, wallet, ref, day, status, gives, text, coin, created_at) VALUES(?,'end',?,?,?,'counted','{}','',?,?)`, g.id, w, `h${i}-${at}`, at, String(BigInt(1000 + i) * UNIT * 100n), Date.now())))
    claims(day)
    vi.spyOn(chain(), 'payReward').mockImplementation(async (_, __, ___, id) => ({ signature: id }))
    k.pass(day + 12 * HOUR + rounds.COUNTED_AFTER - Date.now())
    await rounds.finishRounds(g.id)
    // Half of what a game can send, and the three smallest claims go to the evening.
    expect(rewards(g.id)).toHaveLength(1000)
    expect(rewards(g.id).some((r) => who.slice(0, 3).includes(r.wallet))).toBe(false)
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted' AND day = ?`, g.id, day + 12 * HOUR)).toHaveLength(3)
    claims(day + 12 * HOUR)
    k.nextDay()
    await rounds.finishRounds(g.id)
    expect(rewards(g.id)).toHaveLength(2000)
    expect(all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND level = 'warn'`, g.id).map((e) => e.message)).toEqual(['Rules pay the 1,000 players who earned the most this time. 3 more earned something, but we cannot send that many payments.'])
    expect(all(`SELECT 1 FROM rule_hits WHERE game_id = ? AND status = 'counted'`, g.id)).toEqual([])
    await k.balanced(g.id)
  })

  test('rounds that paid nothing are forgotten, and a contest goes on where it was', async () => {
    const who = three()
    const g = await k.game(paying([half({ step: 10, sitOut: 1 }), contest()]), { buyers: who })
    rounds.openRounds(g.id)
    allPlay(g.id, who)
    for (let i = 0; i < 60; i++) { k.pass(HOUR); rounds.openRounds(g.id); k.pass(rounds.COUNTED_AFTER); await work(g.id) }
    const before = roundsOf(g.id), paid = rewards(g.id).length
    expect(rounds.forgetRounds()).toBeGreaterThan(5)
    const after = roundsOf(g.id)
    expect(after.length).toBeLessThan(before.length)
    expect(after.at(-1)).toEqual(before.at(-1))
    expect(after.every((r) => r.ends_at > Date.now() - 2 * DAY - 2 * HOUR || r.took_quote !== '0')).toBe(true)
    expect(rewards(g.id)).toHaveLength(paid)
    expect(roundsOf(g.id, 'day').length).toBeGreaterThanOrEqual(3)
    rounds.openRounds(g.id)
    expect(rounds.forgetRounds()).toBe(0)
  })

  test('the list of what happened is not filled by one contest', async () => {
    const who = three()
    const g = await k.game(paying([half({ step: 10, share: 1 })]), { buyers: who })
    rounds.openRounds(g.id)
    for (let i = 0; i < 18; i++) { allPlay(g.id, who); k.pass(10 * MINUTE + (i ? 0 : rounds.COUNTED_AFTER)); await work(g.id) }
    expect(rewards(g.id).length).toBeGreaterThan(15)
    expect(all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'round'`, g.id).length).toBeLessThanOrEqual(3)
    expect(games.gameDetail(k.row(g.id)).results[0]).toMatchObject({ name: 'Half hour', paidAt: Date.now() })
  })
})
