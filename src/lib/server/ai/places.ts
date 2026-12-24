import { AsyncLocalStorage } from 'node:async_hooks'

// The line for the browsers that test games. A server has one of them, or a few, and with many new coins at once everybody
// wants it: the build of a new game, a repair, the hourly check, the picture of a title view. Whoever needs a browser says
// what for, and that decides the order. A place is a browser of this process, or one of a test program, see testers.ts.

/**
 * first: the first version that the AI has made of a new coin. Its creator sits there and waits, so it comes before everything.
 * now:   a person waits for it, or nobody can launch or play without it.
 * build: every other build.
 * check: whether a version can be played together, and whether a run comes out the same twice.
 * calm:  the regular look at a live game, and pictures of title views.
 */
export const RANKS = ['first', 'now', 'build', 'check', 'calm'] as const
export type Rank = (typeof RANKS)[number]

interface Errand { rank: Rank; /** Gives its browser away when a first version waits for one. Only for work that is simply done again later. */ gives: boolean; /** Which errand it is, counted. A build needs a browser several times, and the oldest build is finished first. */ n: number }
const errands = new AsyncLocalStorage<Errand>()
let count = 0
/** Whatever fn opens a browser for waits in this part of the line. */
export const errand = <T>(rank: Rank, fn: () => T, gives = false): T => errands.run({ rank, gives, n: ++count }, fn)

/** Whoever waits this long moves up by one rank, so that nothing waits for ever. But nothing ever comes before a first version. */
export const STEP_MS = 10 * 60_000

/** Somewhere that tests can run. */
export interface Spot {
  readonly name: string
  /** Not the browser of this process. */
  readonly away?: boolean
  /** How many tests at once. 0: nobody is there right now. */
  readonly most: number
  taken: number
}
export interface Held<S extends Spot = Spot> { spot: S; /** Its browser is wanted for a first version. */ gave: AbortSignal; free: () => void }
interface Waiting<S extends Spot> extends Errand { since: number; at?: string; own: boolean; go: (h: Held<S>) => void; no: (e: Error) => void }
/** Somebody waits for one certain place, and it is not there any more. */
export class PlaceGone extends Error { override name = 'PlaceGone' }

export interface Wants {
  /** Only this place. The numbers of two machines cannot be compared. */
  at?: string
  /** Only the browser of this process, for whatever needs files that nobody else has. */
  own?: boolean
  signal?: AbortSignal
}

/** spots: all there are, asked again every time, the best one first. */
export function createPlaces<S extends Spot>(spots: () => readonly S[], now = Date.now) {
  const line: Waiting<S>[] = [], held = new Map<AbortController, Errand & { spot: S; since: number }>()
  const place = (w: Waiting<S>) => { const r = RANKS.indexOf(w.rank); return r === 0 ? 0 : Math.max(1, r - Math.floor((now() - w.since) / STEP_MS)) }
  const suits = (w: Waiting<S>, s: S) => (!w.at || s.name === w.at) && (!w.own || !s.away)
  // What can only happen here happens here, also when all the other tests are meant to run somewhere else.
  const room = (w: Waiting<S>, s: S) => (w.own ? Math.max(1, s.most) : s.most) - s.taken
  const leave = (w: Waiting<S>) => { const i = line.indexOf(w); if (i >= 0) line.splice(i, 1); return i >= 0 }

  function give(w: Waiting<S>, spot: S) {
    const gave = new AbortController()
    spot.taken++
    held.set(gave, { rank: w.rank, gives: w.gives, n: w.n, spot, since: now() })
    let freed = false
    w.go({ spot, gave: gave.signal, free: () => { if (freed) return; freed = true; spot.taken--; held.delete(gave); next() } })
  }
  /** Brings whoever waits and the free places together. */
  function next() {
    const all = spots()
    for (const w of [...line]) if (w.at && !all.some((s) => s.name === w.at) && leave(w)) w.no(new PlaceGone(`${w.at} is not there any more.`))
    for (const w of line.toSorted((a, b) => place(a) - place(b) || a.n - b.n || a.since - b.since)) {
      const spot = all.filter((s) => suits(w, s) && room(w, s) > 0).toSorted((a, b) => a.taken / a.most - b.taken / b.most)[0]
      if (!spot || !leave(w)) continue
      give(w, spot)
    }
    // One of those that can wait makes room for each first version that still has no place, the youngest of them first.
    const firsts = line.filter((w) => w.rank === 'first').length - [...held.keys()].filter((g) => g.signal.aborted).length
    if (firsts > 0) for (const [g] of [...held].filter(([g, h]) => h.gives && !g.signal.aborted).toSorted(([, a], [, b]) => b.since - a.since).slice(0, firsts)) g.abort()
  }
  return {
    /** Waits for a place. Give it back with free(). Rejects when the signal says so. */
    take({ at, own = false, signal }: Wants = {}): Promise<Held<S>> {
      const { rank, gives, n } = errands.getStore() ?? { rank: 'build' as const, gives: false, n: ++count }
      return new Promise((ok, no) => {
        if (signal?.aborted) return no(new Error('Stopped'))
        const w: Waiting<S> = { rank, gives, n, since: now(), at, own, go: (h) => { signal?.removeEventListener('abort', stop); ok(h) }, no: (e) => { signal?.removeEventListener('abort', stop); no(e) } }
        const stop = () => { if (leave(w)) no(new Error('Stopped')) }
        signal?.addEventListener('abort', stop, { once: true })
        line.push(w)
        next()
      })
    },
    /** Another place may have come up. */
    next,
    waiting: () => Object.fromEntries(RANKS.map((r) => [r, line.filter((w) => w.rank === r).length])) as Record<Rank, number>,
    busy: () => held.size,
  }
}
