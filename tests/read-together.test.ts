import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blankEconomy, describeContest, describeRule, diffEconomy, diffSettings, type Terms } from '../src/lib/rules'
import type { Counts, ManifestRoom } from '../src/lib/rooms'
import { economySchema, settingsSchema, type TemplateId } from '../src/lib/types'
import { OLD_SHOOTER } from './old-shooter'

process.env.AI_MODE ??= 'demo'
const { readTogether, winsInPrompt } = await import('../src/lib/server/ai/read-together')
const { readRule } = await import('../src/lib/server/ai/read')
const { templateManifest } = await import('../src/lib/server/ai/plan')

// What a creator writes about winning against people, in three games: one with everything, a race, and one for teams.

const LISTS = JSON.parse(readFileSync(new URL('./read-together.json', import.meta.url), 'utf8')) as Record<'used' | 'second' | 'third', [Game, string, string][]>
type Game = 'fps' | 'racer' | 'slasher'
const room = (way: 'team' | 'versus', as?: ManifestRoom['as']) => ({ way, most: 8, ...(as ? { as } : {}), line: 'Up to {n} people.', bots: true }) as ManifestRoom
const ROOMS: Record<Game, ManifestRoom[]> = { fps: [room('team'), room('versus', 'fight')], racer: [room('versus', 'race')], slasher: [room('team')] }
// These sentences were written for the first shooter, with its waves and barrels. Coins that started from it keep its moments.
const terms = (t: TemplateId): Terms => ({ symbol: 'MOSS', economy: blankEconomy(), moments: t === 'fps' ? OLD_SHOOTER : templateManifest(t).moments })
const read = (t: Game, s: string, rooms = ROOMS[t]) => readTogether(s, terms(t), rooms)

/** What was understood, short: when, what they get, and where it counts. */
function short(t: Game, s: string): string {
  const r = read(t, s), where = (c?: Counts[]) => c?.join('+') ?? 'all'
  const c = r.contest ?? r.event
  if (c) return `contest:${'every' in c ? `${c.step ?? ''}${c.every}` : 'event'}:${c.measure === 'beaten' ? 'wins' : 'best'}:${where(c.counts)}`
  if (!r.rule) return `no:${/nobody loses/.test(r.problem!) ? 'stake' : /bringing/.test(r.problem!) ? 'invite' : /add up/.test(r.problem!) ? 'row' : /as a team/.test(r.problem!) ? 'teamgame' : /no team/.test(r.problem!) ? 'versusgame' : /one player/.test(r.problem!) ? 'one' : 'other'}`
  const w = r.rule.when, t0 = r.rule.then[0]!
  const amount = t0.do === 'coins' ? `${t0.coins}c` : t0.do === 'points' ? `${t0.points}p` : t0.do
  return `rule:${w.on === 'won' ? `top${w.first}` : w.on === 'moment' ? `${w.key}${w.nth > 1 ? `x${w.nth}` : ''}` : w.on}:${amount}:${w.on === 'won' ? 'versus' : where(r.rule.counts)}`
}
describe.each(Object.entries(LISTS))('%s', (_name, rows) => { test.each(rows)('%s: %s', (t, s, want) => expect(short(t, s)).toBe(want)) })

describe('what it answers', () => {
  test('a win is known by the site, so it never waits for the AI', () => {
    const r = read('fps', 'whoever wins the match gets 200 coins')
    expect(r).toMatchObject({ words: false, problem: null, rule: { when: { on: 'won', first: 1 }, then: [{ do: 'coins', coins: 200 }], limit: { times: 1, per: 'day' } } })
    expect(r.sentence).toBe('When somebody wins a match against others, the player gets up to 200 MOSS, once a day.')
    expect(read('fps', 'when a wave is cleared as a team give 100 coins once a day').sentence).toMatch(/once a day\. Only as a team\.$/)
  })
  test('points for a win make no sense, because no run is going then', () => expect(read('fps', 'when you win a match give 50 points')).toMatchObject({ rule: null, settled: true }))
  test('a contest is offered with everything it said, inside the limits', () => {
    const c = read('fps', 'team contest every 5 minutes, 9% of the pot').contest!
    expect(c).toMatchObject({ counts: ['team'], every: 'minute', step: 10, name: 'Team: best of 10 minutes' })
    expect(c.share).toBeLessThanOrEqual(5)
    expect(read('fps', 'most wins this week gets the prize pot').contest).toMatchObject({ measure: 'beaten', counts: ['versus'], every: 'week' })
    expect(read('fps', '30 minutes after the launch, a 1v1 tournament for an hour').event).toMatchObject({ after: 30, lasts: 60, counts: ['versus'] })
  })
  test('a game for one player keeps its own wins, and says no to wins over people', () => {
    expect(read('fps', 'when the player wins the boss fight give 100 points', [])).toEqual(expect.objectContaining({ problem: null }))
    expect(read('fps', 'when you beat another player in pvp get 100 coins', []).problem).toMatch(/for one player/)
    expect(read('racer', 'when a race is won give 100 points', []).rule!.when).toEqual(readRule('when a race is won give 100 points', terms('racer')).rule!.when)
  })
  test('sentences without other people read as before', () => {
    for (const s of ['when a boss is beaten give 500 points', 'when a wave is cleared the 10th time, give 300 coins once a day', 'give an extra life when a run starts', 'every hour the best 5 players share 3% of the prize pot', 'when it starts to rain, double score for 20 seconds']) {
      const [a, b] = [read('fps', s), readRule(s, terms('fps'))]
      expect({ ...a, rule: a.rule && { ...a.rule, id: '' } }, s).toEqual({ ...b, rule: b.rule && { ...b.rule, id: '' } })
    }
  })
})

describe('the sentences', () => {
  const g = terms('fps')
  const contest = { name: 'Best of the hour', measure: 'best' as const, boosts: false, winners: 3, split: 'ladder' as const, minHold: 0, minScore: 0, share: 5, sitOut: 0, every: 'day' as const }
  test('a contest says what it counts, and nothing new in a game for one player', () => {
    expect(describeContest(contest, 'MOSS')).not.toMatch(/match|list/)
    expect(describeContest(contest, 'MOSS', true)).toContain('Runs alone and matches with others have a list each, and the prize is divided by how many people played each way.')
    expect(describeContest({ ...contest, counts: ['alone'] }, 'MOSS', true)).toContain('Only runs alone count.')
    expect(describeContest({ ...contest, counts: ['team'] }, 'MOSS')).toContain('A team shares its prize equally.')
    expect(describeContest({ ...contest, counts: ['alone', 'versus'] }, 'MOSS')).toContain('Runs alone and matches against others have a list each')
    expect(describeContest({ ...contest, measure: 'beaten', counts: ['versus'] }, 'MOSS')).toContain('The same person counts once a day.')
  })
  test('a rule', () => {
    const rule = readRule('when a boss is beaten give 500 coins', g).rule!
    expect(describeRule({ ...rule, counts: ['alone'] }, g)).toMatch(/ Only alone\.$/)
    expect(describeRule({ ...rule, counts: ['team', 'versus'] }, g)).toMatch(/ Only with others\.$/)
    expect(describeRule({ ...rule, counts: ['alone', 'team', 'versus'] }, g)).toBe(describeRule(rule, g))
  })
  test('the public list says when playing together or its prize changes', () => {
    const before = settingsSchema.parse({}), rooms = [room('team'), room('versus', 'last')]
    const say = (a: object, b: object) => diffSettings({ ...before, ...a }, { ...before, ...b }, [], { rooms })
    expect(say({}, { together: { way: 'versus', as: 'last' } })).toEqual(['From the next match: up to 8 people can play against each other, last one standing.'])
    expect(say({}, { together: { way: 'both' } })).toEqual(['From the next match: up to 8 people can play together as a team. Up to 8 people can play against each other, last one standing.'])
    expect(say({ together: { way: 'versus' } }, { together: { way: 'alone' } })).toEqual(['The game is for one player again.'])
    expect(say({}, { together: { way: 'alone' } })).toEqual([])
    const e = blankEconomy(), prize = (share: number) => economySchema.parse({ ...e, treasury: { ...e.treasury, matchPrize: { share } } })
    expect(diffEconomy(e, prize(5), g)).toEqual(['New, from the next match. Whoever wins a match against others gets up to 5% of the prize pot. That is for a match with 8 people who can win. With fewer people it is less. To win it, a player must hold 10,000 MOSS.'])
    expect(diffEconomy(prize(5), prize(3), g)[0]).toMatch(/^The prize for winning a match changes from the next match\. .*up to 3%/)
    expect(diffEconomy(prize(5), e, g)).toEqual(['The winner of a match no longer gets a part of the prize pot.'])
  })
})

describe('what a description promises the winner', () => {
  const wins = (t: Game, s: string) => winsInPrompt(s, terms(t), ROOMS[t]).map(({ rule: r }) => [r.when.on === 'won' && r.when.first, r.then.map((x) => (x.do === 'coins' ? x.coins : x.do)).join()])
  test.each([
    ['A battle royale for 8 players. The winner gets 500 coins.', [[1, '500']]],
    ['Eight people in a dark mine. The last one standing gets 1000 COD!', [[1, '1000']]],
    ['Multiplayer shooter. The first three get 300 coins each.', [[3, '300']]],
    ['Whoever wins a match gets 200 coins, twice a day. When a boss is beaten the player gets 50 coins.', [[1, '200']]],
    ['It is dark and the king has won the war. The winner of the story gets the princess.', []],
    ['The winner takes everything.', []],
    ['The loser pays the winner 100 coins.', []],
    ['The winner against the computer gets 500 coins.', []],
  ] as [string, unknown[]][])('%s', (s, want) => expect(wins('fps', s)).toEqual(want))
  test('only where people play against each other', () => expect(wins('slasher', 'The winner gets 500 coins.')).toEqual([]))
  test('and typed as a rule it says the same', () => expect(short('fps', 'the winner gets 500 coins')).toBe('rule:top1:500c:versus'))
})
