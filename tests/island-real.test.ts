import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { fits, KNOWN, settle, type ManifestMatch, type MatchDraft } from '../src/lib/match'
import { openStage, until, wait, type Sitter } from './room-stage'

// Squads on the island in real browser pages: two friends, a stranger and twelve computers, over real sockets and the real
// rooms program. The same without a picture is in island.test.ts. PICTURES=C:/folder keeps the screens.

type G = { ctx: any }
let stage: Awaited<ReturnType<typeof openStage>> | null = null
afterEach(async () => { await stage?.close(); stage = null })
const HAS = (JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/royale/manifest.json'), 'utf8')) as { match: ManifestMatch }).match
const make = (d: MatchDraft) => { const f = settle(d, HAS.most).format; expect(fits(f, HAS)).toMatchObject({ can: 'now' }); return f }
const picture = async (all: Sitter[], name: string) => { if (process.env.PICTURES) await Promise.all(all.map((c, i) => c.tab.screenshot({ path: `${process.env.PICTURES}/${name}-${i}.jpg`, type: 'jpeg', quality: 82 }))) }
interface Row { n: number; side: number; bot: boolean; me: boolean; out: boolean; y: number }
const rows = (c: Sitter) => c.look(() => (globalThis as unknown as G).ctx.room.seats.map((s: any) => ({ n: s.n, side: s.side, bot: s.bot, me: s.me, out: s.out, y: s.player?.position.y ?? 0 })) as Row[])
const all = <T>(who: Sitter[], what: (c: Sitter) => Promise<T>) => Promise.all(who.map(what))
const card = (c: Sitter) => c.look(() => document.querySelector('.cg-room .mid')?.textContent ?? '')

test('squads of four on the island: from the aircraft to the card at the end', async () => {
  const f = make({ ...KNOWN.squads, known: 'squads', people: { least: 2, most: 24 }, fill: 24, time: { minutes: 3, up: 'best' } })
  stage = await openStage({ game: 'royale', kind: 'last', formats: [f], ping: 80, minutes: 3, view: { width: 960, height: 540 } })
  const who = await Promise.all(['party-0001', 'party-0001', undefined].map((party) => stage!.sit({ bot: true, party })))
  expect(await until(async () => (await all(who, rows)).every((l) => l.length === 15 && l.filter((s) => !s.bot).length === 3) && (await all(who, (c) => c.look(() => (globalThis as unknown as G).ctx.room.playing as boolean))).every(Boolean), 200_000), 'they never came together').toBe(true)
  const start = await all(who, rows), id = (await who[0]!.get()).asks.at(-1)!.match, side = (l: Row[]) => l.find((s) => s.me)!.side
  expect(side(start[0]!)).toBe(side(start[1]!)); expect(side(start[2]!)).not.toBe(side(start[0]!))
  await picture(who, 'squad-start'); await wait(7000); await picture(who, 'squad-air'); await wait(16_000); await picture(who, 'squad-down')
  // Everybody has come down, on every screen.
  expect(await until(async () => (await all(who, rows)).every((l) => l.every((s) => s.out || s.y < 60)), 30_000)).toBe(true)
  await wait(15_000); await picture(who, 'squad-later')
  expect(await until(async () => Boolean(stage!.ask(id)?.receipt), 260_000), 'it never ended').toBe(true)
  await wait(1500); await picture(who, 'squad-end')
  const ends = await all(who, card); if (process.env.SHOW) process.stderr.write(ends.join('\n') + '\n')
  for (const text of ends) expect(text).toMatch(/Your side.*You/)
  expect(ends[0]!.includes('Your side won')).toBe(ends[1]!.includes('Your side won'))
  const fps = (await all(who, (c) => c.get())).map((g) => g.perf?.fps ?? 0); if (process.env.SHOW) process.stderr.write(`fps ${fps.join(' ')}\n`)
  for (const n of fps) expect(n).toBeGreaterThan(25)
  for (const c of who) { expect(c.problems).toEqual([]); expect((await c.get()).errors).toEqual([]) }
}, 600_000)
