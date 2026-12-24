import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { stillSaid } from '../src/components/rules/evening'
import { lengthOf, SHORT, winnersAnHour } from '../src/lib/limits'
import { blankEconomy, runsByItself } from '../src/lib/rules'
import { contestsAsked } from '../src/lib/server/ai/ask/coins'
import { contestSchema, economySchema, type Contest, type Economy } from '../src/lib/types'

// A contest that the description asks for counts at the launch. Whoever presses Launch without opening the rules gets
// what they wrote, and not our usual contest of the day.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
const { planFor } = await import('../src/lib/server/ai/plan')
const { CoinLines } = await import('../src/app/create/coin-lines')

const text = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, ' ')
const every = (e: Economy) => e.treasury.contests.map((c) => [c.every, c.step ?? null, c.winners])
const contest = (c: Partial<Contest> & Pick<Contest, 'every'>) => contestSchema.parse({ id: 'mine', name: 'Mine', winners: 3, share: 5, ...c })
const TEN = 'A shooter in a ruined town. The best score every 10 minutes wins coins.'

test('"every 10 minutes" in the description runs from the launch, in place of our daily one', async () => {
  const plan = await planFor(TEN, { mayUseModel: false })
  expect(plan.asked).toHaveLength(1)
  const e = runsByItself(blankEconomy(), false, plan.buyback, plan.asked)
  expect(economySchema.safeParse(e).success).toBe(true)
  expect(e.treasury.contests).toHaveLength(1)
  expect(e.treasury.contests[0]).toMatchObject({ winners: 1, share: SHORT.share })
  expect(lengthOf(e.treasury.contests[0]!)).toBe(10 * 60_000)
  expect(e.treasury.fees.prizes).toBeGreaterThan(0)
  // Somebody who asked for nothing keeps the usual one.
  expect(every(runsByItself(blankEconomy(), false, null, contestsAsked('A shooter in a ruined town.')))).toEqual([['day', null, expect.any(Number)]])
})

test('"the best of every day" and "of every week" count too', () => {
  const e = runsByItself(blankEconomy(), false, null, contestsAsked('A racing game. The best 3 of every day and the best of every week win coins.'))
  expect(e.treasury.contests.map((c) => c.every).sort()).toEqual(['day', 'week'])
})

test('it counts next to a planned event, and the limits hold', () => {
  expect(every(runsByItself(blankEconomy(), true, null, contestsAsked(TEN)))).toHaveLength(1)
  const many = [10, 15, 20, 30].map((step, i) => contest({ id: `a${i}`, every: 'minute', step, winners: 10 }))
  const e = runsByItself(blankEconomy(), false, null, many)
  expect(e.treasury.contests.length).toBeGreaterThan(0)
  expect(winnersAnHour(e.treasury.contests)).toBeLessThanOrEqual(SHORT.winnersAnHour)
  expect(economySchema.safeParse(e).success).toBe(true)
})

test('what the creator set up themselves goes first', () => {
  const own: Economy = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, contests: [contest({ every: 'minute', step: 10, winners: 2 })] } }
  expect(runsByItself(own, false, null, contestsAsked(TEN)).treasury.contests).toEqual(own.treasury.contests)
  // Whoever divided the money decided about the contests as well.
  const divided: Economy = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 20, events: 0, build: 80, burn: 0 } } }
  expect(runsByItself(divided, false, null, contestsAsked(TEN)).treasury.contests).toEqual([])
})

test('the create page says that it counts, and offers it only when it does not', () => {
  const asked = contestsAsked(TEN)
  const line = (economy: Economy) => text(h('div', null, CoinLines({ contests: [{ contest: asked[0]!, words: ['The best score every 10 minutes wins coins'] }], rest: [], notes: [], loose: [], economy, symbol: 'TOWN', asked, onChange: () => {}, onMake: () => {}, onNothing: () => {} })))
  expect(line(blankEconomy())).toMatch(/counts from the launch\. Every 10 minutes .*You can change it in the next step\./)
  expect(line(blankEconomy())).not.toMatch(/is not set yet|Add this contest/)
  const divided: Economy = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 20, events: 0, build: 80, burn: 0 } } }
  expect(line(divided)).toMatch(/is not set yet\. Every 10 minutes .*Add this contest/)
})

test('the rules page does not offer again what counts already', () => {
  const [c] = contestsAsked(TEN), timed = { contests: [c!], events: [] }, book = { economy: blankEconomy() }
  expect(stillSaid(timed, book).contests).toHaveLength(1)
  expect(stillSaid(timed, book, [c!]).contests).toEqual([])
})

test.each([
  'The best score every 10 minutes wins coins.', 'Every 10 minutes the best score wins.', 'Weekly tournament, top 5 win coins. A card game.', 'A puzzle. Every day a new puzzle, the best three share the prize pot.',
  'Players compete for the high score every 15 minutes and the top 3 earn.', 'Hourly prizes for the best racers.', 'El mejor de cada semana gana monedas.', 'Der beste Spieler jeder Woche gewinnt Coins.', 'A tournament every week. The top 5 share the pot.',
])('counts: %s', (p) => { expect(contestsAsked(p)).toHaveLength(1) })

test.each([
  'A shooter where a boss comes every 10 minutes.', 'The best score of the day is shown on a wall in town.', 'Nobody wins coins for the best score of the day.', 'Do not pay the best player of every day.', "Don't pay the best of every day.",
  'The best score every 10 minutes gets a golden sword.', 'Every 30 minutes the weather changes and the best driver wins the race.', 'I do not want daily contests, only coins for kills.', 'Best score every day wins, but no coins.',
  'Maybe later a contest every day.', 'The best racers in the world meet every week in Monaco.', 'Der beste Spieler jeder Woche gewinnt keine Coins.', 'Sin concursos cada semana para los mejores.',
])('does not count by itself: %s', (p) => { expect(contestsAsked(p)).toEqual([]) })
