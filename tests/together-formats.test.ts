import { describe, expect, test, vi } from 'vitest'
import { alsoRead, meetWords, togetherLine, withFormat, withFormats, withNear, withPart } from '../src/components/together/words'
import { answer, briefOf, moveOn, takesNear, type Talk } from '../src/lib/brief'
import { abilityOf, factsWays, fits, formatsOf, KNOWN, linesOf, meetOf, missing, problemsOf, readyFor, reshape, settle, togetherFor, withOwnId, type KnownId, type ManifestMatch, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type Settings } from '../src/lib/types'
import { kit } from './kit'

// The way of a shaped match through the site: read in the words of a creator, offered, kept, changed and handed to the game.

vi.mock('../src/lib/server/env', async (real) => { const e = await real<typeof import('../src/lib/server/env')>(); return { ...e, roomsAt: () => ({ url: 'http://localhost:1', mac: () => '' }) } })
await kit('together-formats')
const { saidTogether } = await import('../src/lib/server/ai/plan-together')
const { formatsSaid, matchesFrom, matchesShape, onlyNew } = await import('../src/lib/server/ai/read-format')
const { planFor, templateManifest } = await import('../src/lib/server/ai/plan')
const { wishesOf } = await import('../src/lib/server/ai/ask/locks')
const { askWithLocks, checkLock, startOf } = await import('../src/lib/server/ai/lock')
const { checkSettings } = await import('../src/lib/server/creator')

const fps = templateManifest('fps'), HAS = fps.match as ManifestMatch, plays = { rooms: fps.rooms, match: HAS }
const settings = (s: Partial<Settings> = {}): Settings => ({ ...settingsSchema.parse({}), ...s })
const ready = (id: KnownId, more: MatchDraft = {}): MatchFormat => settle({ ...KNOWN[id], known: id, ...more }, HAS.most).format
const inFps = (text: string) => saidTogether(text, fps.rooms, HAS)
const formats = (text: string) => (inFps(text)?.parts ?? []).flatMap((p) => (p.take === 'format' ? [p] : []))

describe('words of a creator', () => {
  test.each([
    ['A shooter, duo vs duo, best of 5', { sides: { as: 'equal', of: 2, count: 2 }, rounds: { of: 5 }, people: { most: 4 } }],
    ['duo contra duo, al mejor de 3', { sides: { as: 'equal', of: 2, count: 2 }, rounds: { of: 3 } }],
    ['2 gegen 2, der letzte gewinnt', { sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' } }],
    ['battle royale in squads of four, last squad wins', { sides: { as: 'equal', of: 4 }, goal: { is: 'last' }, ring: 'normal' }],
    ['3 teams of 4 players fight in a ruined city', { sides: { as: 'equal', of: 4, count: 3 }, people: { most: 12 } }],
    ['one hunter against all others, online', { sides: { as: 'uneven', sizes: [1, 0] } }],
  ] as const)('%s', (text, like) => {
    const [part] = formats(text)
    expect(part?.format).toMatchObject(like)
    expect(part?.near).toBeUndefined()
    expect(problemsOf(part!.format)).toEqual([]); expect(missing(part!.format, HAS)).toEqual([])
    expect(text).toContain(part!.said)
    expect(inFps(text)!.not).toEqual([])
  })
  test('the wish of the owner is what the page asks anyway, and no format', () => {
    expect(formats('make me a multiplayer cod like pvp game and last one to survive wins fee pot')).toEqual([])
    expect(formats('A calm game about a gardener with 3 lives, best of the day wins')).toEqual([])
  })
  test('what cannot be is said with one sentence, and the closest is offered beside it, under another name', () => {
    const said = inFps('A shooter with 4v4 capture the flag online')!, near = said.parts.find((p) => p.take === 'format')!
    expect(said.not).toEqual([expect.objectContaining({ why: 'format', text: 'This game cannot do that yet: the goal: Bring theirs home 3 times.' })])
    expect(near).toMatchObject({ near: true, format: { goal: { is: 'first' }, sides: { of: 4, count: 2 } } })
    expect(near.take === 'format' && near.format.name).not.toMatch(/flag/i)
  })
  test('more people than fit are said, and never promised', () => {
    const said = inFps('100 player battle royale online')!
    expect(JSON.stringify(said)).not.toMatch(/100 people|up to 100/i)
    expect(formats('100 player battle royale online')[0]!.format.people.most).toBe(HAS.most)
  })
  test.each([
    ['cards', 'a card duel against other players', 'versus turns'], ['cards', 'magic 1v1 duel at a table against another player', 'versus turns 2'], ['cards', 'a deck building game where you fight real people', 'versus turns'],
    ['cards', 'four player card game online', 'versus turns, no: 2'], ['cards', 'best of 3 card duel against my friend', 'Duel, no: This game cannot do that yet: rounds.'],
    ['puzzle', 'gem puzzle, race your friends to the highest score', 'versus fight'], ['puzzle', 'online puzzle duel', 'Duel'], ['puzzle', 'match three for 6 players online', 'versus 6'],
  ] as const)('%s: %s', (game, text, want) => {
    const made = templateManifest(game), s = saidTogether(text, made.rooms, made.match as ManifestMatch)!
    expect([...s.parts.map((p) => (p.take === 'format' ? p.format.name : p.take === 'together' ? [p.together.way, p.together.as, p.together.most].filter(Boolean).join(' ') : p.take)), ...s.not.map((n) => `no: ${n.why === 'format' ? n.text : n.n}`)].join(', ')).toBe(want)
    // Whatever is offered is played the way this game is played: one after the other at a table, everybody on his own board at the other.
    for (const p of s.parts) if (p.take === 'format') { const [v] = formatsOf({ match: { formats: [p.format] } }, made, 'works').formats; expect(v!.old.as).toBe(game === 'cards' ? 'turns' : 'fight') }
  })
  test('a game that cannot be shaped gets the old parts and no format', () => {
    const said = saidTogether('duo vs duo, best of 5, online', fps.rooms)
    expect((said?.parts ?? []).filter((p) => p.take === 'format')).toEqual([])
  })
})

describe('the same from a model', () => {
  const raw = (m: object) => matchesShape.parse([{ words: '', known: '', sides: '', side: 0, count: 0, people: 0, wins: '', to: 0, best_of: 0, lives: 0, ring: '', minutes: 0, ...m }])
  const text = 'Um jogo de guerra. Dois contra dois, quem ganhar tres rodadas vence.'
  test('it fills in the same parts, only with words that really stand there', () => {
    const m = raw({ words: 'Dois contra dois, quem ganhar tres rodadas vence', sides: 'equal', side: 2, count: 2, best_of: 5 })
    const got = matchesFrom(m, text, HAS)
    expect(got.parts).toMatchObject([{ take: 'format', format: { sides: { as: 'equal', of: 2, count: 2 }, rounds: { of: 5 } } }])
    expect(matchesFrom(m, 'Um jogo de cartas.', HAS)).toEqual({ parts: [], not: [] })
  })
  test('a flag stays impossible, whoever read it', () => expect(matchesFrom(raw({ words: 'Dois contra dois', sides: 'equal', side: 2, wins: 'flag' }), text, HAS).not).toHaveLength(1))
  test('what the words have found is not said twice', () => {
    const both = 'duo vs duo, best of 5', words = formatsSaid(both, HAS), m = matchesFrom(raw({ words: 'duo vs duo', sides: 'equal', side: 2, count: 2 }), both, HAS)
    expect(m.parts).toHaveLength(1); expect(onlyNew(m, words)).toEqual({ parts: [], not: [] }); expect(onlyNew(m, null)).toEqual(m)
  })
  test('the page offers both together', () => {
    const more = matchesFrom(raw({ words: 'Dois contra dois', sides: 'equal', side: 2 }), text, HAS).parts
    expect(alsoRead(null, undefined)).toBeNull(); expect(alsoRead(null, more)!.parts).toEqual(more); expect(alsoRead(inFps('duo vs duo, best of 5'), more)!.parts).toHaveLength(1 + more.length)
  })
})

describe('the lock of a launch', () => {
  const prompt = 'A shooter with 4v4 capture the flag online'
  const read = async () => askWithLocks(prompt, startOf(await planFor(prompt, { mayUseModel: false })), { mayUseModel: false })
  test('a match that cannot be had is a wish to settle, one that can is none', () => {
    expect(wishesOf(prompt, false, fps)).toEqual([expect.objectContaining({ id: 'format', says: expect.stringMatching(/cannot do that yet/) })])
    expect(wishesOf('duo vs duo, best of 5, online', false, fps)).toEqual([])
    // Where nobody can play together it is one wish and not two.
    expect(wishesOf(prompt, false, { ...fps, rooms: [], match: undefined }).map((w) => w.id)).toEqual(['together'])
  })
  test('nothing is launched before its creator has said what comes instead, and the closest is one press', async () => {
    const plan = await planFor(prompt, { mayUseModel: false }), draft = { prompt, start: undefined, brief: undefined, name: 'Red Flags', description: 'Two sides.' }
    await expect(checkLock(draft, plan, 'x')).rejects.toMatchObject({ code: 'open_wish' })
    const ask = await read(), q = ask.questions.find((x) => x.cannot === 'format')!
    expect(q.answers.map((a) => a.id)).toEqual(['near', 'leave'].map((id) => (id === 'leave' ? q.answers.at(-1)!.id : id))); expect(q.answers[0]!.text).toMatch(/^The closest: 4 against 4/)
    const talk: Talk = answer({ ...moveOn(null, prompt, ask) }, { question: q, pick: 'near' })
    expect(takesNear(talk)).toBe(true)
    await expect(checkLock({ ...draft, brief: briefOf(talk) }, plan, 'x')).resolves.toMatchObject({ not: [expect.objectContaining({ id: 'format' })] })
    const book = withNear(plan.together, { economy: blankEconomy(), settings: settings() })
    expect(book.settings.match!.formats).toMatchObject([{ goal: { is: 'first' }, sides: { of: 4, count: 2 } }])
    expect(checkSettings(book.settings, [], fps.without, undefined, plays).match).toBeDefined()
  })
})

describe('shaping it', () => {
  test('the ready-made ones can all be played, and none stands there twice', () => {
    for (const m of [HAS, abilityOf([{ way: 'versus', as: 'last', most: 8, line: 'x', bots: true }])!]) {
      const all = readyFor(m)
      expect(all.length).toBeGreaterThan(0); expect(new Set(all.map((f) => linesOf(f).join())).size).toBe(all.length)
      for (const f of all) { expect(problemsOf(f), f.id).toEqual([]); expect(fits(f, m).can, f.id).toBe('now') }
    }
    expect(readyFor(HAS).map((f) => f.id)).toEqual(['battle-royale', 'duos', 'squads', 'team-deathmatch', 'free-for-all', 'duel', 'gun-game', 'juggernaut'])
  })
  test('whatever is changed, what comes out can be played', () => {
    const sets: MatchDraft[] = [
      { sides: { as: 'each' } }, { sides: { as: 'equal', of: 2, count: 2 } }, { sides: { as: 'equal', of: 4, count: 3 } }, { sides: { as: 'equal', of: 8, count: 2 } }, { sides: { as: 'equal', of: 3 } }, { sides: { as: 'uneven', sizes: [1, 0] } }, { sides: { as: 'together' } },
      { goal: { is: 'last' } }, { goal: { is: 'most', of: 'points' } }, { goal: { is: 'most', of: 'beaten' } }, { goal: { is: 'first', of: 'beaten', to: 30 } }, { rounds: { of: 5, win: 'best', swap: false } }, { rounds: { of: 1, win: 'best', swap: false } },
      { beaten: { then: 'back', lives: 3, after: 5, help: false } }, { beaten: { then: 'back', after: 0, help: false } }, { beaten: { then: 'out', help: true } }, { ring: 'fast' }, { ring: null }, { friendlyFire: true }, { fill: 0 }, { fill: 8 }, { people: { least: 2, most: 6 } }, { people: { least: 2, most: 24 } }, { time: { minutes: 10, up: 'nobody' } }, { kit: { find: true, climb: true } },
    ]
    for (const start of readyFor(HAS)) for (const a of sets) for (const b of sets) {
      const f = reshape(reshape(start, a, HAS), b, HAS)
      expect(problemsOf(f), JSON.stringify([start.id, a, b])).toEqual([]); expect(missing(f, HAS), JSON.stringify([start.id, a, b])).toEqual([])
    }
  })
  test('what was asked for last is what counts', () => {
    const f = reshape(ready('battle-royale'), { sides: { as: 'equal', of: 2, count: 2 } }, HAS)
    expect(f).toMatchObject({ sides: { of: 2, count: 2 }, people: { most: 4 } })
    expect(reshape(f, { goal: { is: 'most', of: 'points' } }, HAS)).toMatchObject({ goal: { is: 'most' }, rounds: { of: 1 }, sides: { of: 2, count: 2 } })
  })
  test('two of the same name keep apart', () => {
    const a = ready('duel'), b = withOwnId(a, [a]), c = withOwnId(a, [a, b])
    expect(new Set([a, b, c].map((f) => f.id)).size).toBe(3); expect(new Set([a, b, c].map((f) => f.name)).size).toBe(3)
  })
})

describe('in the settings of a game', () => {
  const two = [ready('duel'), ready('squads')]
  test('a way to play brings the old field with it, and the last one gone takes it away', () => {
    const s = withFormats(settings(), two)
    expect(s).toMatchObject({ together: { way: 'versus' }, match: { formats: [{ id: 'duel' }, { id: 'squads' }] } })
    expect(settingsSchema.parse(s)).toEqual(s)
    const none = withFormats(s, [])
    expect([none.match, none.together]).toEqual([undefined, undefined])
    let full = settings()
    for (const f of [...readyFor(HAS), ...readyFor(HAS)]) full = withFormat(full, f)
    expect(full.match!.formats).toHaveLength(5); expect(settingsSchema.safeParse(full).success).toBe(true)
    expect(togetherFor([ready('duel'), settle({ sides: { as: 'together' }, goal: { is: 'game' } }, 8).format])).toEqual({ way: 'both' })
  })
  test('the server keeps only what the game can do, and works out the old field itself', () => {
    const save = (match: MatchFormat[], before?: Settings, made: typeof plays | { rooms: typeof fps.rooms } = plays) => checkSettings(settingsSchema.parse({ ...settings(), match: { formats: match }, together: { way: 'team' } }), [], fps.without, before, made)
    expect(save(two)).toMatchObject({ together: { way: 'versus' }, match: { formats: two } })
    expect(() => save([ready('capture-the-flag', { sides: { as: 'equal', of: 4, count: 2 } })])).toThrow(/Capture the flag.*cannot do that yet/)
    expect(() => save(two, undefined, { rooms: fps.rooms })).toThrow(/one player so far/)
    // It was good when it was chosen. A new version that cannot do it does not make every other change impossible.
    expect(save(two, save(two), { rooms: fps.rooms }).match).toEqual({ formats: two })
    expect(checkSettings(settingsSchema.parse({ ...settings(), match: { formats: two }, together: { way: 'alone' } }), [], fps.without, undefined, plays).match).toBeUndefined()
  })
  test('the page shows them by name, and the game gets every one with its old way beside it', () => {
    const s = withFormats(settings(), two), view = meetOf(s, plays, 'works')
    expect(view.ways.map((w) => [w.format, w.name, w.way])).toEqual([['duel', 'Duel', 'versus'], ['squads', 'Squads', 'versus']]); expect(view.ways[1]!.lines).toEqual(linesOf(two[1]!))
    const facts = factsWays(s, plays, 'works')
    expect(facts.formats).toEqual(two); for (const w of facts.ways) { expect(w.most).toBeLessThanOrEqual(8) }
    expect(meetWords(s, plays)).toContain('Duel, 2 people'); expect(togetherLine(s, { rooms: [] })).toBe('Waits until your game can do it.')
    expect(meetOf(s, plays, 'broken')).toMatchObject({ ways: [] })
  })
  test('a way with a goal of its own is marked, because a win in it brings no coins', () => {
    const cows = settle({ id: 'cows', name: 'Cows', sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'own', id: 'cows', words: 'Most cows in the own barn' } }).format
    const barn = { ...plays, match: { ...plays.match!, goals: [...plays.match!.goals, { is: 'own' as const, id: 'cows' }] } }, { ways, waits } = meetOf(withFormats(settings(), [two[0]!, cows]), barn, 'works')
    expect(waits).toEqual([]); expect(ways.map((w) => [w.format, w.way, w.points])).toEqual([['duel', 'versus', undefined], ['cows', 'versus', true]])
  })
  test('without a format nothing is different', () => {
    const s = settings({ together: { way: 'versus' } })
    expect(factsWays(s, plays, 'works').formats).toBeUndefined(); expect(meetOf(s, plays, 'works').ways.every((w) => w.format === undefined)).toBe(true)
  })
  test('a part of the description is one press', () => {
    const [part] = formats('duo vs duo, best of 5'), book = withPart(part!, { economy: blankEconomy(), settings: settings() })
    expect(book.settings.match!.formats).toEqual([part!.format]); expect(withPart(part!, book).settings.match!.formats).toHaveLength(1)
  })
})

test('friends who play together without a number are as many as the game takes, and nobody is asked about it', async () => {
  const { readFileSync, readdirSync } = await import('node:fs'), games = readdirSync('games/templates').flatMap((id) => { const m = JSON.parse(readFileSync(`games/templates/${id}/manifest.json`, 'utf8')) as { match?: ManifestMatch }; return m.match ? [[id, m.match] as const] : [] })
  expect(games.length).toBeGreaterThan(5)
  for (const [id, has] of games) for (const text of ['Fight monsters with an axe together with friends, wave after wave, and a big boss.', 'Survive the waves together with friends', 'co-op against a boss with my friends']) {
    const said = formatsSaid(text, has)
    expect(said?.not.map((n) => n.text).join(' ') ?? '', `${id}: ${text}`).not.toMatch(/people fit into one match/)
  }
  // Whoever names a number that is too high still hears it.
  expect(formatsSaid('Survive 10 waves together, 8 players in one team', games.find(([id]) => id === 'slasher')![1])?.not.map((n) => n.text).join(' ')).toMatch(/Up to 4 people/)
})
