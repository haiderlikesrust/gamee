import { describe, expect, it } from 'vitest'
import { checkGame, blankForm, finish } from '../src/app/create/form'
import { changesOf, type Work } from '../src/app/g/[slug]/studio/changes'
import { chapterLine } from '../src/components/rules/chapters'
import { reviveEconomy, reviveSettings } from '../src/components/rules/draft'
import { earnPlan, earnSummary } from '../src/components/rules/earn-ways'
import { problemsOf } from '../src/components/rules/problems'
import { ruleStatus, thenOptions, whenId, whenOf, whenOptions } from '../src/components/rules/rule-parts'
import { togetherState } from '../src/components/together/chapter'
import { cannotPlay, isTaken, notSaid, partText, tilesFor, togetherWords, versusKinds, withPart, worthSaying } from '../src/components/together/words'
import { saidTogether } from '../src/lib/server/ai/plan-together'
import { waysOf, type ManifestRoom } from '../src/lib/rooms'
import { blankEconomy } from '../src/lib/rules'
import { contestSchema, economySchema, ruleSchema, settingsSchema, type PublicConfig, type Rule } from '../src/lib/types'

// What a creator sees about playing together, and what is sent when he presses something. Nothing here opens a page.

const LAST: ManifestRoom = { way: 'versus', as: 'last', most: 8, line: 'Up to {n} people, the last one standing wins.', bots: true }
const FIGHT: ManifestRoom = { way: 'versus', as: 'fight', most: 8, line: 'Up to {n} people fight for points.', bots: true }
const TEAM: ManifestRoom = { way: 'team', most: 4, line: 'Up to {n} people hold one gate.', bots: false }
const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
const book = () => ({ economy: blankEconomy(), settings: settingsSchema.parse({}) })

describe('the question', () => {
  it('shows only what this game can do', () => {
    expect(tilesFor([LAST], undefined).map((t) => t.id)).toEqual(['alone', 'versus'])
    expect(tilesFor([TEAM], undefined).map((t) => t.id)).toEqual(['alone', 'team'])
    expect(tilesFor([TEAM, LAST, FIGHT], undefined).map((t) => t.id)).toEqual(['alone', 'team', 'versus', 'both'])
    expect(tilesFor([LAST], undefined)[1]!.text).toBe('Up to 8 people, the last one standing wins.')
    expect(tilesFor([FIGHT, LAST], { way: 'versus', as: 'last', most: 4 })[1]!.text).toBe('Up to 4 people, the last one standing wins.')
    expect(versusKinds([TEAM, LAST, FIGHT])).toEqual(['last', 'fight'])
  })
  it('says what was chosen in a few words', () => {
    expect(togetherWords({ way: 'versus', as: 'last' }, [LAST])).toBe('Against each other, last one standing, up to 8')
    expect(togetherWords({ way: 'both' }, [LAST, TEAM])).toBe('As a team, up to 4. Against each other, last one standing, up to 8')
    expect(togetherWords(undefined, [LAST])).toBe('For one player')
  })
  it('stops a launch when the game it starts from cannot do it any more', () => {
    const form = { ...blankForm(), prompt: 'a quiet garden game', settings: { ...settingsSchema.parse({}), together: { way: 'versus' as const, as: 'last' as const } } }
    expect(checkGame(form, { rooms: [LAST] })).toEqual({})
    expect(checkGame(form, { rooms: [FIGHT] }).together).toMatch(/Choose again/)
    expect(checkGame(form, { rooms: [] }).together).toMatch(/Choose again/)
    // Before there is a plan nobody knows.
    expect(checkGame(form)).toEqual({})
    expect(cannotPlay({ together: { way: 'alone' } }, { rooms: [] })).toBe(false)
  })
})

describe('the sentence of the owner', () => {
  const said = saidTogether(OWNER, [LAST])
  it('is shown in parts, each with what a press does', () => {
    const parts = worthSaying(said, book())
    expect(parts.map((p) => partText(p, [LAST]))).toEqual(['Against each other, last one standing, up to 8.', 'Whoever wins a match gets up to 5% of the prize pot.', 'All trading fees of your game go into the prize pot.'])
    expect(parts.every((p) => !isTaken(p, book()))).toBe(true)
  })
  it('is in the game after the press, and the server takes it', () => {
    const next = worthSaying(said, book()).reduce((b, p) => withPart(p, b), book())
    expect(next.settings.together).toEqual({ way: 'versus', as: 'last' })
    expect(next.economy.treasury.matchPrize).toEqual({ share: 5, minHold: 10_000 })
    expect(next.economy.treasury.fees).toEqual({ prizes: 100, events: 0, build: 0, burn: 0 })
    expect(worthSaying(said, next).every((p) => isTaken(p, next))).toBe(true)
    expect(economySchema.safeParse(next.economy).success).toBe(true)
    expect(settingsSchema.safeParse(next.settings).success).toBe(true)
    expect(problemsOf(next)).toEqual({})
  })
  it('keeps a minimum that the creator raised', () => {
    const rich = book()
    rich.economy.treasury.matchPrize = { share: 1, minHold: 50_000 }
    expect(withPart({ said: 'x', take: 'prize', share: 5 }, rich).economy.treasury.matchPrize).toEqual({ share: 5, minHold: 50_000 })
  })
  it('says once what cannot be done', () => {
    const not = notSaid(saidTogether('100 players fight, last one standing takes the whole pot. Entry fee 1 SOL.', [LAST]))
    expect(new Set(not.map((n) => n.text)).size).toBe(not.length)
    expect(not.length).toBeGreaterThan(0)
    expect(not.map((n) => n.text).join(' ')).not.toMatch(/\{n\}|bet|jackpot/i)
  })
})

describe('a site without matches', () => {
  const config = { together: false, higgsfield: false, plugins: {} } as unknown as PublicConfig
  it('sends nothing about them, even from an old draft', () => {
    const contest = (x: object) => contestSchema.parse({ id: 'a', name: 'Best of the day', every: 'day', share: 10, ...x })
    const rule = (x: object): Rule => ruleSchema.parse({ id: 'r-1', on: true, who: {}, when: { on: 'end' }, then: [{ do: 'coins', coins: 5 }], limit: { times: 1, per: 'day' }, ...x })
    const form = { ...blankForm('Fog keeper', 'FOG'), logo: '/uploads/x.webp', prompt: 'a lighthouse in the fog', settings: { ...settingsSchema.parse({}), together: { way: 'versus' as const } } }
    form.economy.treasury = { ...form.economy.treasury, matchPrize: { share: 5, minHold: 10_000 }, contests: [contest({ counts: ['alone'] }), contest({ id: 'b', measure: 'beaten', counts: ['versus'] })] }
    form.economy.rules = [rule({ counts: ['alone'] }), rule({ id: 'r-3', counts: ['versus'] }), rule({ id: 'r-2', when: { on: 'won', first: 1 } })]
    let sent
    try { sent = finish(form, config, []).draft } catch (e) { throw new Error(`refused: ${(e as Error).message}`) }
    expect(JSON.stringify(sent)).not.toMatch(/versus|matchPrize|beaten|"won"|"together"/)
    expect(sent.economy.treasury.contests).toHaveLength(1)
    expect(sent.economy.rules).toHaveLength(1)
  })
})

describe('what is kept in the browser', () => {
  it('keeps the way and the prize of a match, and drops what nobody could have picked', () => {
    const e = blankEconomy()
    e.treasury.matchPrize = { share: NaN, minHold: 10_000 }
    expect(reviveEconomy(JSON.parse(JSON.stringify({ ...e, treasury: { ...e.treasury, matchPrize: { share: 2, minHold: 10_000 } } }))).treasury.matchPrize).toEqual({ share: 2, minHold: 10_000 })
    expect(reviveEconomy(e).treasury.matchPrize).toEqual({ share: NaN, minHold: 10_000 })
    expect('matchPrize' in reviveEconomy({ treasury: { matchPrize: 'x' } }).treasury).toBe(false)
    expect(reviveSettings({ together: { way: 'both', most: 4 } }).together).toEqual({ way: 'both', most: 4 })
    expect('together' in reviveSettings({ together: { way: 'crowd' } })).toBe(false)
  })
  it('names the field that is missing', () => {
    const b = book()
    b.economy.treasury.matchPrize = { share: NaN, minHold: 5 }
    const p = problemsOf(b)
    expect(p['matchPrize.share']).toBe('Between 0.5% and 5%.')
    expect(p['matchPrize.minHold']).toMatch(/^At least 10,000 coins/)
  })
})

describe('rules', () => {
  const rule = (x: object): Rule => ruleSchema.parse({ id: 'r-1', on: true, who: {}, then: [{ do: 'coins', coins: 200 }], limit: { times: 1, per: 'day' }, ...x })
  const game = { moments: [], without: [], live: null }
  it('offers winning only where people play against each other', () => {
    const e = blankEconomy()
    expect(whenOptions(game, e, false).some((o) => o.group === 'With others')).toBe(false)
    expect(whenOptions(game, e, false, true).filter((o) => o.group === 'With others').map((o) => o.name)).toEqual(['somebody wins a match', 'somebody comes in first or second', 'somebody comes in among the first three'])
    for (const first of [1, 2, 3]) expect(whenId(whenOf(`won:${first}`, undefined))).toBe(`won:${first}`)
    const off = thenOptions({ on: 'won', first: 1 }, e, false)
    expect(off.find((o) => o.id === 'points')?.off).toBeTruthy()
    expect(off.find((o) => o.id === 'coins')?.off).toBeUndefined()
  })
  it('says why a rule never happens', () => {
    const ways = waysOf({ way: 'versus' }, [LAST], 'works').ways
    const won = rule({ when: { on: 'won', first: 1 } })
    expect(ruleStatus(won, game, false, true, 24, ways).is).toBe('works')
    expect(ruleStatus(won, game, false, true, 24, []).is).toBe('never')
    expect(ruleStatus(rule({ when: { on: 'end' }, counts: ['team'] }), game, false, true, 24, ways).is).toBe('never')
    expect(ruleStatus(rule({ when: { on: 'end' }, counts: ['alone', 'team'] }), game, false, true, 24, ways).is).toBe('works')
    expect(ruleStatus(rule({ when: { on: 'end' } }), game, false, true, 24, []).is).toBe('works')
  })
})

describe('the chapter and the list before saving', () => {
  const work = (settings: object, treasury: object = {}): Work => ({ economy: { ...blankEconomy(), treasury: { ...blankEconomy().treasury, ...treasury } }, settings: settingsSchema.parse(settings), plugins: {} })
  const known = { symbol: 'COD', moments: [], dials: [], rooms: [LAST], works: () => true }
  const day = contestSchema.parse({ id: 'day', name: 'Best of the day', every: 'day', share: 10 })
  it('sorts it by when it counts', () => {
    const before = work({}, { contests: [day] }), after = work({ together: { way: 'versus', as: 'last' } }, { contests: [day], matchPrize: { share: 5, minHold: 10_000 } })
    const changes = changesOf(before, after, known)
    const match = changes.find((c) => c.when === 'From the next match')!
    expect(match.lines).toHaveLength(2)
    expect(match.lines[0]).toMatch(/^From the next match: up to 8 people can play against each other, last one standing/)
    expect(changes.find((c) => c.when === 'From the next round')?.lines).toEqual(['Matches with others count in “Best of the day” too.'])
    expect(changes.map((c) => c.when)).not.toContain('The next time somebody opens the game')
    const back = changesOf(after, before, known)
    expect(back.find((c) => c.when === 'From the next match')?.lines[0]).toBe('The game is for one player again.')
  })
  it('never says that it works before our test said so', () => {
    const t = { way: 'versus' as const, as: 'last' as const }
    const live = { settings: settingsSchema.parse({ together: t }), together: null }
    expect(togetherState({ together: t }, { rooms: [LAST] }, 'works', live)).toEqual({ is: 'works', text: 'Works now.' })
    expect(togetherState({ together: t }, { rooms: [LAST] }, 'works', { ...live, settings: settingsSchema.parse({}) }).text).toBe('Works for every match after you save.')
    expect(togetherState({ together: t }, { rooms: [LAST] }, null, live)).toMatchObject({ is: 'waits' })
    expect(togetherState({ together: t }, { rooms: [LAST] }, 'broken', live).text).toMatch(/found a problem/)
    expect(togetherState({ together: t }, { rooms: [FIGHT] }, 'works', live)).toMatchObject({ is: 'waits' })
    expect(togetherState({ together: t }, { rooms: [LAST] }, 'works', { ...live, together: { ways: [], waits: [], rests: 'away' } })).toMatchObject({ is: 'waits' })
    expect(togetherState({}, { rooms: [LAST] }, 'works', live).is).toBe('alone')
  })
  it('has a line for the closed chapters', () => {
    const terms = { symbol: 'COD', economy: blankEconomy(), moments: [] }
    expect(chapterLine('together', { ...work({}) }, terms, [], undefined, [LAST])).toBeNull()
    expect(chapterLine('together', work({ together: { way: 'versus', as: 'last' } }), terms, [], undefined, [LAST])).toBe('Against each other, last one standing, up to 8.')
    expect(chapterLine('together', work({ together: { way: 'versus', as: 'last' } }), terms, [], undefined, [])).toMatch(/^Waits/)
    expect(chapterLine('money', work({}, { matchPrize: { share: 5, minHold: 10_000 } }), terms, [])).toContain('The winner of a match gets up to 5% of the prize pot.')
  })
  it('counts the prize of a match as a way to earn', () => {
    const e = work({}, { matchPrize: { share: 5, minHold: 10_000 }, fees: { prizes: 100, events: 0, build: 0, burn: 0 } }).economy
    expect(earnPlan(e, null).missing).toBeNull()
    expect(earnSummary(earnPlan(e, null))).toBe('a prize for every match')
    expect(earnPlan({ ...e, treasury: { ...e.treasury, fees: { prizes: 0, events: 100, build: 0, burn: 0 }, shop: { prizes: 0, events: 100, burn: 0 } } }, null).missing).toBe('money')
  })
})
