import { api, ApiFailure } from '@/lib/client'
import { ASK_EVERY, KEEPALIVE, readAsk, tapeUrl, wanted, type TapeAsk, type TapeSent } from '@/lib/fair-wire'

// The tapes of everything that was played on this page, until the server has those it wants or the page is closed.
// They outlive the game: somebody can close it, or load it anew, and a run on a paid place is still sent.

/** Bytes in memory. An ordinary visit has less than one million. The oldest visits go first. */
const MOST_BYTES = 32_000_000
/** Only the newest visits are asked about. */
const ASKED_ABOUT = 3
/** Nobody waits for a tape of this morning. */
const KEPT_MS = 12 * 3_600_000
/** How often one tape is tried again after the server had no use or no room for it. */
const TRIES = 3
const LATER_MS = [2000, 5000, 15_000, 30_000]

/** How the shelf reaches the server. Tests put a pretend one here. */
export interface TapeNet {
  put(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<TapeSent>
  get(url: string): Promise<TapeSent>
}
const net: TapeNet = {
  put: (url, bytes) => api<TapeSent>(url, { method: 'PUT', body: new Blob([bytes], { type: 'application/octet-stream' }), keepalive: bytes.length < KEEPALIVE }),
  get: (url) => api<TapeSent>(url),
}

interface Kept {
  coin: string; visit: string; session: string
  tapes: Map<number, Uint8Array<ArrayBuffer>>
  ask: TapeAsk | null
  /** A run of this visit ended while something could be won. Without that the server is never asked. */
  hopes: boolean
  tries: Map<number, number>
  busy: boolean; misses: number; at: number
  again?: ReturnType<typeof setTimeout>
}

/** 429, 5xx and no connection at all. Everything else is an answer. */
const isLater = (e: unknown) => !(e instanceof ApiFailure) || e.status === 0 || e.status === 429 || e.status >= 500

export class TapeShelf {
  private visits: Kept[] = []
  private timer: ReturnType<typeof setInterval> | undefined
  constructor(private wire: TapeNet = net) {}

  /** Tapes that are here and not on the server. */
  get count() { return this.visits.reduce((n, k) => n + k.tapes.size, 0) }

  /** One whole tape, as it came out of the TapeBox. */
  keep(v: { coin: string; visit: string; session: string }, nth: number, bytes: Uint8Array<ArrayBuffer>) {
    const k = this.of(v)
    k.at = Date.now()
    k.tapes.set(nth, bytes)
    this.tidy()
    this.timer ??= setInterval(() => this.askAll(), ASK_EVERY)
    void this.send(k)
  }

  /** What the server said when a run ended. hopes: something could be won with it. */
  told(v: { coin: string; visit: string; session: string }, ask: TapeAsk | null, hopes: boolean) {
    const k = this.of(v)
    k.session = v.session
    k.hopes ||= hopes || ask !== null
    if (ask?.visit !== k.visit) return
    k.ask = ask
    void this.send(k)
  }

  /** The page is closing. What is small enough is still sent after that. */
  flush() {
    let room = KEEPALIVE
    for (const k of this.visits) {
      if (k.ask) for (const n of wanted(k.ask, k.visit, k.tapes.keys())) {
        const bytes = k.tapes.get(n)!
        if (bytes.length >= room) return
        room -= bytes.length
        this.wire.put(tapeUrl(k.coin, k.session, k.visit, n), bytes).catch(() => { /* the page is gone, and nobody can be told */ })
      }
    }
  }

  clear() {
    for (const k of this.visits) clearTimeout(k.again)
    this.visits = []
    clearInterval(this.timer)
    this.timer = undefined
  }

  private of({ coin, visit, session }: { coin: string; visit: string; session: string }): Kept {
    let k = this.visits.find((x) => x.visit === visit)
    if (!k) this.visits.push(k = { coin, visit, session, tapes: new Map(), ask: null, hopes: false, tries: new Map(), busy: false, misses: 0, at: Date.now() })
    return k
  }

  private tidy() {
    const old = Date.now() - KEPT_MS, newest = this.visits.at(-1)
    this.visits = this.visits.filter((k) => k === newest || (k.tapes.size > 0 && k.at > old))
    let bytes = this.visits.reduce((n, k) => n + size(k), 0)
    // Half a visit is worth nothing, because it is played again from its beginning.
    while (bytes > MOST_BYTES && this.visits.length > 1) { const gone = this.visits.shift()!; clearTimeout(gone.again); bytes -= size(gone) }
  }

  /** Sends what is wanted, one after the other and always the earliest first. */
  private async send(k: Kept) {
    if (k.busy) return
    k.busy = true
    clearTimeout(k.again)
    try {
      for (;;) {
        const ask = k.ask
        const n = ask ? wanted(ask, k.visit, k.tapes.keys())[0] : undefined
        if (n === undefined) return
        let answer: TapeAsk | null
        try {
          answer = readAsk((await this.wire.put(tapeUrl(k.coin, k.session, k.visit, n), k.tapes.get(n)!))?.tape)
          k.tapes.delete(n)
        } catch (e) {
          if (isLater(e)) { this.sendLater(k); return }
          this.refused(k, n, (e as ApiFailure).code)
          continue
        }
        k.misses = 0
        // A run may have ended while this was under way, and its answer is newer.
        if (k.ask === ask) k.ask = answer
      }
    } finally { k.busy = false }
  }

  private sendLater(k: Kept) {
    k.again = setTimeout(() => void this.send(k), LATER_MS[Math.min(k.misses++, LATER_MS.length - 1)])
  }

  private refused(k: Kept, n: number, code: string | undefined) {
    const tries = (k.tries.get(n) ?? 0) + 1
    k.tries.set(n, tries)
    // Nobody wants it now, or there is no room. The next question tells if that has changed.
    if ((code === 'not_asked' || code === 'full') && tries < TRIES) k.ask = null
    else k.tapes.delete(n)
  }

  private askAll() {
    this.tidy()
    if (!this.count) { clearInterval(this.timer); this.timer = undefined; return }
    for (const k of this.visits.slice(-ASKED_ABOUT)) if (k.hopes && k.tapes.size && !k.ask && !k.busy) void this.askFor(k)
  }

  private async askFor(k: Kept) {
    try {
      const ask = readAsk((await this.wire.get(tapeUrl(k.coin, k.session, k.visit, 0)))?.tape)
      if (!ask || k.ask) return
      k.ask = ask
      void this.send(k)
    } catch (e) {
      // The server does not know this visit any more, so nothing of it can win.
      if (e instanceof ApiFailure && (e.status === 404 || e.status === 410)) k.tapes.clear()
    }
  }
}
const size = (k: Kept) => { let n = 0; for (const t of k.tapes.values()) n += t.length; return n }

/** The one of this page. */
export const shelf = new TapeShelf()
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => shelf.flush())
