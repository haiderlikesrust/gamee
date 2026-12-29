// What scripts/parts-runs.ts writes down about a run, and how two of them are compared. No browser and no files in here,
// so tests/parts-runs.test.ts can try all of it.

type Value = number | string | boolean | null
/** What was so in one second of a run. t: the second. The names of the values stand in scripts/parts-runs.ts. */
export type Row = { t: number } & Record<string, Value>
/** Something that happened, and when: a moment, words on the screen, a sound. */
export type Said = [t: number, what: string, text: string]
export interface Played {
  /** What the engine says about the runs of the tape. */
  score: number | null
  /** The end of the run in seconds of the game, or null when the tape was over first. */
  end: { t: number; score: number; facts: string } | null
  rows: Row[]
  /** Moments of the manifest. */
  moments: Said[]
  /** Banners, short messages and sounds that the game asked for. */
  said: Said[]
  errors: string[]
}
export interface Difference { /** Second of the run, or null when it belongs to none. */ t: number | null; what: string; before: string; now: string }

const text = (v: unknown) => (v === undefined ? 'nothing' : typeof v === 'string' ? v : JSON.stringify(v))
/** The same number, bit for bit. JSON makes null of what is no number. */
const same = (a: unknown, b: unknown) => a === b
const said = (s: Said | undefined) => (s ? `${s[2]} at ${s[0]}` : 'nothing')

const isSound = (s: Said) => s[1] === 'play' || s[1] === 'music'
function firstSaid(kind: string, a: Said[], b: Said[]): Difference | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i], y = b[i]
    if (x && y && x[0] === y[0] && x[1] === y[1] && x[2] === y[2]) continue
    const first = !x ? y! : !y ? x : x[0] <= y[0] ? x : y
    return { t: first[0], what: `${kind}, ${first[1]}`, before: said(x), now: said(y) }
  }
  return null
}

/**
 * Everything that is different, the earliest first. Of the seconds only the first one that differs is told, because
 * all that comes after it follows from it. An empty list: exactly the same.
 */
export function differences(before: Played, now: Played): Difference[] {
  const out: Difference[] = []
  for (let i = 0; i < Math.max(before.rows.length, now.rows.length); i++) {
    const a = before.rows[i], b = now.rows[i]
    if (!a || !b) { out.push({ t: (a ?? b)!.t, what: 'length of the run', before: `${before.rows.length} s`, now: `${now.rows.length} s` }); break }
    const off = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]))
    if (!off.length) continue
    out.push(...off.map((k) => ({ t: a.t, what: k, before: text(a[k]), now: text(b[k]) })))
    break
  }
  const happened = [firstSaid('moment', before.moments, now.moments), firstSaid('words', before.said.filter((s) => !isSound(s)), now.said.filter((s) => !isSound(s))), firstSaid('sound', before.said.filter(isSound), now.said.filter(isSound))].filter((d) => d !== null)
  out.push(...happened)
  for (const k of ['t', 'score', 'facts'] as const) if (!same(before.end?.[k], now.end?.[k])) out.push({ t: Math.min(before.end?.t ?? Infinity, now.end?.t ?? Infinity), what: `end, ${k === 't' ? 'second' : k}`, before: text(before.end?.[k]), now: text(now.end?.[k]) })
  if (!same(before.score, now.score)) out.push({ t: null, what: 'final score', before: text(before.score), now: text(now.score) })
  if (before.errors.join('\n') !== now.errors.join('\n')) out.push({ t: null, what: 'errors', before: before.errors.join(' | ') || 'none', now: now.errors.join(' | ') || 'none' })
  return out.sort((a, b) => (a.t ?? Infinity) - (b.t ?? Infinity))
}

/** Sounds that came more or less often than before, by name. One of ten may be off, so a sound that comes less than ten times has to be there exactly as often. */
export function soundsOff(before: Played, now: Played): string[] {
  const count = (p: Played) => { const n = new Map<string, number>(); for (const s of p.said) if (isSound(s)) { const k = s[2].split(' ')[0]!; n.set(k, (n.get(k) ?? 0) + 1) } return n }, a = count(before), b = count(now)
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => { const x = a.get(k) ?? 0, y = b.get(k) ?? 0; return Math.abs(x - y) > Math.floor(x * 0.1) }).map((k) => `${k} ${a.get(k) ?? 0} times, now ${b.get(k) ?? 0}`)
}
/**
 * The game itself went exactly the same way, and some sounds came a few pictures earlier or later. That happens with the same files
 * too: in the realistic look steps and falling shells go by effects, and those begin whenever a picture file has arrived.
 */
export const onlyShifted = (all: Difference[], before: Played, now: Played) => all.length > 0 && all.every((d) => d.what.startsWith('sound, ')) && !soundsOff(before, now).length

/** One line for each, not more than most of them. */
export const describe = (all: Difference[], most = 6) => [
  ...all.slice(0, most).map((d) => `${d.t === null ? 'in the end' : `second ${d.t}`}: ${d.what} was ${d.before.slice(0, 160)}, now ${d.now.slice(0, 160)}`),
  ...(all.length > most ? [`and ${all.length - most} more`] : []),
]

// ---- Pictures -------------------------------------------------------------------

export interface Look { name: string; /** Milliseconds for one picture and the game behind it. */ ms: number; calls: number; triangles: number }
/** apart: average difference of a pixel, 0 to 255. changed: share of the pixels that differ so much that somebody sees it. */
export interface Apart { apart: number; changed: number }

/** Pixels of two pictures of one size. */
export function pixels(a: Uint8Array, b: Uint8Array): Apart {
  if (a.length !== b.length || !a.length) return { apart: 255, changed: 1 }
  let sum = 0, seen = 0
  for (let i = 0; i < a.length; i += 3) { const d = Math.max(Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!)); sum += d; if (d > 24) seen++ }
  return { apart: sum / (a.length / 3), changed: seen / (a.length / 3) }
}

/** Two looks at the same files differed in up to 0.06% of the points, and once by 1.0 on average, because all of it was a touch brighter. This leaves some room. */
export const TOLERANCE = { apart: 1.5, changed: 0.004, share: 0.01 }
/** Other programs on this machine change the time by more than a split does, so it only warns. */
const SLOWER = { times: 1.6, ms: 3 }

/** wrong: it does not look the same. slower: worth another look on a quiet machine. */
export function compareLook(before: Look, now: Look, p: Apart): { wrong: string[]; slower: string | null } {
  const wrong: string[] = [], far = (a: number, b: number) => Math.abs(a - b) > Math.max(2, a * TOLERANCE.share)
  if (p.apart > TOLERANCE.apart || p.changed > TOLERANCE.changed) wrong.push(`the picture is another one: ${(p.changed * 100).toFixed(2)}% of it changed, ${p.apart.toFixed(2)} of 255 on average`)
  if (far(before.calls, now.calls)) wrong.push(`draw calls ${before.calls}, now ${now.calls}`)
  if (far(before.triangles, now.triangles)) wrong.push(`triangles ${before.triangles}, now ${now.triangles}`)
  return { wrong, slower: now.ms > before.ms * SLOWER.times && now.ms > before.ms + SLOWER.ms ? `${before.ms.toFixed(1)} ms for a picture, now ${now.ms.toFixed(1)} ms` : null }
}
