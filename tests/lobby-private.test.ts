import { describe, expect, test, vi } from 'vitest'
import { contest, DAY, fees, plan, rule, tier } from './kit'
import { known } from './lobby-kit'
import { pretendStage, SECOND, type Begin } from './match-stage'
import { matchWorld, PRIZE } from './match-prize-cases'
import type { Economy } from '../src/lib/types'

// Nothing in a private lobby counts: not a point, a rule, a badge, a day, a contest, a prize, and nothing that statistics and
// buyback rules count. The same match in a public lobby brings all of it, so every line here would see it.

const k = await matchWorld('lobby-private', pretendStage, { ROOMS_URL: 'http://localhost:3699' }), { all, get, run, kvSet, begin, world, worker, M, rewards } = k
const play = await import('../src/lib/server/play'), B = await import('../src/lib/server/boards'), S = await import('../src/lib/server/stats'), P = await import('../src/lib/server/players')
const T = await import('../src/lib/server/treasury'), A = await import('../src/lib/server/activity')

const ECONOMY: Partial<Economy> = {
  tiers: [tier('everyone', 0)],
  rules: [
    rule({ id: 'end', when: { on: 'end' }, then: [{ do: 'coins', coins: 50 }, { do: 'badge', name: 'Was here' }], limit: { times: 5, per: 'day' } }),
    rule({ id: 'far', when: { on: 'score', points: 5 }, then: [{ do: 'coins', coins: 20 }], limit: { times: 5, per: 'day' } }),
    rule({ id: 'streak', when: { on: 'streak', days: 2 }, then: [{ do: 'badge', name: 'Came back' }] }),
    rule({ id: 'won', when: { on: 'won', first: 1 }, then: [{ do: 'coins', coins: 10 }], limit: { times: 5, per: 'day' } }),
  ],
  treasury: plan({ fees: fees({ prizes: 90, burn: 10 }), shop: { prizes: 100, events: 0, burn: 0 }, rulePay: { share: 10, minHold: 0 }, matchPrize: PRIZE, contests: [contest(), contest({ id: 'both', name: 'Both', counts: ['alone', 'team', 'versus'] })],
    buybacks: [{ id: 'm', on: 'matches', every: 100, share: 100 }, { id: 'r', on: 'runs', every: 100, share: 100 }, { id: 'p', on: 'players', every: 100, share: 100 }] }),
}
const awake = { played: { acts: 40, minutes: 1, of: 1 } }
/** Every way to play there is, with what stands in a receipt of it. */
const WAYS: [string, Begin][] = [
  ['the last one wins', { as: 'last' }], ['a fight for points', { as: 'fight' }], ['a race', { as: 'race' }], ['a team', { way: 'team' }],
  ['two against two', { format: known('duos'), sides: [0, 0, 1, 1] }],
]
/** What the books and the pages know of this game, all of it. */
async function known_(id: string, wallets: string[]) {
  const n = (sql: string) => get<{ n: number }>(sql, id)!.n, row = k.row(id)
  S.forgetStats(); run(`DELETE FROM kv WHERE key LIKE 'stats%'`)
  const { all: s } = (await S.prepareStats()).spans, next = Object.fromEntries(T.buybacksNext(row).map((b) => [b.on, b.done]))
  return {
    counted: n('SELECT COUNT(*) n FROM runs WHERE game_id = ? AND accepted = 1'), beaten: n('SELECT COUNT(*) n FROM beats WHERE game_id = ?'), hits: n(`SELECT COUNT(*) n FROM rule_hits WHERE game_id = ? AND status <> 'void'`),
    gifts: n('SELECT COUNT(*) n FROM gifts WHERE game_id = ?'), prizes: n(`SELECT COUNT(*) n FROM rounds WHERE game_id = ? AND kind = 'match'`), rewards: rewards(id).length,
    board: B.ranking(row, { from: Date.now() - DAY / 2, to: Date.now() + 1, counts: ['alone', 'team', 'versus'] }, 10).length + B.ranking(row, { from: Date.now() - DAY / 2, to: Date.now() + 1 }, 10).length, days: wallets.map((w) => P.streakOf(id, w)), today: k.games.gameDetail(row).players24h,
    runs: s.runs.total, people: s.players.total, next, site: (await A.pulse()).players, held: n('SELECT COUNT(*) n FROM fair_held WHERE game_id = ?'),
  }
}

describe('nothing in a private lobby counts', () => {
  test.each(WAYS)('%s: everybody hears it before and after, and the books know of nothing', async (_, how) => {
    const g = await world(4, ECONOMY); await worker(g.id)
    // All of them were here yesterday, so one run that counts makes it two days in a row.
    for (const w of g.ws) k.played(g.id, w, 3, { at: Date.now() - DAY })
    await T.workPots(g.id)
    const before = await known_(g.id, g.ws)
    for (const met of ['link', 'open'] as const) {
      const m = await begin(g.id, g.seats(0, 1, 2, 3), { ...how, met })
      if (met === 'link') for (let i = 0; i < 4; i++) expect(m.worth(i)).toEqual({ counts: 'none', prize: 0, why: 'link' })
      const says = [1, 1, 3, 3]
      await m.end([null, 58, 40, 41], { length: 60, seats: [0, 1, 2, 3].map((i) => ({ ...awake, score: 90 - i * 10, ...(how.as !== 'last' && how.as && { done: null, says: says.map((_, n) => n + 1).concat(Array(20).fill(0)) }) })),
        during: async () => {
          const { hits } = await play.ruleInRun(k.row(g.id), m.runs[0]!.sessionId, m.runs[0]!.runId, 'far')
          if (met === 'link') { expect(hits).toEqual([]); expect(all('SELECT * FROM rule_hits WHERE ref = ?', m.runs[0]!.runId)).toEqual([]) }
          else expect(hits).toHaveLength(1)
        } })
      await worker(g.id)
      const after = await known_(g.id, g.ws)
      if (met === 'link') {
        for (let i = 0; i < 4; i++) expect(m.got(i)).toEqual({ waits: false, place: null, won: false, prize: 0, lines: [], why: 'link' })
        expect(all('SELECT DISTINCT accepted, reason FROM runs WHERE id IN (SELECT run_id FROM seats WHERE match_id = ?)', m.id)).toEqual([{ accepted: 0, reason: 'This is a private lobby, so nothing in it counts.' }])
        expect(after).toEqual(before)
      } else {
        // And in public the same match moves every one of these.
        expect(before).toMatchObject({ board: 0, days: [0, 0, 0, 0], today: 0, gifts: 0, hits: 0 })
        expect(after).toMatchObject({ counted: 8, board: 8, days: [2, 2, 2, 2], today: 4, runs: before.runs + 4, next: { matches: 1, runs: before.next.runs! + 4 } })
        expect(after.gifts).toBeGreaterThanOrEqual(8); expect(after.hits).toBeGreaterThanOrEqual(9); expect(after.held).toBeGreaterThan(before.held)
      }
    }
    await k.walletFits(g.id)
  })

  test('no saved game and no item is used in there, and whoever does nothing or has no wallet reads the same one line', async () => {
    const g = await world(3, ECONOMY)
    const m = await begin(g.id, [...g.seats(0), { w: null }, ...g.seats(1)], { met: 'link', way: 'team' }), { sessionId, runId } = m.runs[0]!
    expect(() => play.keepSave(k.row(g.id), g.ws[0]!, '20.0.0.0', { sessionId, rev: 1, text: '{}' })).toThrow(/keeps nothing/)
    await expect(play.consumeItem(k.row(g.id), sessionId, runId, 'x')).rejects.toThrow(/match with others/)
    await m.end([null, null, null], { length: 60, seats: [awake, awake, { played: { acts: 0, minutes: 0, of: 1 } }] })
    for (const i of [0, 1, 2]) expect(m.got(i).why).toBe('link')
  })

  test('the site has not heard that it began: also then nobody is told that points count', async () => {
    const g = await world(2, ECONOMY), m = await begin(g.id, g.seats(0, 1), { met: 'link', as: 'race', quiet: true })
    expect(M.worthOfMatch(m.id, null, m.runs[0]!.sessionId)).toEqual({ counts: 'none', prize: 0, why: 'link' })
    expect(M.worthOfMatch(m.id, null)).toMatchObject({ counts: 'points', why: 'late' })
    await m.end([null, 40], { seats: [awake, awake] }); await worker(g.id)
    expect(m.got(0)).toMatchObject({ why: 'link', lines: [] }); expect((await known_(g.id, g.ws)).counted).toBe(0)
  })
})

describe('a match that ran while the update came', () => {
  test('ends as its people were told: a race and a team by link bring points, a win does not. The next one brings nothing', async () => {
    for (const [how, counts] of [[{ as: 'race' }, 'points'], [{ way: 'team' }, 'all'], [{ as: 'last' }, 'none']] as [Begin, string][]) {
      const g = await world(2, ECONOMY)
      kvSet('private.since', Date.now() + 60 * SECOND)
      const m = await begin(g.id, g.seats(0, 1), { ...how, met: 'link' }); expect(m.worth(0)).toMatchObject({ counts, prize: 0 })
      await m.end([null, 170], { length: 180, seats: [{ ...awake, score: 90 }, { ...awake, score: 80 }], during: async () => {
        expect((await play.ruleInRun(k.row(g.id), m.runs[0]!.sessionId, m.runs[0]!.runId, 'far')).hits).toHaveLength(1)
      } })
      await worker(g.id)
      const now = await known_(g.id, g.ws)
      expect(now).toMatchObject(counts === 'none' ? { counted: 0, hits: 0, gifts: 0 } : { counted: 2, days: [1, 1] }); expect(now).toMatchObject({ beaten: 0, prizes: 0 })
      if (counts !== 'none') { expect(now.gifts).toBeGreaterThan(0); expect(m.got(0)).toMatchObject({ why: null, prize: 0 }) }
      const next = await begin(g.id, g.seats(0, 1), { ...how, met: 'link' }); expect(next.worth(0)).toEqual({ counts: 'none', prize: 0, why: 'link' })
      await next.end([null, 40], { seats: [awake, awake] }); await worker(g.id)
      expect((await known_(g.id, g.ws)).counted).toBe(now.counted); expect(next.got(0)).toMatchObject({ why: 'link', lines: [] })
      kvSet('private.since', 0)
    }
  })
  test('a count of matches from before, with private ones in it, does not hold back a buyback', async () => {
    const g = await world(2, ECONOMY); await T.workPots(g.id)
    const key = all<{ key: string; value: string }>(`SELECT key, value FROM kv WHERE value LIKE '%"matches"%'`).find((x) => x.key.includes(g.id))!, marks = JSON.parse(key.value) as Record<string, { on: string; from: number }>
    kvSet(key.key, { ...marks, m: { ...marks.m!, from: 40 } })
    await T.workPots(g.id)
    const m = await begin(g.id, g.seats(0, 1)); await m.end([null, 40], { seats: [awake, awake] }); await worker(g.id)
    expect(T.buybacksNext(k.row(g.id)).find((b) => b.on === 'matches')!.done).toBe(1)
  })
})
vi.setConfig({ testTimeout: 60_000 })
