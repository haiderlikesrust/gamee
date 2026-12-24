import type { Played } from '../../src/lib/bridge'

// Did anybody play? Counts what a person did in a run, for every kind of game
// and every way to play: a slow puzzle, one switch, a finger, a gamepad.
//
// An act is one press (a key going down, a click, a finger, a button, a turn of
// the wheel), or one second in which the mouse, a finger or a stick moved.
// Nothing here is about being fast or good. What the server makes of it stands
// in src/lib/fair.ts.

/** Pixels in one second that count as moving. Less is a table that shakes. */
const MOVED = 24

export class Hands {
  private acts = 0; private minutes = new Set<number>(); private second = -1; private far = 0; private counted = false
  clear() { this.acts = this.far = 0; this.second = -1; this.counted = false; this.minutes.clear() }
  /** at: seconds of play in this run, so a break counts neither for nor against anybody. */
  act(what: 'press' | 'move', at: number, far = 0) {
    if (what === 'move') {
      const s = Math.floor(at)
      if (s !== this.second) { this.second = s; this.far = 0; this.counted = false }
      this.far += far
      if (this.counted || this.far < MOVED) return
      this.counted = true
    }
    this.acts++; this.minutes.add(Math.floor(at / 60))
  }
  /** seconds: how long was played. */
  count(seconds: number): Played { const of = Math.max(1, Math.ceil(seconds / 60)); return { acts: this.acts, minutes: Math.min(this.minutes.size, of), of } }
}
