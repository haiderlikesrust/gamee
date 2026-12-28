import { afterEach, expect, test, vi } from 'vitest'
import type { Economy, PotId } from '../src/lib/types'
import { mostShare, PAY_HOURS, SHORT, winnersAnHour, type Rhythm } from '../src/lib/limits'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, SOL, wallet } from './kit'

// Hundreds of steps in a random order, with a network that fails before and after it has done what it was asked.
// Whatever happens, no base unit may appear, disappear, be promised twice or be paid twice.

const k = await kit('money')
const { all, get, chain, ChainError, L, rounds, treasury, games } = k
const creator = await import('../src/lib/server/creator')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')
const { preparePurchase } = await import('../src/lib/server/shop')
const { demoCollect, demoEarned } = await import('../src/lib/server/chain/demo')
const { compareBooks } = await import('../src/lib/server/reconcile')

afterEach(() => { vi.restoreAllMocks() })

function random(seed: number) {
  let s = seed
  const next = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 }
  return { next, int: (from: number, to: number) => from + Math.floor(next() * (to - from + 1)), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]! }
}
type Random = ReturnType<typeof random>

/** Makes everything the treasury asks of the chain fail now and then: before it is done, after it is done, or with a clear no. */
function shaky(r: Random, on: { now: boolean }) {
  const c = chain()
  for (const step of ['buyback', 'burn', 'fundBuild', 'payReward', 'coinBalance', 'spendable', 'quote', 'solUsd'] as const) {
    const real = (c[step] as (...a: unknown[]) => Promise<unknown>).bind(c)
    vi.spyOn(c, step as 'burn').mockImplementation((async (...a: unknown[]) => {
      const luck = on.now ? r.next() : 1
      if (luck < 0.08) throw new Error('killed before')
      // The chain layer only says no to something it has not done yet: it looks up the id first.
      if (luck < 0.1 && !all(`SELECT 1 FROM kv WHERE key LIKE ?`, `%:${String(a.at(-1))}`).length) throw new ChainError('too_big', 'Not now.')
      const out = await real(...a)
      if (luck < 0.18) throw new Error('killed after')
      return out
    }) as never)
  }
}

const split = (r: Random, ids: PotId[]) => {
  const cuts = ids.map(() => r.pick([0, 0, 1, 7, 20, 33, 50]))
  const rest = 100 - cuts.reduce((a, b) => a + b, 0)
  if (rest < 0) return Object.fromEntries(ids.map((id, i) => [id, i ? 0 : 100]))
  cuts[r.int(0, ids.length - 1)]! += rest
  return Object.fromEntries(ids.map((id, i) => [id, cuts[i]!]))
}
const RHYTHMS: Rhythm[] = [{ every: 'minute', step: 10 }, { every: 'minute', step: 10 }, { every: 'minute', step: 30 }, { every: 'hour' }, { every: 'hour', step: 5 }, { every: 'day' }, { every: 'week' }]
/** A launch day: contests of minutes, coins from rules by the hour. */
const fastPlan = (r: Random) => {
  const contests = ['a', 'b', 'c', 'd'].slice(0, r.int(1, 4)).map((id) => { const often = r.pick(RHYTHMS); return contest({ id, name: id, ...often, share: r.pick([0.5, 2, mostShare(often)]), winners: r.pick([1, 3]), split: r.pick(['ladder', 'even']), measure: r.pick(['best', 'total']), sitOut: r.pick([0, 0, 3]) }) })
  return plan({ ...anyPlan(r), contests: winnersAnHour(contests) > SHORT.winnersAnHour ? contests.map((c) => ({ ...c, winners: 1 })) : contests, rulePay: { share: r.pick([5, 20]), minHold: 0, hours: r.pick(PAY_HOURS) } })
}
const anyPlan = (r: Random) => plan({
  fees: fees(split(r, ['prizes', 'events', 'build', 'burn'])), shop: split(r, ['prizes', 'events', 'burn']) as Economy['treasury']['shop'],
  contests: ['a', 'b', 'c'].slice(0, r.int(0, 3)).map((id, i) => contest({ id, name: id, every: i === 1 ? 'week' : 'day', share: r.pick([0.5, 3, 20]), winners: r.pick([1, 3, 50]), split: r.pick(['ladder', 'steep', 'even']), measure: r.pick(['best', 'total']), minHold: r.pick([0, 0, 10_000]), sitOut: r.pick([0, 0, 2]) })),
  rulePay: { share: r.pick([0, 5, 20]), minHold: r.pick([0, 1000]) },
  ...(r.next() < 0.5 && { buybacks: ['x', 'y', 'z'].slice(0, r.int(1, 3)).map((id) => ({ id, ...r.pick([{ on: 'minutes', every: 10 }, { on: 'minutes', every: 1440 }, { on: 'volume', every: 10 }, { on: 'cap', every: 500 }, { on: 'runs', every: 1 }, { on: 'players', every: 2 }] as const), share: r.pick([1, 50, 100]) })) }),
})

test.each([[1, false], [2, false], [3, false], [4, false], [5, true], [6, true], [7, true], [8, true]])('nothing is lost and nothing is paid twice, however the work is cut off (%i, minutes and hours: %s)', { timeout: 60_000 }, async (seed, fast) => {
  const r = random(seed * 7919), planNow = fast ? fastPlan : anyPlan
  const players = Array.from({ length: 6 }, wallet)
  const item = { id: 'hat', name: 'Hat', description: '', price: 500, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }
  const rules = [rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 40_000 }], limit: { times: 5, per: fast ? 'hour' : 'day' } })]
  const g = await k.game({ items: [item], rules, treasury: planNow(r) }, { buyers: players })
  const quiet = { now: false }
  shaky(r, quiet)
  let failures = 0
  const flaky = async (fn: () => Promise<unknown>) => { quiet.now = true; await fn().catch(() => failures++); quiet.now = false }
  const row = () => k.row(g.id)
  const events: string[] = []

  const steps: (() => Promise<unknown> | unknown)[] = [
    () => k.trade(g.id, r.pick(players), 'buy', BigInt(r.int(1, 900)) * SOL / 1000n),
    async () => { const w = r.pick(players); const has = await chain().coinBalance(w, row().mint!); if (has > 10n) await k.trade(g.id, w, 'sell', has / BigInt(r.int(2, 9))) },
    async () => { await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true }) },
    // Others trade a lot, and sometimes a stranger makes pump.fun pay the fees out before we ask for them.
    () => { demoEarned(row().mint!, BigInt(r.int(1, 60)) * 1_000_000n) },
    () => { demoEarned(row().mint!, BigInt(r.int(1, 60)) * 1_000_000n); demoCollect(row().mint!) },
    async () => {
      const w = r.pick(players)
      if ((await chain().coinBalance(w, row().mint!)) < 500_000_000n) return
      const { signable } = await preparePurchase(row(), w, 'hat')
      await k.launch.settleIntent(signable.intent, `demo:${signable.intent}`, w)
    },
    () => creator.updateEconomy(row(), g.creator, { ...games.economyOf(row()), treasury: planNow(r) }),
    () => { for (const w of players) if (r.next() < 0.6) k.played(g.id, w, r.int(1, 5000), { event: rounds.activeEvent(g.id)?.id }) },
    async () => { const w = r.pick([...players, g.creator]); noticed(row(), w, await standingOf(row(), w), { on: 'end', run: `x${r.next()}`, lasted: 60_000 }) },
    () => { try { events.push(creator.planEvent(row(), g.creator, fast ? event(r.int(10, 200) * 60_000, r.int(10, 200) * 60_000, { share: r.pick([1, 5, 20]), winners: r.pick([1, 5]) }) : event(r.int(1, 30) * HOUR, r.int(1, 20) * HOUR, { share: r.pick([1, 25, 50]), winners: r.pick([1, 5]) })).id) } catch { /* two at once are refused */ } },
    () => { const id = r.pick(events); if (id) try { creator.callOffEvent(row(), g.creator, id) } catch { /* it has started */ } },
    () => k.pass(fast ? r.int(1, 1500) * 6000 : r.int(10, 14 * 60) * 60_000),
    () => flaky(() => rounds.finishRounds(g.id)), () => flaky(() => rounds.finishRounds(g.id)),
    () => flaky(() => treasury.workPots(g.id)), () => flaky(() => treasury.workPots(g.id)),
    () => flaky(() => treasury.payPending()),
  ]
  // The site logs what fails, and here that is on purpose.
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (let i = 0; i < 420; i++) { await r.pick(steps)(); await k.balanced(g.id) }

  // The network is back. Everything that was left open is finished, and then the wallet agrees with the books to the last unit.
  for (let i = 0; i < 4; i++) { k.pass(8 * DAY); await rounds.finishRounds(g.id); await treasury.workPots(g.id); await treasury.payPending() }
  await compareBooks(g.id)
  await k.walletFits(g.id)
  expect(failures).toBeGreaterThan(5)
  expect(all(`SELECT 1 FROM moves WHERE game_id = ?`, g.id)).toEqual([])
  expect(all(`SELECT 1 FROM rounds WHERE game_id = ? AND status = 'paying'`, g.id)).toEqual([])
  // Contests of minutes were really played, and none of them was given away for nobody.
  if (fast) expect(all(`SELECT 1 FROM rounds WHERE game_id = ? AND kind = 'contest' AND ends_at - starts_at < ? AND took_quote <> '0'`, g.id, DAY).length).toBeGreaterThan(1)
  for (const pot of ['prizes', 'events'] as const) expect(treasury.free(g.id, pot)).toEqual(L.pots(g.id)[pot])

  // One payment per winner, ever: as many transfers on the chain as rewards, each with the amount that was booked.
  const paid = all<{ id: string; coin: string; status: string; wallet: string }>('SELECT * FROM rewards WHERE game_id = ?', g.id)
  expect(paid.length).toBeGreaterThan(5)
  expect(paid.every((p) => p.status === 'paid' && p.wallet !== g.creator && p.wallet !== row().treasury)).toBe(true)
  const sent = all<{ key: string; value: string }>(`SELECT key, value FROM kv WHERE key LIKE ?`, `reward:${g.id}-%`)
  expect(new Map(sent.map((s) => [s.key.slice(7), (JSON.parse(s.value) as { coin: string }).coin]))).toEqual(new Map(paid.map((p) => [p.id, p.coin])))
  expect(L.done(g.id).prizes).toBe(paid.reduce((a, p) => a + BigInt(p.coin), 0n))
  for (const kind of ['buyback', 'burn', 'build']) {
    const [{ onChain }, { booked }] = [
      get<{ onChain: number }>(`SELECT COUNT(*) onChain FROM kv WHERE key LIKE ? AND value LIKE ?`, `${kind}:%`, '%signature%')!,
      get<{ booked: number }>(`SELECT COUNT(*) booked FROM ledger WHERE kind = ? AND account = 'treasury'`, kind)!,
    ]
    expect([kind, onChain]).toEqual([kind, booked])
  }
})
