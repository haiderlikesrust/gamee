import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'
import { LastPaid, LiveNow } from '../src/components/game/live-now'
import { isPaying, paidIn, trackRecord } from '../src/components/game/paid'
import { PrizesList, PrizesSection } from '../src/components/game/prizes-section'
import type { Economy } from '../src/lib/types'
import { contest, DAY, fees, kit, plan, rule, UNIT, wallet } from './kit'

// What rules pay stands in the list of who earned something, beside the winners of the rounds.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))

const k = await kit('who-earned')
const { noticed } = await import('../src/lib/server/rulebook')
const { standingOf } = await import('../src/lib/server/players')

const detail = (id: string) => k.games.gameDetail(k.row(id))
const pays = (coins: number) => rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins }], limit: { times: 5, per: 'day' } })
const economy = (contests: boolean): Partial<Economy> => ({ rules: [pays(1000)], treasury: plan({ fees: fees({ prizes: 100 }), contests: contests ? [contest({ share: 20, winners: 1, split: 'even' })] : [], rulePay: { share: 20, minHold: 0 } }) })
const earn = async (id: string, who: string, run = 'one') => noticed(k.row(id), who, await standingOf(k.row(id), who), { on: 'end', run, lasted: 60_000 })
const settle = async (id: string) => { await k.rounds.finishRounds(id); await k.treasury.payPending() }
const text = (el: ReactElement) => renderToStaticMarkup(el).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '’').replace(/\s+/g, ' ')
const whole = (coin: string) => Number(BigInt(coin) / UNIT)

describe('coins from rules in the list of who earned something', () => {
  test('they are listed with everybody who got them, whoever got the most first, and nobody has a place', async () => {
    const [ann, bob, cat] = [wallet(), wallet(), wallet()]
    const g = await k.game(economy(false), { buyers: [ann, bob, cat] })
    k.rounds.openRounds(g.id)
    expect(detail(g.id).results).toEqual([])
    await earn(g.id, ann)
    await earn(g.id, bob); await earn(g.id, bob, 'two')
    k.nextDay(1)
    await k.rounds.finishRounds(g.id)
    const [owed] = detail(g.id).results
    expect(owed).toMatchObject({ name: 'Coins from rules', rules: true, waiting: 2, paidAt: null })
    expect([isPaying(detail(g.id), owed!.endedAt + 1000), paidIn(owed!)]).toEqual([true, null])
    await k.treasury.payPending()
    const { results } = detail(g.id)
    expect(results).toHaveLength(1)
    expect(results[0]!.winners.map((w) => [w.wallet, w.rank, w.paid, whole(w.coin)])).toEqual([[bob, 0, true, 2000], [ann, 0, true, 1000]])
    expect(results[0]).not.toHaveProperty('waiting')
    expect(results[0]).not.toHaveProperty('more')

    const props = { game: detail(g.id), wallet: ann, player: null }
    const page = text(h(PrizesSection, { ...props, config: undefined, payouts: true }))
    expect(page).toContain('Who earned before')
    expect(page).not.toContain('Nobody yet')
    expect(page).toMatch(/Coins from rules .*Paid .*2,000 .*You .*1,000/)
    // It is no win, and the headings do not call it one.
    for (const el of [h(PrizesList, props), h(LiveNow, { ...props, onMore: () => {} } as never)]) expect([text(el).includes('Paid last'), text(el).includes('Last winners')]).toEqual([true, false])
  })

  test('beside contests both are there, and the last winners stay to be seen', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game(economy(true), { buyers: [ann, bob] })
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    await earn(g.id, bob)
    k.nextDay(1)
    await settle(g.id)
    const d = detail(g.id)
    expect(d.results.map((r) => [r.name, r.rules, r.winners.map((w) => w.wallet)]).toSorted()).toEqual([['Best of the day', undefined, [ann]], ['Coins from rules', true, [bob]]])
    const last = text(h(LastPaid, { game: d, wallet: null }))
    expect(last).toContain('Best of the day')
    expect(last).toContain('Rules paid one player')
    // While one of them waits, it says how many do.
    const owing = d.results.map((r) => (r.rules ? { ...r, waiting: 1, more: 7 } : r))
    expect(text(h(LastPaid, { game: { ...d, results: owing }, wallet: null }))).toContain('Rules still owe coins to one player.')
    // "Rounds with winners" counts rounds only.
    expect(trackRecord([...d.results, ...d.results, ...d.results].filter((r) => r.rules))).toBeNull()
  })

  test('rules that pay every day do not push the winners out, a time without a payment is not listed, and a long list is cut', async () => {
    const many = Array.from({ length: 60 }, wallet), g = await k.game(economy(true), { buyers: many })
    k.rounds.openRounds(g.id)
    for (let day = 0; day < 6; day++) {
      if (day < 2) k.played(g.id, many[day]!, 500)
      if (day !== 5) await earn(g.id, many[day]!, `d${day}`)
      else for (const w of many) await earn(g.id, w, 'last')
      k.nextDay(1)
      await settle(g.id)
      k.rounds.openRounds(g.id)
    }
    k.nextDay(1)
    await settle(g.id)
    const { results } = detail(g.id), rules = results.filter((r) => r.rules)
    expect([rules.length, results.length - rules.length]).toEqual([4, 2])
    expect(results.map((r) => r.endedAt)).toEqual(results.map((r) => r.endedAt).toSorted((a, b) => b - a))
    expect([rules[0]!.winners.length + (rules[0]!.more ?? 0), rules[0]!.winners.length]).toEqual([60, 50])
    expect(rules[0]!.endedAt).toBeGreaterThan(Date.now() - 3 * DAY)
    expect(text(h(PrizesSection, { game: detail(g.id), wallet: null, player: null, config: undefined, payouts: true }))).toContain('and 57 more')
  })
})
