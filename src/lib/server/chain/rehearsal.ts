import { kvGet, kvSet } from '../db'

// pump.fun can change its programs on any day, and nobody tells us. So the worker lets the network rehearse a purchase, a sale
// and a claim every few minutes, see pump-watch.ts. Nothing is signed there and nothing moves. This file keeps
// the answers, for the admin page and for the site, which asks nobody to sign what cannot work.

/** curve: a launch with a purchase, a sale and a claim. pool: a purchase and a sale of a coin that has moved. claim: its creator fees. */
export type Rehearsal = 'curve' | 'pool' | 'claim'
export const REHEARSALS: readonly Rehearsal[] = ['curve', 'pool', 'claim']

/** ok null: it says nothing, because the keeper has too little SOL to play it. changed: pump.fun wants something else now, see changedBy in facts.ts. */
export type Rehearsed = { ok: true } | { ok: null; why: string } | { ok: false; step: string; why: string; changed: boolean }

/** since: when it was first seen, seen: when last. */
export interface PumpTrouble { since: number; seen: number; step: string; why: string; changed: boolean }
export interface PumpNote { at: number; trouble: PumpTrouble | null }
const keyOf = (what: Rehearsal) => `pump-rehearsal:${what}`
export const noteOf = (what: Rehearsal) => kvGet<PumpNote>(keyOf(what))

/** Keeps the answer. True when it is another one than before, so that the log says it once. */
export function noteRehearsal(what: Rehearsal, r: Rehearsed, now = Date.now()): boolean {
  const before = noteOf(what)?.trouble ?? null
  // No answer is no news. What was wrong before stays wrong.
  if (r.ok === null) { kvSet(keyOf(what), { at: now, trouble: before } satisfies PumpNote); return false }
  const trouble: PumpTrouble | null = r.ok ? null : { since: before?.since ?? now, seen: now, step: r.step, why: r.why, changed: r.changed }
  kvSet(keyOf(what), { at: now, trouble } satisfies PumpNote)
  return before?.why !== trouble?.why || before?.step !== trouble?.step
}

/** An answer older than this holds nobody up: the worker may be the one that is not there. */
const HOLDS = 15 * 60_000
/** Whether pump.fun refuses trades in this place for the way they are built. */
export function changedNow(at: 'curve' | 'pool', now = Date.now()): boolean {
  const n = noteOf(at)
  return n !== undefined && n.trouble !== null && n.trouble.changed && n.trouble.seen > now - HOLDS
}
