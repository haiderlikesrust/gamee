import { afterEach, describe, expect, test, vi } from 'vitest'
import { NOBODY_LINE } from '../src/lib/fair'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, DAY, event, fees, HOUR, plan, rule, SOL, wallet } from './kit'

// Who is paid at once, whose run takes no place, and who gets it then. The machine that plays runs again is a pretend one here.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('fair')
const { get, all, L } = k
const MINUTE = 60_000, SECOND = 1000
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 3, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const outOf = (id: string, wallet: string) => get<{ out: string | null }>('SELECT out FROM fair_runs WHERE game_id = ? AND wallet = ? ORDER BY rowid LIMIT 1', id, wallet)?.out
const reasons = (id: string) => k.view.fairView().doubts.filter((d) => d.game.id === id).flatMap((d) => d.reasons)

afterEach(() => { resetMachine(); vi.restoreAllMocks() })

/** A game with a ten minute contest and three players. A fourth has played behind them, because a short round needs three with a run that came out the same. */
async function three(more: Partial<Economy> = {}, c: Partial<Contest> = {}) {
  k.on()
  const who = [wallet(), wallet(), wallet()], behind = wallet()
  const g = await k.game(paying([ten(c)], more), { buyers: [...who, behind] })
  k.rounds.openRounds(g.id)
  const last = await k.open(g.id, behind); await last.run({ score: 1 }); await last.send()
  const pages = []
  for (const w of who) pages.push(await k.open(g.id, w))
  return { g, who, behind, pages }
}
/** Who has which place, and how far their coins are. */
const places = (id: string) => k.rewards(id).map((r) => [r.wallet, r.status])
/** To the moment at which the worker looks after the round. */
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }

describe('winners are played again before they are paid', () => {
  test('an honest contest is paid as fast as before', async () => {
    const { g, who, pages } = await three()
    for (const [i, p] of pages.entries()) {
      const r = await p.run({ score: 300 - i * 100 })
      expect(r).toMatchObject({ accepted: true, tape: { upTo: 1, have: [] } })
      expect(await p.send()).toBe(1)
      expect(p.ask).toBeNull()
    }
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id)).toMatchObject(who.map((w, i) => ({ wallet: w, rank: i + 1, status: 'paid' })))
    expect(all('SELECT state FROM fair_prizes WHERE game_id = ?', g.id)).toEqual([{ state: 'ok' }, { state: 'ok' }, { state: 'ok' }])
    await k.walletFits(g.id)
  })

  test('nothing is sent before the answer is there, and a run is checked ahead when its round is nearly over', async () => {
    const { g, pages } = await three()
    for (const p of pages) { await p.run({ score: 100 }); await p.send() }
    // Too early: somebody could still be better. But the machine has nothing else to do.
    expect(await k.check.checkTapes()).toContain('4 of 4 visits played again')
    expect(await k.check.checkTapes()).toBeNull()
    const end = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running'`, g.id)!.ends_at
    k.pass(end - 2 * MINUTE - Date.now())
    // All of them are known by the time the money is there.
    k.pass(2 * MINUTE + 11 * SECOND)
    await k.rounds.finishRounds(g.id)
    await k.treasury.payPending()
    expect(k.rewards(g.id).map((r) => r.status)).toEqual(['paid', 'paid', 'paid'])
  })

  test('a made-up score is found without playing it, and the others are paid at once', async () => {
    const { g, who, behind, pages } = await three()
    // The page says 9,000 and its tape says 90.
    await pages[0]!.run({ score: 9000, tape: { score: 90 } })
    await pages[1]!.run({ score: 200 })
    await pages[2]!.run({ score: 100 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    // Everybody behind moves up, and nothing is locked.
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(k.treasury.free(g.id, 'prizes').coin).toBe(L.pots(g.id).prizes.coin)
    expect(machine.batches.flat().reduce((n, x) => n + x, 0)).toBe(3)
    expect(reasons(g.id)).toEqual(['Run 1 ends with another score than the one that was sent in.'])
    await k.walletFits(g.id)
    // What the player reads, and everybody else.
    const state = await k.games.playerState(k.row(g.id), who[0]!)
    expect(state.coming).toEqual([])
    expect(state.back).toMatchObject([{ state: 'open', text: 'Ten minutes, place 1', line: expect.stringContaining('A person looks at it') }])
    expect(k.games.gameDetail(k.row(g.id)).results[0]).toMatchObject({ looked: 1, winners: [{ wallet: who[1], paid: true }, { wallet: who[2] }, { wallet: behind }] })
  })

  test.each([
    ['another score', () => { machine.say = (r) => (r.score === 300 ? 299 : r.score) }, 'Played again on our side it gave 299 points and not 300 points.'],
    ['a game that breaks', () => { machine.say = (r) => (r.score === 300 ? new Error('The page broke.') : r.score) }, 'The page broke.'],
  ])('%s takes no place after a second try', async (_, setup, reason) => {
    const { g, who, behind, pages } = await three()
    for (const [i, p] of pages.entries()) { await p.run({ score: 300 - i * 100 }); await p.send() }
    setup()
    toEnd(g.id)
    await k.work(g.id, 3)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(reasons(g.id)).toEqual([reason])
    expect(outOf(g.id, who[0]!)).toBe('other')
  })

  test('without a tape a round waits a minute for the page, and no longer', async () => {
    const { g, who, behind, pages } = await three()
    for (const [i, p] of pages.entries()) { await p.run({ score: 300 - i * 100 }); if (i) await p.send() }
    // The last minute of the round: we have wanted it for a while, so its place is free at once.
    toEnd(g.id)
    const took = await k.goes(g.id, 5, () => k.rewards(g.id).length > 0)
    expect(took).toBeLessThanOrEqual(80)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(reasons(g.id)).toEqual(['There is no tape of this run, so it could not be played again.'])
    // The tape comes after all. That tells the owner something, and it does not pay by itself.
    k.pass(HOUR)
    expect(await pages[0]!.send()).toBe(1)
    await k.work(g.id)
    expect(k.rewards(g.id).filter((r) => r.wallet === who[0])).toEqual([])
    expect(k.view.fairView().doubts.find((d) => d.wallet === who[0])).toMatchObject({ score: 300, ours: 300, came: 'same', tape: { runs: 1 } })
  })

  test('a page that sends its tape in that minute is paid like the others', async () => {
    const { g, pages } = await three()
    for (const p of pages) await p.run({ score: 100 })
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id)).toEqual([])
    k.pass(40 * SECOND)
    for (const p of pages) expect(await p.send()).toBe(1)
    await k.work(g.id)
    expect(k.rewards(g.id).map((x) => x.status)).toEqual(['paid', 'paid', 'paid'])
  })

  test('the third run of a visit is only played with the two before it', async () => {
    const { g, who, pages } = await three()
    await pages[0]!.run({ score: 5 })
    await pages[0]!.run({ score: 7 })
    const last = await pages[0]!.run({ score: 500 })
    expect(last.tape).toMatchObject({ upTo: 3, have: [] })
    expect(await pages[0]!.send()).toBe(3)
    for (const p of pages.slice(1)) { await p.run({ score: 100 }); await p.send() }
    toEnd(g.id)
    await k.work(g.id)
    expect(k.rewards(g.id)[0]).toMatchObject({ wallet: who[0], status: 'paid' })
    expect(all('SELECT nth, again FROM fair_runs WHERE visit = ? ORDER BY nth', pages[0]!.visit)).toEqual([1, 2, 3].map((nth) => ({ nth, again: 'same' })))
  })
})

describe('runs that do not count', () => {
  test('nobody played: no place, no coins, no rule, and one sentence why', async () => {
    k.on()
    const who = wallet()
    const g = await k.game({ ...paying([ten()]), rules: [rule({ id: 'fin', when: { on: 'end' }, then: [{ do: 'coins', coins: 500 }], limit: { times: 5, per: 'day' } })] }, { buyers: [who] })
    const p = await k.open(g.id, who)
    const idle = await p.run({ score: 900, seconds: 48, acts: [] }, { played: { acts: 0, minutes: 0, of: 1 } })
    expect(idle).toMatchObject({ accepted: false, reason: NOBODY_LINE })
    expect(all('SELECT * FROM rule_hits WHERE game_id = ? AND status = ?', g.id, 'counted')).toEqual([])
    expect(k.games.gameDetail(k.row(g.id)).contests[0]!.board).toEqual([])
    const real = await p.run({ score: 900, seconds: 48 })
    expect(real).toMatchObject({ accepted: true, rank: 1 })
  })

  test('a page that lies about it is found by its tape', async () => {
    const { g, who, behind, pages } = await three()
    await pages[0]!.run({ score: 900, seconds: 48, acts: [] }, { played: { acts: 40, minutes: 1, of: 1 } })
    await pages[0]!.send()
    for (const p of pages.slice(1)) { await p.run({ score: 100 }); await p.send() }
    toEnd(g.id)
    await k.work(g.id)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(reasons(g.id)).toEqual([NOBODY_LINE])
  })
})

describe('where chance starts', () => {
  test('is new in every run, and nobody knows it before that run', async () => {
    const { g, pages } = await three(), seen: (number | null)[] = []
    for (let i = 0; i < 3; i++) for (const p of pages) seen.push((await p.run({ score: 10 })).seed)
    expect(new Set(seen).size).toBe(9)
    expect(all('SELECT * FROM fair_seeds WHERE game_id = ? AND run_id IS NULL', g.id), 'none is there before somebody presses Play').toEqual([])
    // Whoever asks again, because the answer got lost, gets the same one.
    expect(pages[0]!.play()).toBe(pages[0]!.play())
  })
  test('nobody collects seeds and begins with the best', async () => {
    const { g, pages } = await three(), first = pages[0]!.play(), who = get<{ wallet: string }>('SELECT wallet FROM sessions WHERE id = ?', pages[0]!.sessionId)!.wallet
    const other = await k.open(g.id, who)
    other.play()
    await pages[0]!.run({ score: 900 }, { seed: first })
    expect(get('SELECT seed_ok FROM fair_runs ORDER BY rowid DESC LIMIT 1')).toEqual({ seed_ok: 0 })
    // Another player who presses Play takes nothing away.
    const mine = pages[1]!.play(); pages[2]!.play()
    await pages[1]!.run({ score: 900 }, { seed: mine })
    expect(get('SELECT seed_ok FROM fair_runs ORDER BY rowid DESC LIMIT 1')).toEqual({ seed_ok: 1 })
  })

  test.each([
    ['of their own', 12345], ['none at all', null],
  ])('a run with a seed %s takes no place', async (_, seed) => {
    const { g, who, behind, pages } = await three()
    await pages[0]!.run({ score: 900 }, { seed })
    for (const p of pages.slice(1)) await p.run({ score: 100 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(reasons(g.id)).toEqual(['It began without a seed of ours, for example because there was no connection.'])
  })

  test('a seed that was good is not good twice, and the player falls back to the run before', async () => {
    const { g, who, pages } = await three()
    const { seed: good } = await pages[0]!.run({ score: 100 })
    await pages[0]!.run({ score: 900 }, { seed: good })
    await pages[1]!.run({ score: 800 }); await pages[2]!.run({ score: 700 })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [who[0], 'paid']])
    // The rest of what the first place would have been is a question for the owner.
    expect(k.view.fairView().doubts.filter((d) => d.wallet === who[0])).toMatchObject([{ score: 900, text: 'Ten minutes, place 1' }])
  })

  test('copied presses are found, and the one who was first keeps the prize', async () => {
    const { g, who, behind, pages } = await three()
    const acts = Array.from({ length: 40 }, (_, i) => 400 + i * 450 + ((i * 7919) % 200))
    await pages[0]!.run({ score: 900, acts })
    await pages[1]!.run({ score: 900, acts: acts.map((a, i) => a + (i % 3) * 20) })
    await pages[2]!.run({ score: 900, acts: acts.map((a, i) => a + ((i * 104729) % 400)) })
    for (const p of pages) await p.send()
    toEnd(g.id)
    await k.work(g.id)
    expect(places(g.id)).toEqual([[who[0], 'paid'], [who[2], 'paid'], [behind, 'paid']])
    expect(outOf(g.id, who[1]!)).toBe('copy')
    expect(reasons(g.id)[0]).toContain('same moments as in an earlier run')
  })
})

describe('an event', () => {
  test('is paid from its own pot, and what is paid later comes from there as well', async () => {
    k.on()
    const who = [wallet(), wallet(), wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 20, events: 80 }) }) }, { buyers: who })
    const { addCup } = await import('../src/lib/server/creator') as unknown as { addCup?: (...a: unknown[]) => unknown }
    const { row } = k
    const e = event(1000, HOUR, { winners: 3 })
    if (addCup) await addCup(row(g.id), g.creator, e)
    else k.run(`INSERT INTO rounds(id, game_id, kind, rules, starts_at, ends_at, status, quote, coin, created_at) VALUES(?,?,'event',?,?,?,'waiting',?,'0',?)`, `event-${g.id}`, g.id, JSON.stringify(e), e.startsAt, e.endsAt, String(L.pots(g.id).events.quote / 2n), Date.now())
    k.pass(2000)
    await k.work(g.id)
    const pages = []
    for (const [i, w] of who.entries()) { const p = await k.open(g.id, w); pages.push(p); await p.run(i ? { score: 100 } : { score: 900, tape: { score: 1 } }); await p.send() }
    const before = L.pots(g.id).prizes
    toEnd(g.id)
    await k.work(g.id)
    expect(places(g.id)).toEqual([[who[1], 'paid'], [who[2], 'paid'], [who[3], 'paid']])
    const [d] = k.view.fairView().doubts.filter((x) => x.game.id === g.id), row0 = k.row(g.id), had = await k.chain().coinBalance(who[0]!, row0.mint!)
    expect(d).toMatchObject({ wallet: who[0], text: expect.stringContaining('place 1') })
    expect(d!.coins).toBeGreaterThan(0)
    await k.view.fairOrder({ do: 'pay', id: d!.id }, 'owner')
    await k.work(g.id, 2)
    const got = (await k.chain().coinBalance(who[0]!, row0.mint!)) - had
    expect(Number(got / 1_000_000n)).toBeGreaterThan(0)
    expect(Number(got / 1_000_000n)).toBeLessThanOrEqual(d!.coins)
    expect(k.rewards(g.id).filter((r) => r.wallet === who[0])).toMatchObject([{ status: 'paid', round: `${g.id}-e-p-${d!.id}` }])
    expect(L.pots(g.id).prizes).toEqual(before)
    expect(before.quote).toBeLessThan(5n * SOL)
    await k.walletFits(g.id)
  })
})
