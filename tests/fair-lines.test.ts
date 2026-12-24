import { describe, expect, test } from 'vitest'
import { fairAlerts } from '../src/app/admin/fair'
import { capLine, capUsd, emptyHands, placeLine } from '../src/components/game/contest-lines'
import { nextRun, placeUsd } from '../src/components/game/earn'
import { isPaying, trackRecord } from '../src/components/game/paid'
import type { FairView } from '../src/lib/fair-wire'
import { CAP_RULE, describeContest } from '../src/lib/rules'
import { contestSchema, type ContestView, type GameDetail, type PlayerState, type RoundResult } from '../src/lib/types'
import { contest } from './kit'

// What players and the owner read about the limit of 20 times and about runs that a person looks at.

const row = (wallet: string) => ({ wallet, score: 10, tier: 'Everyone', ts: 0 })
const view = (c: Partial<ContestView> = {}): ContestView => ({ ...contest({ winners: 2, minHold: 0, split: 'even' }), line: '', twist: null, state: 'running', startsAt: 0, endsAt: 1, prizeUsd: 100, board: ['ann', 'bob', 'cat'].map(row), ...c })
const game = (c: Partial<ContestView> = {}) => ({ creator: 'maker', symbol: 'RAIN', contests: [view(c)], economy: { rules: [], groups: [], tiers: [] }, waitingRules: [], pool: { priceUsd: 0.001 } }) as unknown as GameDetail
const player = (balance: number, wallet: string | null = 'ann') => ({ wallet, balance, rules: {}, coming: [], coinRules: 5 }) as unknown as PlayerState

describe('a prize of at most 20 times what the winner holds', () => {
  test('off unless the creator switches it on, and then it is one more sentence', () => {
    const plain = contestSchema.parse({ id: 'a', name: 'Best', every: 'day', share: 10 })
    expect(plain.holdCap).toBeUndefined()
    expect(describeContest(plain, 'RAIN')).not.toContain('20 times')
    expect(describeContest({ ...plain, holdCap: true }, 'RAIN')).toContain(CAP_RULE)
    expect(CAP_RULE).toBe('A prize is at most 20 times what the winner holds.')
  })
  test('the sentence beside the prize is the one of the server, and never one where nothing is limited', () => {
    expect(capLine(view())).toBeNull()
    expect(capLine(view({ holdLine: 'x' }))).toBeNull()
    expect(capLine(view({ holdCap: true }))).toBe(CAP_RULE)
    expect(capLine(view({ holdCap: true, holdLine: 'To win $50, hold $2.50.' }))).toBe('To win $50, hold $2.50.')
  })
  test('what the bar promises is what this player can win', () => {
    expect(placeUsd(view(), 1)).toBeCloseTo(50)
    // 1,000 coins are worth a dollar here.
    expect(capUsd({ holdCap: true }, player(1000), 0.001)).toBeCloseTo(20)
    expect(capUsd({}, player(1000), 0.001)).toBe(Infinity)
    expect(nextRun(game({ holdCap: true }), player(1000))?.most).toBeCloseTo(20)
    expect(nextRun(game({ holdCap: true }), player(0))?.most).toBe(0)
    // Enough for the whole first place, no switch, or nobody yet: nothing is taken off.
    for (const n of [nextRun(game({ holdCap: true }), player(2500)), nextRun(game(), player(1)), nextRun(game({ holdCap: true }), null)]) { expect(n?.usd).toBe(100); expect(n).not.toHaveProperty('most') }
  })
  test('somebody with a place and without coins is not told that it wins', () => {
    const g = game({ holdCap: true }), c = g.contests[0]!
    expect(placeLine(c, g, 'ann', 0)).toBe('You are in place 1. You win up to 20 times what you hold, so you need RAIN in your wallet before the run.')
    expect(placeLine(c, g, 'ann', 1000)).toBe('You are in place 1. That wins if it stays so.')
    expect(emptyHands(c, g, null)).toBeNull()
    expect(emptyHands(view(), g, 0)).toBeNull()
  })
})

describe('runs that a person looks at', () => {
  const round = (paid: boolean, looked?: number): RoundResult => ({ name: 'Best', endedAt: 1000, paidAt: null, winners: [{ wallet: 'ann', rank: 1, coin: '1', paid }], ...(looked && { looked }) }) as unknown as RoundResult
  test('the page asks every few seconds while somebody is being paid, and not because a person looks at a run', () => {
    expect(isPaying({ counting: [], results: [round(false)] }, 2000)).toBe(true)
    expect(isPaying({ counting: [], results: [round(true, 2)] }, 2000)).toBe(false)
  })
  test('whose best run fell off reads it beside the board, and not that they are not on it yet', () => {
    const g = game(), c = g.contests[0]!, off = { score: 1200, line: 'x' }
    expect(placeLine(c, g, 'dan', 0)).toBe('You are not on this board yet.')
    expect(placeLine(c, g, 'dan', 0, undefined, off)).toBe('Your run with 1,200 points is on no board right now. Under “Earn” you can read why.')
    expect(placeLine(c, g, 'ann', 0, undefined, off)).toBe('You are in place 1. That wins if it stays so.')
  })
  test('a payment after a look says nothing about how fast rounds are paid', () => {
    const r = (endedAt: number, later?: true): RoundResult => ({ endedAt, paidAt: endedAt + 14_000, winners: [{ wallet: 'ann', rank: 1, coin: '1', paid: true }], ...(later && { later }) }) as unknown as RoundResult
    expect(trackRecord([r(1), r(2), r(3, true)])).toBeNull()
    expect(trackRecord([r(1), r(2), r(3), r(4, true)])).toContain('last 3 rounds')
  })
  test('the owner hears of them at the top of the page, of rounds that take long, and of a check that does not run', () => {
    const v = (total: number, more: Partial<FairView> = {}): FairView => ({ doubts: [], total, more: 0, games: [], same: [], rounds: { waiting: 0, since: null }, tapes: { count: 0, mb: 0, mostMb: 1 }, queue: { waiting: 0, trouble: null }, ...more })
    const of = { id: 'a', slug: 'a', mint: 'a', name: 'A', symbol: 'A' }
    expect(fairAlerts(undefined)).toEqual([])
    expect(fairAlerts(v(0))).toEqual([])
    expect(fairAlerts(v(1))).toMatchObject([{ bad: true, title: '1 run waits for your look', text: expect.stringContaining('nothing is locked') }])
    expect(fairAlerts(v(2))[0]!.title).toBe('2 runs wait for your look')
    // Those that came out the same after all are one press, and they are not counted twice.
    expect(fairAlerts(v(5, { same: [{ game: of, runs: 3, coins: 9 }] })).map((a) => a.title)).toEqual(['3 runs came out the same after all', '2 runs wait for your look'])
    expect(fairAlerts(v(0, { rounds: { waiting: 1, since: Date.now() - 60_000 } }))).toEqual([])
    expect(fairAlerts(v(0, { rounds: { waiting: 1, since: Date.now() - 25 * 60_000 } }))[0]!.title).toBe('1 round is over and not paid yet')
    expect(fairAlerts(v(0, { queue: { waiting: 0, trouble: 'No browser.' } }))).toEqual([{ bad: true, title: 'Runs are not played again right now, so new rounds cannot be paid', text: 'No browser.' }])
  })
  test('nobody is called a cheater in anything a player reads', async () => {
    const wire = await import('../src/lib/fair-wire'), fair = await import('../src/lib/fair')
    const said = JSON.stringify([wire.RUN_LINES, wire.OFF_LINES, wire.WENT, wire.BY_HAND_LINE, fair.NOBODY_LINE])
    expect(said).not.toMatch(/cheat|fraud|fake|lie[ds]?\b|bot\b|manipul/i)
    // Every sentence says how it goes on.
    for (const [key, line] of Object.entries(wire.RUN_LINES)) if (!['sent', 'paid', 'no', 'over', 'same'].includes(key)) expect([key, line]).toEqual([key, expect.stringMatching(/A person looks at|We still check it/)])
  })
})
