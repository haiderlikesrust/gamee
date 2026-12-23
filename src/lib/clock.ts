// What time it is for the server. Rounds end by its clock, and the clock of a phone can be minutes off,
// so every countdown on the site asks here. Learned from the answers that come in anyway.

/** The header with the server's time, in milliseconds. The Date header only knows whole seconds. */
export const TIME_HEADER = 'x-now'

/** by: what has to be added to the clock of this device. within: how far that can be wrong. */
interface Offset { by: number; within: number }
const KEEP = 10 * 60_000

/**
 * The better one of what is known and what an answer says. The server looked at its clock somewhere between `sent` and
 * `got`, so an answer that came fast says it best. One that cannot be true together with the old one takes its place:
 * then somebody has set the clock of the device, or it was asleep.
 */
export function learn(old: (Offset & { at: number }) | null, server: number, sent: number, got: number): Offset & { at: number } {
  const next = { by: server - (sent + got) / 2, within: Math.max(got - sent, 0) / 2, at: got }
  const fits = old && Math.abs(next.by - old.by) <= next.within + old.within + 50
  return old && fits && old.within <= next.within && got - old.at < KEEP && got >= old.at ? old : next
}

let known: (Offset & { at: number }) | null = null

/** Only in a browser. On the server its own clock is the right one. */
export function hearClock(headers: Headers, sent: number, got: number): void {
  if (typeof window === 'undefined') return
  const server = Number(headers.get(TIME_HEADER))
  if (server > 0) known = learn(known, server, sent, got)
}

export const serverNow = () => Date.now() + Math.round(known?.by ?? 0)
