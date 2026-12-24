import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'
import { contest, DAY, fees, HOUR, kit, plan, wallet } from './kit'

// A site after a year: tables that only grow, copies that carry them along, and a home page that adds up every prize.

const disk = vi.hoisted(() => ({ free: null as null | (() => number) }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return { ...real, statfs: async (p: string) => (disk.free ? { bavail: disk.free(), bsize: 1 } : real.statfs(p)) }
})
const PLACE = path.join(mkdtempSync(path.join(tmpdir(), 'ploot-year-')), 'copies')
const k = await kit('year', { BACKUP_DIR: PLACE })
const { get, all, run } = k
const B = await import('../src/lib/server/backups')
const { pulse, lately } = await import('../src/lib/server/activity')
const { prepareStats } = await import('../src/lib/server/stats')
const { coinValueMicros } = await import('../src/lib/server/lookup')
const MINUTE = 60_000

beforeEach(() => { disk.free = null })

test('prices that the candles have already are gone after two days, and the change of a day stays the same', async () => {
  const g = await k.game({}, { buyers: [wallet()] })
  const now = Math.floor(Date.now() / MINUTE) * MINUTE, cap = k.row(g.id).market_cap_usd
  run('DELETE FROM prices')
  // Five days, with nothing between 20 and 30 hours ago.
  for (let t = now - 5 * DAY; t < now; t += 10 * MINUTE) if (now - t < 20 * HOUR || now - t > 30 * HOUR) run('INSERT INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,?,?)', g.id, t, 1e-6, cap / 2 + (now - t) / DAY)
  const change = () => k.games.gameCard(k.row(g.id)).change24h
  k.pass(MINUTE)
  const before = change()!
  await k.trade(g.id, wallet(), 'buy', 1_000_000n)
  await k.syncGame(g.id)
  expect(get<{ n: number }>('SELECT COUNT(*) n FROM prices')!.n).toBeLessThan(235)
  expect(get<{ ts: number }>('SELECT MIN(ts) ts FROM prices')!.ts).toBeGreaterThan(now - 2 * DAY)
  expect(before).toBeLessThan(5)
  // Measured from the price of thirty hours ago, as before.
  expect(change()).toBeCloseTo((k.row(g.id).market_cap_usd / get<{ c: number }>('SELECT market_cap_usd c FROM prices WHERE ts <= ? ORDER BY ts DESC LIMIT 1', Date.now() - DAY)!.c - 1) * 100, 6)

  // A quiet coin: its newest price is three days old and still the one the change is measured from.
  run('DELETE FROM prices')
  run('INSERT INTO prices(game_id, ts, price_usd, market_cap_usd) VALUES(?,?,1,?),(?,?,1,?)', g.id, now - 4 * DAY, 1, g.id, now - 3 * DAY, cap)
  await k.syncGame(g.id)
  expect(all<{ ts: number }>('SELECT ts FROM prices ORDER BY ts').map((p) => p.ts)).toEqual([now - 3 * DAY, now + MINUTE])
})

test('a full disk loses its oldest hourly copies first, and never the newest', async () => {
  const names = (kind: string) => (existsSync(PLACE) ? readdirSync(PLACE).filter((n) => n.endsWith(kind)) : [])
  // Room for twelve copies in all.
  disk.free = () => 1e9 + (get<{ n: number }>('SELECT page_count * page_size n FROM pragma_page_count(), pragma_page_size()')!.n * 2.2) * (12 - names('_hour').length - names('_day').length)
  const T0 = Date.UTC(2027, 1, 1)
  let day: string | undefined
  for (let h = 0; h < 40; h++) { await B.backupRound(T0 + h * HOUR); day ??= names('_day')[0] }
  expect(names('_hour').length).toBeGreaterThan(5)
  expect(names('_hour').length).toBeLessThan(12)
  expect(names('_hour').toSorted().at(-1)).toMatch(/^2027-02-02_15-00-00/)
  expect(names('_day')).toContain(day)
  // Something else has filled the disk: the newest six stay.
  disk.free = () => 5
  await expect(B.backupRound(T0 + 41 * HOUR)).rejects.toThrow(/not enough room/)
  expect(names('_hour')).toHaveLength(6)
  expect(names('_hour').toSorted().at(-1)).toMatch(/^2027-02-02_15-00-00/)
})

test('the home page takes what players have earned from the numbers of the stats page', async () => {
  const ann = wallet(), g = await k.game({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ share: 20 })] }) }, { buyers: [ann] })
  const work = async () => { await k.treasury.workPots(g.id); await k.rounds.finishRounds(g.id); await k.treasury.payPending(); await k.syncGame(g.id) }
  await work()
  k.rounds.openRounds(g.id)
  k.played(g.id, ann, 500)
  k.nextDay()
  for (let i = 0; i < 3; i++) await work()
  const paid = all<{ coin: string }>(`SELECT coin FROM rewards WHERE status = 'paid'`).reduce((n, r) => n + BigInt(r.coin), 0n)
  expect(paid).toBeGreaterThan(0n)
  await prepareStats()
  k.pass(6000)
  run('ALTER TABLE rewards RENAME TO away')
  try {
    const { prizesUsd } = await pulse()
    expect(prizesUsd).toBeGreaterThan(0)
    expect(prizesUsd).toBeCloseTo(coinValueMicros(k.row(g.id), paid) / 1e6, 5)
    expect((await lately()).pulse.prizesUsd).toBe(prizesUsd)
  } finally { run('ALTER TABLE away RENAME TO rewards') }
})
