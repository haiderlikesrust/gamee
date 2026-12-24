import { describe, expect, it } from 'vitest'
import type { GameRule } from '../src/lib/bridge'
import { capped, clockFits, HOLD, leastHeld, mostFor, neededFor, playedOnTape, sameCourse, SIGNS, signsOf, somebodyPlayed, tapeLie, waits, type Finish, type Truth } from '../src/lib/fair'
import { cameOut } from '../src/lib/server/ai/again'
import type { Told, ToldRun } from '../src/lib/tape-tell'
import type { Item, Tier } from '../src/lib/types'

const MIN = 60_000, DAY = 86_400_000, now = Date.UTC(2026, 11, 23)

describe('a run in which somebody played', () => {
  it.each([
    ['nobody for 48 seconds, the run our attackers were paid for', { acts: 0, minutes: 0, of: 1 }, false],
    ['the press that starts the run, and nothing after it', { acts: 1, minutes: 1, of: 1 }, false],
    ['a run of a few seconds with three jumps', { acts: 3, minutes: 1, of: 1 }, true],
    ['a slow puzzle: a move every two minutes, for twenty minutes', { acts: 10, minutes: 10, of: 20 }, true],
    ['somebody with one switch, a press every ten seconds', { acts: 60, minutes: 10, of: 10 }, true],
    ['three presses, then an hour away', { acts: 3, minutes: 1, of: 60 }, false],
  ])('%s', (_, played, ok) => expect(somebodyPlayed(played)).toBe(ok))

  it('is counted from the tape between the seed and the end', () => {
    const r: ToldRun = { score: 5, seconds: 100, seed: 3, seedAt: 10_000, end: 130_000, course: [], acts: [500, 9000, 11_000, 12_000, 75_000], presses: [], slow: [], bytes: [0, 0], seals: [], luck: [] }
    expect(playedOnTape(r)).toEqual({ acts: 3, minutes: 2, of: 2 })
  })
})

describe('coins that are held', () => {
  const s = [{ at: 100, amount: 50n }, { at: 200, amount: 20n }, { at: 300, amount: 90n }]
  it('counts the smallest amount of the whole time', () => {
    expect(leastHeld(s, 150, 400)).toBe(20n)
    expect(leastHeld(s, 250, 400)).toBe(20n)
    expect(leastHeld(s, 300, 400)).toBe(90n)
    expect(leastHeld([...s].reverse(), 100, 150)).toBe(50n)
  })
  it('counts nothing for a time nobody has seen', () => {
    expect(leastHeld(s, 50, 400)).toBe(0n)
    expect(leastHeld([], 0, 10)).toBe(0n)
  })
  it('lets the same coins serve one wallet only', () => {
    // Ten thousand coins go from A to B after the run of A. Both show them once, and only B has them at the payment.
    const a = [{ at: 0, amount: 10_000n }, { at: 60, amount: 0n }], b = [{ at: 0, amount: 0n }, { at: 60, amount: 10_000n }]
    expect(leastHeld(a, 10, 100)).toBe(0n)
    expect(leastHeld(b, 20, 100)).toBe(0n)
    expect(leastHeld(b, 70, 100)).toBe(10_000n)
  })
  it('needs more for a larger prize', () => {
    expect(neededFor(1_000_000n)).toBe(50_000n)
    expect(neededFor(1n)).toBe(1n)
    expect(neededFor(0n)).toBe(0n)
    for (const p of [1n, 19n, 20n, 21n, 123_456_789n]) { expect(mostFor(neededFor(p))).toBeGreaterThanOrEqual(p); expect(mostFor(neededFor(p) - 1n)).toBeLessThan(p) }
    expect(mostFor(-5n)).toBe(0n)
  })
})

describe('prizes under the wall', () => {
  const ladder = Array.from({ length: 10 }, (_, i) => 1_000_000_000n / BigInt(i + 1)), all = ladder.reduce((a, b) => a + b, 0n)
  it('stay as they are when everybody holds enough', () => expect(capped(ladder, ladder)).toEqual(ladder))
  it('give what is above to the others, in proportion', () => {
    const paid = capped([600n, 300n, 100n], [100n, 10_000n, 10_000n])
    expect(paid).toEqual([100n, 675n, 225n])
  })
  it('keep in the pot what nobody may get', () => expect(capped([600n, 300n], [10n, 20n])).toEqual([10n, 20n]))
  it('take a changed browser with ten wallets and coins for cents down to twenty times that', () => {
    const worth = 15_000n, paid = capped(ladder, ladder.map(() => mostFor(worth)))
    expect(paid.reduce((a, b) => a + b, 0n)).toBe(10n * worth * HOLD.times)
  })
  it('never pay more than the prize, nor more than one may get, whatever the numbers', () => {
    let n = 9
    const dice = (most: number) => { n = (n * 1103515245 + 12345) % 2147483648; return BigInt(n % most) }
    for (let i = 0; i < 2000; i++) {
      const parts = Array.from({ length: 1 + (i % 10) }, () => dice(1e9)), most = parts.map(() => dice(i % 2 ? 1e9 : 1e7)), paid = capped(parts, most)
      expect(paid.reduce((a, b) => a + b, 0n)).toBeLessThanOrEqual(parts.reduce((a, b) => a + b, 0n))
      paid.forEach((p, k) => { expect(p >= 0n && p <= most[k]!).toBe(true) })
    }
    expect(all).toBeGreaterThan(0n)
    expect(capped([], [])).toEqual([])
    expect(capped([0n, 5n], [5n, 5n])).toEqual([0n, 5n])
  })
})

describe('winners somebody looks at first', () => {
  const f = (o: Partial<Finish> = {}): Finish => ({ wallet: 'A', score: 1000, limit: 50_000, again: 'same', course: [], since: now - 90 * DAY, connection: 'c1', paidFrom: null, ...o })
  const other = f({ wallet: 'B', connection: 'c2' }), ids = (a: Finish, o = [other]) => signsOf(a, o, now).map((s) => s.id)
  it('pays an ordinary winner at once', () => { expect(ids(f())).toEqual([]); expect(waits([])).toBe(false) })
  it('pays a new player at once, and a pair at home too', () => {
    const fresh = signsOf(f({ since: now - 5 * MIN }), [other], now), home = signsOf(f({ connection: 'c2' }), [other], now)
    expect(fresh.map((s) => s.id)).toEqual(['new']); expect(waits(fresh)).toBe(false)
    expect(home.map((s) => s.id)).toEqual(['connection']); expect(waits(home)).toBe(false)
  })
  it('waits when two weak signs meet', () => expect(waits(signsOf(f({ since: now, connection: 'c2' }), [other], now))).toBe(true))
  it('sees wallets that were paid from one source, or by each other', () => {
    expect(ids(f({ paidFrom: 'S' }), [f({ wallet: 'B', connection: null, paidFrom: 'S' })])).toEqual(['source'])
    expect(ids(f({ paidFrom: 'B' }))).toEqual(['source'])
    expect(ids(f({ paidFrom: null }), [f({ wallet: 'B', connection: null })])).toEqual([])
  })
  it('waits for one strong sign', () => {
    for (const a of [f({ again: 'other' }), f({ again: 'none' })]) expect(waits(signsOf(a, [other], now))).toBe(true)
    expect(ids(f({ again: 'other', score: 50_000 }))).toEqual(['again', 'limit'])
  })
  it('believes a very high score that came out again', () => expect(ids(f({ score: 50_000 }))).toEqual([]))
  it('does not compare a wallet with itself', () => expect(ids(f(), [f()])).toEqual([]))
  it('knows a copied run, and does not take short or flat runs for one', () => {
    const c = [10, 25, 60, 90, 140, 200, 260]
    expect(sameCourse(c, [...c])).toBe(true)
    expect(sameCourse(c, [...c, 300, 400])).toBe(true)
    expect(sameCourse(c, c.map((v) => v + 1))).toBe(false)
    expect(sameCourse([0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0])).toBe(false)
    expect(sameCourse(c.slice(0, SIGNS.marks - 1), c)).toBe(false)
    expect(ids(f({ again: 'none', course: c }), [f({ wallet: 'B', connection: null, course: c })])).toEqual(['untaped', 'copy'])
  })
  it('reads what a replay says', () => {
    const a = { ok: true as const, runs: [{ score: 5, said: 5, apart: null, rules: {}, used: {} }, { score: 5, said: 9, apart: 3, rules: {}, used: {} }], ms: 1 }
    expect([cameOut(a, 0), cameOut(a, 1), cameOut(a, 2), cameOut({ ok: false, why: 'x' }, 0)]).toEqual(['same', 'other', 'other', 'other'])
  })
})

describe('a tape against what the server knows', () => {
  const perks = { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] }
  const tier: Tier = { id: 'player', name: 'Player', minHold: 0, perks }, item = { id: 'boots', name: 'Boots', description: '', price: 5, kind: 'unlock', effect: { key: 'speed', value: 1.1 } } as Item
  const rule: GameRule = { id: 'r', when: { on: 'seconds', seconds: 5 } as GameRule['when'], then: [{ do: 'points', points: 5 }], times: 1, report: false }
  const player = { balance: 10, tier, groups: [], badges: [], inventory: { boots: 1 } }
  const truth: Truth = { runs: [{ seed: 7, score: 100, tookMs: 61_000 }], items: [item], tiers: [tier], rules: [rule], had: [tier], groups: [], badges: [], balance: 10, owned: { boots: 1 }, packs: 0 }
  const init = { t: 'init', v: 1, symbol: 'X', player, items: [item], tiers: [tier], muted: false, practice: false, spots: [], rules: [rule] }
  const told = (page: Record<string, unknown>[] = [], run: Partial<Told['runs'][0]> = {}): Told => ({ head: {} as Told['head'], work: 1, runs: [{ score: 100, seconds: 58, seed: 7, seedAt: 1000, end: 61_000, course: [], acts: [], presses: [], slow: [], bytes: [0, 0], seals: [], luck: [], ...run }], page: [init, ...page].map((m) => ({ at: 0, m })) })
  it('fits an honest visit', () => expect(tapeLie(told([{ t: 'player', player }, { t: 'bought', itemId: 'boots' }, { t: 'pause' }, { t: 'given', ruleId: 'r', text: 'Well done' }]), truth)).toBeNull())
  it('finds a game that was slowed down', () => {
    expect(clockFits(60_000, 61_500)).toBe(true)
    expect(clockFits(600_000, 612_000)).toBe(true)
    expect(clockFits(60_000, 74_000)).toBe(true)
    expect(clockFits(60_000, 90_000)).toBe(false)
    expect(clockFits(90_000, 60_000)).toBe(false)
    expect(tapeLie(told([], { end: 31_000 }), truth)).toMatch(/30 seconds on the tape and 61/)
  })
  it('finds another seed, another score, a missing run', () => {
    expect(tapeLie(told([], { seed: 8 }), truth)).toMatch(/seed/)
    expect(tapeLie(told([], { score: 101 }), truth)).toMatch(/score/)
    expect(tapeLie({ ...told(), runs: [] }, truth)).toMatch(/0 runs/)
  })
  it.each([
    ['a tier with better perks under a real name', { t: 'player', player: { ...player, tier: { ...tier, perks: { ...perks, scoreMultiplier: 5 } } } }],
    ['no tier at all', { t: 'player', player: { ...player, tier: null } }],
    ['more of an item than was ever bought', { t: 'player', player: { ...player, inventory: { boots: 2 } } }],
    ['an item nobody sells', { t: 'player', player: { ...player, inventory: { rocket: 1 } } }],
    ['a trick with the inventory', { t: 'player', player: { ...player, inventory: { boots: 'many' } } }],
    ['more coins than were held', { t: 'player', player: { ...player, balance: 1e9 } }],
    ['a foreign group', { t: 'player', player: { ...player, groups: ['vip'] } }],
    ['an invented rule', { t: 'rules', rules: [{ ...rule, then: [{ do: 'points', points: 5000 }] }] }],
    ['a purchase that never was', { t: 'bought', itemId: 'rocket' }],
    ['a pack that never was', { t: 'packOpened', card: { name: 'x', rarity: 'y' } }],
    ['the message only a playtest sends', { t: 'try', ruleId: 'r' }],
    ['something unknown', { t: 'win' }],
    ['code in a text', { t: 'given', ruleId: 'r', text: '<img src=x onerror=alert(1)>' }],
    ['a second beginning', init],
  ])('finds %s', (_, m) => expect(tapeLie(told([m]), truth)).toBeTruthy())
  it('finds a changed shop, and a visit without a beginning', () => {
    const t = told()
    expect(tapeLie({ ...t, page: [{ at: 0, m: { ...init, items: [{ ...item, effect: { key: 'speed', value: 9 } }] } }] }, truth)).toMatch(/shop/)
    expect(tapeLie({ ...t, page: [] }, truth)).toMatch(/begin/)
  })
})
