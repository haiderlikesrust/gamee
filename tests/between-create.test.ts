import { createElement as h, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { CoinLines, coinsOf } from '../src/app/create/coin-lines'
import { blankForm } from '../src/app/create/form'
import { Summary } from '../src/app/create/summary'
import { Talk } from '../src/app/create/talk'
import type { TalkView } from '../src/app/create/use-talk'
import { TextButton } from '../src/components/rules/fields'
import { answer, hear, looseOf, moveOn, type Talk as State } from '../src/lib/brief'
import { blankEconomy, runsByItself } from '../src/lib/rules'
import { contestSchema, economySchema, type BuybackSaid, type Economy, type PublicConfig } from '../src/lib/types'

// The questions of the create page and the rules of the launch. Whoever launches under the brief never sees the step with the rules.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
const { askFromWords } = await import('../src/lib/server/ai/ask')

const text = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, ' ')
type Press = (e: { currentTarget: { closest: () => null } }) => void
/** Every contest that can be added with a press. */
const presses = (node: ReactNode): (() => void)[] => (Array.isArray(node) ? node.flatMap(presses)
  : !isValidElement<{ children?: ReactNode; action?: ReactNode; onClick?: Press }>(node) ? [] : node.type === TextButton ? [() => node.props.onClick!({ currentTarget: { closest: () => null } })] : [...presses(node.props.action), ...presses(node.props.children)])

const PROMPT = 'a first person shooter on a ship'
const asked = moveOn(null, PROMPT, askFromWords(PROMPT, { template: 'fps', close: true }, []))
const who = asked.ask.questions.find((q) => q.id === 'coins')!
const daily = who.answers.find((a) => a.offers.some((o) => o.kind === 'contest' && o.every === 'day'))!
const said: State = { ...answer(asked, { question: who, pick: daily.id }), skipped: true }
const page = (talk: State, economy: Economy) => text(h(Talk, { view: { talk, busy: false, stale: false, failed: false, template: 'fps', open: [], signIn: null, waits: false, set: () => {}, read: () => {}, retry: () => {} } as TalkView, config: undefined, typed: true, held: false, money: { economy, symbol: 'SHIP', onEconomy: () => {} }, onRule: () => {} }))
const list = (talk: State, economy: Economy, onChange: (next: Economy) => void = () => {}) => CoinLines({ ...coinsOf(talk)!, economy, symbol: 'SHIP', onChange, onMake: () => {}, onNothing: () => {} })

test('"the best of every day win a part" is a contest after one press under the brief, and never by itself', () => {
  let economy = blankEconomy()
  const lines = () => list(said, economy, (next) => { economy = next })
  expect(page(said, economy)).toMatch(new RegExp(`“${daily.text}” is not set yet\\. Every day .*Add this contest`))
  expect(economy.treasury.contests).toEqual([])
  const [press, ...more] = presses(lines())
  expect(more).toEqual([])
  press!()
  // It is a contest that pays. Nobody has divided the money yet, so a launch gives half of it to prizes by itself.
  expect(economySchema.parse(economy).treasury).toMatchObject({ contests: [{ every: 'day' }], fees: { events: 100 } })
  expect(runsByItself(economySchema.parse(economy)).treasury).toMatchObject({ contests: [{ every: 'day' }], fees: { prizes: 50, burn: 50 } })
  expect(page(said, economy)).toMatch(/is in your rules\. Every day .* You can change it in the next step\./)
  expect(presses(lines())).toEqual([])
})

test('a division the creator made stays, and what is no contest is still for the next step', () => {
  const mine: Economy = { ...blankEconomy(), treasury: { ...blankEconomy().treasury, fees: { prizes: 20, events: 0, build: 80, burn: 0 } } }
  let next = mine
  presses(list(said, mine, (e) => { next = e }))[0]!()
  expect(next.treasury.fees).toEqual(mine.treasury.fees)
  const both: State = { ...said, ask: { ...said.ask, coins: ['Whoever beats the boss gets 500 coins'] } }
  expect(text(list(both, next))).toMatch(/“Whoever beats the boss gets 500 coins” is not set yet\. The next step has what fits, and nothing pays before you add it there\./)
  expect(text(list(both, next))).toContain(`“${daily.text}” is in your rules.`)
})

test('contests, rules and words that nothing came from are one list, and nothing in it is said twice', () => {
  const PROMPT = 'A shooter in a zombie mall. The best 3 of every day share 10% of the pot. 50 coins per headshot. 10 coins a head.'
  const talk: State = { ...moveOn(null, PROMPT, askFromWords(PROMPT, { template: 'fps', close: true }, [{ key: 'headshot', label: 'an enemy is hit in the head' }])), skipped: true }
  const said = coinsOf(talk)!
  expect([said.contests.map((c) => [c.contest.every, c.words]), said.rest, said.notes, said.loose.map((l) => l.words)]).toEqual([
    [['day', ['The best 3 of every day share 10% of the pot']]], ['50 coins per headshot'], [], ['10 coins a head'],
  ])
  const shown = page(talk, blankEconomy())
  for (const words of [...said.contests.flatMap((c) => c.words), ...said.rest, '10 coins a head']) expect(shown.split(`“${words}”`), words).toHaveLength(2)
  // One heading for all of it, whether the questions were skipped or answered.
  for (const t of [talk, { ...talk, extra: [{ key: '+1', side: 'must' as const, text: 'Neon signs.' }] }]) expect(page(t, blankEconomy()).split('Coins for players')).toHaveLength(2)
  // What was made a rule or not meant is gone, and the rest of the list stays.
  const heard = hear(talk, '10 coins a head')
  expect([looseOf(heard), coinsOf(heard)!.loose, coinsOf(heard)!.contests.length]).toEqual([[], [], 1])
})

test('coins for a race stand beside the contest of the same sentence, and are not taken for a fee', () => {
  const PROMPT = 'A street race in the rain. The best of every half hour share a prize, and 30 coins a race.'
  const talk: State = { ...moveOn(null, PROMPT, askFromWords(PROMPT, { template: 'racer', close: true }, [{ key: 'race-finished', label: 'a race is finished' }])), skipped: true }
  const said = coinsOf(talk)!
  expect([said.contests.map((c) => [c.contest.every, c.contest.step, c.words]), said.rest, said.notes, said.loose]).toEqual([[['minute', 30, ['The best of every half hour share a prize']]], ['30 coins a race'], [], []])
})

test('a contest that cannot be quite what was asked for says so in its own row', () => {
  const PROMPT = 'A race on ice. Every 5 minutes the top 3 win.'
  const talk: State = { ...moveOn(null, PROMPT, askFromWords(PROMPT, { template: 'racer', close: true }, [])), skipped: true }
  const { contests, rest, notes } = coinsOf(talk)!
  expect([contests.length, contests[0]!.says?.length ?? 0, rest, notes]).toEqual([1, expect.any(Number), [], []])
  expect(contests[0]!.says).toMatch(/10 minutes/)
  expect(page(talk, blankEconomy()).split('Coins for players')[1]!.match(/top 3 win/g)).toHaveLength(1)
})

test('the best of a day from the description and from an answer are one contest, and a full rulebook takes no more', () => {
  const PROMPT = 'A shooter on a ship. The best of every day win coins.'
  const first = moveOn(null, PROMPT, askFromWords(PROMPT, { template: 'fps', close: true }, []))
  const talk: State = { ...first, ask: { ...first.ask, questions: [who, ...first.ask.questions.filter((q) => q.id !== 'coins')] }, given: [{ question: who, pick: daily.id }], skipped: true }
  expect(coinsOf(talk)!.contests).toHaveLength(1)
  expect(presses(list(talk, blankEconomy()))).toHaveLength(1)
  const e = blankEconomy(), full = { ...e, treasury: { ...e.treasury, contests: [1, 2, 3, 4].map((n) => contestSchema.parse({ id: `c${n}`, name: `Every ${n + 1} hours`, every: 'hour', step: n + 1, share: 1 })) } }
  expect(presses(list(talk, full))).toEqual([])
  expect(text(list(talk, full))).toContain('4 contests is the most a game can have.')
})

test('the card next to the launch button names the buybacks the coin will have, from the description or by themselves', () => {
  const config = { fees: { curve: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, steps: [], toBuilding: 50 }, chainMode: 'demo', launch: { startCapSol: 27.96, fullCapSol: 410.88, fees: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, firstSlotTaxBps: 100, vToken: '1073000000000000', vQuote: '30000000000', realToken: '793100000000000', launchCost: '7000000' }, solUsd: 150 } as unknown as PublicConfig
  const card = (buyback?: BuybackSaid) => renderToStaticMarkup(h(Summary, { form: blankForm('Last Alive', 'ALIVE'), base: 'Modern shooter', plays: { rooms: [] }, written: false, buyback, config, children: null })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  expect(card()).toMatch(/Buybacks \d+% of the treasury fees, every hour/)
  expect(card({ said: '30% buybacks every day', percent: 30, buybacks: [{ on: 'minutes', every: 1440, share: 100 }] })).toContain('Buybacks 30% of the treasury fees, every day')
  expect(card({ said: 'no buybacks', percent: 0, buybacks: [] })).not.toContain('Buybacks')
})
