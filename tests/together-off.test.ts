import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { blankEconomy, describeContest, describeRule } from '../src/lib/rules'
import { draftSchema, economySchema, manifestSchema, settingsSchema, type Draft, type Economy } from '../src/lib/types'
import { contest, event, fees, HOUR, kit, plan, rule, wallet } from './kit'

// A site without a rooms program. Nothing on it has a word about playing together, and nothing that needs others can be
// saved, however it is sent: a contest for beaten players would otherwise pay for runs alone.

const program = vi.hoisted(() => ({ there: false }))
vi.mock('../src/lib/server/env', async (real) => { const e = await real<typeof import('../src/lib/server/env')>(); return { ...e, roomsAt: () => (program.there ? { url: 'http://localhost:1', mac: () => '' } : e.roomsAt()) } })

const k = await kit('together-off')
const creator = await import('../src/lib/server/creator')
const { planFor } = await import('../src/lib/server/ai/plan')
const { saveImage } = await import('../src/lib/server/uploads')
const { manifestText } = await import('../src/lib/server/ai/policy')
const { GET } = await import('../src/app/api/config/route')
beforeEach(() => { program.there = false })

const refused = (fn: () => unknown) => { try { fn(); return null } catch (e) { return (e as { code?: string }).code ?? String(e) } }
const paying = (t: Partial<Economy['treasury']>, more: Partial<Economy> = {}): Economy => ({ ...blankEconomy(), ...more, treasury: plan({ fees: fees({ prizes: 100 }), ...t }) })
const won = rule({ id: 'won', when: { on: 'won', first: 1 }, then: [{ do: 'badge', name: 'Winner' }] })
/** Every single thing that only means something among several people. */
const TOGETHER: [string, Economy][] = [
  ['a prize for matches', paying({ matchPrize: { share: 2, minHold: 10_000 } })],
  ['a contest for beaten players', paying({ contests: [contest({ measure: 'beaten' })] })],
  ['a contest that counts matches only', paying({ contests: [contest({ counts: ['versus'] })] })],
  ['a contest that counts what is done with others', paying({ contests: [contest({ counts: ['team', 'versus'] })] })],
  ['a rule for the winner', paying({}, { rules: [won] })],
  ['a rule that counts in a team', paying({}, { rules: [rule({ id: 'r', when: { on: 'end' }, then: [{ do: 'badge', name: 'B' }], counts: ['team'] })] })],
]

describe('what the site says', () => {
  test('nothing: not in the settings, not on a card, not on the page of a game, not in the plan for a new one', async () => {
    const g = await k.game(paying({ contests: [contest()] }))
    const config = await (await GET(new Request('http://localhost:3101/api/config'), { params: Promise.resolve({}) })).json() as { together: boolean }
    expect(config.together).toBe(false)
    expect(k.games.gameDetail(k.row(g.id))).toMatchObject({ playWith: null, inRooms: 0, together: null, here: 0, winNow: null })
    expect(await planFor('A race around a volcano with my friends, the winner gets coins', { mayUseModel: false })).toMatchObject({ rooms: [], together: null })
  })
  test('nobody is asked about it: what a new coin, its settings and an old game say is as before', () => {
    expect(settingsSchema.parse({})).not.toHaveProperty('together')
    const parsed = economySchema.parse(paying({ contests: [contest()] }))
    expect(parsed.treasury).not.toHaveProperty('matchPrize'); expect(parsed.treasury.contests[0]).not.toHaveProperty('counts')
    const { rooms, moments } = manifestSchema.parse({ engine: 1, template: 'racer', title: 'T', tagline: '', controls: [], scoring: { label: 'P', maxPerSecond: 1, maxPerRun: 1 }, theme: { primary: '#112233', secondary: '#112233', accent: '#112233', sky: '#112233', ground: '#112233', fog: '#112233', time: 'day', weather: 'clear' }, params: {}, moments: [{ key: 'a', label: 'A' }] })
    expect([rooms, moments]).toEqual([[], [{ key: 'a', label: 'A' }]])
  })
})

test('the file of a game that nobody can play together does not change, and one that has ways keeps them', () => {
  const { rooms: _, match: __, ...alone } = JSON.parse(readFileSync('games/templates/runner/manifest.json', 'utf8')), m = manifestSchema.parse(alone)
  expect(manifestText(m)).not.toContain('rooms')
  const rooms = [{ way: 'versus' as const, as: 'race' as const, most: 8, line: 'Up to {n} people.', bots: false }]
  expect(manifestSchema.parse(JSON.parse(manifestText({ ...m, rooms })))).toEqual({ ...m, rooms })
})

describe('what a creator can save', () => {
  test.each(TOGETHER)('%s is not taken', async (_, economy) => {
    const g = await k.game()
    economySchema.parse(economy)
    const now = k.row(g.id).economy
    expect(refused(() => creator.updateEconomy(k.row(g.id), g.creator, economy))).toBe('no_rooms')
    expect(refused(() => creator.checkEconomy(economy))).toBe('no_rooms')
    expect(k.row(g.id).economy).toBe(now)
    // With a program the same thing is taken.
    program.there = true
    expect(refused(() => creator.updateEconomy(k.row(g.id), g.creator, economy))).toBeNull()
  })
  test('the same for a game, its events and the launch', async () => {
    const g = await k.game(), dials = k.games.gameDetail(k.row(g.id)).dials
    expect(refused(() => creator.updateSettings(k.row(g.id), g.creator, { together: { way: 'versus', as: 'last' } }))).toBe('no_rooms')
    expect(refused(() => creator.planEvent(k.row(g.id), g.creator, event(2 * HOUR, HOUR, { measure: 'beaten' })))).toBe('no_rooms')
    const cup = { ...event(0, HOUR, { counts: ['versus'] }), after: 10, lasts: 60 }
    expect(refused(() => creator.checkLaunchEvents([cup], dials))).toBe('no_rooms')
    const logo = await saveImage(await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff3864' } }).png().toBuffer(), { width: 512, height: 512 })
    const draft: Draft = draftSchema.parse({ name: 'Rain Line', symbol: 'RAIN', logo, description: 'A race in the rain.', links: {}, prompt: 'Drift racing in the rain at night', builder: 'claude', higgsfield: false, plugins: {}, settings: {}, economy: TOGETHER[0]![1] })
    await expect(k.launch.prepareLaunch(draft, wallet(), 0n)).rejects.toMatchObject({ code: 'no_rooms' })
    await expect(k.launch.prepareLaunch({ ...draft, economy: blankEconomy(), settings: settingsSchema.parse({ together: { way: 'team' } }) }, wallet(), 0n)).rejects.toMatchObject({ code: 'no_rooms' })
  })
  test('alone is always possible, and so is counting runs alone', async () => {
    const g = await k.game()
    creator.updateSettings(k.row(g.id), g.creator, { together: { way: 'alone' } })
    creator.updateEconomy(k.row(g.id), g.creator, paying({ contests: [contest({ counts: ['alone'] }), contest({ id: 'week', every: 'week', counts: ['alone', 'team'] })] }))
    creator.planEvent(k.row(g.id), g.creator, event(2 * HOUR, HOUR, { counts: ['alone'] }))
  })
  test('what was saved while there was a program stays, everything else can still be changed, and nothing new comes in', async () => {
    const g = await k.game(undefined, { manifest: { rooms: [{ way: 'versus', as: 'race', most: 8, line: 'Up to {n} people.', bots: true }] } })
    program.there = true
    const had = creator.updateEconomy(k.row(g.id), g.creator, paying({ matchPrize: { share: 2, minHold: 10_000 }, contests: [contest({ measure: 'beaten' })] }, { rules: [won] }))
    creator.updateSettings(k.row(g.id), g.creator, { together: { way: 'versus' } })
    program.there = false
    expect(creator.updateSettings(k.row(g.id), g.creator, { news: 'A new track is here' })).toMatchObject({ news: 'A new track is here', together: { way: 'versus' } })
    const next = creator.updateEconomy(k.row(g.id), g.creator, { ...had, treasury: { ...had.treasury, rulePay: { ...had.treasury.rulePay, share: 1 } } })
    expect(next.treasury).toMatchObject({ matchPrize: { share: 2 }, rulePay: { share: 1 } })
    expect(refused(() => creator.updateEconomy(k.row(g.id), g.creator, { ...next, treasury: { ...next.treasury, contests: [...next.treasury.contests, contest({ id: 'week', every: 'week', measure: 'beaten' })] } }))).toBe('no_rooms')
    // And all of it can go.
    creator.updateEconomy(k.row(g.id), g.creator, blankEconomy())
    expect(creator.updateSettings(k.row(g.id), g.creator, { together: { way: 'alone' } }).together).toEqual({ way: 'alone' })
  })
})

test('the new parts can be read as sentences', () => {
  const g = { symbol: 'RAIN', economy: blankEconomy(), moments: [] }
  expect(describeRule(rule({ id: 'a', when: { on: 'won', first: 1 }, then: [{ do: 'coins', coins: 500 }], limit: { times: 1, per: 'day' } }), g)).toBe('When somebody wins a match against others, the player gets up to 500 RAIN, once a day.')
  expect(describeRule(rule({ id: 'a', when: { on: 'won', first: 3 }, then: [{ do: 'badge', name: 'Podium' }], limit: { times: 1, per: 'run' } }), g)).toBe('When somebody comes in among the first three of a match against others, the player gets the badge “Podium”.')
  expect(describeContest(contest({ measure: 'beaten' }), 'RAIN')).toContain('Every other player somebody beats in a match is one point.')
})
