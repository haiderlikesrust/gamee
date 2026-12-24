import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { notTaken } from '../src/components/rules/chapters'
import { DeskProvider, type Desk, type Game } from '../src/components/rules/context'
import { Contests } from '../src/components/rules/contests'
import { EarnFirst } from '../src/components/rules/earn'
import { promisesOpen } from '../src/components/rules/earn-ways'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type Economy } from '../src/lib/types'
import { contest, fees, kit, plan, rule } from './kit'

// The studio and what it knows about the game: the description it was made from, and the money that is there.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))
const k = await kit('between-studio')
const { planFor } = await import('../src/lib/server/ai/plan')

const text = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, ' ')
const book = (treasury: Partial<Economy['treasury']>, rules: Economy['rules'] = []) => ({ economy: { ...blankEconomy(), treasury: plan(treasury), rules }, settings: settingsSchema.parse({}) })
const desk = (b: ReturnType<typeof book>, game: Partial<Game>): Desk => ({
  book: b, game: { symbol: 'RAIN', prompt: '', price: 0.001, dials: [], moments: [], without: [], said: [], config: undefined, template: 'racer', live: null, ...game },
  terms: { symbol: 'RAIN', economy: b.economy, moments: [] }, plugins: {}, row: null, added: null, checked: false, problem: () => undefined, problems: () => [],
}) as unknown as Desk
const show = (part: () => ReactElement, d: Desk) => text(h(DeskProvider, { value: d, children: h(part) }))

const PROMPT = 'A dungeon crawler at night. Whoever beats the boss gets 500 coins. The best player of the day wins.'

test('what the description promises is still offered after the launch, and what was taken is not', async () => {
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }) }) }), live = k.games.gameDetail(k.row(g.id))
  const { said, timed } = await planFor(PROMPT, { mayUseModel: false })
  const words = { said, timed: { contests: timed!.contests, events: [] } }
  expect([said.length, timed!.contests.length]).toEqual([1, 1])
  const offered = show(EarnFirst, desk(book({ fees: fees({ prizes: 100 }) }), { ...words, live }))
  expect(offered).toContain('From your description. They count once you add them.')
  // The boss of this game is the golem, and the reader knows that.
  expect(said[0]!.when).toMatchObject({ on: 'moment', key: 'golem-beaten' })
  expect(offered).toMatch(/Best of the day.*golem beaten.*500 RAIN/)
  // Only the contest is there, so the rule is open. It counts as taken with another number of coins too.
  const [day, boss] = [contest(), rule({ ...said[0]!, id: 'mine', then: [{ do: 'coins', coins: 300 }] })]
  const half = book({ fees: fees({ prizes: 100 }), contests: [day] })
  expect(show(EarnFirst, desk(half, { ...words, live }))).toContain('From your description. It counts once you add it.')
  expect(promisesOpen(half.economy, words)).toBe(true)
  const all = book({ fees: fees({ prizes: 100 }), contests: [day] }, [boss])
  expect(show(EarnFirst, desk(all, { ...words, live }))).not.toContain('From your description')
  expect(promisesOpen(all.economy, words)).toBe(false)
  // Two amounts from two places are two offers.
  expect(notTaken([boss], [], said)).toEqual([boss])
  expect(notTaken([said[0]!], [], said)).toEqual([])
})

test('a moment that shall pay and has no number yet is offered after the launch too, until a rule pays for it', async () => {
  const { said, open = [], timed } = await planFor('A shooter in a zombie mall. Players earn coins for headshots.', { mayUseModel: false })
  expect([said, open.map((m) => m.key)]).toEqual([[], ['headshot']])
  const words = { said, open, timed: { contests: timed?.contests ?? [], events: [] as [] } }, none = book({ fees: fees({ prizes: 100 }) })
  expect(promisesOpen(none.economy, words)).toBe(true)
  expect(show(EarnFirst, desk(none, { ...words, moments: open }))).toMatch(/headshot/)
  const paid = book({ fees: fees({ prizes: 100 }) }, [rule({ id: 'mine', when: { on: 'moment', key: 'headshot', nth: 1 }, then: [{ do: 'coins', coins: 5 }] })])
  expect(promisesOpen(paid.economy, words)).toBe(false)
  // A badge for it is no coin.
  const badge = book({ fees: fees({ prizes: 100 }) }, [rule({ id: 'mine', when: { on: 'moment', key: 'headshot', nth: 1 }, then: [{ do: 'badge', name: 'Sharp' }] })])
  expect(promisesOpen(badge.economy, words)).toBe(true)
})

test('a pot that still has money is not called empty', async () => {
  const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }), live = k.games.gameDetail(k.row(g.id))
  const left = live.treasury.pots.prizes.usd
  expect(left).toBeGreaterThan(1)
  const nothing = book({ fees: fees({ build: 100 }), shop: { prizes: 0, events: 0, burn: 100 }, contests: [contest()] })
  expect(show(Contests, desk(nothing, { live }))).toContain(`Nothing new goes to prizes. The $${left.toFixed(2)} in the pot is paid out bit by bit, and then there is nothing to win.`)
  expect(show(Contests, desk(nothing, {}))).toContain('Nothing goes to prizes yet, so there is nothing to win.')
  // Half of a shop that sells nothing is nothing.
  const shop = book({ fees: fees({ build: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, contests: [contest()] })
  expect(show(Contests, desk(shop, {}))).toContain('Nothing goes to prizes yet')
  expect(show(Contests, desk(book({ fees: fees({ prizes: 1, build: 99 }), contests: [contest()] }), {}))).not.toContain('goes to prizes yet')
})
