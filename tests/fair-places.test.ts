import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Contest, Economy } from '../src/lib/types'
import { fairKit, machine, playAgainHere, resetMachine } from './fair-kit'
import { contest, fees, plan, wallet } from './kit'

// A place that pays belongs to a run that came out the same. Whoever has none stands in nobody's way.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))

const k = await fairKit('places')
const { get, all, L } = k
const SECOND = 1000
const ten = (c: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 5, ...c })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
/** To the moment at which the worker looks after the round. */
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' ORDER BY ends_at LIMIT 1`, id)!; k.pass(r.ends_at + 11 * SECOND - Date.now()) }
const paid = (id: string) => k.rewards(id).filter((r) => r.status === 'paid').map((r) => r.wallet)

afterEach(() => { resetMachine(); vi.restoreAllMocks() })

describe('made-up scores hold no place', () => {
  test('five free wallets with nothing to show: the honest player on rank 8 gets the first place', async () => {
    k.on()
    const honest = Array.from({ length: 3 }, wallet), fakes = Array.from({ length: 7 }, wallet)
    const g = await k.game(paying([ten()]), { buyers: honest })
    k.rounds.openRounds(g.id)
    for (const w of fakes) { const p = await k.open(g.id, w); await p.run({ score: 9000 }) }
    for (const [i, w] of honest.entries()) { const p = await k.open(g.id, w); await p.run({ score: 300 - i }); await p.send() }
    expect(k.games.gameDetail(k.row(g.id)).contests[0]!.board.map((s) => s.wallet).indexOf(honest[0]!)).toBe(7)
    toEnd(g.id)
    const took = await k.goes(g.id, 10, () => paid(g.id).length === 3)
    expect(paid(g.id)).toEqual(honest)
    expect(k.rewards(g.id).map((r) => r.rank)).toEqual([1, 2, 3])
    // Some minutes, and not seven days.
    expect(took).toBeLessThanOrEqual(120)
    // Nothing is locked for the others.
    expect(all(`SELECT 1 FROM rewards WHERE game_id = ? AND status = 'pending'`, g.id)).toEqual([])
    await k.walletFits(g.id)
  })

  test('the same with tapes that do not come out the same', async () => {
    k.on()
    const honest = Array.from({ length: 3 }, wallet), fakes = Array.from({ length: 7 }, wallet)
    const g = await k.game(paying([ten()]), { buyers: honest })
    k.rounds.openRounds(g.id)
    machine.say = (r) => (r.score === 9000 ? 12 : r.score)
    for (const w of fakes) { const p = await k.open(g.id, w); await p.run({ score: 9000 }); await p.send() }
    for (const [i, w] of honest.entries()) { const p = await k.open(g.id, w); await p.run({ score: 300 - i }); await p.send() }
    toEnd(g.id)
    await k.goes(g.id, 5, () => paid(g.id).length === 3)
    expect(paid(g.id)).toEqual(honest)
    expect(L.pots(g.id).prizes.coin).toBe(k.treasury.free(g.id, 'prizes').coin)
    await k.walletFits(g.id)
  })

  test('the prize that is shown before the end, while its runs are played again, and after it, is the one that is paid', async () => {
    k.on()
    const honest = Array.from({ length: 3 }, wallet)
    const g = await k.game(paying([ten({ winners: 3 })]), { buyers: honest })
    k.rounds.openRounds(g.id)
    for (let i = 0; i < 2; i++) { const p = await k.open(g.id, wallet()); await p.run({ score: 9000 }) }
    for (const [i, w] of honest.entries()) { const p = await k.open(g.id, w); await p.run({ score: 300 - i }); await p.send() }
    const detail = () => k.games.gameDetail(k.row(g.id)), price = detail().pool.priceUsd, before = detail().contests[0]!.prizeUsd
    const coming = async () => (await Promise.all(honest.map(async (w) => (await k.games.playerState(k.row(g.id), w)).coming.filter((c) => c.text.includes('Ten minutes')).reduce((n, c) => n + c.coins, 0))))
    toEnd(g.id)
    const seen: number[][] = []
    await k.goes(g.id, 10, async () => { const c = await coming(); if (!paid(g.id).length) seen.push(c); return paid(g.id).length === 3 })
    const got = honest.map((w) => k.rewards(g.id).filter((r) => r.wallet === w).reduce((n, r) => n + Number(BigInt(r.coin) / 1_000_000n), 0)), sum = got.reduce((a, b) => a + b)
    // The coins are bought, and what that costs is not in the number before.
    expect(sum * price).toBeGreaterThan(before * 0.97)
    expect(sum * price).toBeLessThan(before * 1.03)
    // While two made-up scores stood above him the first one read the prize of place 3, and that is what place 3 got. Nobody read more than they got.
    expect(seen.length).toBeGreaterThan(5)
    for (const [first, ...others] of seen) { expect(Math.abs(first! - got[2]!) / got[2]!).toBeLessThan(0.01); expect(others).toEqual([0, 0]) }
    expect(got[0]).toBeGreaterThan(got[2]! * 2.9)
    expect(await coming()).toEqual([0, 0, 0])
  })
})
