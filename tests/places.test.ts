import { describe, expect, test } from 'vitest'
import { tableOf, titleOf, type Was, type What } from '../games/engine/table'
import { KNOWN, type MatchFormat } from '../src/lib/match'
import { allEven, cameIn, orderWord, sharedPlace } from '../src/lib/places'
import { resultOf } from '../src/components/together/room-words'
import type { GameDetail } from '../src/lib/types'

// How a match ended, in words: a shared place reads as one, and what counted stands next to it.

const was = (n: number, got: number | null, more: Partial<Was> = {}): Was => ({ n, side: n, name: `P${n}`, color: '#fff', me: n === 0, bot: false, place: more.bot ? null : 1, got, ...more })
const bot = (n: number, got: number | null, side = n) => was(n, got, { bot: true, side, name: `C${n} computer` })
const alone = (what: What, all: Was[]) => { const t = tableOf(what, all, false, String), places = all.map((w) => w.place); return { rows: t.rows.map((r) => `${r.place ?? '-'} ${r.name} ${r.got}`), title: titleOf(what, all, cameIn(places, 0, null), t.above), above: t.above } }

describe('a place in words', () => {
  test('to himself, shared with one, with some, with all', () => {
    expect(sharedPlace(cameIn([1, 2, 3], 0, null)!)).toBeNull()
    expect(sharedPlace(cameIn([1, 1], 0, null)!)).toBe('You share first place with the other player')
    expect(sharedPlace(cameIn([2, 1, 2], 0, null)!)).toBe('You share second place with another player')
    expect(sharedPlace(cameIn([1, 1, 1], 2, null)!)).toBe('You share first place with 2 others')
    expect([allEven(cameIn([1, 1, 1], 0, null)!), allEven(cameIn([1, 1, 3], 0, null)!), allEven(cameIn([1], 0, null)!)]).toEqual([true, false, false])
  })
  test('empty seats and somebody without a place', () => {
    expect(cameIn([1, 0, null, 2], 0, null)).toEqual({ place: 1, shares: 0, of: 2, sided: false })
    expect(cameIn([0, 1], 0, null)).toBeNull()
  })
  test('sides: the friends of a side do not share its place with each other', () => {
    const side = (n: number) => [0, 0, 1, 1, 2, 2][n]
    expect(cameIn([1, 1, 2, 2, 3, 3], 1, side)).toEqual({ place: 1, shares: 0, of: 3, sided: true })
    expect(sharedPlace(cameIn([1, 1, 1, 1, 3, 3], 0, side)!)).toBe('Your side shares first place with another side')
    expect(sharedPlace(cameIn([1, 1, 1, 1], 0, side)!)).toBe('Your side shares first place with the other side')
    // Whose side nobody knows any more is never told that he shares his place with his own friend.
    expect(sharedPlace(cameIn([1, 1], 0, () => undefined)!)).toBeNull()
  })
  test('up to the last place of a full match', () => { expect([1, 12, 13, 20, 21, 22, 23, 24].map(orderWord)).toEqual(['first', 'twelfth', '13th', '20th', '21st', '22nd', '23rd', '24th']) })
})

describe('the card in the game', () => {
  test('nobody beat anybody: nobody has won, and it says so', () => {
    const all = [was(0, 0), was(1, 0), was(2, 0)]
    expect(alone('beaten', all)).toEqual({ rows: ['1 P0 0 beaten', '1 P1 0 beaten', '1 P2 0 beaten'], title: 'Nobody beat anybody, so nobody won', above: 0 })
    expect(alone('points', all).title).toBe('Nobody has a point, so nobody won')
    expect(alone('finish', all.map((w) => ({ ...w, got: null }))).title).toBe('Nobody came in, so nobody won')
  })
  test('the same for all, but not nothing: a draw', () => { expect(alone('beaten', [was(0, 4), was(1, 4)]).title).toBe('A draw. You share first place with the other player') })
  test('computers stand there only when they had more than the best of the people, and take no place', () => {
    const all = [was(0, 5), was(1, 3, { place: 2 }), bot(2, 9), bot(3, 4), bot(4, 5)]
    expect(alone('beaten', all)).toEqual({ rows: ['- C2 computer 9 beaten', '1 P0 5 beaten', '2 P1 3 beaten'], title: 'You won', above: 1 })
    expect(alone('beaten', [was(0, 0), was(1, 0), bot(2, 2)]).title).toBe('None of you beat anybody, so nobody won')
  })
  test('no more than three computers over the people, and the number of the others is known', () => {
    const t = alone('beaten', [was(0, 1), ...[1, 2, 3, 4, 5].map((n) => bot(n, 5 + n))])
    expect(t.rows).toHaveLength(4); expect(t.above).toBe(5); expect(t.rows[0]).toBe('- C5 computer 10 beaten')
    // Alone against them, with less than five of them: that is no win.
    expect(t.title).toBe('Place 6')
  })
  test('seconds: the first one in, and the last one standing', () => {
    expect(alone('finish', [was(0, 83.46, { place: 2 }), was(1, 80, { place: 1 }), was(2, null, { place: 3 }), bot(3, 79.96), bot(4, null)]).rows).toEqual(['- C3 computer 1:20.0', '1 P1 1:20.0', '2 P0 1:23.5', '3 P2 Did not come in'])
    expect(alone('last', [was(0, 71.9, { place: 2 }), was(1, null), bot(2, 0)]).rows).toEqual(['1 P1 Not beaten', '2 P0 Out at 1:11'])
    // All people are out, and a computer still stands.
    expect(alone('last', [was(0, 71, { place: 2 }), bot(1, null)])).toMatchObject({ rows: ['- C1 computer Not beaten', '2 P0 Out at 1:11'], title: 'Place 2' })
  })
  test('sides: one row each, with everybody of it and what he has', () => {
    const all = [was(0, 5, { side: 0 }), was(1, 2, { side: 0 }), bot(2, 4, 0), was(3, 1, { side: 1, place: 2 }), bot(4, 6, 1), bot(5, 9, 2), bot(6, 9, 2)]
    const t = tableOf('beaten', all, true, (s) => ['Red', 'Blue', 'Green'][s]!)
    expect(t.rows.map((r) => [r.place, r.name, r.got, r.who, r.me])).toEqual([
      [null, 'Green', '18 beaten', '2 computers 18', false], [1, 'Your side', '11 beaten', 'You 5, P1 2, 1 computer 4', true], [2, 'Blue', '7 beaten', 'P3 1, 1 computer 6', false],
    ])
  })
  test('rounds: what the sides have won, and only the names under them', () => {
    const all = [was(0, 20, { side: 0, place: 2 }), was(1, null, { side: 1 }), was(2, 9, { side: 1 })]
    expect(tableOf('rounds', all, true, () => 'Blue', (s) => [1, 2][s]!).rows.map((r) => [r.place, r.name, r.got, r.who])).toEqual([[1, 'Blue', '2 rounds', 'P1, P2'], [2, 'P0', '1 round', '']])
  })
})

describe('the page over it', () => {
  const format = { ...KNOWN['free-for-all'], id: 'x', name: 'X' } as MatchFormat, duo = { ...format, sides: { as: 'equal', of: 2 } } as MatchFormat
  const told = (places: number[], f: MatchFormat | null, sides?: Record<number, number>, side = 1) => resultOf({
    match: { n: 1, id: 'a', names: {}, worth: null, over: 'done', midway: false, places, got: null, ...(sides && { sides }) },
    room: { seat: 0, people: [], way: 'versus', as: 'fight', most: 8, side, bots: false, phase: 'result', left: null, host: 0, era: 1, match: 1, ...(f && { format: f.id }) },
    frame: { key: 1, facts: { formats: f ? [f] : [] }, start: {} } as never,
  }, { symbol: 'COD' } as GameDetail)!.title
  test('a shared place reads as shared', () => {
    expect(told([1, 1, 1], format)).toBe('A draw. You share first place with 2 others.')
    expect(told([1, 1, 3], format)).toBe('You share first place with another player.')
    expect(told([2, 1, 3], format)).toBe('You came in second of 3.')
  })
  test('sides are known after the match, also in the older way with sides', () => {
    const sides = { 0: 0, 1: 0, 2: 1, 3: 1 }
    expect(told([1, 1, 2, 2], duo, sides)).toBe('Your side was first.')
    expect(told([1, 1, 1, 1], duo, sides)).toBe('A draw. Your side shares first place with the other side.')
    expect(told([2, 2, 1, 1], null, sides, 2)).toBe('Your side came in second.')
  })
  test('against computers only a place says nothing', () => { expect(told([1], format)).toBe('The match is over.') })
})
