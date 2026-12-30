import { expect, test } from 'vitest'
import planerace from '../games/templates/planerace/manifest.json'
import { manifestMatchSchema, readyFor } from '../src/lib/match'
import { RACE, type Race } from './planerace-race'
import { table, type Chair, type TableOptions } from './room-kit'

// The result of a race with others: the same on every screen, also on one that stood still for a while, and nobody gets a place
// by saying that he has one.

const formats = [readyFor(manifestMatchSchema.parse(planerace.match)).find((f) => f.id === 'race')!]
const race = (c: Chair) => (c.ctx as unknown as { race: Race }).race as any
const order = (c: Chair) => race(c).order().map((e: any) => `${e.seat.n}${e.time ? `:${e.time.toFixed(3)}` : ''}`).join(' ')
const open = (o: TableOptions) => table(RACE(), { formats, least: planerace.match.least.seconds * Number(o.dials?.laps ?? 3), ...o })
const over = async (t: any, all: Chair[]) => { expect(await t.until(() => all.every((c) => c.overs.length), 400_000)).toBe(true); await t.run(2500) }
/** The own plane that is not at home, put a few metres before the last line with all gates behind it. */
function jump(c: Chair) { const e = race(c).own, r = race(c), G = r.course.gates.length, L = r.course.length; e.craft.reset(L - 60, 0, 95); e.craft.ghost = 0; e.craft.lap = r.laps - 1; e.craft.gate = G - 1; e.was = L / G - 60 }

test.each([['stood still for 10 seconds', 10_000, false, false], ['was hidden for 20 seconds', 20_000, true, false], ['stood still and was the host', 10_000, false, true]] as const)('a window that %s: one result for everybody', async (_, ms, hidden, host) => {
  const still = [0, 0, 0], t = await open({ seed: 8, wire: { ping: 100, loss: 0.02, jitter: 0.3 }, dials: { laps: 1 } }), all = await t.match(3, (i) => ({ pictures: () => { const s = still[i]!; still[i] = 0; return s || 1000 / 60 } }))
  await t.until(() => all.every((c) => race(c)?.t > 25), 60_000); const k = all.findIndex((c) => c.host === host)
  if (hidden) all[k]!.hide(true); else still[k] = ms
  await t.run(ms); if (hidden) all[k]!.hide(false); await over(t, all)
  // Who has a time has it everywhere. The rest of the list, planes that never came in, may stand in another order.
  const came = all.map((c) => order(c).split(' ').filter((x: string) => x.includes(':')).join(' ')); // A computer that comes in a second after the last person is only seen where the screen is still on.
  const least = Math.min(...came.map((x) => x.split(' ').length)); expect(least).toBeGreaterThan(2); expect(new Set(came.map((x) => x.split(' ').slice(0, least).join(' '))).size).toBe(1)
  expect(new Set(all.map((c) => JSON.stringify(c.results[0]?.says))).size).toBe(1); expect(t.errors()).toEqual([])
}, 300_000)

test.each(['says that he is home', 'ends his run', 'jumps to the last line'] as const)('somebody %s after some seconds: the others race on and win', async (how) => {
  const t = await open({ seed: 31, wire: { ping: 60, loss: 0, jitter: 0.2 }, dials: { laps: 1 } }), all = await t.match(3), bad = all[1]!, good = [all[0]!, all[2]!]
  await t.until(() => all.every((c) => race(c)?.t > 5), 60_000)
  if (how === 'says that he is home') (bad.ctx.room as any).send('home', 5, { now: true }); else if (how === 'ends his run') (bad.ctx.run as any).end({ time: 5 }); else { await t.run(30_000); jump(bad) }
  await over(t, all); const me = race(bad).own.seat.n
  for (const c of good) { const list = race(c).order(); expect(list.find((e: any) => e.seat.n === me)!.time).toBe(0); expect(race(c).own.time).toBeGreaterThan(50); expect(list[0].time).toBeGreaterThan(50) }
  // The program believes the two who agree.
  const says = good.map((c) => c.results[0]!.says as number[]); expect(says[0]).toEqual(says[1]); expect(good.some((c) => says[0]![race(c).own.seat.n] === 1)).toBe(true)
}, 300_000)
