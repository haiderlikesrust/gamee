import { expect, test } from 'vitest'
import { filled, halfToPrizes, likeTrades, moveDivider, ofTrades, places, setPart, type Parts } from '../src/components/rules/split'
import { blankEconomy } from '../src/lib/rules'

type P = 'prizes' | 'events' | 'build' | 'burn'
const parts = (prizes: number, events: number, build: number, burn: number): Parts<P> => ({ prizes, events, build, burn })
const sum = (x: Parts<string>) => Object.values(x).reduce((a, b) => a + b, 0)
const set = (from: Parts<P>, part: P, to: number) => setPart(from, part, to, 'events', 'prizes')

test('one part changes, the others keep their proportions, and it always adds up to 100', () => {
  expect(set(parts(40, 20, 30, 10), 'prizes', 70)).toEqual(parts(70, 10, 15, 5))
  expect(set(parts(40, 20, 30, 10), 'burn', 0)).toEqual(parts(45, 22, 33, 0))
  for (const from of [parts(100, 0, 0, 0), parts(33, 33, 33, 1), parts(1, 1, 1, 97), parts(0, 50, 50, 0), parts(47, 20, 25, 8)]) {
    for (const part of ['prizes', 'events', 'build', 'burn'] as const) for (let to = 0; to <= 100; to++) {
      const next = set(from, part, to)
      expect(sum(next)).toBe(100)
      expect(next[part]).toBe(to)
      expect(Object.values(next).every((n) => Number.isInteger(n) && n >= 0)).toBe(true)
    }
  }
})

test('when nothing else has a part, the savings take the rest, and prizes when it is the savings', () => {
  expect(set(parts(100, 0, 0, 0), 'prizes', 60)).toEqual(parts(60, 40, 0, 0))
  expect(set(parts(0, 100, 0, 0), 'events', 75)).toEqual(parts(25, 75, 0, 0))
})

test('odd input is a whole percent inside the bar', () => {
  expect(set(parts(50, 50, 0, 0), 'prizes', 250)).toEqual(parts(100, 0, 0, 0))
  expect(set(parts(50, 50, 0, 0), 'prizes', -4)).toEqual(parts(0, 100, 0, 0))
  expect(set(parts(50, 50, 0, 0), 'prizes', NaN)).toEqual(parts(0, 100, 0, 0))
  expect(set(parts(50, 50, 0, 0), 'prizes', 33.4)).toEqual(parts(33, 67, 0, 0))
})

test('up and down again ends where it began, when it starts from the same split', () => {
  const from = parts(47, 20, 25, 8)
  set(from, 'prizes', 99)
  expect(set(from, 'prizes', 47)).toEqual(from)
})

test('a divider only moves its two neighbours and stops at their ends', () => {
  expect(moveDivider(parts(40, 20, 30, 10), 'prizes', 'events', 5)).toEqual(parts(45, 15, 30, 10))
  expect(moveDivider(parts(40, 20, 30, 10), 'prizes', 'events', 90)).toEqual(parts(60, 0, 30, 10))
  // From prizes straight to building, when events have nothing.
  expect(moveDivider(parts(40, 0, 50, 10), 'prizes', 'build', -100)).toEqual(parts(0, 0, 90, 10))
  expect(filled(parts(40, 0, 50, 10))).toEqual(['prizes', 'build', 'burn'])
})

test('shop coins divided like the trades: the part of the AI is shared by the others', () => {
  expect(likeTrades(parts(40, 20, 30, 10))).toEqual({ prizes: 57, events: 29, burn: 14 })
  expect(likeTrades(parts(0, 0, 100, 0))).toEqual({ prizes: 0, events: 100, burn: 0 })
  expect(sum(likeTrades(parts(33, 33, 1, 33)))).toBe(100)
})

test('half goes to prizes, of the trades and of the shop', () => {
  expect(halfToPrizes(blankEconomy().treasury)).toMatchObject({ fees: parts(50, 50, 0, 0), shop: { prizes: 50, events: 50, burn: 0 } })
})

test('what $1,000 of trading brings', () => {
  expect(ofTrades(100, 1000, 120)).toBe(12)
  expect(ofTrades(47, 1000, 120)).toBeCloseTo(5.64)
})

test('what each place gets', () => {
  expect(places('even', 4)).toEqual([0.25, 0.25, 0.25, 0.25])
  expect(places('steep', 3).map((x) => Math.round(x * 100))).toEqual([57, 29, 14])
  for (const split of ['ladder', 'steep', 'even'] as const) for (const n of [1, 7, 50]) {
    const all = places(split, n)
    expect(all).toHaveLength(n)
    expect(all.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  }
  expect(places('ladder', NaN)).toEqual([1])
})
