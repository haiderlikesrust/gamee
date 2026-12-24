import { performance } from 'node:perf_hooks'

/** A clock and "later". The pretend one makes ten minutes of a match take a second, and always the same way. */
export interface Time { now(): number; after(ms: number, fn: () => void): () => void }

export const realTime: Time = {
  now: () => performance.now(),
  after(ms, fn) { const t = setTimeout(fn, ms); return () => clearTimeout(t) },
}

export interface FakeTime extends Time {
  /** Goes on by so many milliseconds and does everything that falls into them. */
  run(ms: number): void
  /** Goes on until something is true, at most so long. */
  until(what: () => boolean, most?: number): boolean
}
export function fakeTime(start = 1000): FakeTime {
  type Todo = { at: number; n: number; fn: (() => void) | null }
  // A heap: the earliest is first, and what was planned first when two are due together.
  const heap: Todo[] = []
  const before = (a: Todo, b: Todo) => a.at < b.at || (a.at === b.at && a.n < b.n)
  let now = start, count = 0
  const swap = (i: number, j: number) => { [heap[i], heap[j]] = [heap[j]!, heap[i]!] }
  function push(t: Todo) {
    let i = heap.push(t) - 1
    for (let up = (i - 1) >> 1; i > 0 && before(heap[i]!, heap[up]!); i = up, up = (i - 1) >> 1) swap(i, up)
  }
  function pop(): Todo {
    swap(0, heap.length - 1)
    const first = heap.pop()!
    for (let i = 0; ;) {
      const [l, r] = [2 * i + 1, 2 * i + 2]
      let least = i
      if (l < heap.length && before(heap[l]!, heap[least]!)) least = l
      if (r < heap.length && before(heap[r]!, heap[least]!)) least = r
      if (least === i) return first
      swap(i, least); i = least
    }
  }
  function step(end: number): boolean {
    if (!heap.length || heap[0]!.at > end) { now = end; return false }
    const t = pop()
    now = Math.max(now, t.at)
    t.fn?.()
    return true
  }
  return {
    now: () => now,
    after(ms, fn) { const t: Todo = { at: now + Math.max(0, ms), n: count++, fn }; push(t); return () => { t.fn = null } },
    run(ms) { for (const end = now + ms; step(end);); },
    until(what, most = 600_000) { for (const end = now + most; !what();) if (!step(end)) return what(); return true },
  }
}

/** Numbers from 0 to 1, the same ones for the same seed. */
export function chance(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000 }
}
