import { watch } from './luck'

// Work in slices. What the title does not show yet is made a little at a time
// while the menu is open, so the menu comes sooner and nobody stutters later.

/** Work that can pause at every yield. */
export type Slices<T> = Generator<void, T, void>
export const finish = <T>(g: Slices<T>): T => { for (;;) { const r = g.next(); if (r.done) return r.value } }
/** Something that takes a while to make. It is made a little at a time while the game runs, or at once when it cannot wait. */
export class Later<T> {
  done: T | null = null
  private going: Slices<T> | null = null
  constructor(private readonly make: () => Slices<T>) {}
  static of<T>(value: T) { const l = new Later<T>(function* () { return value }); l.done = value; return l }
  step() { if (this.done !== null) return; this.going ??= this.make(); const r = this.going.next(); if (r.done) { this.done = r.value; this.going = null } }
  now(): T { while (this.done === null) this.step(); return this.done }
  *wait(): Slices<T> { while (this.done === null) { this.step(); yield } return this.done }
  /** Puts it in the queue, before everything of a higher rank. Asked for again with a lower one, it moves forward. */
  ask(rank: number) { const at = queue.indexOf(this); if (this.done === null && (at < 0 || rank < this.rank)) { if (at >= 0) queue.splice(at, 1); this.rank = rank; let i = queue.length; while (i > 0 && queue[i - 1]!.rank > rank) i--; queue.splice(i, 0, this) } }
  private rank = 0
}
const queue: Later<unknown>[] = []
let rested = 0
/** Milliseconds of each picture for what is waiting. Nobody aims while the menu is open, so there it is more. */
export const spare = { menu: 10, play: 3, now: 10 }
/** The lens and every body call this. Whatever is waiting gets a few milliseconds of each picture. */
export function work(ms = spare.now) {
  if (!queue.length) return
  const t = watch()
  if (t - rested < 6) return
  while (queue.length && watch() - t < ms) { const q = queue[0]!; q.step(); if (q.done !== null) queue.splice(queue.indexOf(q), 1) }
  rested = watch()
}
