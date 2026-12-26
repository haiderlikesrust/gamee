import { describe, expect, test } from 'vitest'
import { byGoals, fits, formatSchema, goalsLength, linesOf, missing, oldWay, onSide, placeSides, problemsOf, readyFor, reshape, settle, worthOf, type ManifestMatch, type SideRow } from '../src/lib/match'
import { readMatch } from '../src/lib/match-words'
import { formatsSaid } from '../src/lib/server/ai/read-format'

// Goals of a ball as what wins a match: the parts, the words, and who may say it.

const BALL: ManifestMatch = { most: 8, side: 4, goals: [{ is: 'most' }, { is: 'first' }], beaten: ['back'], has: ['bots', 'goals'] }
const GUNS: ManifestMatch = { most: 24, side: 8, goals: [{ is: 'last' }, { is: 'most' }, { is: 'first' }], beaten: ['out', 'back'], has: ['help', 'rounds', 'ring', 'bots', 'find'] }

test('the buttons of a game with a ball are matches for goals, and a shooter has none of them', () => {
  const ball = readyFor(BALL), guns = readyFor(GUNS)
  expect(ball.map((f) => f.name)).toEqual(expect.arrayContaining(['1 v 1', '2 v 2', '3 v 3', '4 v 4', 'Golden goal']))
  for (const f of ball) { expect(byGoals(f)).toBe(true); expect(problemsOf(f)).toEqual([]); expect(formatSchema.safeParse(f).success).toBe(true); expect(worthOf(f, null, 'open')).toBe('prize'); expect(oldWay(f)).toMatchObject({ way: 'versus', as: 'fight' }) }
  expect(guns.some(byGoals)).toBe(false)
  expect(linesOf(ball.find((f) => f.id === 'two-on-two')!)).toEqual(['2 against 2, up to 4 people.', 'Most goals win.', '5 minutes, and a draw goes on until the next goal.'])
  expect(linesOf(ball.find((f) => f.id === 'four-on-four')!).at(-1)).toBe('6 minutes in two halves, and a draw goes on until the next goal.')
  expect(linesOf(ball.find((f) => f.id === 'golden-goal')!)[1]).toBe('The first one with 1 goal wins.')
})
test('what the words of a creator become', () => {
  const said = (text: string) => formatsSaid(text, BALL)!.parts.map((p) => p.take === 'format' ? [p.format.name, linesOf(p.format).join(' ')] : [])
  expect(said('car soccer, 3v3, first to 5 goals')).toEqual([['3 v 3', '3 against 3, up to 6 people. The first side with 5 goals wins. 5 minutes, and a draw goes on until the next goal.']])
  expect(said('duels in a small arena')[0]![1]).toMatch(/^1 against 1, 2 people. Most goals win/)
  expect(said('2v2 with two halves, 8 minutes')[0]![1]).toMatch(/2 against 2.* 8 minutes in two halves/)
  expect(readMatch('most goals win').formats[0]!.draft.goal).toEqual({ is: 'most', of: 'goals' })
  // In a shooter the same words stay what they were.
  expect(formatsSaid('4v4, first to 30 goals', GUNS)!.parts.every((p) => p.take === 'format' && !byGoals(p.format))).toBe(true)
})
test('the editor keeps it a match with two sides', () => {
  const f = readyFor(BALL).find((x) => x.id === 'two-on-two')!
  for (const set of [{ sides: { as: 'each' as const } }, { goal: { is: 'first' as const, of: 'beaten' as const, to: 20 } }, { sides: { as: 'equal' as const, of: 4, count: 2 } }, { time: { minutes: 3, up: 'best' as const, halves: true, extra: false } }]) {
    const n = reshape(f, set, BALL)
    expect(problemsOf(n)).toEqual([]); expect(missing(n, BALL)).toEqual([]); expect(byGoals(n)).toBe(true); expect(onSide(n)).toBeLessThanOrEqual(4)
  }
  expect(reshape(f, { time: { minutes: 3, up: 'best', halves: true, extra: false } }, BALL).time).toEqual({ minutes: 3, up: 'best', halves: true, extra: false })
  expect(fits(settle({ goal: { is: 'last' }, sides: { as: 'each' } }, 8).format, BALL)).toMatchObject({ can: 'no', instead: { goal: { is: 'most', of: 'goals' } } })
  expect(goalsLength(5)).toBeGreaterThan(5 * 60_000 * 1.5)
})
describe('who may say who has won', () => {
  const row = (seat: number, side: number, says: Record<number, number>): SideRow => ({ seat, side, out: null, left: false, says, from: `line ${seat}` }) as unknown as SideRow
  const ends = { by: 'screens' as const, timeUp: false, up: 'best' as const }
  test('the side that lost says it, and nobody else has to', () => expect([...placeSides([row(0, 0, { 0: 1, 1: 2 }), row(1, 1, { 0: 1, 1: 2 })], ends)]).toEqual([[0, 1], [1, 2]]))
  test('a side that says it has won against the word of the other one has not', () => expect([...placeSides([row(0, 0, { 0: 1, 1: 2 }), row(1, 1, { 0: 2, 1: 1 })], ends)].some(([, p]) => p === 1)).toBe(false))
})
