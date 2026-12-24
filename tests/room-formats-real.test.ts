import { afterEach, expect, test } from 'vitest'
import { fits, KNOWN, settle, type ManifestMatch, type MatchDraft } from '../src/lib/match'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { openStage, until, wait, type Sitter } from './room-stage'

// Two ways to play that creators ask for first, in real browser pages with the game's own bot, over real sockets and the
// real rooms program: friends against friends in rounds, and squads with a ring and computers. What each part does is
// tested without a picture in room-formats.test.ts. PICTURES=C:/folder keeps the screens.

type G = { ctx: any }
let stage: Awaited<ReturnType<typeof openStage>> | null = null
afterEach(async () => { await stage?.close(); stage = null })
const HAS = (JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/fps/manifest.json'), 'utf8')) as { match: ManifestMatch }).match
const make = (d: MatchDraft) => { const f = settle(d, HAS.most).format; expect(fits(f, HAS)).toMatchObject({ can: 'now' }); return f }
const picture = async (all: Sitter[], name: string) => { if (process.env.PICTURES) await Promise.all(all.map((c, i) => c.tab.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.png` }))) }
interface Row { n: number; side: number; bot: boolean; me: boolean; color: string; x: number; z: number }
const rows = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.room.seats.map((s: any) => ({ n: s.n, side: s.side, bot: s.bot, me: s.me, color: s.color, x: s.player?.position.x ?? 0, z: s.player?.position.z ?? 0 })) as Row[])
const now = (c: Sitter) => c.look(() => { const { room } = (globalThis as unknown as G).ctx; return { round: room.round as number, won: [...room.won] as (number | null)[], playing: room.playing as boolean, name: room.format?.name as string } })
const all = <T>(who: Sitter[], what: (c: Sitter) => Promise<T>) => Promise.all(who.map(what))
const mine = (l: Row[]) => l.find((s) => s.me)!
const apart = (a: Row, b: Row) => Math.hypot(a.x - b.x, a.z - b.z)
/** The sentence and the places of the end, as this player reads them. */
const card = (c: Sitter) => c.look(() => document.querySelector('.cg-room .mid')?.textContent ?? '')

test('duo vs duo, best of three: friends stand together, the rounds are counted, and one pair wins it', async () => {
  const f = make({ name: 'Duo vs duo', sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: 4 }, rounds: { of: 3, win: 'best', swap: false }, ring: 'fast', fill: 0, time: { minutes: 1, up: 'best' } })
  stage = await openStage({ game: 'fps', kind: 'last', formats: [f], ping: 80, minutes: 1, view: { width: 640, height: 360 } })
  const who = await Promise.all([0, 1, 2, 3].map((i) => stage!.sit({ bot: true, party: `party-000${i % 2}` })))
  // Two of them may begin before the others have loaded. All four are in the next match.
  expect(await until(async () => (await all(who, rows)).every((l) => l.length === 4) && (await all(who, now)).every((r) => r.playing), 150_000), 'they never came together').toBe(true)
  const start = await all(who, rows), id = (await who[0]!.get()).asks.at(-1)!.match
  const side = start.map((l) => mine(l).side)
  expect(side[0]).toBe(side[2]); expect(side[1]).toBe(side[3]); expect(side[0]).not.toBe(side[1])
  for (const l of start) expect(l.map((s) => [s.n, s.side, s.color])).toEqual(start[0]!.map((s) => [s.n, s.side, s.color]))
  expect(new Set(start[0]!.map((s) => s.color)).size).toBe(2)
  if ((await now(who[0]!)).round === 0) expect(apart(mine(start[0]!), mine(start[2]!))).toBeLessThan(14)
  await picture(who, 'duos')
  expect(await until(async () => (await all(who, now)).every((r) => r.round >= 1), 120_000), 'no second round').toBe(true)
  const between = await all(who, now)
  for (const r of between) expect(r.won[0]).toBe(between[0]!.won[0])
  await wait(1500); await picture(who, 'duos-second')
  expect(await until(async () => Boolean(stage!.ask(id)?.receipt), 200_000), 'it never ended').toBe(true)
  const { receipt } = stage!.ask(id)! as any
  // One pair is left in the round that decides it.
  expect(receipt.why).toBe('last'); expect(receipt.rounds.length).toBeGreaterThanOrEqual(2); expect(receipt.rounds.length).toBeLessThanOrEqual(3)
  await wait(1800); await picture(who, 'duos-end')
  const ends = await all(who, card)
  for (const text of ends) expect(text).toMatch(/Your side.*\d rounds?/)
  expect([ends[0]!.includes('Your side won'), ends[1]!.includes('Your side won')]).toEqual([ends[2]!.includes('Your side won'), ends[3]!.includes('Your side won')])
  for (const c of who) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) }
}, 600_000)

test('a battle royale in squads of four: two friends, a stranger and nine computers, one ring, and the last squad has won', async () => {
  const f = make({ ...KNOWN.squads, known: 'squads', people: { least: 2, most: 12 }, fill: 12, ring: 'fast', time: { minutes: 1, up: 'best' } })
  stage = await openStage({ game: 'fps', kind: 'last', formats: [f], ping: 80, minutes: 1, view: { width: 640, height: 360 } })
  const who = await Promise.all(['party-0001', 'party-0001', undefined].map((party) => stage!.sit({ bot: true, party })))
  const people = (l: Row[]) => l.filter((s) => !s.bot).length
  expect(await until(async () => (await all(who, rows)).every((l) => l.length === 12 && people(l) === 3) && (await all(who, now)).every((r) => r.playing), 200_000), 'they never came together').toBe(true)
  const start = await all(who, rows), id = (await who[0]!.get()).asks.at(-1)!.match
  for (const l of start) expect(l.map((s) => [s.n, s.side, s.bot, s.color])).toEqual(start[0]!.map((s) => [s.n, s.side, s.bot, s.color]))
  expect([...new Set(start[0]!.map((s) => s.side))].map((n) => start[0]!.filter((s) => s.side === n).length)).toEqual([4, 4, 4])
  expect(mine(start[0]!).side).toBe(mine(start[1]!).side); expect(mine(start[2]!).side).not.toBe(mine(start[0]!).side)
  await picture(who, 'squads')
  // The computers of my side fight for it: nobody of one side is a target of another one of it.
  expect(await who[0]!.look(() => { const { room, mobs } = (globalThis as unknown as G).ctx; return mobs.list.filter((m: any) => m.seat && m.seat.side === room.me.side).length })).toBe(0)
  await wait(12_000); await picture(who, 'squads-later')
  expect(await until(async () => Boolean(stage!.ask(id)?.receipt), 200_000), 'it never ended').toBe(true)
  // On a phone held upright too.
  await who[2]!.tab.setViewportSize({ width: 390, height: 720 })
  await wait(1800); await picture(who, 'squads-end')
  const ends = await all(who, card)
  // The three sides with their people, and not the list from before the match.
  for (const text of ends) { expect(text).toMatch(/Your side.*You/); expect(text).toMatch(/Out at \d:\d\d|Not beaten/); expect(text).not.toMatch(/Who is here|Ready/) }
  expect(ends[0]!.includes('Your side won')).toBe(ends[1]!.includes('Your side won'))
  const fps = (await all(who, (c) => c.get())).map((g) => g.perf?.fps ?? 0)
  for (const n of fps) expect(n).toBeGreaterThan(25)
  for (const c of who) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) }
}, 600_000)
