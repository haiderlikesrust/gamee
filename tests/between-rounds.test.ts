import { afterEach, expect, test, vi } from 'vitest'
import type { Contest, Economy } from '../src/lib/types'
import { contest, DAY, event, fees, HOUR, kit, plan, rule, UNIT, wallet } from './kit'

// Where rounds, payments, the clock and what a creator saves meet.

const k = await kit('between-rounds')
const { all, get, run, rounds, treasury } = k
const { clockOff, compareClock } = await import('../src/lib/server/clock')
const { hit } = await import('../src/lib/server/rate')
const creator = await import('../src/lib/server/creator')


const MINUTE = 60_000
afterEach(() => { vi.restoreAllMocks() })
const paying = (contests: Contest[], more: Partial<Economy> = {}): Partial<Economy> => ({ ...more, treasury: plan({ fees: fees({ prizes: 100 }), contests, ...more.treasury }) })
const ten = (c: Partial<Contest> = {}) => contest({ id: 'ten', name: 'Ten minutes', every: 'minute', step: 10, share: 5, winners: 2, ...c })
const iso = (t: number) => new Date(t).toISOString().slice(0, 16)
const roundsOf = (id: string) => all<{ contest_id: string; starts_at: number; ends_at: number; status: string }>(`SELECT contest_id, starts_at, ends_at, status FROM rounds WHERE game_id = ? ORDER BY starts_at, ends_at`, id)
const work = async (id: string) => { await rounds.finishRounds(id); await treasury.payPending() }
/** The chain keeps its own time. */
function clockAhead(ms: number) {
  const real = Date.now()
  vi.setSystemTime(real + ms)
  vi.spyOn(k.chain(), 'time').mockImplementation(async () => Date.now() - ms)
}

test('while the clock is wrong no round ends, starts or is paid, and afterwards everything goes on', async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([contest(), ten()], { rules: [rule({ id: 'run', when: { on: 'end' }, then: [{ do: 'coins', coins: 10 }] })] }), { buyers: who })
  rounds.openRounds(g.id)
  creator.planEvent(k.row(g.id), g.creator, event(2 * HOUR, 3 * HOUR))
  k.pass(MINUTE)
  who.forEach((w, i) => k.played(g.id, w, 100 - i))
  await compareClock()
  expect(clockOff()).toBeNull()
  const before = roundsOf(g.id)

  clockAhead(40 * DAY)
  expect(await compareClock()).toMatch('57600 minutes ahead')
  expect(rounds.dueGames()).toEqual([])
  rounds.openRounds(g.id)
  await work(g.id)
  expect(roundsOf(g.id)).toEqual(before)
  expect(all(`SELECT * FROM rewards WHERE game_id = ?`, g.id)).toEqual([])
  // The window of a limit that began in that time does not last until then.
  expect(hit('plan:somebody', 1, HOUR)).toBe(0)
  expect(hit('plan:somebody', 1, HOUR)).toBeGreaterThan(0)

  vi.restoreAllMocks()
  vi.setSystemTime(Date.now() - 40 * DAY)
  expect(await compareClock()).toMatch('The clock is right')
  expect(hit('plan:somebody', 1, HOUR)).toBe(0)
  k.pass(10 * MINUTE)
  await work(g.id)
  expect(all<{ round: string }>(`SELECT round FROM rewards WHERE game_id = ? AND status = 'paid'`, g.id)).toHaveLength(2)
})

test('with real coins the rounds also stop when nobody has compared the clock for a while', () => {
  run(`DELETE FROM kv WHERE key = 'clock'`)
  expect(clockOff()).toBeNull()
  k.kvSet('clock', { at: Date.now() - 6 * MINUTE, ahead: 0 })
  expect(clockOff()).toBeNull()
  k.kvSet('clock', { at: Date.now(), ahead: 3 * MINUTE })
  expect(clockOff()).toMatch('3 minutes ahead')
  k.kvSet('clock', { at: Date.now(), ahead: 0 })
})

test('rounds and dates that a wrong clock has left in the future do not hold up a contest', async () => {
  const g = await k.game(paying([contest(), ten()], { rules: [rule({ id: 'run', when: { on: 'end' }, then: [{ do: 'coins', coins: 10 }] })] }))
  const now = Date.now()
  vi.setSystemTime(now + 400 * DAY)
  rounds.openRounds(g.id)
  vi.setSystemTime(now)
  expect(rounds.ruleRound(g.id, now, k.games.economyOf(k.row(g.id)).treasury.rulePay).starts_at).toBeLessThanOrEqual(now)
  expect(rounds.dueGames().map((d) => d.id)).toContain(g.id)
  rounds.openRounds(g.id)
  expect(roundsOf(g.id).every((r) => r.starts_at <= now && r.ends_at > now)).toBe(true)
  expect(roundsOf(g.id)).toHaveLength(3)
  expect(k.row(g.id).next_round).toBe(now + 10 * MINUTE)
  // Somebody who looked at the time just before midnight does not take the new day back.
  k.nextDay()
  rounds.openRounds(g.id)
  const today = roundsOf(g.id)
  rounds.openRounds(g.id, Date.now() - 2 * MINUTE)
  expect(roundsOf(g.id)).toEqual(today)
})

test.each<[string, Partial<Contest>, Partial<Contest>]>([
  ['a week to a day', { every: 'week' }, { every: 'day' }],
  ['four weeks to a week', { every: 'week', step: 4 }, { every: 'week' }],
  ['two days to a day', { every: 'day', step: 2 }, { every: 'day' }],
  // It begins half an hour before midnight, so it runs into the next day.
  ['eight hours to a day', { every: 'hour', step: 8, share: 5 }, { every: 'day', share: 5 }],
])('a contest changed from %s has one round at a time', async (_name, from, to) => {
  const g = await k.game(paying([contest({ id: 'best', ...from })]))
  if (from.every === 'hour') k.pass(DAY - 30 * MINUTE - Date.now() % DAY)
  rounds.openRounds(g.id)
  k.pass(HOUR)
  run('UPDATE games SET economy = ?, next_round = 0 WHERE id = ?', JSON.stringify({ ...k.games.economyOf(k.row(g.id)), treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ id: 'best', ...to })] }) }), g.id)
  for (let i = 0; i < 70; i++) {
    rounds.openRounds(g.id)
    expect(roundsOf(g.id).filter((r) => r.status === 'running' && r.ends_at > Date.now()).length).toBeLessThanOrEqual(1)
    k.pass(12 * HOUR)
    await rounds.finishRounds(g.id)
  }
  const list = roundsOf(g.id)
  for (const [i, r] of list.entries()) if (i) expect([i, iso(r.starts_at) >= iso(list[i - 1]!.ends_at)]).toEqual([i, true])
  const length = to.every === 'week' ? 7 * DAY : DAY
  expect(list.length).toBeGreaterThan(2)
  for (const r of list.slice(1)) expect([r.ends_at - r.starts_at, r.starts_at % DAY]).toEqual([length, 0])
})

test('two thousand payments of coins from rules never make a winner wait', async () => {
  const who = [wallet(), wallet(), wallet()]
  const g = await k.game(paying([contest()]), { buyers: who })
  rounds.openRounds(g.id)
  k.tx(() => { for (let i = 0; i < 2100; i++) run(`INSERT INTO rewards(id, game_id, round, wallet, rank, coin, status, created_at, paid_at) VALUES(?,?,'r',?,0,'1','paid',?,?)`, `x${i}`, g.id, `w${i}`, Date.now(), Date.now() + 11 * HOUR) })
  run(`INSERT INTO rewards(id, game_id, round, wallet, rank, coin, created_at) VALUES('waits',?,'r2',?,0,?,?)`, g.id, who[0]!, String(UNIT), Date.now())
  who.forEach((w, i) => k.played(g.id, w, 100 - i))
  k.nextDay()
  await work(g.id)
  expect(all(`SELECT 1 FROM rewards WHERE game_id = ? AND rank > 0 AND status = 'paid'`, g.id)).toHaveLength(3)
  expect(get(`SELECT status FROM rewards WHERE id = 'waits'`)).toEqual({ status: 'pending' })
})
