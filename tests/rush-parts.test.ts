import { expect, test } from 'vitest'
import { sandbox } from './builder-helpers'

// Two small things that keep a full site quick: what the same code comes to is kept, and short limits are counted in memory.

sandbox()
const { sameCode } = await import('../src/lib/server/ai/same-code')
const { hit, MINUTE, HOUR } = await import('../src/lib/server/rate')
const { all } = await import('../src/lib/server/db')

test('the same texts are worked out once, others on their own, and a failure is tried again', async () => {
  let n = 0
  const make = async () => ++n
  expect(await Promise.all([sameCode('a', ['x', 'y'], make), sameCode('a', ['x', 'y'], make)])).toEqual([1, 1])
  // Where one text ends counts too, and what is made of them.
  expect([await sameCode('a', ['xy', ''], make), await sameCode('b', ['x', 'y'], make)]).toEqual([2, 3])
  await expect(sameCode('c', ['x'], async () => { throw new Error('no') })).rejects.toThrow('no')
  expect(await sameCode('c', ['x'], make)).toBe(4)
  for (let i = 0; i < 30; i++) await sameCode('many', [String(i)], make)
  const before = n
  await sameCode('many', ['29'], make)
  expect(n).toBe(before)
  await sameCode('a', ['x', 'y'], make)
  expect(n).toBe(before + 1)
})

test('limits of a minute need no database, and longer ones stand in it', () => {
  const rows = () => all('SELECT 1 FROM rate_limits').length, was = rows(), now = Date.now()
  expect([1, 2, 3].map(() => hit('short', 2, MINUTE, now) > 0)).toEqual([false, false, true])
  expect(hit('short', 2, MINUTE, now)).toBe(MINUTE)
  expect(hit('short', 2, MINUTE, now + MINUTE)).toBe(0)
  expect(rows()).toBe(was)
  expect([1, 2, 3].map(() => hit('long', 2, HOUR, now) > 0)).toEqual([false, false, true])
  expect(rows()).toBe(was + 1)
})

test('a clock that was wrong holds nobody back', () => {
  const now = Date.now()
  expect(hit('clock', 1, MINUTE, now + HOUR)).toBe(0)
  expect(hit('clock', 1, MINUTE, now)).toBe(0)
})

test('what a full site asks all the time never reads a whole table', () => {
  const plan = (sql: string) => all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...Array<string>(sql.split('?').length - 1).fill('x')).map((r) => r.detail).join('; ')
  expect(plan('SELECT COUNT(DISTINCT COALESCE(wallet, visitor, id)) n FROM sessions WHERE started_at > ? AND runs > 0')).toContain('INDEX sessions_day')
  expect(plan('SELECT item_id, value FROM item_uses WHERE run_id = ?')).toContain('INDEX item_uses_run')
  expect(plan(`SELECT id FROM intents WHERE game_id = ? AND kind = 'launch' ORDER BY created_at DESC LIMIT 1`)).toContain('INDEX intents_game')
})
