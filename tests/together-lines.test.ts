import { describe, expect, test } from 'vitest'
import { countsWhen, nextRun, waysOf } from '../src/components/game/earn'
import { brings, canEarn, longLine, pageLine, playIs, PRIVATE_LINE, short, shortLine, togetherMenu, whatFor, type Can } from '../src/components/together/lines'
import { barWords, freePlaces, lateNews, lookWords, needsOneMore, outOf, PRIVATE_COUNTS, prizeLine, resultOf, startWords, worthLines } from '../src/components/together/room-words'
import { rulesInRoom } from '../src/components/together/room-frame'
import { AFTER_WHY, BEFORE_WHY, ROOM_WAYS, waysOf as playedOf, type ManifestRoom, type MatchGot, type MatchWorth, type RoomInfo } from '../src/lib/rooms'
import { blankEconomy, describeContest } from '../src/lib/rules'
import type { ContestView, Economy, GameDetail, PlayerState, Rule } from '../src/lib/types'

// What a player reads: which button can earn what, what a match is worth, and what it has brought. The numbers are pretend,
// the sentences are the ones on the page.

const HOUR = 3_600_000, NOW = Date.UTC(2026, 6, 1, 20)
const LAST: ManifestRoom = { way: 'versus', as: 'last', most: 8, line: 'Up to {n} people. The last one standing wins.', bots: true }
const RACE: ManifestRoom = { way: 'versus', as: 'race', most: 8, line: 'Up to {n} people run side by side.', bots: false }
const TEAM: ManifestRoom = { way: 'team', most: 4, line: 'Up to {n} people hold out together.', bots: false }

const rule = (id: string, when: Rule['when'], coins: number, more: Partial<Rule> = {}): Rule => ({ id, on: true, when, who: {}, then: [{ do: 'coins', coins }], limit: { times: 1, per: 'day' }, ...more })
const BOSS = rule('boss', { on: 'moment', key: 'boss', nth: 1 }, 500)
const contest = (more: Partial<ContestView> = {}): ContestView => ({
  id: 'day', name: 'Best of the day', every: 'day', share: 10, measure: 'best', boosts: false, winners: 3, split: 'ladder', minHold: 0, minScore: 0, sitOut: 0, line: '', twist: null,
  state: 'running', startsAt: NOW - HOUR, endsAt: NOW + 4 * HOUR, prizeUsd: 12, board: [], ...more,
})
interface Pretend { rooms?: ManifestRoom[]; way?: 'team' | 'versus' | 'both'; rules?: Rule[]; contests?: ContestView[]; win?: { most: number; least: number; from?: number; by?: Record<string, number> } | null; here?: number; minHold?: number; rests?: 'fault' | 'away'; none?: boolean; prize?: boolean; pot?: number }
function game(o: Pretend = {}): GameDetail {
  const rules = o.rules ?? [BOSS], view = playedOf({ way: o.way ?? 'versus' }, o.rooms ?? [LAST], 'works'), base = blankEconomy()
  const economy: Economy = { ...base, rules, treasury: { ...base.treasury, ...(o.prize !== false && { matchPrize: { share: 2, minHold: 10_000 } }) } }
  return {
    mint: 'MINT', name: 'Last Light', symbol: 'COD', creator: 'maker', economy, contests: o.contests ?? [], moments: [{ key: 'boss', label: 'A boss is beaten' }, { key: 'odd', label: 'The third lantern goes out' }], waitingRules: [], closedRules: [], versionN: 3,
    rulePot: rules.length ? { rules: rules.map((r) => r.id), coins: o.pot ?? 5000, usd: 5, promised: 0, minHold: o.minHold ?? 0, endsAt: NOW + 4 * HOUR } : null, pool: { priceUsd: 0.001 },
    together: o.none ? null : o.rests ? { ways: [], waits: [], rests: o.rests } : view, here: o.here ?? 0, winNow: o.win === undefined ? { most: 12_400, least: 1700 } : o.win, playWith: 8, inRooms: 0,
  } as unknown as GameDetail
}
const player = (more: Partial<PlayerState> = {}): PlayerState => ({ wallet: 'me', balance: 50_000, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: [], badges: [], inventory: {}, rules: { boss: 1 }, coming: [], ...more })
const lines = (g: GameDetail, p: PlayerState | null = player()) => togetherMenu(g, p)!

describe('the menu', () => {
  test('a site without the program, a game for one player and one that rests keep the menu they had', () => {
    expect(togetherMenu(game({ none: true }), player())).toBeNull()
    expect(togetherMenu(game({ rests: 'away' }), player())).toBeNull()
    expect(togetherMenu(game({ rests: 'fault' }), player())).toBeNull()
  })

  test('the picture of the plan: nobody is here', () => {
    const m = lines(game(), null)
    expect(m).toMatchObject({ here: 0, play: 'alone', lines: { play: 'Up to 500 COD for a boss', other: null, friends: PRIVATE_LINE }, own: 'Free to play. Sign in to earn COD.' })
  })
  test('friends who came by a link can earn nothing against each other', () => {
    expect(canEarn(game(), player(), { way: 'versus', as: 'last', met: 'link' })).toEqual({ match: 0, coins: 0, what: null, contest: null })
    expect(brings(canEarn(game(), player(), { way: 'versus', as: 'last', met: 'open' }))).toBe(true)
  })
  test('the picture of the plan: somebody is here', () => {
    const m = lines(game({ here: 3 }))
    expect(m).toMatchObject({ here: 3, play: 'together', lines: { play: 'The winner gets up to 12,400 COD', other: 'Up to 500 COD', friends: PRIVATE_LINE }, own: null })
  })

  test('a way with a goal of its own never shows the prize of the one next to it', () => {
    const g = game({ here: 3, rules: [rule('win', { on: 'won', first: 1 }, 700)], win: { most: 12_400, least: 1700, by: { duos: 12_400 } } }), [way] = g.together!.ways
    const ways = [{ ...way!, format: 'duos', name: 'Duos' }, { ...way!, format: 'cows', name: 'Cows', points: true as const }]
    expect(lines({ ...g, together: { ...g.together!, ways } }).ways.map((w) => w.line)).toEqual(['The winner gets up to 12,400 COD', 'For fun'])
    // Only that one: nothing on the page of the game says that a match can earn coins.
    const alone = { ...g, winNow: null, together: { ...g.together!, ways: [ways[1]!] } }
    expect(lines(alone)).toMatchObject({ play: 'together', lines: { play: 'For fun' } }); expect(pageLine(alone)).toBe('Play alone or with others.')
  })

  test('a pot that is too small for two says from how many on there is a prize', () => {
    const win = { most: 91_777, least: 0, from: 4 }
    expect(lines(game({ here: 1, win })).lines.play).toBe('From 4 players on, up to 91,777 COD')
    expect(lines(game({ here: 3, win })).lines.play).toBe('The winner gets up to 91,777 COD')
    expect(waysOf(game({ win })).find((w) => w.kind === 'match')!.who).toBe('With 8 people in it. Matches have a prize from 4 people on')
  })

  test('Play never leads away from what pays', () => {
    const yes: Can = { match: 0, coins: 5, what: null, contest: null }, no: Can = { ...yes, coins: 0 }
    expect([playIs(0, no, yes), playIs(0, yes, yes), playIs(3, yes, no)]).toEqual(['alone', 'alone', 'alone'])
    expect([playIs(3, yes, yes), playIs(3, no, yes), playIs(3, no, no)]).toEqual(['together', 'together', 'together'])
    // Only runs alone pay now, and somebody is here: Play stays alone, and the other button is the match.
    const alone = lines(game({ here: 2, prize: false, win: null, rules: [rule('boss', { on: 'moment', key: 'boss', nth: 1 }, 500, { counts: ['alone'] })] }))
    expect(alone).toMatchObject({ play: 'alone', lines: { play: 'Up to 500 COD for a boss', other: 'For fun' } })
  })

  test('what somebody cannot get is not promised to him', () => {
    expect(lines(game({ here: 2 }), player({ wallet: 'maker' }))).toMatchObject({ lines: { play: 'For fun', other: 'For fun', friends: PRIVATE_LINE }, own: 'This is your own game, so it cannot pay you.' })
    // Had it today already.
    expect(lines(game(), player({ rules: { boss: 0 } })).lines.play).toBe('For fun')
    // Five rules a day have paid him, whichever they were.
    expect(canEarn(game(), player({ coinRules: 0 } as Partial<PlayerState>), { way: 'alone' }).coins).toBe(0)
  })
  test('who holds too little sees what there is, and how much is missing', () => {
    const m = lines(game({ here: 2, minHold: 20_000 }), player({ balance: 100 }))
    expect(m.lines.play).toBe('The winner gets up to 12,400 COD')
    expect(m.own).toBe('Hold 10,000 COD to earn. You keep them.')
  })
  test('with enough for one and not for the other, the button says what he can get', () => {
    const g = game({ rules: [{ ...BOSS }, rule('big', { on: 'score', points: 9000 }, 4000, { who: { tier: 'whale' } })] })
    g.economy.tiers = [...g.economy.tiers, { ...g.economy.tiers[0]!, id: 'whale', name: 'Whale', minHold: 1_000_000 }]
    expect(lines(g, player({ rules: { boss: 1, big: 1 } })).lines.play).toBe('Up to 500 COD for a boss')
  })

  test('two ways: each has a line of its own, and Play takes the better one', () => {
    const m = lines(game({ way: 'both', rooms: [TEAM, LAST], here: 2 }))
    expect(m.ways).toEqual([{ way: 'team', as: null, most: 4, line: 'Up to 500 COD for a boss' }, { way: 'versus', as: 'last', most: 8, line: 'The winner gets up to 12,400 COD' }])
    expect(m.lines.play).toBe('The winner gets up to 12,400 COD')
    expect(m.lines.friends).toBe(PRIVATE_LINE)
  })
  test('nothing in a private lobby counts, also not a team or the own time in a race', () => {
    const g = game({ rooms: [RACE], rules: [rule('fast', { on: 'score', points: 12_000 }, 300), rule('win', { on: 'won', first: 1 }, 900)] }), p = player({ rules: { fast: 1, win: 1 } })
    for (const w of [{ way: 'versus', as: 'race' }, { way: 'versus', as: 'last' }, { way: 'team', as: null }] as const) expect(canEarn(g, p, { ...w, met: 'link' })).toEqual({ match: 0, coins: 0, what: null, contest: null })
    expect(canEarn(g, p, { way: 'versus', as: 'race', met: 'open' })).toMatchObject({ match: 12_400, coins: 900, what: 'for a win' })
    expect(canEarn(g, p, { way: 'alone' })).toMatchObject({ match: 0, coins: 300 })
  })

  test('a contest is named when it is all there is', () => {
    const g = game({ rules: [], win: null, contests: [contest({ counts: ['versus'] })], here: 1 })
    expect(lines(g).lines).toEqual({ play: 'Counts for Best of the day', other: 'For fun', friends: PRIVATE_LINE, lobbies: 'See what is open' })
    expect(shortLine(canEarn(g, null, { way: 'versus', as: 'last', met: 'open' }), 'COD')).toBe('Contest is on')
    // "Players beaten" is for matches against others, whatever its list says.
    const beaten = game({ rules: [], win: null, contests: [contest({ measure: 'beaten' })] })
    expect(brings(canEarn(beaten, null, { way: 'alone' }))).toBe(false)
  })

  test('every line fits under its button, and a sum that depends on others always says "up to"', () => {
    for (const symbol of ['A', 'MOONLIGHTS']) for (const n of [1, 999, 12_400, 99_999, 250_400, 999_999, 3_456_789, 200_000_000]) {
      const cans: Can[] = [{ match: n, coins: 0, what: null, contest: null }, { match: 0, coins: n, what: 'for 12,000 points', contest: null }, { match: 0, coins: n, what: null, contest: null }, { match: 0, coins: 0, what: null, contest: 'A long name of a contest that somebody wrote' }]
      for (const c of cans) {
        expect(longLine(c, symbol).length, longLine(c, symbol)).toBeLessThanOrEqual(46)
        expect(shortLine(c, symbol).length, shortLine(c, symbol)).toBeLessThanOrEqual(23)
        if (c.match || c.coins) expect(`${longLine(c, symbol)} ${shortLine(c, symbol)}`.match(/up to/gi)).toHaveLength(2)
      }
    }
    expect([999, 12_400, 250_400, 999_999, 3_456_789].map(short)).toEqual(['999', '12,400', '250K', '999K', '3.4M'])
  })
  test('a rule says what it is for when that is short and no riddle', () => {
    const g = game(), of = (when: Rule['when']) => whatFor(when, g)
    expect(of({ on: 'moment', key: 'boss', nth: 1 })).toBe('for a boss')
    expect(of({ on: 'moment', key: 'odd', nth: 1 })).toBeNull()
    expect(of({ on: 'moment', key: 'boss', nth: 3 })).toBeNull()
    expect([of({ on: 'won', first: 1 }), of({ on: 'won', first: 3 }), of({ on: 'seconds', seconds: 120 }), of({ on: 'seconds', seconds: 45 })]).toEqual(['for a win', 'for the first three', 'for 2 minutes', 'for 45 seconds'])
  })

  test('the strip above a run alone names nothing that only a match can bring', () => {
    const g = game({ rules: [rule('win', { on: 'won', first: 1 }, 900)], contests: [contest({ counts: ['versus'] })] })
    expect(nextRun(g, player({ rules: { win: 1 } }))).toBeNull()
    expect(waysOf(g).every((w) => !countsWhen(w, 'alone'))).toBe(true)
  })
  test('the page of the game says who can earn', () => {
    expect(pageLine(game())).toBe('Play alone or with others. Both can earn COD.')
    expect(pageLine(game({ rules: [] }))).toBe('Play alone or with others. Matches with others can earn COD.')
    expect(pageLine(game({ prize: false, win: null, rules: [{ ...BOSS, counts: ['alone'] }] }))).toBe('Play alone or with others. Runs alone can earn COD.')
    expect(pageLine(game({ rules: [], win: null }))).toBe('Play alone or with others.')
    expect(pageLine(game({ none: true }))).toBeNull()
    expect(pageLine(game({ rests: 'away' }))).toBeNull()
  })
  test('a contest only explains two lists where there can be two', () => {
    expect(describeContest(contest() as never, 'COD', false)).not.toContain('list each')
    expect(describeContest(contest() as never, 'COD', true)).toContain('list each')
  })
})

// ---- Around a match -------------------------------------------------------------------------------------

const people = (n: number): RoomInfo['people'] => ['Red Fox', 'Blue Owl', 'Green Hare', 'Yellow Crab'].slice(0, n).map((name, seat) => ({ seat, name, looks: [], state: 'here' }))
const room = (more: Partial<RoomInfo> = {}): RoomInfo => ({ seat: 0, people: people(4), way: 'versus', as: 'last', most: 8, side: 1, bots: true, phase: 'result', left: 9, host: 0, era: 1, match: 1, ...more })
const match = (places: (number | null)[] | null, got: Partial<MatchGot> | null) => ({ n: 1, id: 'a', names: [], worth: null, over: 'done' as const, midway: false, places, got: got && { waits: false, place: null, won: false, prize: 0, lines: [], why: null, ...got } })
const told = (places: (number | null)[] | null, got: Partial<MatchGot> | null, r: Partial<RoomInfo> = {}) => resultOf({ match: match(places, got), room: room(r) }, game())!

describe('before a match', () => {
  const says = (w: Partial<MatchWorth>) => worthLines({ counts: 'all', prize: 0, why: null, ...w }, game(), NOW)
  test('the sentences of the plan', () => {
    expect(says({ prize: 9800 })).toEqual({ text: 'This match counts. If you win, you get 9,800 COD.', why: null })
    expect(says({ why: 'coins' })).toEqual({ text: 'This match counts.', why: 'To win prizes you need 10,000 COD. You keep them.' })
    // The site says what counts for this match. What the page knows can be a quarter of a minute old.
    expect(says({ why: 'coins', need: 250_000 }).why).toBe('To win prizes you need 250,000 COD. You keep them.')
    expect(says({ why: 'twice' }).why).toBe('You have won two prizes today. The next one is possible in 4h 0m.')
    expect(says({ counts: 'none', why: 'link' }).text).toBe('This match is for fun.')
    expect(says({ counts: 'points', why: 'late' }).text).toBe('Points count. The win is for fun.')
  })
  test('no reason ever shows a gap that was not filled in', () => {
    for (const why of Object.keys(BEFORE_WHY) as (keyof typeof BEFORE_WHY)[]) expect(says({ why }).why, why).not.toMatch(/[{}]/)
    for (const why of [...Object.keys(BEFORE_WHY), ...Object.keys(AFTER_WHY)] as NonNullable<MatchGot['why']>[]) expect(told([1, 2, 3, 4], { why, prize: 50 }).why ?? '', why).not.toMatch(/[{}]/)
  })
  test('during the match only the sum stays, and only when there is one', () => {
    expect(prizeLine({ counts: 'all', prize: 9800, why: null }, game())).toBe('If you win: 9,800 COD')
    expect(prizeLine({ counts: 'all', prize: 0, why: 'guest' }, game())).toBeNull()
    expect(prizeLine(null, game())).toBeNull()
  })
})

describe('after a match', () => {
  test('a win: the place, what it brings, and no reason', () => {
    expect(told([1, 2, 3, 4], { place: 1, won: true, prize: 9800, lines: ['9,800 COD are on their way to your wallet.'] })).toEqual({ title: 'You won.', lines: ['9,800 COD are on their way to your wallet.'], why: null, guest: false, waits: false })
  })
  test('while the site checks, the place on this screen stands there, and nothing is promised', () => {
    const r = told([3, 1, 2, 4], { waits: true, why: 'waits' })
    expect(r).toEqual({ title: 'You came in third of 4.', lines: [], why: 'Your result is being checked. You can close this page.', guest: false, waits: true })
    // First on the own screen is not a win yet.
    expect(told([1, 2, 3, 4], null).title).toBe('You came in first of 4.')
  })
  test('the place of the site counts, and not the one of this screen', () => {
    expect(told([1, 2, 3, 4], { place: 2, why: 'differ' }).title).toBe('You came in second of 4.')
  })
  test('exactly one reason, and one about the prize is not said twice', () => {
    expect(told([1, 2], { place: 1, won: true, why: 'waits', lines: ['Your prize of 9,800 COD is on its way.'] }).why).toBeNull()
    expect(told([2, 1], { place: 2, why: 'guest' })).toMatchObject({ why: 'Sign in and your next match counts.', guest: true })
    // He has done it, and the same card is still there.
    expect(resultOf({ match: match([2, 1], { place: 2, why: 'guest' }), room: room() }, game(), true)).toMatchObject({ why: 'You are signed in. Your next match counts.', guest: false })
    expect(told([1, 2], { place: 1, won: true, prize: 7000, why: 'dear' }).why).toContain('bought 7,000 COD')
  })
  test('the same result as somebody else: both came in first, as they have seen it, and he reads why nobody has won', () => {
    expect(told([1, 1, 3], { place: null, why: 'even' })).toMatchObject({ title: 'You share first place with another player.', why: 'Somebody else has the same result as you, so nobody gets the win. Points count.' })
  })
  test('out of the room in the second in which he has won: he still reads that he has, and why there is no next match', () => {
    const over = { match: match([1, 2], { place: 1, won: true, why: 'waits', lines: ['Your prize of 9,800 COD is on its way.'] }), room: room() }, text = 'This game is for one player.'
    expect(outOf(over, text, game())).toEqual({ title: 'You won.', lines: ['Your prize of 9,800 COD is on its way.'], why: null, text: 'There is no next match for you here. This game is for one player.' })
    expect(outOf({ match: { ...match([1, 2], null), over: null }, room: room() }, text, game())).toEqual({ title: 'You are not in the room', lines: [], why: null, text })
  })
  test('a team has no places', () => {
    expect(told(null, { place: null }, { way: 'team', as: null }).title).toBe('The match is over.')
  })
  test('nothing is shown while a match goes on', () => {
    expect(resultOf({ match: { ...match([1, 2], null), over: null }, room: room() }, game())).toBeNull()
  })
  test('news about a match from before says so, and silence stays silence', () => {
    const got: MatchGot = { waits: false, place: 1, won: true, prize: 9800, lines: ['9,800 COD are on their way to your wallet.'], why: null }
    expect(lateNews(got, game())).toBe('You won your last match. 9,800 COD are on their way to your wallet.')
    expect(lateNews({ ...got, won: false, lines: [], why: 'differ' }, game())).toMatch(/^About your last match: The screens did not agree/)
    expect(lateNews({ ...got, won: false, lines: [], why: 'guest' }, game())).toBeNull()
    // Won and nothing came: that needs a reason too.
    expect(lateNews({ ...got, lines: [], why: 'sold', need: 50_000 }, game())).toBe('You won your last match. You no longer hold 50,000 COD, so the prize stays in the pot.')
  })
})

describe('who is here', () => {
  test('places nobody has taken', () => {
    expect(freePlaces(room())).toBe('4 free places. Computer players take them.')
    expect(freePlaces(room({ bots: false, most: 5 }))).toBe('1 free place.')
    expect(freePlaces(room({ most: 4 }))).toBe('Every place is taken.')
    // Computers alone are no match, so they are not offered next to "One more person is needed".
    expect(freePlaces(room({ people: people(1) }))).toBe('7 free places.')
  })
  test('Start says what it starts', () => {
    expect(startWords(room())).toBe('Start')
    // Against computers alone nobody can be the last one standing.
    expect([needsOneMore(room({ people: people(1) })), startWords(room({ people: people(1) }))]).toEqual([true, 'One more person is needed'])
    expect(startWords(room({ people: people(1), as: 'race' }))).toBe('Start with computer players')
    expect(startWords(room({ people: people(1), as: 'race', bots: false }))).toBe('Start alone')
    expect(startWords(room({ people: people(1), as: 'turns', bots: false }))).toBe('One more person is needed')
    expect(startWords(room({ people: people(2), side: 2 }))).toBe('One more person is needed')
  })
  test('the card behind a link', () => {
    const look = { names: ['Red Fox', 'Blue Owl'], people: 2, most: 8, way: 'versus', phase: 'waiting', left: null } as const
    expect(lookWords({ ...look, names: [...look.names] }, 'last')).toBe('Red Fox and Blue Owl are here. 2 of 8.')
    expect(lookWords({ ...look, names: ['Red Fox'], people: 1 }, 'last')).toBe('Red Fox is here. 1 of 8.')
    expect(lookWords({ ...look, names: [], people: 0 }, 'last')).toBe('Nobody is there right now. Go in first, and the others find you there.')
    expect(lookWords({ ...look, names: [...look.names], phase: 'match' }, 'last')).toBe('Red Fox and Blue Owl are here. 2 of 8. They are playing. You come in with the next match.')
    expect(lookWords({ ...look, names: [...look.names], phase: 'match' }, 'race')).toContain('You take the place of a computer player, or come in with the next match.')
    expect(lookWords({ ...look, names: [...look.names], phase: 'match' }, 'fight')).toContain('You come in at once.')
    expect(lookWords({ ...look, names: [...look.names], people: 8 }, 'last')).toContain('The room is full right now.')
  })
  test('friends hear before and after a match that nothing in a private lobby counts', () => {
    for (const s of [PRIVATE_LINE, PRIVATE_COUNTS, BEFORE_WHY.link]) expect(s).toMatch(/nothing in it counts/i)
  })
  test('the bar always has something to say', () => {
    for (const phase of ['waiting', 'countdown', 'match', 'result'] as const) for (const open of [true, false]) for (const n of [1, 2, 4]) expect(barWords({ step: 'in', open, room: room({ phase, people: people(n) }) })).toMatch(/^[A-Z0-9].{8,}$/)
    expect(barWords({ step: 'lost', open: true, room: room() })).toBe('Connection lost. Coming back')
  })
})

describe('what a frame in a room hears', () => {
  test('rules are the same list for everybody, and only what can come true there', () => {
    const g = game({ rules: [
      BOSS, rule('alone', { on: 'score', points: 5 }, 1, { counts: ['alone'] }), rule('win', { on: 'won', first: 1 }, 9), rule('whales', { on: 'end' }, 5, { who: { tier: 'whale' } }), rule('off', { on: 'end' }, 5, { on: false }), rule('later', { on: 'end' }, 5),
    ] })
    g.waitingRules = ['later']
    expect(rulesInRoom(g, 'versus').map((r) => r.id)).toEqual(['boss'])
    // No sum of coins goes into a room.
    expect(JSON.stringify(rulesInRoom(g, 'versus'))).not.toMatch(/500|COD|coins/)
  })
})
