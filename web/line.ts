// Who is answered when more people ask than the site can answer at once. Nobody is sent away as long as he can wait.

/**
 * write: somebody plays, pays or changes something. Goes to the one program that may do that, before everything else.
 * heavy: a launch and what comes before it. Each one takes a processor for a while, so only a few run at once and the others wait
 *        in line. Everybody else hardly notices them that way.
 * read:  somebody looks. Any program can answer that.
 * chain: somebody looks at something that only Solana knows. It has places of its own, so that a slow Solana never stops the pages.
 */
export type Kind = 'write' | 'heavy' | 'read' | 'chain'

/** One program behind the front. */
export interface Back { readonly name: string; /** Whether it may change anything. */ readonly main: boolean; up: boolean; busy: Record<Kind, number>; /** Milliseconds that it needs right now to say a word. */ lag?: number }

/** At most so many at once in one program. More only makes all of them slower: with 8 heavy ones instead of 2, a hundred launches took longer, and everybody who played waited four times as long. */
export const AT_ONCE: Record<Kind, number> = { write: 64, heavy: 2, read: 24, chain: 24 }
/** Whoever takes longer than this waits for an AI model or for Solana and not for the processor. Then the next one may begin, until so many wait like that in one program. */
export const ELSEWHERE: { ms: number; most: Record<Kind, number> } = { ms: 1000, most: { write: 500, heavy: 24, read: 100, chain: 100 } }
/**
 * A program that needs longer than this to say a word is at work itself. Then a launch that takes long is only slow, and to let
 * the next one begin would make both slower, until nobody hears anything any more. After so many looks it counts as waiting all the same.
 */
const AT_WORK = 300, LOOKS = 10
/** How long somebody waits before he hears that it is full. A launch may take its time, because its page says that it works on it. */
export const PATIENCE: Record<Kind, number> = { write: 60_000, heavy: 5 * 60_000, read: 25_000, chain: 25_000 }
/** With more than this in line the next one hears at once that it is full. */
const LONGEST: Record<Kind, number> = { write: 5000, heavy: 300, read: 5000, chain: 5000 }
/** One address gets at most this part of a line. */
const ONE = 1 / 3
/** The main program helps with reading only while it has this little to do itself. */
const HELPS = 6

export class Full extends Error {}
/** A place in one of the programs. Leave it when the answer is there. */
export interface Seat { back: Back; leave: () => void }
interface Waiting { kind: Kind; who: string | undefined; go: (s: Seat) => void; no: (e: Error) => void; timer: NodeJS.Timeout }

export function createLine(backs: readonly Back[], patience = PATIENCE, elsewhere = ELSEWHERE) {
  /** Those that wait for somebody else, by the program that they are in. One that is stuck must not take the places of the others. */
  const away = new Map(backs.map((b) => [b, { write: 0, heavy: 0, read: 0, chain: 0 } as Record<Kind, number>]))
  const lines: Record<Kind, Waiting[]> = { write: [], heavy: [], read: [], chain: [] }
  /** How many places an address has. */
  const has: Record<Kind, Map<string, number>> = { write: new Map(), heavy: new Map(), read: new Map(), chain: new Map() }
  const main = backs.find((b) => b.main)!, readers = backs.filter((b) => !b.main)

  const room = (b: Back, kind: Kind, most = AT_ONCE[kind]) => b.up && b.busy[kind] < most && away.get(b)![kind] < elsewhere.most[kind]
  function free(kind: Kind): Back | null {
    if (kind === 'write' || kind === 'heavy') return room(main, kind) ? main : null
    const best = readers.filter((b) => room(b, kind)).sort((a, b) => a.busy[kind] - b.busy[kind])[0]
    if (best) return best
    // Alone it does everything. Beside others it only helps while nobody waits for it.
    return room(main, kind, readers.some((b) => b.up) ? HELPS : AT_ONCE[kind]) && !lines.write.length ? main : null
  }
  function next() {
    for (const kind of ['write', 'heavy', 'read', 'chain'] as const) {
      while (lines[kind].length) {
        const b = free(kind)
        if (!b) break
        // In their order, but whoever has a place already lets the others go first. So nobody can keep a line for himself.
        const [w] = lines[kind].splice(Math.max(0, lines[kind].findIndex((x) => !x.who || !has[kind].has(x.who))), 1) as [Waiting]
        clearTimeout(w.timer)
        w.go(sit(b, kind, w.who))
      }
    }
  }
  function sit(back: Back, kind: Kind, who: string | undefined): Seat {
    let state: 'here' | 'away' | 'left' = 'here', looks = 0
    const mine = has[kind], out = away.get(back)!
    back.busy[kind]++
    if (who) mine.set(who, (mine.get(who) ?? 0) + 1)
    const look = () => {
      if (kind === 'heavy' && (back.lag ?? 0) > AT_WORK && ++looks < LOOKS) { timer = setTimeout(look, elsewhere.ms); return }
      state = 'away'; out[kind]++; back.busy[kind]--
      next()
    }
    let timer = setTimeout(look, elsewhere.ms)
    return {
      back,
      leave: () => {
        clearTimeout(timer)
        if (state === 'left') return
        if (state === 'here') back.busy[kind]--; else out[kind]--
        state = 'left'
        if (who) { const n = mine.get(who)! - 1; if (n) mine.set(who, n); else mine.delete(who) }
        next()
      },
    }
  }
  return {
    /** A place in one of the programs, as soon as there is one. who: his address. */
    enter(kind: Kind, signal?: AbortSignal, who?: string): Promise<Seat> {
      if (signal?.aborted) return Promise.reject(new Error('gone'))
      const b = lines[kind].length ? null : free(kind)
      if (b) return Promise.resolve(sit(b, kind, who))
      if (lines[kind].length >= LONGEST[kind] || (who && lines[kind].filter((w) => w.who === who).length >= LONGEST[kind] * ONE)) return Promise.reject(new Full('full'))
      return new Promise((go, no) => {
        const w: Waiting = { kind, who, go, no, timer: setTimeout(() => out(new Full('waited')), patience[kind]) }
        const out = (e: Error) => { const i = lines[kind].indexOf(w); if (i < 0) return; lines[kind].splice(i, 1); clearTimeout(w.timer); no(e) }
        signal?.addEventListener('abort', () => out(new Error('gone')), { once: true })
        lines[kind].push(w)
      })
    },
    /** Somebody has come up. */
    next,
    waiting: () => ({ write: lines.write.length, heavy: lines.heavy.length, read: lines.read.length, chain: lines.chain.length }),
  }
}
export type Line = ReturnType<typeof createLine>

/** Lists and numbers that any program can work out, because nothing is kept or changed for them. All other questions below /api go to the main program. */
const READS = /^\/api\/(activity|config|covers|games|stats|uploads|metadata|pwa|play|old|auth\/me|earned)(\/|$)|^\/api\/games\/[^/]+(\/(feed|player|quote))?$/
const CHAIN = /^\/api\/games\/[^/]+\/(player|quote)$/
const HEAVY = /^\/api\/(launch\/prepare|plan|ask|upload)$/

export function kindOf(method: string, at: string): Kind {
  if (method !== 'GET' && method !== 'HEAD') return HEAVY.test(at) ? 'heavy' : 'write'
  if (!at.startsWith('/api/')) return 'read'
  if (CHAIN.test(at)) return 'chain'
  // Below /api/games there is also what belongs to one person, like his tapes.
  return READS.test(at) && (!at.startsWith('/api/games/') || /^\/api\/games\/[^/]+(\/(feed|player|quote))?$/.test(at)) ? 'read' : 'write'
}
