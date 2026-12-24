import { KEEPS_UP, KEEPS_UP_SOFT, KINDS, OP, TapeError, UNIT, unwrap, type Head } from './tape-form'

// Reads what a tape says without playing it: how long, which messages of the
// page, when somebody pressed something. Cheap, and no browser is needed. The
// writer is games/engine/tape.ts, and tests/tape.test.ts reads real tapes with this.

export interface ToldRun {
  /** What the browser of the player says came out. Only playing the tape again shows if it is true. */
  score: number
  /** Seconds of play: updates of the game, without breaks. */
  seconds: number
  /** Clock of the player's browser at the end of the run, in milliseconds since the tape began. */
  end: number
  /** The seed the page gave for this run, and when, on the same clock. 0 when it gave none. */
  seed: number; seedAt: number
  /** The score every five seconds of play. */
  course: number[]
  /** Clock at every act of a person since the last run: a press, or a second with movement. */
  acts: number[]
  /** The same without movement, which begins at the same moment of every second for nearly everybody. */
  presses: number[]
  /** Frames so long that the game went in slow motion, with how long they took. The first one after the page was hidden is none. */
  slow: { at: number; ms: number; /** Left out: KEEPS_UP. */ up?: number }[]
  /** Its piece of the tape, from one byte to another. In it the pieces that were sealed while it went on: updates of the game so far, and the byte behind the seal. */
  bytes: [number, number]; seals: { at: number; steps: number; to: number }[]
  /** The fresh numbers that came while it went on, and to which seal they were the answer. */
  luck: { at: number; n: number; v: number }[]
}
export interface Told { head: Head; runs: ToldRun[]; /** How much there is to play again: one for a frame, and more for what takes longer. */ work: number; /** Every message of the page except seeds, in order. */ page: { at: number; m: Record<string, unknown> }[] }

const POINTS = new Set(['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'pointercancel', 'pointerover', 'pointerenter', 'pointerleave', 'dblclick', 'auxclick', 'contextmenu', 'wheel'])
/** Same number as in games/engine/played.ts, in parts of a pixel. */
const MOVED = 24 * 8
/** Our browser gets another size for this one, which takes about as long as this many frames. */
const RESIZE = 60
/** The page says something every few seconds at most. More would keep us busy with reading. */
const MOST_SAID = 5000

/** The names of keys and what was typed reach the game again. Nothing in them may be read as a piece of a page. */
const plain = (s: string) => { if (s.length > 1 && s.includes('<')) throw new TapeError('There is code in a text on the tape'); return s }

/** tape: all pieces of one visit behind each other, unpacked. Throws a TapeError for anything that is not a whole tape. */
export function tell(tape: Uint8Array): Told {
  const { head, body: r } = unwrap(tape), out: Told = { head, runs: [], work: 0, page: [] }
  let last = head.t0, clock = head.t0, step = 0, seed = 0, seedAt = 0, score = 0, course: number[] = [], acts: number[] = [], second = -1, far = 0, presses: number[] = [], slow: ToldRun['slow'] = [], hidden = false, back = false, down: number[] = []
  let from = 0, seals: ToldRun['seals'] = [], luck: ToldRun['luck'] = []
  const words: string[] = [], up = head.soft ? KEEPS_UP_SOFT : KEEPS_UP, at = () => (clock - head.t0) / UNIT
  const word = () => { const i = r.uint(); if (i) return void (words[i - 1] ?? ''); words.push(plain(r.text(200))) }
  const move = (d: number) => { const s = Math.floor(at() / 1000); if (s !== second) { second = s; far = 0 } if (far < MOVED && (far += d) >= MOVED) acts.push(at()) }
  while (!r.done) {
    const op = r.byte()
    out.work++
    if (op < 128 || op === OP.frame) {
      const now = last + (op < 128 ? step + op - 64 : r.uint())
      if (now < last || now - head.t0 > 1e9 * UNIT) throw new TapeError('The clock on the tape is wrong')
      step = now - last; last = now; clock = Math.max(clock, now)
      if (step > up * UNIT && !hidden && !back && slow.length < 50_000) slow.push({ at: at(), ms: step / UNIT, ...(head.soft && { up }) })
      back = false
    } else if (op === OP.twin) continue
    else if (op === OP.host) {
      let m: unknown
      try { m = JSON.parse(r.text()) } catch { throw new TapeError('A message on the tape cannot be read') }
      if (typeof m !== 'object' || m === null || typeof (m as { t?: unknown }).t !== 'string') throw new TapeError('A message on the tape cannot be read')
      out.page.push({ at: at(), m: m as Record<string, unknown> })
      if ((m as { t?: unknown }).t === 'seed') { const s = (m as { seed?: unknown }).seed; out.page.pop(); seed = typeof s === 'number' ? s : 0; seedAt = at(); luck = [] }
      // Before its seed was there, or after its end, a number does nothing in the game.
      if ((m as { t?: unknown }).t === 'luck') { const { n, v } = m as { n?: unknown; v?: unknown }; out.page.pop(); luck.push({ at: at(), n: Number(n), v: Number(v) }); if (luck.length > MOST_SAID) throw new TapeError('The page says too much on the tape') }
      if (out.page.length > MOST_SAID) throw new TapeError('The page says too much on the tape')
    } else if (op === OP.pad) {
      const n = r.byte()
      if (n === 255) continue
      for (let i = 0; i < Math.min(4, n); i++) r.int()
      const now = Array.from({ length: Math.min(20, r.byte()) }, () => r.byte())
      acts.push(at())
      if (now.some((v, i) => v > 22 && (down[i] ?? 0) <= 22)) presses.push(at())
      down = now
    } else if (op === OP.picture) { r.byte(); r.num() } else if (op === OP.value) r.num()
    else if (op === OP.mark) { score += r.int(); r.uint(); course.push(score) }
    else if (op === OP.seal) { seals.push({ at: at(), steps: r.uint(), to: r.at }); if (seals.length > MOST_SAID) throw new TapeError('There are too many seals on the tape') }
    else if (op === OP.end) {
      const said = r.uint(), steps = r.uint()
      out.runs.push({ score: said, seconds: steps / 60, end: at(), seed, seedAt, course, acts, presses, slow, bytes: [from, r.at], seals, luck })
      score = seed = seedAt = 0; course = []; acts = []; presses = []; slow = []; from = r.at; seals = []; luck = []
    } else {
      const kind = KINDS[op - OP.event]
      if (!kind) throw new TapeError(`There is something unknown on the tape (${op})`)
      clock = Math.max(clock, clock + r.int())
      if (r.byte() === 3) for (let n = r.uint(); n > 0; n--) r.uint()
      if (POINTS.has(kind)) {
        const has = r.byte()
        if (has & 1) { r.int(); r.int() }
        const d = has & 2 ? Math.abs(r.int()) + Math.abs(r.int()) : 0
        if (has & 4) { r.int(); r.uint(); r.uint(); r.int(); r.byte(); r.byte() }
        if (has & 8) for (let n = r.byte() * 2; n > 0; n--) r.int()
        if (kind === 'wheel') { r.int(); r.int(); r.byte() }
        if (kind === 'pointerdown' || kind === 'wheel') { acts.push(at()); presses.push(at()) } else if (kind === 'pointermove') move(d)
      } else if (kind === 'keydown' || kind === 'keyup') { word(); word(); if (!(r.byte() & 16) && kind === 'keydown') { acts.push(at()); presses.push(at()) } }
      else if (kind === 'input' || kind === 'change') { r.byte(); plain(r.text(1000)) }
      else if (kind === 'resize') { r.uint(); r.uint(); out.work += RESIZE }
      else if (kind === 'visibilitychange') {
        const now = r.byte() === 1
        back ||= hidden && !now
        hidden = now
      } else if (kind === 'pointerlockchange') r.byte()
    }
  }
  if (!out.runs.length) throw new TapeError('There is no finished run on the tape')
  return out
}
