import { ApiFailure } from '@/lib/client'

// A run is worth something only when its end reaches the server, and connections break. So everything about a run is sent
// again until there is an answer, and the page says how much time went by that the game did not see.

/** 429, 5xx and no connection at all. Everything else is an answer. */
const isLater = (e: unknown) => (e instanceof DOMException && e.name === 'TimeoutError') || (e instanceof ApiFailure && (e.status === 0 || e.status === 429 || e.status >= 500))
const AGAIN_MS = [1000, 2000, 4000, 8000, 15_000]
/** After this long nobody waits for a score any more. */
const MOST_MS = 10 * 60_000
/** A phone that loses its network can wait minutes for an answer that never comes. */
const ANSWER_MS = 20_000
/** For what has to be there soon: an answer that takes longer is not waited for, and it is sent again at once. */
const BRISK = { answer: 6000, again: 2000 }
/** Whoever starts the next run waits this long at most. */
const HURRY_MS = 6000

/** Sends one thing after the other, each until the server has answered. */
export class Post {
  private wake: (() => void) | null = null
  private tried: (() => void)[] = []
  private busy = 0

  /** go: ms since the first try, and a signal for its request. onWait: the first try failed, and it goes on. brisk: every second counts. */
  async send<T>(go: (ms: number, signal: AbortSignal) => Promise<T>, o: { most?: number; brisk?: boolean; onWait?: () => void } = {}): Promise<T> {
    const began = Date.now()
    this.busy++
    try {
      for (let n = 0; ; n++) {
        try { return await go(Date.now() - began, AbortSignal.timeout(o.brisk ? BRISK.answer : ANSWER_MS)) } catch (e) {
          if (!isLater(e) || Date.now() - began >= (o.most ?? MOST_MS)) throw e
          if (n === 0) o.onWait?.()
          this.heard()
          await new Promise<void>((done) => {
            const ms = AGAIN_MS[Math.min(n, AGAIN_MS.length - 1)]!, t = setTimeout(done, o.brisk ? Math.min(ms, BRISK.again) : ms)
            this.wake = () => { clearTimeout(t); done() }
          })
          this.wake = null
        }
      }
    } finally { this.busy--; this.heard() }
  }

  /** The connection may be back: tries at once. True when nothing is left to send after that. */
  async hurry(): Promise<boolean> {
    if (!this.busy) return true
    const tried = new Promise<void>((done) => { this.tried.push(done); setTimeout(done, HURRY_MS) })
    this.wake?.()
    await tried
    return !this.busy
  }
  private heard() { for (const f of this.tried.splice(0)) f() }
}

/**
 * How long the clock of the browser stood still since then. A phone that sleeps during a call stops it, and the game sees
 * nothing of that time. The clock on the wall goes on.
 */
export function stoodStill(): () => number {
  const wall = Date.now(), own = performance.now()
  return () => { const ms = Date.now() - wall - (performance.now() - own); return ms > 2000 ? Math.round(ms) : 0 }
}
