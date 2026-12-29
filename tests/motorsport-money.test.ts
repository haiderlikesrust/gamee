import { afterEach, describe, expect, test, vi } from 'vitest'
import motorsport from '../games/templates/motorsport/manifest.json'
import { manifestMatchSchema, readyFor } from '../src/lib/match'
import type { Contest, Economy, Manifest, Rule } from '../src/lib/types'
import { fairKit, playAgainHere, resetMachine, type RunOf } from './fair-kit'
import { contest, fees, plan, rule, UNIT, wallet } from './kit'
import { pretendStage, SECOND, type Begin } from './match-stage'

// Coins from the realistic race: its real manifest on the real money code, with a demo chain. Honest races are paid once, and what somebody
// with a changed browser says is refused or capped. The points of a drive are measured in motorsport-points.test.ts, and that a tape gives
// the same points again in a real browser with scripts/again-race.ts.

vi.mock('../src/lib/server/ai/again', async (real) => ({ ...(await real<object>()), playAgain: playAgainHere }))
const k = await fairKit('motorsport-money', { ROOMS_URL: 'http://localhost:3699' }), { get, all } = k
const M = await import('../src/lib/server/matches'), stops = await import('../src/lib/server/stops'), stage = pretendStage(k, M)
afterEach(() => { resetMachine(); vi.restoreAllMocks(); for (const id of stops.STOPS) stops.go(id); stage.reset() })

const RACE = readyFor(manifestMatchSchema.parse(motorsport.match)).find((f) => f.id === 'race')!, LAPS = 2, LEAST = motorsport.match.least.seconds * LAPS, scoring = motorsport.scoring as Manifest['scoring']
/** Two laps of a clumsy, a normal and a very good driver, see motorsport-points.test.ts: points, and seconds from Play to the end card. */
const CLUMSY = { score: 8600, seconds: 281 }, NORMAL = { score: 12_000, seconds: 262 }, PERFECT = { score: 16_000, seconds: 245 }
/** A contest that is long enough for four races, and still short enough to want proven runs of three players. */
const ten = (more: Partial<Contest> = {}): Contest => contest({ id: 'ten', name: 'Half an hour', every: 'minute', step: 30, share: 5, winners: 3, counts: ['alone', 'versus'], ...more })
const money = (contests: Contest[] = [], rules: Rule[] = []): Partial<Economy> => ({ rules, treasury: plan({ fees: fees({ prizes: 100 }), shop: { prizes: 100, events: 0, burn: 0 }, contests, rulePay: { share: 10, minHold: 0 }, matchPrize: { share: 5, minHold: 10_000 } }) })
const coins = (id: string, key: string): Rule => rule({ id, when: { on: 'moment', key, nth: 1 }, then: [{ do: 'coins', coins: 50 }], limit: { times: 5, per: 'day' } })

async function world(people: number, economy: Partial<Economy>, manifest: unknown = motorsport) {
  k.on(); const ws = Array.from({ length: people }, wallet), g = await k.game(economy, { buyers: ws, manifest: manifest as Partial<Manifest>, earned: 3_000_000_000n })
  await k.syncGame(g.id); await k.claimGameFees(g.id, { force: true }); k.rounds.openRounds(g.id)
  return { ...g, ws, seats: (...i: number[]) => i.map((x) => ({ w: ws[x]!, from: `50.0.0.${x}` })) }
}
const toEnd = (id: string) => { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND status = 'running' AND kind NOT IN ('match', 'rules') ORDER BY ends_at LIMIT 1`, id)!; k.pass(Math.max(0, r.ends_at + 11 * SECOND - Date.now())) }
const worker = async (id: string) => { await M.watchMatches(); await k.work(id); await k.walletFits(id) }
const paid = (id: string, round: string) => k.rewards(id).filter((r) => r.round.includes(round) && r.status === 'paid').map((r) => [r.wallet, Number(BigInt(r.coin) / UNIT)] as const)
const lines = (id: string) => all('SELECT * FROM ledger WHERE game_id = ? ORDER BY rowid', id)
const runOf = (id: string) => get<{ accepted: number; score: number; reason: string | null }>('SELECT accepted, score, reason FROM runs WHERE id = ?', id)!
/** Three pages that are open, and one run before them, because a short contest needs three proven players. */
async function alone(people = 3) { const g = await world(people, money([ten()])); return { g, pages: await Promise.all(g.ws.map((w, i) => k.open(g.id, w, `60.0.0.${i}`))) } }

describe('alone', () => {
  test('a clumsy, a normal and a very good driver are accepted, and the contest pays them in this order, once', async () => {
    const { g, pages } = await alone(), ran: string[] = []
    for (const [i, d] of [CLUMSY, NORMAL, PERFECT].entries()) { const r = await pages[i]!.run({ ...d, frameMs: 250 }); expect(runOf(r.runId)).toMatchObject({ accepted: 1, score: d.score, reason: null }); ran.push(r.runId); await pages[i]!.send() }
    toEnd(g.id); await k.work(g.id, 2); const got = paid(g.id, '-c-ten')
    expect(got.map(([w]) => w)).toEqual([g.ws[2], g.ws[1], g.ws[0]]); expect(got.every(([, n]) => n > 0)).toBe(true); expect(got[0]![1]).toBeGreaterThanOrEqual(got[2]![1])
    // The same end told again, the same tape sent again, and the worker once more: not a line more in the books.
    const was = lines(g.id); for (const [i, id] of ran.entries()) await k.play.endRun(k.row(g.id), pages[i]!.sessionId, id, { score: 60_000, plain: 60_000 } as never).catch(() => {})
    for (const p of pages) await p.send().catch(() => {}); await k.work(g.id, 2); expect(paid(g.id, '-c-ten')).toEqual(got); expect(lines(g.id)).toEqual(was); expect(runOf(ran[0]!).score).toBe(CLUMSY.score); await k.walletFits(g.id)
  })
  const cheats: [string, RunOf][] = [
    ['says more points than are on the tape', { ...PERFECT, tape: { score: NORMAL.score } }], ['says another start than ours', { ...PERFECT, tape: { seed: 77 } }],
    ['drives the race in slow motion', { score: 4000, seconds: 900, game: 75, frameMs: 1000 }], ['plays longer on the tape than on our clock', { ...PERFECT, seconds: 100, tape: { seconds: 245 } }],
  ]
  test.each(cheats)('somebody who %s has no place', async (_, run) => {
    const { g, pages } = await alone(4)
    for (const [i, r] of [run, NORMAL, CLUMSY, CLUMSY].entries()) await pages[i]!.run({ frameMs: 250, ...r }).catch(() => {}); for (const p of pages) await p.send()
    toEnd(g.id); await k.work(g.id, 2); const got = paid(g.id, '-c-ten').map(([w]) => w); expect(got).not.toContain(g.ws[0]); expect(got).toContain(g.ws[1]); await k.walletFits(g.id)
  })
  test('more points than the seconds allow, and more than any run may have: refused at once', async () => {
    const { pages } = await alone(1); for (const [score, seconds] of [[scoring.maxPerSecond * 110, 60], [scoring.maxPerRun + 1, 900], [1_000_000, 245]] as const) { const r = await pages[0]!.run({ score, seconds, frameMs: 250 }); expect(runOf(r.runId).accepted).toBe(0) }
  })
  test('one wallet in three windows: only one run at a time counts', async () => {
    const g = await world(1, money([ten()])), pages = await Promise.all([0, 1, 2].map((i) => k.open(g.id, g.ws[0]!, `60.1.0.${i}`))), started: string[] = []
    for (const p of pages) { const { seed } = k.play.seedFor(k.row(g.id), p.sessionId, g.ws[0]!, { visit: p.visit, nth: 1 }); started.push((await k.play.startRun(k.row(g.id), p.sessionId, g.ws[0]!, { visit: p.visit, nth: 1, seed })).runId) }
    k.pass(245 * SECOND); await Promise.all(pages.map((p, i) => k.play.endRun(k.row(g.id), p.sessionId, started[i]!, { score: PERFECT.score, plain: PERFECT.score, played: { acts: 400, minutes: 5, of: 5 } } as never).catch(() => null)))
    expect(started.filter((id) => runOf(id).accepted === 1)).toHaveLength(1)
  })
})

describe('with others', () => {
  const race = (o: Begin = {}): Begin => ({ as: 'race', format: RACE, least: LEAST, ...o }), says = (...p: number[]) => Array.from({ length: 24 }, (_, i) => p[i] ?? 0), awake = { played: { acts: 400, minutes: 5, of: 5 } }
  const honest = [{ score: 15_000, says: says(1, 2, 3), ...awake }, { score: 11_000, says: says(1, 2, 3), ...awake }, { score: 8000, says: says(1, 2, 3), ...awake }]
  test('a public lobby: the first one gets the prize he was promised, once, and all points count', async () => {
    const g = await world(3, money([ten()])), m = await stage.begin(g.id, g.seats(0, 1, 2), race()), { prize } = m.worth(0); expect(prize).toBeGreaterThan(0)
    await m.end([240, 255, 275], { why: 'done', seats: honest }); await worker(g.id); expect(paid(g.id, 'm-')).toEqual([[g.ws[0], prize]]); for (const r of m.runs) expect(runOf(r.runId).accepted).toBe(1)
    const was = lines(g.id); for (let i = 0; i < 3; i++) { await M.overMatch(k.row(g.id), m.id); await worker(g.id) } expect(lines(g.id)).toEqual(was); expect(paid(g.id, 'm-')).toHaveLength(1)
  })
  test('friends by link: the same race gives no prize, no coins of rules and no place', async () => {
    const g = await world(3, money([ten()], [coins('win', 'race-won'), coins('home', 'race-finished')])), m = await stage.begin(g.id, g.seats(0, 1, 2), race({ met: 'link' })); expect(m.worth(0).prize).toBe(0)
    await m.end([240, 255, 275], { why: 'done', seats: honest, during: async () => { for (const id of ['win', 'home']) await k.play.ruleInRun(k.row(g.id), m.runs[0]!.sessionId, m.runs[0]!.runId, id).catch(() => {}) } })
    toEnd(g.id); await worker(g.id); expect(k.rewards(g.id)).toEqual([]); for (const r of m.runs) expect(runOf(r.runId).accepted).toBe(0)
  })
  test('home before anybody can be: that one gets nothing, and the best of the others wins', async () => {
    const g = await world(3, money([ten()], [coins('win', 'race-won')])), m = await stage.begin(g.id, g.seats(0, 1, 2), race()), all3 = says(1, 2, 3), true3 = says(3, 1, 2)
    await m.end([LEAST - 1, 255, 275], { why: 'done', seats: [{ ...honest[0], says: all3 }, { ...honest[1], says: true3 }, { ...honest[2], says: true3 }], during: async () => { await k.play.ruleInRun(k.row(g.id), m.runs[0]!.sessionId, m.runs[0]!.runId, 'win').catch(() => {}) } })
    await worker(g.id); expect(runOf(m.runs[0]!.runId).accepted).toBe(0); expect(m.got(0)).toMatchObject({ won: false, prize: 0, why: 'high' }); expect(m.got(1)).toMatchObject({ won: true }); expect(paid(g.id, 'm-').map(([w]) => w)).toEqual([g.ws[1]]); expect(paid(g.id, 'rules')).toEqual([])
  })
  test('at that second it is believed, and a program from before the field says nothing about it', async () => {
    for (const [least, score] of [[LEAST, 15_000], [undefined, 7000]] as const) { const g = await world(3, money()), m = await stage.begin(g.id, g.seats(0, 1, 2), race({ least })); await m.end([least ?? 100, 255, 275], { why: 'done', seats: [{ ...honest[0], score }, honest[1]!, honest[2]!] }); await worker(g.id); expect(m.got(0)).toMatchObject({ won: true, why: null }) }
  })
  test('a browser that says it has won: no prize and no coins of the rule, those go to whoever the others saw', async () => {
    const g = await world(5, money([], [coins('win', 'race-won')])), m = await stage.begin(g.id, g.seats(0, 1, 2, 3, 4), race()), truth = says(5, 1, 2, 3, 4)
    await m.end([250, 251, 252, 253, 254], { why: 'done', seats: [{ ...honest[0], says: says(1, 2, 3, 4, 5) }, ...[1, 2, 2, 2].map((i) => ({ ...honest[i], says: truth }))], during: async () => { for (const i of [0, 1]) await k.play.ruleInRun(k.row(g.id), m.runs[i]!.sessionId, m.runs[i]!.runId, 'win') } })
    await worker(g.id); toEndOfRules(g.id); await worker(g.id); expect(m.got(0)).toMatchObject({ won: false, prize: 0 }); expect(m.got(1).won).toBe(true); expect(all('SELECT DISTINCT wallet FROM rule_hits WHERE game_id = ? AND rule_id = ? AND status <> \'void\'', g.id, 'win').map((r) => r.wallet)).toEqual([g.ws[1]])
  })
  test('in a lobby of three one browser that lies can keep the prize from the winner, and gets nothing for it', async () => {
    const g = await world(3, money()), was = k.treasury.free(g.id, 'prizes'), m = await stage.begin(g.id, g.seats(0, 1, 2), race()), truth = says(3, 1, 2)
    await m.end([250, 251, 252], { why: 'done', seats: [{ ...honest[0], says: says(1, 2, 3) }, { ...honest[1], says: truth }, { ...honest[2], says: truth }] })
    await worker(g.id); expect(m.got(0).won).toBe(false); expect(k.rewards(g.id)).toEqual([]); expect(k.treasury.free(g.id, 'prizes')).toEqual(was)
  })
  test('five people, two of them lie together: the three who are honest are believed', async () => {
    const g = await world(5, money()), m = await stage.begin(g.id, g.seats(0, 1, 2, 3, 4), race()), truth = says(4, 5, 1, 2, 3), lie = says(1, 2, 3, 4, 5)
    await m.end([250, 251, 252, 253, 254], { why: 'done', seats: [lie, lie, truth, truth, truth].map((s) => ({ ...honest[1], says: s })) })
    await worker(g.id); expect(m.got(0).won).toBe(false); expect(m.got(1).won).toBe(false); expect(paid(g.id, 'm-').map(([w]) => w)).not.toContain(g.ws[0])
  })
  test('points without end: refused above 80 a second, and a perfect race stays below', async () => {
    const g = await world(3, money([ten()])), m = await stage.begin(g.id, g.seats(0, 1, 2), race()), seconds = 241
    await m.end([240, 240.5, 240.8], { length: seconds, why: 'done', seats: [{ ...honest[0], score: 1_000_000 }, { ...honest[1], score: scoring.maxPerSecond * seconds }, { ...honest[2], score: Math.round(2 * 8716) }] })
    await worker(g.id); expect(m.runs.map((r) => runOf(r.runId).accepted)).toEqual([0, 0, 1])
  })
  test.each([290, 330, 600, 1200])('made up points without a finish, %i seconds: refused, and an honest winner stays first in the contest', async (seconds) => {
    const g = await world(4, money([ten()])), m = await stage.begin(g.id, g.seats(0, 1, 2, 3), race()), score = Math.min(scoring.maxPerRun, 80 * (seconds - 1)), four = says(4, 1, 2, 3)
    await m.end([null, 245, 262, 281], { length: seconds, why: 'time', seats: [{ ...awake, score, says: four }, { ...awake, score: 2 * 8716, says: four }, { ...awake, score: 12_000, says: four }, { ...awake, score: 8600, says: four }] })
    toEnd(g.id); await worker(g.id); await worker(g.id); expect(m.runs.map((r) => runOf(r.runId).accepted)).toEqual([0, 1, 1, 1]); expect(paid(g.id, '-c-ten').map(([w]) => w)).toEqual([g.ws[1], g.ws[2], g.ws[3]])
  })
  test('more points than the laps can give are refused with a finish, and what an honest driver has before the last gate counts without one', async () => {
    const g = await world(4, money([ten()])), m = await stage.begin(g.id, g.seats(0, 1, 2, 3), race()), four = says(1, 2, 3, 4), { home, out } = motorsport.match.least.points
    await m.end([500, 510, null, null], { length: 560, why: 'time', seats: [{ ...awake, score: LAPS * home + 1, says: four }, { ...awake, score: LAPS * 8716, says: four }, { ...awake, score: LAPS * 6314, says: four }, { ...awake, score: LAPS * out + 1, says: four }] })
    await worker(g.id); expect(m.runs.map((r) => runOf(r.runId).accepted)).toEqual([0, 1, 1, 0])
  })
  test('coins for a finish or a lap: not without a finish, not before a lap can be driven, and never taken from who did it', async () => {
    const rules = [coins('home', 'race-finished'), coins('lap', 'lap-finished')], counted = (g: { id: string; ws: string[] }) => all('SELECT wallet, rule_id FROM rule_hits WHERE game_id = ? AND status <> \'void\' ORDER BY rule_id', g.id).map((r) => `${g.ws.indexOf(r.wallet as string)} ${r.rule_id}`).sort()
    const both = (g: { id: string }, m: Awaited<ReturnType<typeof stage.begin>>, ...who: number[]) => async () => { for (const i of who) for (const id of ['home', 'lap']) await k.play.ruleInRun(k.row(g.id), m.runs[i]!.sessionId, m.runs[i]!.runId, id) }
    // Alone with computers for a minute, and gone.
    const a = await world(1, money([], rules)), x = await stage.begin(a.id, a.seats(0), race()); await x.end([null], { length: 60, why: 'time', seats: [{ ...awake, score: 2000, says: says(1) }], during: both(a, x, 0) }); await worker(a.id); expect(counted(a)).toEqual([])
    // The first one never came home, the others did.
    const b = await world(3, money([], rules)), y = await stage.begin(b.id, b.seats(0, 1, 2), race()); await y.end([null, 245, 262], { length: 330, why: 'time', seats: [0, 12_000, 12_000].map((score) => ({ ...awake, score, says: says(3, 1, 2) })), during: both(b, y, 0, 1, 2) })
    await worker(b.id); expect(counted(b)).toEqual(['0 lap', '1 home', '1 lap', '2 home', '2 lap']); toEndOfRules(b.id); await worker(b.id); expect(paid(b.id, '-r-').map(([w, n]) => [b.ws.indexOf(w), n]).sort()).toEqual([[0, 50], [1, 100], [2, 100]])
  })
  test('alone against computers in a public lobby: the laps and the finish pay, winning does not, also when the AI has left the safety words out of the manifest', async () => {
    const bare = { ...motorsport, moments: motorsport.moments.map(({ key, label }) => ({ key, label })), match: { ...motorsport.match, least: undefined } }, rules = [coins('home', 'race-finished'), coins('lap', 'lap-finished'), coins('podium', 'podium'), coins('win', 'race-won')]
    for (const manifest of [motorsport, bare]) {
      const g = await world(1, money([], rules), manifest), m = await stage.begin(g.id, g.seats(0), race())
      await m.end([245], { why: 'done', seats: [{ ...awake, score: 12_000, says: says(1) }], during: async () => { for (const id of ['home', 'lap', 'podium', 'win']) await k.play.ruleInRun(k.row(g.id), m.runs[0]!.sessionId, m.runs[0]!.runId, id) } })
      await worker(g.id); expect(all("SELECT rule_id FROM rule_hits WHERE game_id = ? AND status <> 'void' ORDER BY rule_id", g.id).map((r) => r.rule_id)).toEqual(['home', 'lap'])
    }
  })
  test('our server starts again in the middle of a race: nobody has won, and everything that was set aside is free again', async () => {
    const g = await world(3, money()), was = k.treasury.free(g.id, 'prizes'), m = await stage.begin(g.id, g.seats(0, 1, 2), race()); await m.end([null, null, null], { length: 90, why: 'restart', seats: honest }); await worker(g.id)
    expect(k.rewards(g.id)).toEqual([]); expect(k.treasury.free(g.id, 'prizes')).toEqual(was)
  })
})
function toEndOfRules(id: string) { const r = get<{ ends_at: number }>(`SELECT ends_at FROM rounds WHERE game_id = ? AND kind = 'rules' AND status = 'running' ORDER BY ends_at LIMIT 1`, id); if (r) k.pass(Math.max(0, r.ends_at + 11 * SECOND - Date.now())) }
