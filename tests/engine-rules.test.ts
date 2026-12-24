import { describe, expect, test } from 'vitest'
import { Boosts, readSetup, Rulebook, ruleList, Score, withSetup, type Happening } from '../games/engine/rules'
import { gameRule, practiceRules, widestScore, type GameRule } from '../src/lib/bridge'
import { manifestSchema, ruleSchema, type Manifest, type Rule } from '../src/lib/types'

// The part of the engine that carries out the creator's rules, without a screen.

const rule = (r: object) => gameRule(ruleSchema.parse({ id: 'r', then: [{ do: 'points', points: 10 }], ...r }) as Rule)
function play(...rules: GameRule[]) {
  const did: string[] = [], hows: Happening[] = [], told: string[] = []
  const book = new Rulebook({ act: (r, t, how) => { did.push(`${r.id}:${t.do}`); hows.push(how) }, report: (id) => told.push(id) })
  book.set(rules)
  return { book, did, hows, told }
}

describe('when a rule happens', () => {
  test('a moment, only every nth time, as often as the limit says', () => {
    const { book, did, hows } = play(rule({ when: { on: 'moment', key: 'headshot', nth: 3 }, limit: { times: 2, per: 'run' } }))
    book.start()
    for (let i = 1; i <= 12; i++) { book.moment('headshot', i); book.moment('other') }
    expect(did).toEqual(['r:points', 'r:points'])
    expect(hows.map((h) => h.value)).toEqual([3, 6])
    book.start()
    for (let i = 0; i < 3; i++) book.moment('headshot')
    expect(did).toHaveLength(3)
  })
  test('nothing happens outside a run', () => {
    const { book, did } = play(rule({ when: { on: 'moment', key: 'a' } }), rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'say', text: 'Bye' }] }))
    book.moment('a'); book.end()
    expect(did).toEqual([])
    book.start(); book.end(); book.end(); book.moment('a')
    expect(did).toEqual(['end:say'])
  })
  test('a score and a time are crossed once per run', () => {
    const { book, did } = play(rule({ id: 's', when: { on: 'score', points: 100 }, limit: { times: 5, per: 'run' } }), rule({ id: 't', when: { on: 'seconds', seconds: 30 } }))
    book.start(); book.step(1, 99); expect(did).toEqual([])
    for (let i = 0; i < 5; i++) book.step(31, 100 + i)
    expect(did).toEqual(['s:points', 't:points'])
  })
  test('a start, and days in a row only once per visit', () => {
    const { book, did } = play(rule({ id: 'go', when: { on: 'start' } }), rule({ id: 'days', when: { on: 'streak', days: 7 }, then: [{ do: 'say', text: 'Welcome back' }] }))
    book.start(); book.end(); book.start()
    expect(did).toEqual(['go:points', 'days:say', 'go:points'])
  })
  test('a purchase of this item or of anything, and an opened pack', () => {
    const say = [{ do: 'say', text: 'Nice' }]
    const { book, did, hows } = play(rule({ id: 'boots', when: { on: 'buy', item: 'boots' }, then: say }), rule({ id: 'any', when: { on: 'buy' }, then: say }), rule({ id: 'pack', when: { on: 'pack' }, then: say }))
    book.start(); book.bought('hat'); book.bought('boots'); book.opened({ name: 'Red fox', rarity: 'Rare' })
    expect(did).toEqual(['any:say', 'boots:say', 'pack:say'])
    expect(hows[2]!.card).toEqual({ name: 'Red fox', rarity: 'Rare' })
  })
  test('new rules wait for the next run', () => {
    const { book, did } = play(rule({ id: 'old', when: { on: 'moment', key: 'a' } }))
    book.start(); book.set([rule({ id: 'new', when: { on: 'moment', key: 'a' } })]); book.moment('a')
    expect(did).toEqual(['old:points'])
    book.end(); book.start(); book.moment('a')
    expect(did).toEqual(['old:points', 'new:points'])
  })
  test('the last rules count when they change during a run and again after it', () => {
    const { book, did } = play(rule({ id: 'old', when: { on: 'start' } }))
    book.start(); book.set([rule({ id: 'during', when: { on: 'start' } })]); book.end()
    book.set([rule({ id: 'after', when: { on: 'start' } })]); book.start()
    expect(did).toEqual(['old:points', 'after:points'])
  })
})

describe('what a game is told about a rule', () => {
  const coins = { id: 'boss', when: { on: 'moment', key: 'boss-beaten' }, who: { tier: 'veteran' }, then: [{ do: 'coins', coins: 500 }, { do: 'say', text: 'Well done' }], limit: { times: 1, per: 'day' } }
  test('never the coins, the tier, or how much', () => {
    const r = rule(coins)
    expect(r).toEqual({ id: 'boss', when: { on: 'moment', key: 'boss-beaten', nth: 1 }, then: [{ do: 'say', text: 'Well done' }], times: 1, report: true })
    expect(JSON.stringify(r)).not.toMatch(/500|veteran|coins/)
  })
  test('words become a moment and a function', () => {
    const r = rule({ id: 'dance', when: { on: 'words', text: 'somebody dances on the roof' }, then: [{ do: 'words', text: 'fireworks go up' }] })
    expect(r.when).toEqual({ on: 'moment', key: 'rule-dance', nth: 1 })
    expect(r.then).toEqual([{ do: 'words' }])
  })
  test('reports what is kept or counted over days, but nothing the server sees itself', () => {
    const { book, told } = play(rule(coins), rule({ id: 'plain', when: { on: 'moment', key: 'boss-beaten' } }), rule({ id: 'over', when: { on: 'end' }, then: [{ do: 'badge', name: 'Finisher' }], limit: { times: 1, per: 'ever' } }))
    book.start(); book.moment('boss-beaten'); book.moment('boss-beaten'); book.end()
    expect(told).toEqual(['boss'])
  })
  test('without a wallet only what is open to all and stays in the game', () => {
    const rules = [coins, { ...coins, id: 'all', who: {} }, { id: 'bag', when: { on: 'start' }, then: [{ do: 'badge', name: 'A' }], limit: { times: 1, per: 'ever' } }, { id: 'wait', when: { on: 'words', text: 'a cat jumps' }, then: [{ do: 'points', points: 1 }] }].map((r) => ruleSchema.parse(r))
    expect(practiceRules({ rules }, ['wait']).map((r) => [r.id, r.report])).toEqual([['all', false]])
  })
  test('junk from the page does not stop the game', () => {
    expect(ruleList(null)).toEqual([]); expect(ruleList([1, null, {}, { id: 'a', when: {}, then: 1 }, { id: 'a', when: {}, then: [], times: 0 }])).toEqual([])
  })
})

describe('boosts', () => {
  test('the strongest counts, they run out, and the same rule starts again instead of adding up', () => {
    const b = new Boosts()
    b.add('speed', 1.5, 10, 'a'); b.add('speed', 1.2, 30, 'b'); b.add('damage', 2, 5, 'a')
    expect([b.times('speed'), b.times('damage'), b.times('score')]).toEqual([1.5, 2, 1])
    b.step(6); expect(b.times('damage')).toBe(1)
    b.add('speed', 1.5, 10, 'a'); expect(b.list).toHaveLength(2)
    b.step(10.1); expect(b.times('speed')).toBe(1.2)
    b.clear(); expect(b.times('speed')).toBe(1)
  })
})

describe('the score', () => {
  const limits = { label: 'Points', maxPerSecond: 100, maxPerRun: 5000 }
  test('points of rules come on top and nothing multiplies them', () => {
    const s = new Score(limits)
    expect(s.add(100, 1.5, null)).toBe(150)
    s.give(1000, 'boss')
    expect(s.add(100, 1.5, { times: 2, rule: 'double' })).toBe(300)
    expect(s.total).toBe(1450)
    const rules = [rule({ id: 'boss', when: { on: 'start' }, then: [{ do: 'points', points: 1000 }] }), rule({ id: 'double', when: { on: 'start' }, then: [{ do: 'score', times: 2, seconds: 30 }] })]
    expect(s.close(60, rules)).toEqual({ score: 1450, plain: 200, rules: { boss: 1000, double: 100 } })
  })
  test('a score item bought in the middle of a run counts for the whole of it, up to the limit, and the plain points stay', () => {
    const s = new Score(limits)
    s.add(100, 1.25, { times: 2, rule: 'double' }); s.give(500, 'boss')
    expect(s.total).toBe(750)
    expect(s.raise(1.5)).toBe(126)
    expect(s.add(100, 1.25 * 1.5, null)).toBe(188)
    expect(s.close(600, []).plain).toBe(200)
    s.add(3000, 1, null); s.raise(3)
    expect(s.total - 500 - 375).toBeLessThanOrEqual(5000 + 1000)
    expect(s.close(600, []).score).toBeLessThanOrEqual(5000)
  })
  test('the limits of the game hold for its own points, and the result is never above what the server accepts', () => {
    const rules = [rule({ id: 'a', when: { on: 'start' }, then: [{ do: 'points', points: 700 }], limit: { times: 2, per: 'run' } }), rule({ id: 'b', when: { on: 'start' }, then: [{ do: 'score', times: 3, seconds: 120 }] })]
    for (const seconds of [0.5, 5, 40, 500]) for (const boost of [null, { times: 3, rule: 'b' }]) {
      const s = new Score(limits)
      for (let i = 0; i < 200; i++) s.add(90, 1.5, boost)
      s.give(700, 'a'); s.give(700, 'a')
      const r = s.close(seconds, rules)
      expect(r.score).toBeLessThanOrEqual(widestScore(limits, rules, seconds))
      expect(r.plain).toBeLessThanOrEqual(Math.min(5000, 100 * seconds))
      expect(r.score).toBeGreaterThanOrEqual(r.plain)
    }
    expect(widestScore(limits, [], 10)).toBe(1000)
    expect(widestScore(limits, rules, 10)).toBe(1000 * 3 + 1400)
    expect(widestScore(limits, rules, 1e6)).toBe(5000 * 3 + 1400)
  })
})

describe('what is set before the game is built', () => {
  const manifest = manifestSchema.parse({
    engine: 1, template: 'fps', title: 'T', tagline: '', controls: [], scoring: { label: 'P', maxPerSecond: 1, maxPerRun: 1 },
    theme: { primary: '#000000', secondary: '#000000', accent: '#000000', sky: '#000000', ground: '#000000', fog: '#000000', time: 'day', weather: 'clear' },
    params: { runSpeed: 5, name: 'x' }, dials: [{ key: 'runSpeed', label: 'Speed', min: 3, max: 9, step: 1 }],
  })
  test('dials stay in their range, unknown keys and nonsense are ignored', () => {
    const m = withSetup(manifest, readSetup({ dials: { runSpeed: 99, other: 4, name: 3 }, look: { time: 'night', weather: 'lava' }, minutes: 5 }))
    expect(m.params).toEqual({ runSpeed: 9, name: 'x' })
    expect([m.theme.time, m.theme.weather]).toEqual(['night', 'clear'])
    expect(manifest.params.runSpeed).toBe(5)
    for (const junk of [null, 3, { dials: 'x', look: [], minutes: 'soon' }, { dials: { runSpeed: NaN } }]) expect(withSetup(manifest, readSetup(junk)).params.runSpeed).toBe(5)
    expect(readSetup({ minutes: -3 }).minutes).toBe(0)
  })
  test('a game keeps its own light when it says that it has no other', () => {
    const setup = readSetup({ look: { time: 'night', weather: 'rain' } })
    const look = (without: Manifest['without']) => { const { theme } = withSetup({ ...manifest, without }, setup); return [theme.time, theme.weather] }
    expect([look([]), look(['weather']), look(['time', 'weather'])]).toEqual([['night', 'rain'], ['night', 'clear'], ['day', 'clear']])
  })
})
