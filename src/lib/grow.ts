import type { Manifest } from './types'

// A world that goes on growing. When everything on the plan is in the game, the AI looks at how it is played, decides by
// itself what it lacks and builds one more part, then waits for the money for the next one.
//
// What counts here is that nothing breaks. This file says what a new part may do to a game that works, in numbers, so that
// no answer of a model has a say in it. grow-guard.ts carries it out, before players get anything.

const dollar = 1_000_000, HOUR = 3_600_000, DAY = 24 * HOUR

export const GROW = {
  /** The most for one part, and for thinking about it. */
  most: 6 * dollar, least: 2 * dollar, think: 400_000,
  /** What stays in the fund when a part begins, so that a bug can always be repaired. It is what one repair may cost. */
  keep: 3 * dollar,
  /** Between two parts. A part has to be played before anybody can say whether it was a good idea. */
  every: DAY,
  /** So many runs since the last change. A world nobody visits does not need to be larger. */
  runs: 10,
  /** After two parts in a row that came to nothing it rests, and after three it waits for its creator. */
  rest: 7 * DAY, stop: 3,
  /** After a thought that led to nothing. */
  again: 6 * HOUR,
  /** What the creator says about the direction. */
  words: 300,
  /** Below the limits for a game, so that repairs still have room. See LIMITS in policy.ts. */
  files: 36, bytes: 350 * 1024,
} as const

// ---- What a new part leaves alone ---------------------------------------------------------------

/** A game before and after: its manifest, and the text of every file with code. */
export interface World { manifest: Manifest; code: Record<string, string>; files: string[] }

/** Of the lines that were there, so many may change to connect the new part. */
const TOUCH = { part: 0.06, least: 40 }
/** Whatever a new part has to do with these, it is not adding. */
const KEEP = ['title', 'tagline', 'template', 'look', 'controls', 'scoring', 'theme', 'rooms', 'match', 'without', 'packs'] as const satisfies readonly (keyof Manifest)[]
const SAID: Record<(typeof KEEP)[number], string> = {
  title: 'the name', tagline: 'the line below the name', template: 'the template', look: 'the look', controls: 'the controls', scoring: 'the scoring limits', theme: 'the theme',
  rooms: 'the ways to play together', match: 'the parts of a match', without: 'the list of what this game does not have', packs: 'the places for card packs',
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const linesOf = (text: string) => text.split('\n').map((l) => l.trim()).filter((l) => l.length > 2)

/** Lines that were in the game and are in none of its files any more. Moving one is not losing it. */
export function linesGone(before: Record<string, string>, after: Record<string, string>): { gone: number; of: number } {
  const there = new Map<string, number>()
  for (const l of Object.values(after).flatMap(linesOf)) there.set(l, (there.get(l) ?? 0) + 1)
  const old = Object.values(before).flatMap(linesOf)
  let gone = 0
  for (const l of old) { const n = there.get(l) ?? 0; if (n) there.set(l, n - 1); else gone++ }
  return { gone, of: old.length }
}

/** What a new part did to what was there. Empty: it only added. Sentences for the AI, so that it can take it back. */
export function harmed(before: World, after: World): string[] {
  const out: string[] = [], [a, b] = [before.manifest, after.manifest]
  const lost = before.files.filter((f) => !after.files.includes(f))
  if (lost.length) out.push(`These files are gone: ${lost.join(', ')}. Bring them back as they were.`)
  const { gone, of } = linesGone(before.code, after.code), may = Math.max(TOUCH.least, Math.floor(of * TOUCH.part))
  if (gone > may) out.push(`${gone} lines of the game as it was are changed or gone, and ${may} may be. Put the new part into files of its own, bring the old lines back, and touch them only to connect it.`)
  const changed = KEEP.filter((k) => !same(a[k], b[k]))
  if (changed.length) out.push(`${changed.map((k) => SAID[k]).join(', ')} in manifest.json must stay as before.`.replace(/^./, (c) => c.toUpperCase()))
  const params = Object.keys(a.params).filter((k) => !same(a.params[k], b.params[k]))
  if (params.length) out.push(`These params have other values than before: ${params.join(', ')}. Add new ones for the new part instead.`)
  for (const [name, x, y] of [['moments', a.moments, b.moments], ['dials', a.dials, b.dials]] as const) {
    const other = x.filter((m) => !(y as readonly { key: string }[]).some((n) => n.key === m.key && same(m, n))).map((m) => m.key)
    if (other.length) out.push(`These ${name} must stay as they were: ${other.join(', ')}.`)
  }
  if (after.files.length > GROW.files) out.push(`The game has ${after.files.length} files now, and a new part may bring it to ${GROW.files}. Put things that belong together into one file.`)
  const bytes = Object.values(after.code).reduce((n, t) => n + new TextEncoder().encode(t).length, 0)
  if (bytes > GROW.bytes) out.push(`The code is ${Math.round(bytes / 1024)} KB now, and a new part may bring it to ${GROW.bytes / 1024} KB. Build less, or build it with fewer lines.`)
  return out
}

/** Whether there is still room for a part worth building. */
export const isFull = (files: number, bytes: number) => files > GROW.files - 2 || bytes > GROW.bytes - 24 * 1024

// ---- What it may cost the computer of a player ----------------------------------------------------

/** The numbers of a test that say how heavy a game is. */
export interface Weight { drawCalls: number; triangles: number; software?: boolean; code?: number | null; cost?: number | null; again?: { same: boolean | null } | null; moments: string[] }
/** ENGINE.md, 19: what a game may draw. What was above it already may not grow at all. */
const MOST = { triangles: 1_500_000, drawCalls: 300 }

/** Null: as light as before, or nearly. Both were played on the same machine, one right after the other. */
export function heavier(before: Weight, after: Weight): string | null {
  const out: string[] = []
  const over = (now: number, was: number, times: number, room: number, most: number) => now > Math.max(was * 1.05, Math.min(most, was * times + room))
  if (over(after.triangles, before.triangles, 1.4, 60_000, MOST.triangles)) out.push(`${after.triangles.toLocaleString('en-US')} triangles in one picture, before it were ${before.triangles.toLocaleString('en-US')}`)
  if (over(after.drawCalls, before.drawCalls, 1.4, 40, MOST.drawCalls)) out.push(`${after.drawCalls} draw calls, before it were ${before.drawCalls}`)
  // Processor time is only told by a machine without a graphics card, and small numbers jump.
  if (before.code && after.code && after.code > before.code * 1.8 + 40) out.push(`the code needs ${Math.round(after.code)} ms for one second of the game, before it were ${Math.round(before.code)}`)
  if (before.cost && after.cost && after.cost > before.cost * 1.8 + 20) out.push(`one picture takes ${Math.round(after.cost)} ms of work, before it were ${Math.round(before.cost)}`)
  return out.length ? `The game got too heavy: ${out.join(', and ')}. Hide what is far away from the player, use instancing, and build less.` : null
}

/** The moment every part brings: somebody has come to it. Our test player has to make it happen. */
export const foundKey = (card: string) => `found-${card.replace(/^c-/, '')}`

/** Why the test does not prove that the new part can be reached. */
export function unreached(key: string, m: Manifest, r: Pick<Weight, 'moments'>, before: Manifest): string | null {
  if (before.moments.some((x) => x.key === key)) return null
  if (!m.moments.some((x) => x.key === key)) return `manifest.moments has no "${key}". Add { "key": "${key}", "label": "somebody finds ..." } and call ctx.moment('${key}') at the instant a player first comes to the new part.`
  if (!r.moments.includes(key)) return `Our test player never came to the new part: the moment "${key}" did not happen. Teach bot(ctx) the way from the start of a run, so that it gets there within 15 seconds and plays there for a while. If the way is longer, bring the entrance nearer.`
  return null
}

// ---- When it begins -------------------------------------------------------------------------------

/** What became of a part. */
export type Became = 'waits' | 'live' | 'failed' | 'down' | 'no'
/** One part, as everybody can read it. */
export interface GrownView { title: string; why: string; at: number; state: Became; version?: number }
export type GrowWait = 'off' | 'plan' | 'bugs' | 'money' | 'players' | 'time' | 'rest' | 'stopped' | 'full' | 'limit'

export interface GrowFacts {
  on: boolean
  /** Something is on the plan, is being built, or waits for the creator. */ busy: boolean
  bugs: boolean; full: boolean
  available: number; daily?: number
  /** Runs since the version that is live now. */ runs: number
  /** When the last part went live or came to nothing. */ last: number
  /** Parts in a row that came to nothing, the newest first. */ lost: number
  thoughtAt: number; now: number
}
/** What the next part waits for. Null: it can begin. until and missing say for how long. */
export function growWaits(f: GrowFacts): { why: GrowWait; until?: number; missing?: number } | null {
  if (!f.on) return { why: 'off' }
  if (f.busy) return { why: 'plan' }
  if (f.full) return { why: 'full' }
  if (f.lost >= GROW.stop) return { why: 'stopped' }
  // Careful work needs at least that much, and a creator who allows less a day does not want this.
  if (f.daily !== undefined && f.daily < GROW.least) return { why: 'limit' }
  // Nothing is built on top of a fault that is known.
  if (f.bugs) return { why: 'bugs' }
  if (f.lost === 2 && f.now < f.last + GROW.rest) return { why: 'rest', until: f.last + GROW.rest }
  const needs = GROW.most + GROW.think + GROW.keep
  if (f.available < needs) return { why: 'money', missing: needs - f.available }
  if (f.runs < GROW.runs) return { why: 'players', missing: GROW.runs - f.runs }
  const until = Math.max(f.last + GROW.every, f.thoughtAt + GROW.again)
  return f.now < until ? { why: 'time', until } : null
}
/** From the newest: how many came to nothing before one that is live or was only turned down. */
export function lostInARow(states: readonly Became[]): number {
  let n = 0
  for (const s of states) { if (s === 'failed' || s === 'down') n++; else if (s === 'live') break }
  return n
}
