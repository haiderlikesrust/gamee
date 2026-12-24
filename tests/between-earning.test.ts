import { describe, expect, test } from 'vitest'
import { changesOf } from '../src/app/g/[slug]/studio/changes'
import { placeLine } from '../src/components/game/contest-lines'
import { hadIt, nextRun, payHoursNow, shareLine, standingIn, waysOf, winningIn } from '../src/components/game/earn'
import type { Economy } from '../src/lib/types'
import { settingsSchema } from '../src/lib/types'
import { contest, DAY, fees, HOUR, kit, plan, rule, wallet } from './kit'

// What the page says about earning, next to what the rounds and the rules really do.

const k = await kit('between-earning')
const creator = await import('../src/lib/server/creator')
const { bestRule, rulePot } = await import('../src/lib/server/earn')

const pays = (id: string, coins: number, more: object = {}) => rule({ id, when: { on: 'end' }, then: [{ do: 'coins', coins }], ...more })
const page = (id: string) => k.games.gameDetail(k.row(id))
const paid = async (id: string) => { await k.rounds.finishRounds(id); await k.treasury.payPending(); k.rounds.openRounds(id) }
const clock = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

describe('a winner who sits out', () => {
  const rests = async (sitOut: number, more: Partial<Economy> = {}) => {
    const [ann, bob, cat] = [wallet(), wallet(), wallet()]
    const g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ id: 'fast', name: 'Half hour', every: 'minute', step: 30, share: 5, winners: 1, sitOut })], rulePay: { share: 10, minHold: 0 } }), ...more }, { buyers: [ann, bob, cat] })
    k.rounds.openRounds(g.id)
    const play = () => [ann, bob, cat].forEach((w, i) => k.played(g.id, w, 900 - i))
    play()
    k.pass(k.get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND kind = 'contest'`, g.id)!.ends_at - Date.now() + 20_000)
    await paid(g.id)
    expect(k.all('SELECT wallet FROM rewards WHERE game_id = ?', g.id)).toEqual([{ wallet: ann }])
    return { g, ann, bob, cat, play }
  }

  test('is told so, and when they can win again', async () => {
    const { g, ann, bob, play } = await rests(2)
    const now = page(g.id), [c] = now.contests, me = await k.games.playerState(k.row(g.id), ann)
    const again = c!.endsAt + HOUR / 2
    expect(me.rests).toEqual({ fast: again })
    expect(placeLine(c!, now, ann, 9e9, me.rests)).toBe(`You won a recent round, so you sit this one out. You can win again from ${clock(again)}.`)
    expect(nextRun(now, me)).toBeNull()
    expect(standingIn(now, waysOf(now), me)).toEqual({ is: 'rests', from: again })
    expect(hadIt(now, waysOf(now)[0]!, me)).toContain('sit this one out')
    // Everybody else reads what they always did.
    const other = await k.games.playerState(k.row(g.id), bob)
    expect(other.rests).toBeUndefined()
    expect(nextRun(now, other)?.usd).toBeGreaterThan(0)

    // The next round is the last one without them, and the one after that has them again.
    // A round of minutes starts when the one before is seen to be over, which is some seconds later.
    for (const left of [{ fast: expect.closeTo(again, -5) }, undefined]) {
      play()
      k.pass(page(g.id).contests[0]!.endsAt - Date.now() + 20_000)
      await paid(g.id)
      expect((await k.games.playerState(k.row(g.id), ann)).rests).toEqual(left)
    }
    play()
    expect(winningIn(page(g.id), ann)).toHaveLength(1)
  })

  test('is one of the three players a short round needs, for the page too', async () => {
    const { g, bob, play } = await rests(1)
    play()
    const [c] = page(g.id).contests
    expect([c!.board.length, c!.rivals]).toEqual([2, 3])
    expect(placeLine(c!, page(g.id), bob, 9e9)).toBe('You are in place 1. That wins if it stays so.')
    k.pass(c!.endsAt - Date.now() + 20_000)
    await paid(g.id)
    expect(k.all('SELECT wallet FROM rewards WHERE game_id = ? AND wallet = ?', g.id, bob)).toHaveLength(1)
  })

  test('still hears what rules can bring', async () => {
    const { g, ann } = await rests(2, { rules: [pays('end', 500)] })
    const now = page(g.id), me = await k.games.playerState(k.row(g.id), ann)
    expect(nextRun(now, me)).toEqual({ usd: 0, coins: 500, endsAt: now.rulePot!.endsAt })
    expect(standingIn(now, waysOf(now), me).is).toBe('ready')
  })
})

test('a rule for the first hour is over when that hour is, also when its coins are paid later', async () => {
  const g = await k.game({ rules: [pays('early', 5000, { time: { first: 60 } }), pays('always', 40)], treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0 } }) })
  k.rounds.openRounds(g.id)
  const now = page(g.id), closes = k.row(g.id).launched_at! + HOUR
  const [early, always] = [waysOf(now).find((w) => w.id === 'early')!, waysOf(now).find((w) => w.id === 'always')!]
  expect([early.endsAt, always.endsAt]).toEqual([closes, now.rulePot!.endsAt])
  expect(early.who).toMatch(/in the first hour after the launch/)
  expect(nextRun(now, null)).toMatchObject({ coins: 5040, endsAt: closes })
  expect(bestRule(k.row(g.id))!.endsAt).toBe(closes)
  k.pass(HOUR)
  expect(nextRun(page(g.id), null)).toMatchObject({ coins: 40, endsAt: now.rulePot!.endsAt })
  expect(bestRule(k.row(g.id))!.endsAt).toBe(now.rulePot!.endsAt)
})

test('one run is never said to bring what only several can', async () => {
  const lap = { when: { on: 'moment', key: 'lap', nth: 1 }, limit: { times: 5, per: 'day' } }
  const g = await k.game({
    rules: [pays('end', 100, { limit: { times: 5, per: 'day' } })],
    treasury: plan({ fees: fees({ prizes: 100 }), rulePay: { share: 20, minHold: 0 } }),
  })
  k.rounds.openRounds(g.id)
  const now = page(g.id)
  expect(now.rulePot!.coins).toBeGreaterThan(4000)
  // It ends once.
  expect(nextRun(now, null)).toMatchObject({ coins: 100 })
  expect(nextRun(now, await k.games.playerState(k.row(g.id), wallet()))).toMatchObject({ coins: 100 })
  // A lap can come five times in one run.
  expect(nextRun({ ...now, economy: { ...now.economy, rules: [pays('end', 100, lap)] }, rulePot: { ...now.rulePot!, rules: ['end'] } }, null)).toMatchObject({ coins: 500 })
})

describe('a change of how rules pay', () => {
  const treasury = (rulePay: Economy['treasury']['rulePay']) => plan({ fees: fees({ prizes: 100 }), rulePay })
  const setUp = async () => {
    const g = await k.game({ rules: [pays('end', 100)], treasury: treasury({ share: 10, minHold: 0, hours: 6 }) })
    k.rounds.openRounds(g.id)
    return g
  }

  test('counts from the next payment, and the page names the times of the one that runs', async () => {
    const g = await setUp(), before = page(g.id)
    expect(before.rulePot).toMatchObject({ hours: 6 })
    expect(before.rulePot!.older).toBeUndefined()
    creator.updateEconomy(k.row(g.id), g.creator, { ...before.economy, treasury: treasury({ share: 20, minHold: 0 }) })
    const now = page(g.id)
    expect(now.rulePot).toMatchObject({ hours: 6, endsAt: before.rulePot!.endsAt, coins: before.rulePot!.coins, older: true })
    expect(payHoursNow(now)).toBe(6)
    expect(shareLine({ ...now, rulePot: { ...now.rulePot!, promised: 9e9 } })).not.toMatch(/today/)
    expect(now.changes[0]!.text).toMatch(new RegExp(`^From the next payment, at ${new Date(before.rulePot!.endsAt).toISOString().slice(11, 16)} UTC: Rules pay 20%`))
    k.pass(before.rulePot!.endsAt - Date.now() + 60_000)
    k.rounds.openRounds(g.id)
    expect(rulePot(k.row(g.id))).toMatchObject({ hours: 24 })
    expect(rulePot(k.row(g.id))!.older).toBeUndefined()
  })

  test('is under the same time in the sheet before saving, and what counts at once is under Right away', async () => {
    const g = await setUp(), { economy, rulePot: pot } = page(g.id)
    const told = (rulePay: Economy['treasury']['rulePay']) => changesOf({ economy, settings: settingsSchema.parse({}), plugins: {} }, { economy: { ...economy, treasury: treasury(rulePay) }, settings: settingsSchema.parse({}), plugins: {} },
      { symbol: 'RAIN', moments: [], dials: [], works: () => true, payEnds: pot!.endsAt })
    const next = `From the next payment, at ${new Date(pot!.endsAt).toISOString().slice(11, 16)} UTC`
    expect(told({ share: 20, minHold: 0, hours: 6 })).toEqual([{ when: next, lines: [expect.stringMatching(/^Coins from rules are paid every 6 hours, 20%/)] }])
    expect(told({ share: 10, minHold: 500, hours: 6 })).toEqual([{ when: 'Right away', lines: ['To be paid by rules, a player must hold 500 RAIN from now on.'] }])
    expect(told({ share: 0, minHold: 0, hours: 6 })).toEqual([{ when: 'Right away', lines: ['Rules no longer pay coins.'] }])
    expect(told({ share: 5, minHold: 500, hours: 6 }).map((c) => c.when)).toEqual(['Right away', next])
  })
})
