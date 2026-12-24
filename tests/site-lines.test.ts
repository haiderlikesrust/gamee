import { describe, expect, test } from 'vitest'
import { ticks } from '../src/components/game/chart-math'
import { neverFills, placeLine, spanLine, twistLine } from '../src/components/game/contest-lines'
import { goalsOf, priceIn } from '../src/components/game/prices'
import { needsAi, next, OPTIONS, PARTS, pieces, put, ruleAt, SAMPLE_TERMS, type Picked } from '../src/components/rule-options'
import { blankEconomy, describeRule } from '../src/lib/rules'
import { BOARD_ROWS, type ContestView, type GameDetail, type PlayerState, type ShopItem } from '../src/lib/types'
import { contest, tier } from './kit'

// The sentences and numbers that pages work out in the browser.

const HOUR = 3_600_000

describe('the lines of the grid', () => {
  test.each([[1960, 2100], [0, 0.00042], [9_000, 1_250_000], [2003, 2083]])('the grid from %s to %s has a few round lines inside it', (lo, hi) => {
    const lines = ticks(lo, hi)
    expect(lines.length).toBeGreaterThanOrEqual(1)
    expect(lines.length).toBeLessThanOrEqual(4)
    expect(lines.every((v) => v >= lo && v <= hi)).toBe(true)
  })
  test('no height, no grid', () => { expect(ticks(5, 5)).toEqual([]) })
})

describe('the rule that can be tapped', () => {
  const start: Picked = { when: 0, who: 1, then: 0, limit: 0 }

  test('any option can be chosen from anywhere, and what stands there is always a rule that could be saved', () => {
    const seen = new Set<string>()
    const walk = (p: Picked) => {
      const key = JSON.stringify(PARTS.map((k) => p[k]))
      if (seen.has(key)) return
      seen.add(key)
      expect(ruleAt(p)).not.toBeNull()
      for (const part of PARTS) for (let i = 0; i < OPTIONS[part].length; i++) {
        const q = put(p, part, i)
        expect([part, q[part]]).toEqual([part, i])
        walk(q)
      }
    }
    walk(start)
    expect(seen.size).toBeGreaterThan(100)
  })
  test('the pieces read as the same sentence as on the page of a game', () => {
    let p = start
    for (let i = 0; i < 40; i++) {
      const r = ruleAt(p)!
      const said = pieces(r)
      expect(PARTS.map((k) => said[k]).join(' ')).toBe(describeRule(r, SAMPLE_TERMS))
      p = next(p, PARTS[i % PARTS.length]!)
    }
  })
  test('a limit of once a run makes every 10th time the 10th time', () => {
    const r = { id: 'r', on: true, when: { on: 'moment' as const, key: 'gone', nth: 10 }, who: {}, then: [{ do: 'points' as const, points: 5 }], limit: { times: 1, per: 'run' as const } }
    expect(describeRule(r, SAMPLE_TERMS)).toBe('The 10th time in a run that gone, the player gets 5 points, once a run.')
    expect(describeRule({ ...r, limit: { times: 3, per: 'run' } }, SAMPLE_TERMS)).toBe('Every 10th time in a run that gone, the player gets 5 points, up to 3 times a run.')
  })
  test('only words of the creator wait for the AI', () => {
    expect(needsAi(ruleAt(start)!)).toBe(false)
    expect(needsAi(ruleAt(put(start, 'when', OPTIONS.when.findIndex((w) => w.on === 'words')))!)).toBe(true)
  })
})

describe('what a contest says to one player', () => {
  const game = { creator: 'maker', symbol: 'RAIN', pool: { priceUsd: 1 } as GameDetail['pool'] }
  const row = (wallet: string) => ({ wallet, score: 10, tier: 'Everyone', ts: 0 })
  const view = (c: Partial<ContestView> = {}): ContestView => ({ ...contest({ winners: 2, minHold: 1000 }), line: '', twist: null, state: 'running', startsAt: 0, endsAt: 1, prizeUsd: 5, board: ['ann', 'bob', 'cat'].map(row), ...c })

  test('the place, and whether it wins', () => {
    expect(placeLine(view(), game, 'bob', 5000)).toBe('You are in place 2. That wins if it stays so.')
    expect(placeLine(view(), game, 'cat', 5000)).toBe('You are in place 3. The first 2 win.')
    expect(placeLine(view(), game, 'dan', 5000)).toBe('You are not on this board yet.')
    // Somebody in place 27 did play.
    expect(placeLine(view({ board: Array.from({ length: BOARD_ROWS }, (_, i) => row(`p${i}`)) }), game, 'dan', 5000)).toBe('You are not among the first 20 yet.')
  })
  test('what is still missing', () => {
    expect(placeLine(view(), game, 'ann', 400)).toContain('To win you need 600 more RAIN in your wallet.')
    expect(placeLine(view(), game, null, null)).toContain('Connect a wallet')
    // A balance that has not loaded is not a balance of nothing.
    expect(placeLine(view(), game, 'ann', null)).not.toContain('more RAIN')
    expect(placeLine(view(), game, 'maker', 99_999)).toBe('The wallet that launched the game cannot win.')
  })
  test('a pot that trades do not fill is not said to fill', () => {
    const plan = (prizes: number, shop = 0) => ({ ...blankEconomy().treasury, fees: { prizes, events: 100 - prizes, build: 0, burn: 0 }, shop: { prizes: shop, events: 100 - shop, burn: 0 }, contests: [] })
    expect([neverFills(view({ prizeUsd: 0 }), plan(0)), neverFills(view({ prizeUsd: 0 }), plan(50)), neverFills(view({ prizeUsd: 0 }), plan(0, 50)), neverFills(view({ prizeUsd: 3 }), plan(0)), neverFills(view({ prizeUsd: 0, every: 'event' }), plan(0))]).toEqual([true, false, false, false, false])
    // Half of a shop that sells nothing is nothing.
    expect([neverFills(view({ prizeUsd: 0 }), plan(0, 50), false), neverFills(view({ prizeUsd: 0 }), plan(50), false)]).toEqual([true, false])
  })
  test('when it is on, with the date, because an event can be weeks away', () => {
    const at = new Date(2026, 11, 26, 18).getTime()
    expect(spanLine(at, at + 3 * HOUR)).toBe('Saturday 26 December at 18:00 to 21:00')
    expect(spanLine(at, at + 20 * HOUR)).toBe('Saturday 26 December at 18:00 to Sunday 27 December at 14:00')
  })
  test('what is different while an event is on', () => {
    const dials: GameDetail['dials'] = [{ key: 'gravity', label: 'Gravity', hint: '', min: 0, max: 2, step: 0.1, start: 1 }]
    expect(twistLine(view({ twist: { dials: { gravity: 0.5, gone: 3 }, look: { time: 'night', weather: 'fog' } } }), dials)).toBe('Played at night and in fog. Gravity: 0.5 instead of 1.')
    // Compared with how the creator has set the game, and not with how it once came.
    const twist = { dials: { gravity: 0.5 }, look: { time: 'night' as const } }
    expect(twistLine(view({ twist }), dials, { dials: { gravity: 1.8 }, look: { time: 'dusk' } })).toBe('Played at night. Gravity: 0.5 instead of 1.8.')
    expect(twistLine(view({ twist }), dials, { dials: { gravity: 0.5 }, look: { time: 'night' } })).toBeNull()
    expect(twistLine(view({ twist: { dials: {}, look: {} } }), dials)).toBeNull()
    expect(twistLine(view(), dials)).toBeNull()
  })
})

describe('what the next coins are good for', () => {
  const [everyone, keeper, elder] = [tier('everyone', 0), tier('keeper', 1000), tier('elder', 50_000, { discount: 20 })] as const
  const item = (id: string, price: number, more: Partial<ShopItem> = {}): ShopItem => ({ id, name: id, description: '', price, kind: 'cosmetic', effect: { key: 'skin', value: 1 }, left: null, closed: null, ...more })
  const game = { symbol: 'RAIN', moments: [], economy: { ...blankEconomy(), tiers: [everyone, keeper, elder] }, shop: [item('coat', 300), item('hat', 101), item('boots', 200, { tier: 'keeper' }), item('old', 1, { closed: 'Sold out' })] } as unknown as GameDetail
  const player = (balance: number, t = everyone, inventory: Record<string, number> = {}): PlayerState => ({ wallet: 'ann', balance, tier: t, groups: [], badges: [], inventory, rules: {}, coming: [] })
  const names = (p: PlayerState | null) => goalsOf(game, p).map((g) => [g.name, Number(g.coins) / 1e6])

  test('a visitor sees the next tiers and the cheapest thing', () => {
    expect(names(null)).toEqual([['Keeper', 1000], ['Elder', 50_000], ['hat', 101]])
  })
  test('what is locked, owned or closed is left out, and a tier counts from the balance', () => {
    expect(names(player(1200, keeper, { hat: 1 }))).toEqual([['Elder', 48_800], ['boots', 200], ['coat', 300]])
  })
  test('the price is the same as in the shop, with the discount of the tier', () => {
    expect(names(player(60_000, elder))).toEqual([['hat', 80.8], ['boots', 160], ['coat', 240]])
    expect(priceIn({ price: 101 }, elder)).toBe(80_800_000n)
    expect(priceIn({ price: 101 }, undefined)).toBe(101_000_000n)
  })
})
