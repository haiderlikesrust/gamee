// Work of the AI that waits its turn, in words. The numbers come from src/lib/server/ai/in-line.ts and are what the last
// ones really took. With too few of them only the place is said, and never a time that nobody has measured.

export interface InLine {
  /** Work that is taken before it. 0: it is the next one. */
  ahead: number
  /** Seconds until the AI starts with it, going by the last ones. Null: nobody can say yet. */
  starts: number | null
  /** Seconds that such work usually takes from its start. Null: too few to say. */
  takes: number | null
}

/** Rounded up and coarse, because that is how exact it is. */
export function about(seconds: number): string {
  const m = seconds / 60
  if (m <= 1) return 'about a minute'
  if (m <= 10) return `about ${Math.ceil(m)} minutes`
  if (m <= 55) return `about ${Math.ceil(m / 5) * 5} minutes`
  const h = Math.ceil(m / 30) / 2
  return h === 1 ? 'about an hour' : `about ${h} hours`
}

/** What comes after "is paid for and". Without a line it starts at once. */
export function startsLine(x: InLine | undefined): string {
  if (!x || (!x.ahead && x.starts !== null && x.starts < 60)) return 'starts in a moment'
  const place = x.ahead ? `waits in line, with ${x.ahead === 1 ? 'one other build' : `${x.ahead} other builds`} before it` : 'is the next one in line'
  return x.starts === null ? place : `${place}. Going by the last ones, it starts in ${about(x.starts)}`
}
/** For somebody whose work runs already. */
export const takesLine = (x: InLine | undefined) => (x?.takes ? ` The last ones took ${about(x.takes)}.` : '')
