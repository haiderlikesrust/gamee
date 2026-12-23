import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Numbers } from '../src/app/g/[slug]/studio/numbers'
import { EarnSheet } from '../src/components/game/earn-sheet'
import { LiveNow } from '../src/components/game/live-now'
import { PrizesSection } from '../src/components/game/prizes-section'
import { describeHit } from '../src/components/game/run-host'
import { Coming } from '../src/components/game/you-card'
import { ruleStatus } from '../src/components/rules/rule-parts'
import type { Economy, GameDetail, PlayerState } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, UNIT, wallet } from './kit'

// The owner can stop all payouts for a while. Rounds still end then, but nobody is paid. So the pages must not show the
// money of those rounds a second time, must not forget who won them, and must not say when anything is paid.

vi.mock('../src/components/wallet', () => ({ useWallet: () => ({ session: null, connecting: false }) }))
vi.mock('../src/components/ui', async (real) => ({ ...await real<object>(), useToast: () => () => undefined }))

const k = await kit('earn-paused')
const S = await import('../src/lib/server/stops')
const { bestRule, earnedBy, rulePot } = await import('../src/lib/server/earn')
const { noticed } = await import('../src/lib/server/rulebook')
const { planEvent } = await import('../src/lib/server/creator')
const { standingOf } = await import('../src/lib/server/players')

const pause = () => S.stop('payouts', 'a test')
afterEach(() => S.go('payouts'))

const pays = (id: string, coins: number) => rule({ id, when: { on: 'end' }, then: [{ do: 'coins', coins }] })
const detail = (id: string) => k.games.gameDetail(k.row(id))
const prizeOf = (id: string, contest = 'day') => detail(id).contests.find((c) => c.id === contest)!.prizeUsd
/** What the worker does. */
const work = async (id: string) => { await k.rounds.finishRounds(id); await k.treasury.payPending() }
const earn = async (id: string, who: string, run = 'one') => noticed(k.row(id), who, await standingOf(k.row(id), who), { on: 'end', run, lasted: 60_000 })
const paidUsd = (id: string, who: string) => k.all<{ coin: string }>('SELECT coin FROM rewards WHERE game_id = ? AND wallet = ?', id, who).reduce((n, r) => n + Number(r.coin) / Number(UNIT), 0) * k.games.coinPriceUsd(k.row(id))

describe('the money of rounds that wait is not shown twice', () => {
  const fifth: Partial<Economy> = { treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20, winners: 1, split: 'even' })] }) }

  test('today sees what is left after yesterday, on its page and on its card, and that is what it pays', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const g = await k.game(fifth, { buyers: [ann, bob] })
    k.rounds.openRounds(g.id)
    const all = prizeOf(g.id)
    k.played(g.id, ann, 900)
    k.nextDay(1)
    pause()
    await work(g.id)
    // A fifth of the pot is Ann's, so today is about a fifth of the rest.
    const today = prizeOf(g.id)
    expect(today).toBeCloseTo(all * 0.8, 5)
    expect(k.games.gameCard(k.row(g.id)).prize!.usd).toBe(today)

    k.played(g.id, bob, 500)
    k.nextDay(1)
    await work(g.id)
    expect(prizeOf(g.id)).toBeCloseTo(all * 0.64, 5)
    S.go('payouts')
    await work(g.id)
    for (const [who, seen] of [[ann, all], [bob, today]] as const) {
      expect(paidUsd(g.id, who)).toBeLessThanOrEqual(seen)
      expect(paidUsd(g.id, who)).toBeGreaterThan(seen * 0.95)
    }
  })

  test('a day that nobody won leaves its money where it is', async () => {
    const g = await k.game(fifth)
    k.rounds.openRounds(g.id)
    const all = prizeOf(g.id)
    // The creator can play and not win.
    k.played(g.id, g.creator, 900)
    k.nextDay(1)
    pause()
    await work(g.id)
    expect(prizeOf(g.id)).toBe(all)
  })

  test('a day of rules takes what was earned, and never more than its part', async () => {
    const [ann, bob] = [wallet(), wallet()]
    const e = (coins: number): Partial<Economy> => ({ rules: [pays('end', coins)], treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20 })], rulePay: { share: 20, minHold: 0 } }) })
    for (const [coins, left] of [[1_000, [0.99, 1]], [900_000_000, [0.79, 0.81]]] as const) {
      const g = await k.game(e(coins), { buyers: [ann, bob] })
      k.rounds.openRounds(g.id)
      await earn(g.id, ann)
      const [contests, rules] = [prizeOf(g.id), rulePot(k.row(g.id))!.coins]
      const mine = k.games.gameDetail(k.row(g.id)).rulePot!.promised
      k.nextDay(1)
      pause()
      await work(g.id)
      expect(prizeOf(g.id) / contests).toBeGreaterThan(left[0])
      expect(prizeOf(g.id) / contests).toBeLessThan(left[1])
      expect(rulePot(k.row(g.id))!.coins / rules).toBeGreaterThan(left[0])
      expect(bestRule(k.row(g.id))!.coins).toBeLessThanOrEqual(rulePot(k.row(g.id))!.coins)
      // Yesterday comes first, so Ann still sees all that was there for her.
      const [waits] = (await k.games.playerState(k.row(g.id), ann)).coming
      expect(waits!.coins).toBeGreaterThan(mine * 0.99)
      // Contests are paid before rules, and nobody won this one. So its fifth stayed, and what rules could pay is a fifth of the whole pot.
      expect(waits!.coins).toBeLessThanOrEqual(coins === 1_000 ? mine : Math.ceil(mine / 0.8))
      S.go('payouts')
      await work(g.id)
      const got = Number(k.get<{ coin: string }>('SELECT coin FROM rewards WHERE game_id = ? AND wallet = ?', g.id, ann)!.coin) / Number(UNIT)
      expect(got).toBeLessThanOrEqual(waits!.coins)
      expect(got).toBeGreaterThan(waits!.coins * 0.95)
    }
  })

  test('an event that could not be opened says the same on its card and on its page, and the next one gets the rest', async () => {
    const g = await k.game({ treasury: plan({ fees: fees({ events: 100 }) }) })
    planEvent(k.row(g.id), g.creator, event(2 * HOUR, 3 * HOUR, { name: 'First', share: 25 }))
    planEvent(k.row(g.id), g.creator, event(6 * HOUR, 3 * HOUR, { name: 'Second', share: 25 }))
    const by = (name: string) => detail(g.id).contests.find((c) => c.name === name)!.prizeUsd
    const all = by('First')
    pause()
    k.pass(2 * HOUR + 60_000)
    k.rounds.openRounds(g.id)
    expect(k.get(`SELECT 1 FROM rounds WHERE game_id = ? AND status = 'running'`, g.id)).toBeUndefined()
    expect([by('First'), k.games.gameCard(k.row(g.id)).prize]).toEqual([all, { name: 'First', usd: all, endsAt: expect.any(Number), event: true }])
    expect(by('Second')).toBeCloseTo(all * 0.75, 5)
    S.go('payouts')
    k.rounds.openRounds(g.id)
    expect(by('First')).toBeCloseTo(all, 5)
    expect(by('Second')).toBeCloseTo(all * 0.75, 5)
  })
})

describe('who has won and is not paid yet', () => {
  test('sees it, with what it takes, until it is paid, and then with the day on which it was', async () => {
    const [ann, bob, cem] = [wallet(), wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest({ share: 20, winners: 2, minHold: 1000 })] }) }, { buyers: [ann, bob] })
    planEvent(k.row(g.id), g.creator, event(2 * HOUR, 3 * HOUR, { winners: 1, split: 'even' }))
    k.rounds.openRounds(g.id)
    pause()
    k.pass(3 * HOUR)
    const night = k.get<{ id: string }>(`SELECT id FROM rounds WHERE game_id = ? AND kind = 'event'`, g.id)!.id
    k.played(g.id, bob, 900)
    k.played(g.id, ann, 500, { event: night })
    k.played(g.id, cem, 100)
    expect(earnedBy(ann).games).toEqual([])
    k.nextDay(1)
    await work(g.id)
    const [mine] = earnedBy(ann).games
    expect(mine).toMatchObject({ paid: 0, payments: [], coming: [
      { text: 'Boss weekend, place 1', upTo: true },
      { text: 'Best of the day, place 2', upTo: true, needs: 'Hold 1,000 RAIN until it is paid.' },
    ] })
    expect((await k.games.playerState(k.row(g.id), ann)).coming).toEqual(mine!.coming)
    expect(earnedBy(cem).games).toEqual([])

    k.pass(2 * DAY)
    S.go('payouts')
    await work(g.id)
    const [after] = earnedBy(ann).games
    expect(after!.coming).toEqual([])
    expect(after!.payments.map((p) => p.text).sort()).toEqual(['Best of the day, place 2', 'Boss weekend, place 1'])
    for (const p of after!.payments) {
      const before = mine!.coming.find((c) => c.text === p.text)!
      expect(p.coins).toBeLessThanOrEqual(before.coins)
      expect(p.coins).toBeGreaterThan(before.coins * 0.95)
      expect(p.at).toBe(Date.now())
    }
  })

  test('a prize that was booked before the stop is shown as paid on the day it is sent', async () => {
    const ann = wallet()
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest()] }) }, { buyers: [ann] })
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    k.nextDay(1)
    await k.rounds.finishRounds(g.id)
    pause()
    k.pass(DAY)
    await k.treasury.payPending()
    expect(earnedBy(ann).games[0]).toMatchObject({ payments: [], coming: [{ text: 'Best of the day, place 1', upTo: false }] })
    k.run('UPDATE rewards SET waits = 1 WHERE wallet = ?', ann)
    expect(earnedBy(ann).games[0]!.coming[0]!.needs).toBe('Hold some RAIN and it is sent when payouts run again.')
    S.go('payouts')
    await k.treasury.payPending()
    expect(earnedBy(ann).games[0]!.payments[0]!.at).toBe(Date.now())
  })
})

describe('no page names a time for a payment while payouts are paused', () => {
  const text = (e: ReactElement) => renderToStaticMarkup(e).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&rsquo;/g, "'").replace(/\s+/g, ' ')
  /** Everything a game page, its play window and its studio say about being paid, for somebody who leads and has earned from a rule. */
  function said(game: GameDetail, player: PlayerState, wallet: string): string {
    const last = { score: 900, practice: false, counted: true, coins: 1000 }
    return [
      h(LiveNow, { game, wallet, onMore: () => undefined }),
      h(PrizesSection, { game, config: undefined, wallet, player, payouts: true }),
      h(EarnSheet, { game, wallet, player, payouts: true, last, onGet: () => undefined }),
      h(Coming, { coming: player.coming, game, paused: game.payoutsPaused }),
      h(Numbers, { game, locked: false, onOpen: () => undefined }),
    ].map(text).join(' ')
  }
  const TIMED = /paid when the (day|round) ends|paid (in|on|at|within) |any moment|[Oo]n (its|their) way|when the day ends|being counted|within (a|the) (minute|hour)/

  test('the same words name one when they run', async () => {
    const ann = wallet()
    const g = await k.game({ rules: [pays('end', 1000)], treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ minHold: 10 })], rulePay: { share: 20, minHold: 10 } }) }, { buyers: [ann] })
    k.rounds.openRounds(g.id)
    k.played(g.id, ann, 900)
    await earn(g.id, ann)
    const look = async () => said(detail(g.id), await k.games.playerState(k.row(g.id), ann), ann)
    const running = await look()
    expect(running).toMatch(TIMED)
    expect(running).not.toContain('payouts run again')

    pause()
    expect(detail(g.id).payoutsPaused).toBe(true)
    for (const pass of [0, DAY]) {
      k.pass(pass)
      await work(g.id)
      const paused = await look()
      expect(paused).not.toMatch(TIMED)
      expect(paused).toContain('when payouts run again')
      expect(paused).toContain('waits for payouts')
    }
  })

  test('a contest of ten minutes and coins by the hour, stopped in the middle of a round', async () => {
    const [ann, bob, cem] = [wallet(), wallet(), wallet()]
    const ten = contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 1, minHold: 10 })
    const g = await k.game({ rules: [pays('end', 40_000)], treasury: plan({ fees: fees({ prizes: 100 }), contests: [ten], rulePay: { share: 20, minHold: 10, hours: 1 } }) }, { buyers: [ann, bob, cem] })
    k.run(`UPDATE games SET logo = '/logo.webp' WHERE id = ?`, g.id)
    k.rounds.openRounds(g.id)
    const look = async () => { const player = await k.games.playerState(k.row(g.id), ann); return { coming: player.coming, page: detail(g.id), text: said(detail(g.id), player, ann) } }
    k.pass(60_000)
    ;[ann, bob, cem].forEach((w, i) => k.played(g.id, w, 900 - i))
    await earn(g.id, ann)
    const before = prizeOf(g.id, 'ten')
    expect((await look()).text).toMatch(TIMED)

    k.pass(4 * 60_000)
    pause()
    // Nothing is over yet, and the page says already that nobody is paid at the end.
    expect((await look()).text).not.toMatch(TIMED)
    k.pass(5 * 60_000 + 15_000)
    await work(g.id)
    let now = await look()
    // It is on one list of the page and once among what waits for her. The next round has begun, with what that one leaves.
    expect(now.page).toMatchObject({ payoutsPaused: true, counting: [{ name: 'Ten minutes' }], results: [] })
    expect(now.coming.filter((c) => c.text === 'Ten minutes, place 1')).toHaveLength(1)
    expect(prizeOf(g.id, 'ten')).toBeCloseTo(before * 0.95, 4)
    expect(now.text).not.toMatch(TIMED)
    expect(now.text).toContain('is over. It is paid when payouts run again.')

    // Two more rounds nobody plays, and the hour of the rules ends too.
    for (const minutes of [10, 10, 30]) { k.pass(minutes * 60_000); await work(g.id) }
    now = await look()
    expect(now.page.counting).toHaveLength(1)
    expect(now.coming.map((c) => [c.text, c.upTo])).toEqual([['When a run ends', true], ['Ten minutes, place 1', true]])
    expect(now.text).not.toMatch(TIMED)
    expect(k.all('SELECT 1 FROM rewards WHERE game_id = ?', g.id)).toEqual([])
    const promised = now.coming.reduce((n, c) => n + c.coins, 0)

    S.go('payouts')
    await work(g.id)
    now = await look()
    expect([now.coming, now.page.counting]).toEqual([[], []])
    const got = k.all<{ coin: string; status: string }>('SELECT coin, status FROM rewards WHERE game_id = ? AND wallet = ?', g.id, ann)
    expect(got.map((r) => r.status)).toEqual(['paid', 'paid'])
    const coins = got.reduce((n, r) => n + Number(r.coin) / Number(UNIT), 0)
    expect(coins).toBeLessThanOrEqual(promised + 1)
    expect(coins).toBeGreaterThan(promised * 0.95)
    // How long it took is said as it was, with the wait in it.
    expect(now.text).toMatch(/Paid 51 minutes after the end/)
    await work(g.id)
    expect(k.all('SELECT 1 FROM rewards WHERE game_id = ?', g.id)).toHaveLength(2)
    await k.walletFits(g.id)
  })

  test('in the game and in the rulebook', () => {
    const hit = { rule: 'end', given: [{ do: 'coins' as const, coins: 300 }], note: null }
    expect(describeHit(hit, 'LAMP', 500, true)).toBe('That is worth up to 300 LAMP, paid when payouts run again.')
    const [r, live] = [pays('end', 5), (payoutsPaused: boolean) => ({ economy: { rules: [pays('end', 5)] }, waitingRules: [], payoutsPaused }) as unknown as GameDetail]
    expect([false, true].map((p) => ruleStatus(r, { moments: [], without: [], live: live(p) }, true, true).why)).toEqual(['Works now. The coins are paid when the day is over.', 'Works now. The coins are paid when payouts run again.'])
  })
})
