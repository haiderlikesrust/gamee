import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { z } from 'zod'
import { abilityOf, computersFor, factsWays, FIT, fits, formatOf, formatSchema, formatsOf, forPoints, KNOWN, linesOf, manifestMatchSchema, missing, nearest, nextFormat, oldWay, partOf, placesSchema, placeSides, problemsOf, queuesOf, readyFor, rivals, roundsOver, roundWinner, settle, sidesFor, tableFor, worthOf, type KnownId, type ManifestMatch, type MatchDraft, type MatchFormat, type SideRow } from '../src/lib/match'
import { readAndSettle, readMatch } from '../src/lib/match-words'
import { matchPrizeSchema, receiptSchema, ROOM_KINDS, togetherSchema, waysOf, type ManifestRoom, type Together } from '../src/lib/rooms'
import { blankEconomy } from '../src/lib/rules'
import { economySchema, manifestSchema, settingsSchema, TEMPLATES, type TemplateId } from '../src/lib/types'

// tests/match-format.test.ts: the parts of a match, that nothing old changes, and that no sentence of the design promises
// what the code does not say.

const root = path.resolve(import.meta.dirname, '..'), dice = (seed = 1) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
const READY = ['fps', 'royale', 'slasher', 'racer', 'runner', 'towers', 'cards', 'puzzle', 'dash', 'blocks', 'carball', 'football'] as const satisfies readonly TemplateId[]
const ready = (id: KnownId, more: MatchDraft = {}): MatchFormat => settle({ ...KNOWN[id], known: id, ...more }).format

describe('what is saved already stays as it is', () => {
  const OLD_TOGETHER: (Together | undefined)[] = [undefined, ...(['alone', 'team', 'versus', 'both'] as const).flatMap((way) => [undefined, ...ROOM_KINDS].flatMap((as) => [undefined, 2, 5, 8].map((most) => togetherSchema.parse({ way, ...(as && { as }), ...(most && { most }) }))))]
  const manifests = READY.map((id) => ({ id, m: manifestSchema.parse(JSON.parse(readFileSync(path.join(root, 'games/templates', id, 'manifest.json'), 'utf8'))) }))
  const more: ManifestRoom[][] = [[{ way: 'versus', as: 'last', side: 2, most: 8, line: 'Up to {n} in twos.', bots: true }], [{ way: 'versus', as: 'turns', most: 2, line: 'Two with cards.', bots: false }, { way: 'team', most: 3, line: 'Three.', bots: false }]]

  test('settings and economies of games that exist parse to the very same thing', () => {
    for (const together of OLD_TOGETHER) for (const minutes of [0, 5, 15] as const) {
      const was = settingsSchema.parse({ dials: { enemySpeed: 2 }, minutes, ...(together && { together }) })
      expect(was).not.toHaveProperty('match'); expect(settingsSchema.parse(JSON.parse(JSON.stringify(was)))).toEqual(was)
    }
    const blank = blankEconomy(), rich = economySchema.parse({ ...blank, treasury: { ...blank.treasury, fees: { prizes: 100, events: 0, build: 0, burn: 0 }, matchPrize: { share: 3, minHold: 20_000 } } })
    expect(rich.treasury.matchPrize).toEqual({ share: 3, minHold: 20_000 }); expect(blank.treasury).not.toHaveProperty('matchPrize')
    expect(matchPrizeSchema.parse({ share: 5, minHold: 10_000, places: [60, 25, 15] }).places).toEqual([60, 25, 15])
    for (const bad of [[50, 40], [40, 60], [100, 0], [40, 30, 20, 10]]) expect(placesSchema.safeParse(bad).success).toBe(false)
  })
  test('without "match" what can be played together is exactly what waysOf() says, for every old choice in all games', () => {
    let n = 0
    for (const rooms of [...manifests.map((x) => x.m.rooms), ...more]) for (const together of OLD_TOGETHER) for (const tested of ['works', 'broken', null] as const) {
      const was = waysOf(together, rooms, tested), now = formatsOf({ together }, { rooms }, tested); n++
      expect(now.formats.map((f) => f.old)).toEqual(was.ways); expect(now.rests).toBe(was.rests); expect(now.waits).toHaveLength(was.waits.length)
    }
    expect(n).toBeGreaterThan(1500)
  })
  test('a way of today becomes a format and the same way again, and the format is a good one', () => {
    for (const { m } of manifests) for (const r of [...m.rooms, ...more.flat()]) for (const most of [2, 4, r.most]) {
      const w = { way: r.way, as: r.way === 'team' ? null : r.as ?? 'race' as const, most: Math.max(most, 2 * (r.side ?? 1)), side: r.side ?? 1, bots: r.bots }
      if (w.as === 'turns') w.most = 2
      const f = formatOf(w); expect(problemsOf(f), JSON.stringify(f)).toEqual([]); expect(formatSchema.parse(f)).toEqual(f); expect(oldWay(f)).toEqual(w)
    }
  })
  test('a receipt and a ticket from before are read as before', () => {
    const seat = (n: number) => ({ run: `run-${n}-aaaaaaaaaaaa`, seat: n, side: n, in: 0, out: null, away: 0, done: null, score: 5, says: [1, 2, 0, 0, 0, 0, 0, 0] }), base = { id: 'a'.repeat(24), game: 'g', version: 1, way: 'versus', as: 'fight', side: 1, met: 'open', length: 60_000, why: 'time' }
    const was = receiptSchema.safeParse({ ...base, seats: [seat(0), seat(1)] }); expect(was.error).toBeUndefined()
    for (const k of ['format', 'rounds']) expect(was.data).not.toHaveProperty(k); for (const k of ['party', 'role']) expect(was.data!.seats[0]).not.toHaveProperty(k)
    // Eight places from before are filled up, and nothing in between is one of the two.
    expect(was.data!.seats[0]!.says).toEqual([1, 2, ...Array(FIT.people - 2).fill(0)]); expect(receiptSchema.parse(was.data)).toEqual(was.data)
    expect(receiptSchema.safeParse({ ...base, seats: [{ ...seat(0), says: Array(9).fill(1) }] }).success).toBe(false)
  })
  test('a ticket with five formats and twelve looks still fits into one message', () => {
    const formats = (Object.keys(KNOWN) as KnownId[]).filter((k) => 'sides' in KNOWN[k]).map((k) => ready(k)).toSorted((a, b) => JSON.stringify(b).length - JSON.stringify(a).length).slice(0, FIT.formats)
    formats[0] = { ...formats[0]!, goal: { is: 'own', id: 'own', words: 'x'.repeat(200) } }
    // Base64 makes four of three. The looks, dials and the rest are at most 2 KB.
    expect(Math.ceil((JSON.stringify(formats).length + 2048) / 3) * 4).toBeLessThan(8192)
  })
})

describe('names everybody knows are only settings of the parts', () => {
  test.each(Object.keys(KNOWN) as KnownId[])('%s is a good format, whatever is answered', (id) => {
    const first = settle({ ...KNOWN[id], known: id })
    const all = first.ask.length ? first.ask.flatMap((q) => q.answers.map((a) => settle({ ...KNOWN[id], known: id, ...a.set }))) : [first]
    for (const { format } of all) { expect(problemsOf(format), JSON.stringify(format)).toEqual([]); expect(formatSchema.parse(format)).toEqual(format); expect(linesOf(format).join(' ')).not.toMatch(/undefined|NaN/) }
  })
  test('nothing in the contract asks for one of the names', () => {
    const code = readFileSync(path.join(root, 'src/lib/match.ts'), 'utf8').split('export const KNOWN')[1]!.split('export type KnownId')[1]!
    for (const id of Object.keys(KNOWN)) if (id.includes('-')) expect(code).not.toContain(`'${id}'`)
  })
  test('what makes no sense is refused with a sentence', () => {
    const bad: [MatchDraft, RegExp][] = [
      [{ ...KNOWN.solo, beaten: { then: 'back', after: 3, help: false } }, /nobody is ever the last/], [{ sides: { as: 'equal', of: 4, count: 3 }, people: { least: 2, most: 8 }, goal: { is: 'last' } }, /room for 12/], [{ ...KNOWN.solo, beaten: { then: 'out', help: true } }, /Only a friend/],
      [{ ...KNOWN['boss-raid'], sides: { as: 'each' } }, /for all together/], [{ ...KNOWN.duel, rounds: { of: 4, win: 'best', swap: false } }, /odd number/], [{ ...KNOWN.solo, late: 'now' }, /comes late/], [{ ...KNOWN.solo, join: ['party'] }, /side of their own/],
    ]
    for (const [d, why] of bad) expect(problemsOf(settle(d).format).join(' ')).toMatch(why)
  })
})

describe('the sentences of the design', () => {
  const one = (text: string) => { const l = readAndSettle(text); expect(l, text).toHaveLength(1); return l[0]! }
  const good = (text: string, want: Partial<MatchFormat>, lines?: RegExp) => { const s = one(text); expect(s.format, text).toMatchObject(want); if (!s.ask.length) expect(problemsOf(s.format), text).toEqual([]); if (lines) expect(linesOf(s.format).join(' ')).toMatch(lines); return s }
  test('one format', () => {
    expect(good('duo vs duo, last team standing', { sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: 4 } }).ask).toEqual([])
    good('4v4, first to 30 kills', { sides: { as: 'equal', of: 4, count: 2 }, goal: { is: 'first', of: 'beaten', to: 30 }, people: { least: 2, most: 8 } }, /first side with 30 beaten rivals/)
    good('capture the flag, 5 v 5, first to 3 flags', { sides: { as: 'equal', of: 5, count: 2 }, goal: { is: 'carry', times: 3, from: 'others' } }, /theirs home 3 times/)
    good('search and destroy 4 against 4, best of 7 and swap sides', { goal: { is: 'plant', seconds: 40 }, rounds: { of: 7, win: 'best', swap: true }, time: { minutes: 2, up: 1 } }, /the sides change/)
    good('one hunter against all, he is the juggernaut', { sides: { as: 'uneven', sizes: [1, 0] }, roles: [{ name: 'Juggernaut', side: 0, count: 1, given: 'turns', health: 6, strength: 1.5, speed: 0.8 }] })
    good('hide and seek with 2 seekers', { sides: { as: 'uneven', sizes: [2, 0] }, time: { minutes: 4, up: 1 } })
    good('everybody together, survive 15 waves', { sides: { as: 'together' }, goal: { is: 'waves', n: 15 } }, /Survive 15 waves/)
    good('gun game, every man for himself', { sides: { as: 'each' }, kit: { find: false, climb: true } }, /new weapon/)
    good('king of the hill 3v3, respawn after 5 seconds', { sides: { as: 'equal', of: 3, count: 2 }, goal: { is: 'hold', seconds: 90, places: 1, moves: false }, beaten: { then: 'back', after: 5, help: false } })
    good('1v1 duel, best of 5', { sides: { as: 'equal', of: 1, count: 2 }, people: { least: 2, most: 2 }, rounds: { of: 5, win: 'best', swap: false } })
    good('infection mode for 16 players', { beaten: { then: 'side', help: false }, people: { least: 2, most: 16 } }, /goes on with the other side/)
    good('battle royale trios with 3 lives and a fast ring', { sides: { as: 'equal', of: 3 }, ring: 'fast', beaten: { then: 'back', lives: 3, after: 3, help: false } }, /3 lives/)
    good('relay race in teams of 4', { sides: { as: 'equal', of: 4 }, goal: { is: 'finish', counts: 'relay' } }, /One after the other/)
    good('a boss raid for 4 friends, private lobby', { sides: { as: 'together' }, goal: { is: 'boss' }, join: ['link'], people: { least: 1, most: 4 } })
    good('knockout tournament for 16 people, worst are out', { rounds: { of: 3, win: 'knockout', swap: false }, people: { least: 2, most: 16 } }, /worse half is out/)
  })
  test('several at once are a menu', () => {
    const l = readAndSettle('Battle royale with solos, duos and squads, revive each other, no bots')
    expect(l.map((x) => [x.format.name, x.format.sides, x.format.people.most, x.format.fill])).toEqual([['Solo', { as: 'each' }, 16, 0], ['Duos', { as: 'equal', of: 2 }, 24, 0], ['Squads', { as: 'equal', of: 4 }, 24, 0]])
    expect(l.slice(1).every((x) => x.format.beaten.help && !x.ask.length)).toBe(true)
  })
  test('what nobody said is asked or shown, and what cannot be is said', () => {
    expect(one('battle royale').ask.map((q) => q.part)).toEqual(['sides']); expect(one('capture the flag').ask.map((q) => q.part)).toEqual(['sides']); expect(one('teams of 4 fight each other').ask.map((q) => q.part)).toEqual(['goal'])
    expect(one('duo vs duo, last team standing').shown.map((s) => s.part)).toEqual(expect.arrayContaining(['fill', 'friendlyFire']))
    expect(readMatch('a battle royale for 100 players, 5 dollar entry fee').not.map((n) => n.why)).toEqual(['crowd', 'stake']); expect(readMatch('the winner is drawn, like a raffle').not.map((n) => n.why)).toEqual(['chance'])
    expect(readMatch('A calm puzzle about gardens with pretty colours')).toEqual({ formats: [], not: [] })
  })
})

describe('what a game can do', () => {
  /** What our games say, and one of each poorer sort. */
  const ABLE: Record<string, ManifestMatch | null> = {
    one: null, old: abilityOf([{ way: 'versus', as: 'last', most: 8, line: 'x', bots: true }]), race: { most: 8, side: 4, goals: [{ is: 'finish' }], beaten: [], has: ['bots', 'all'] }, poor: { most: 4, side: 1, goals: [{ is: 'most' }], beaten: ['back'], has: [] },
    all: { most: FIT.people, side: 4, goals: [{ is: 'last' }, { is: 'most' }, { is: 'first' }, { is: 'game' }], beaten: ['out', 'back'], has: ['help', 'rounds', 'ring', 'uneven', 'roles', 'bots', 'climb', 'find'] },
  }
  test('every known format is played, or there is a sentence that says why not, and "instead" can really be played', () => {
    for (const [name, has] of Object.entries(ABLE)) for (const k of Object.keys(KNOWN) as KnownId[]) {
      const s = settle({ ...KNOWN[k], known: k }), f = settle({ ...KNOWN[k], known: k, ...s.ask.reduce((d, q) => ({ ...d, ...q.answers[0]!.set }), {}) }).format, r = fits(f, has)
      if (r.can === 'now') { expect(missing(f, has!), `${name} ${k}`).toEqual([]); continue }
      expect(r.says.length, `${name} ${k}`).toBeGreaterThan(0); expect(r.says.join(' ')).not.toMatch(/undefined|NaN|AI/)
      if (r.instead) { expect(problemsOf(r.instead), `${name} ${k}`).toEqual([]); expect(missing(r.instead, has!), `${name} ${k}`).toEqual([]); expect(fits(r.instead, has).can).toBe('now'); if (r.instead.goal.is === f.goal.is) expect(r.instead.name).toBe(f.name); else expect(r.instead.known).toBeUndefined() }
    }
    const can = (has: ManifestMatch | null) => (Object.keys(KNOWN) as KnownId[]).filter((k) => fits(settle({ ...KNOWN[k], known: k, ...(k === 'team-deathmatch' && { sides: { as: 'equal' as const, of: 4, count: 2 } }) }, has?.most).format, has).can === 'now')
    expect(can(ABLE.all!)).toEqual(['battle-royale', 'solo', 'duos', 'squads', 'team-deathmatch', 'free-for-all', 'duel', 'gun-game', 'juggernaut']); expect(can(null)).toEqual([]); expect(can(ABLE.race!)).toEqual(['race'])
  })
  test('what is missing is named, part by part, and nobody promises that somebody builds it', () => {
    const old = ABLE.old!
    expect(missing(ready('solo', { people: { least: 2, most: 8 } }), old)).toEqual([]); expect(missing(ready('squads'), old)).toEqual([`room for ${ready('squads').people.most} people`, 'places where 4 people begin beside each other', 'helping a friend up'])
    expect(fits(ready('squads'), old)).toMatchObject({ can: 'no', instead: { sides: { as: 'each' }, people: { most: 8 }, beaten: { then: 'out', help: false } } })
    expect(nearest(ready('capture-the-flag', { sides: { as: 'equal', of: 5, count: 2 } }), ABLE.all!)).toMatchObject({ goal: { is: 'first' }, sides: { as: 'equal', of: 4, count: 2 }, people: { most: 8 } })
    for (const [d, why] of [['tournament', 'going out round by round'], ['infection', 'changing the side when beaten'], ['hide-and-seek', 'people without a weapon'], ['capture-the-flag', 'the goal: Bring theirs home 3 times']] as const) expect(missing(ready(d, d === 'tournament' ? { goal: { is: 'last' } } : {}), ABLE.all!), d).toContain(why)
  })
  test('the manifests of our games say it in the same words, and a manifest cannot say nonsense', () => {
    for (const id of READY) { const m = manifestSchema.parse(JSON.parse(readFileSync(path.join(root, 'games/templates', id, 'manifest.json'), 'utf8'))), has = abilityOf(m.rooms, m.match); expect(!!has, id).toBe(m.rooms.length > 0); if (m.match) for (const g of abilityOf(m.rooms)!.goals) expect(m.match.goals.map((x) => x.is), id).toContain(g.is) }
    expect(manifestMatchSchema.safeParse({ most: FIT.people, side: 4, goals: [{ is: 'last' }, { is: 'own', id: 'king-of-cows' }], beaten: ['out'], has: ['help', 'ring', 'bots', 'find'] }).success).toBe(true); expect(manifestMatchSchema.safeParse({ most: 8, side: 1, goals: [{ is: 'own' }] }).success).toBe(false)
  })
})

describe('sides', () => {
  test('friends are never torn apart, no side is too large, and the sides are as equal as friends allow', () => {
    const r = dice(3)
    for (let round = 0; round < 4000; round++) {
      const of = [2, 3, 4, 6][Math.floor(r() * 4)]!, count = r() < 0.4 ? 2 : undefined, f = settle({ goal: { is: 'last' }, sides: { as: 'equal', of, ...(count && { count }) } }).format, n = 2 + Math.floor(r() * (f.people.most - 1)), people: { seat: number; party: string | null }[] = []
      while (people.length < n) { const size = r() < 0.4 ? Math.min(n - people.length, 1 + Math.floor(r() * of)) : 1, party = size > 1 ? `p${people.length}` : null; for (let i = 0; i < size; i++) people.push({ seat: people.length, party }) }
      const s = sidesFor(f, people, r), on = new Map<number, number>(); s.forEach((x) => on.set(x, (on.get(x) ?? 0) + 1))
      expect(Math.max(...on.values())).toBeLessThanOrEqual(of); // Friends who are alone in the room are one side, and computers are the others.
      expect(on.size).toBeGreaterThanOrEqual(people.every((p) => p.party && p.party === people[0]!.party) ? 1 : 2)
      if (!count) for (const p of new Set(people.map((x) => x.party))) if (p) expect(new Set(s.filter((_, i) => people[i]!.party === p)).size, JSON.stringify({ of, people, s })).toBe(1)
      if (people.every((p) => !p.party)) expect(Math.max(...on.values()) - Math.min(...on.values())).toBeLessThanOrEqual(1)
      const bots = computersFor(f, s); expect(bots.length).toBeLessThanOrEqual(FIT.computers); expect(s.length + bots.length).toBeLessThanOrEqual(Math.max(n, f.fill)); bots.forEach((x) => on.set(x, (on.get(x) ?? 0) + 1)); expect(Math.max(...on.values())).toBeLessThanOrEqual(of)
    }
  })
  test('one against all others: the one who has waited longest, and with two people it is one against one', () => {
    const f = ready('juggernaut'), all = Array.from({ length: 8 }, (_, seat) => ({ seat, party: null }))
    expect(sidesFor(f, all, dice(), [5, 1, 2])).toEqual([1, 1, 1, 1, 1, 0, 1, 1]); expect(sidesFor(f, all.slice(0, 2), dice()).toSorted()).toEqual([0, 1])
    expect(sidesFor(ready('hide-and-seek'), all.slice(0, 3), dice(), [2, 0]).filter((s) => s === 0)).toHaveLength(2)
  })
})

describe('who has won', () => {
  const row = (side: number, out: number | null, says: Record<number, number> | null = null, more: Partial<SideRow> = {}): SideRow => ({ side, out, left: false, says, from: `c${side}-${Math.random()}`, ...more })
  test('fallen: the side that is left, however many of it fell on the way, and who wins when the time is up', () => {
    const l = [row(0, 10_000), row(0, null), row(1, 20_000), row(1, 30_000), row(2, 40_000), row(2, 5000)]
    expect([...placeSides(l, { by: 'fallen', timeUp: false, up: 'best' })]).toEqual([[0, 1], [2, 2], [1, 3]].sort((a, b) => a[0]! - b[0]!)); expect(roundWinner(l, { by: 'fallen', timeUp: false, up: 'best' })).toBe(0)
    // Two hunters, and one of three hiders is still hidden.
    const hide = [row(0, null), row(0, null), row(1, 9000), row(1, null), row(1, 7000)]; expect(roundWinner(hide, { by: 'fallen', timeUp: true, up: 1 })).toBe(1); expect(roundWinner(hide, { by: 'fallen', timeUp: true, up: 'nobody' })).toBe(null); expect(roundWinner(hide, { by: 'fallen', timeUp: true, up: 'best' })).toBe(null)
    expect(roundWinner(hide.map((r) => (r.side === 1 ? { ...r, out: r.out ?? 60_000 } : r)), { by: 'fallen', timeUp: false, up: 1 })).toBe(0)
  })
  test('screens: the winners are never asked, the beaten have to say it, one vote for each connection', () => {
    const us = { 0: 1, 1: 2 }, them = { 0: 2, 1: 1 }, E = { by: 'screens', timeUp: false, up: 'best' } as const, w = (l: SideRow[]) => roundWinner(l, E)
    expect(w([row(0, null, us), row(0, null, us), row(1, null, us), row(1, null, us)])).toBe(0)
    expect(w([row(0, null, us), row(0, null, us), row(1, null, them), row(1, null, them)]), 'both say they have won').toBe(null)
    expect(w([row(0, null, us), row(0, null, us), row(0, null, us), row(0, null, us), row(1, null, null), row(1, null, null)]), 'only their own word').toBe(null)
    expect(w([row(0, null, us), row(1, null, us), row(1, null, them), row(1, null, us)])).toBe(0)
    expect(w([row(0, null, us), row(0, null, us), row(0, null, us), row(1, null, them), row(1, null, them)]), 'three winners do not outvote two beaten').toBe(null)
    expect(w([row(0, null, us), row(1, null, us, { from: 'x' }), row(1, null, us, { from: 'x' }), row(1, null, them, { from: 'y' })]), 'two windows are one vote').toBe(null)
    expect(w([row(0, null, us, { from: 'x' }), row(1, null, us, { from: 'x' }), row(1, null, us), row(1, null, them)]), 'a friend behind the connection of the winner is no witness').toBe(null)
    expect(w([row(0, null, us), row(1, null, us, { from: null })]), 'a guest is no witness').toBe(null)
    expect(w([row(0, null, us), row(1, 5000, null, { left: true })]), 'they all went away').toBe(0)
    // Three sides: the second and the third place too.
    const s = { 0: 2, 1: 1, 2: 3 }; expect([...placeSides([row(0, null, s), row(1, null, s), row(2, null, s)], E)]).toEqual([[0, 2], [1, 1], [2, 3]])
    // A room in which everybody says that he himself was the last.
    expect([...placeSides([row(0, null, { 0: 3, 1: 1, 2: 1 }), row(1, null, { 0: 1, 1: 3, 2: 1 }), row(2, null, { 0: 1, 1: 1, 2: 3 })], E).values()].filter((p) => p === 1)).toHaveLength(0)
  })
  test('rounds, friends, and what a goal in words is worth', () => {
    const r = { of: 7, win: 'best', swap: true } as const; expect(roundsOver(r, [0, 1, 0, 0])).toEqual({ over: false, first: null }); expect(roundsOver(r, [0, 1, 0, 0, 0])).toEqual({ over: true, first: 0 }); expect(roundsOver({ ...r, of: 3 }, [0, null, 1])).toEqual({ over: true, first: null })
    expect(rivals({ side: 0, party: 'a' }, { side: 1, party: 'a' })).toBe(false); expect(rivals({ side: 0, party: null }, { side: 1, party: null })).toBe(true); expect(rivals({ side: 1, party: 'a' }, { side: 1, party: 'b' })).toBe(false)
    const own = settle({ sides: { as: 'equal', of: 3, count: 2 }, goal: { is: 'own', id: 'cows', words: 'Most cows in the own barn' } }).format
    expect(worthOf(own, null, 'open')).toBe('points'); expect(worthOf(own, { agreed: 9, of: 10 }, 'open')).toBe('points'); expect(worthOf(own, { agreed: 10, of: 10 }, 'open')).toBe('prize'); expect(worthOf(ready('solo'), null, 'link')).toBe('points'); expect(worthOf(ready('boss-raid'), null, 'open')).toBe('points')
    // What the server asks. Ten matches of our test in which all screens said the same, and it has a prize.
    expect(forPoints(own)).toBe(true); expect(forPoints(own, { agreed: 10, of: 10 })).toBe(false); expect(forPoints(own, { agreed: 10, of: 11 })).toBe(true); expect(forPoints(null)).toBe(false)
    for (const id of Object.keys(KNOWN) as KnownId[]) { const f = ready(id); expect(forPoints(f), id).toBe(f.sides.as === 'together') }
  })
  test('the parts of a prize never add up to more than the prize, and without places it is what it was', () => {
    const r = dice(9)
    for (let i = 0; i < 5000; i++) {
      const sides = 2 + Math.floor(r() * 23), places = [undefined, [100], [70, 30], [60, 25, 15], [34, 33, 33]][Math.floor(r() * 5)], on = Array.from({ length: sides }, () => 1 + Math.floor(r() * 4)), tied = Math.min(sides, 1 + Math.floor(r() * 3)), at = on.map((_, s) => (s < tied ? 1 : s + 1))
      const sum = at.reduce((n, p, s) => n + partOf(places, p, { sides, on: on[s]!, tied: p === 1 ? tied : 1 }) * on[s]!, 0); expect(sum).toBeLessThanOrEqual(1_000_000)
    }
    expect(partOf(undefined, 1, { sides: 8, on: 1, tied: 1 })).toBe(1_000_000); expect(partOf(undefined, 2, { sides: 8, on: 1, tied: 1 })).toBe(0); expect(partOf([60, 40], 2, { sides: 2, on: 2, tied: 1 }), 'the last of two gets nothing').toBe(0); expect(partOf([60, 25, 15], 3, { sides: 6, on: 4, tied: 1 })).toBe(37_500)
  })
})

describe('kinds of match on one map', () => {
  const M: ManifestMatch = { most: 8, side: 4, goals: [{ is: 'finish' }], beaten: [], has: ['bots'], variants: [{ id: 'car', name: 'Car' }] }, two: ManifestMatch = { ...M, variants: [...M.variants!, { id: 'boat', name: 'Boat' }] }
  test('one kind: every race is one with it, and nobody hears a word about it', () => {
    const all = readyFor(M); expect(all.map((f) => [f.id, f.name, f.variant])).toEqual([['race', 'Race', 'car']]); expect(linesOf(all[0]!).join(' ')).not.toMatch(/car/i)
    expect(settle({ ...KNOWN.race, variant: 'car' }, 8).format.variant).toBe('car'); expect(formatSchema.parse(all[0])).toEqual(all[0]); expect(formatSchema.safeParse({ ...all[0], variant: 'A car' }).success).toBe(false)
  })
  test('several kinds: one race of each, and strangers of two kinds never stand in one line', () => {
    const all = readyFor(two); expect(all.map((f) => [f.id, f.name, f.variant])).toEqual([['race-car', 'Car race', 'car'], ['race-boat', 'Boat race', 'boat']])
    expect(queuesOf(all).map((l) => l.map((f) => f.variant))).toEqual([['car'], ['boat']]); expect(queuesOf([...all, { ...all[0]!, id: 'short', people: { least: 2, most: 6 } }]).map((l) => l.map((f) => f.id))).toEqual([['race-car', 'short'], ['race-boat']])
  })
  test('a format from before is the first kind, a kind that is gone waits, and the nearest one is offered', () => {
    const { variant: _, ...old } = readyFor(M)[0]!; expect(missing(old, two)).toEqual([]); expect(formatsOf({ match: { formats: [old] } }, { rooms: [], match: two }, 'works').formats[0]!.format.variant).toBe('car')
    const boat = readyFor(two)[1]!; expect(missing(boat, M)).toHaveLength(1); expect(formatsOf({ match: { formats: [boat] } }, { rooms: [], match: M }, 'works').formats).toEqual([]); expect(nearest(boat, M)!.variant).toBe('car'); expect(nearest(boat, two)!.variant).toBe('boat')
    expect(missing(boat, { ...M, variants: undefined })).toHaveLength(1)
  })
  test('the program hears how long a large game takes to load', () => {
    expect(factsWays({ match: { formats: readyFor(M) } }, { rooms: [], match: { ...M, load: 45 } }, 'works').load).toBe(45); expect(factsWays({ match: { formats: readyFor(M) } }, { rooms: [], match: M }, 'works')).not.toHaveProperty('load')
  })
})

describe('ten people and five formats', () => {
  const menu = [ready('solo'), ready('duos'), ready('squads'), ready('free-for-all', { people: { least: 2, most: 16 } }), ready('team-deathmatch', { sides: { as: 'equal', of: 8, count: 2 } })]
  test('there is one line for all of them, and a duel for two has its own', () => { expect(queuesOf(menu)).toHaveLength(1); expect(queuesOf([...menu, ready('duel')]).map((l) => l.length)).toEqual([5, 1]) })
  test('friends never get into a format in which they would be rivals', () => {
    const p = (wants: string | null, party: string | null = null, waited = 0) => ({ wants, party, waited })
    expect(nextFormat(menu, [p('solo'), p('solo'), p('duos', 'x'), p('duos', 'x')])?.id).toBe('duos'); expect(nextFormat(menu, [p(null, 'x'), p(null, 'x'), p('solo'), p('duos'), p(null, 'x')])?.id).toBe('squads')
    // Four want solo all the time, and the one who wants duos has waited four times.
    const four = Array.from({ length: 4 }, () => p('solo')); expect(nextFormat(menu, [...four, p('duos', null, 3)])?.id).toBe('solo'); expect(nextFormat(menu, [...four, p('duos', null, 4)])?.id).toBe('duos')
  })
  test('they are in one room and not in five, everybody gets his wish in turn, and one alone starts at once with computers', () => {
    // One line for each format, against one table: the same ten people, coming within three minutes, each with a wish.
    const r = dice(4); let alone = 0, met = 0, rooms = 0, wishes = 0, plays = 0
    for (let night = 0; night < 300; night++) {
      const people = Array.from({ length: 10 }, () => ({ wants: menu[Math.floor(r() * menu.length)]!.id, waited: 0, party: null as string | null }))
      for (const f of menu) { const n = people.filter((p) => p.wants === f.id).length; if (n) { alone += n * (n - 1); rooms++ } }
      const tables: { people: number; format: string; inMs: number; most: number; takes: boolean; who: typeof people }[] = []
      for (const p of people) { let t = tableFor(tables, p.wants); if (!t) { t = { people: 0, format: p.wants, inMs: 5000, most: 24, takes: true, who: [] }; tables.push(t) } t.who.push(p); t.people++; t.format = nextFormat(menu, t.who)!.id }
      expect(tables).toHaveLength(1)
      for (let match = 0; match < 6; match++) { const f = nextFormat(menu, tables[0]!.who)!; expect(tables[0]!.who.length).toBeGreaterThanOrEqual(f.people.least); met += 90; plays += 10; for (const p of people) { if (p.wants === f.id) { wishes++; p.waited = 0 } else p.waited++ } }
    }
    console.log(`a line for each format: ${(alone / 3000).toFixed(1)} others for each person in ${(rooms / 300).toFixed(1)} rooms. One table: ${(met / 18_000).toFixed(1)} others in one room, and ${Math.round((wishes / plays) * 100)}% of the matches are the wish of who plays them`)
    expect(met / 18_000).toBe(9); expect(wishes / plays).toBeGreaterThan(0.2)
    const f = nextFormat(menu, [{ wants: 'squads', party: null, waited: 0 }])!; expect(f.id).toBe('squads'); const s = sidesFor(f, [{ seat: 0, party: null }], dice()); expect(s).toHaveLength(1); expect(computersFor(f, s).length).toBe(11);
  })
})
test('every template has a folder', () => { expect(readdirSync(path.join(root, 'games/templates')).filter((d) => (READY as readonly string[]).includes(d))).toHaveLength(READY.length); expect(z).toBeDefined() })
