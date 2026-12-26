import type { InStep, Json, Seat, StepGame } from '../../src/lib/rooms'
import { Writer, type Reader } from './wire'

// A game that everybody plays in step (room.inStep). Nobody sends what stands and walks in it: every screen counts it
// for itself, in the same steps of a sixtieth of a second and with the same dice. Only what somebody orders travels.
// The program gives every order a place in the one order of the match and the time at which it came. That time says in
// which step it counts, and a step runs only when the program has said that no order for it can still come. So nothing is
// guessed and nothing is taken back. The price is a moment between a press and what it does, about the time to the
// program and back. Whoever comes late, or whose game is not the same any more, gets the whole game from somebody else.

/** What is said about it. The first byte after T.step in room.ts. */
const SAY = { order: 0, ask: 1, has: 2, sum: 3, piece: 4 } as const
const DT = 1 / 60, MS = 1000 / 60
/** Steps between two looks at whether everybody still has the same. */
const CHECK = 600
/** Steps after a look until it is decided who is right. By then everybody has said what came out. */
const JUDGE = 180
/** Milliseconds until the same person gets the whole game again. */
const AGAIN = 2500
/** So far behind, asking for the whole game is faster than playing it. */
const FAR = 1800
/** From here on nobody hears and sees what is only caught up with. */
const HUSH = 30
/** So many steps at most a screen stays behind the clock. With a worse connection the army stops for a moment now and then, but orders never take ages. */
const MOST = 36
/** Milliseconds one update may take for catching up. */
const BUDGET = 8

/** What the room does for it. */
export interface StepWire<Body = any> {
  readonly solo: boolean; readonly host: boolean; readonly seat: number
  /** Milliseconds of the match: as the picture has it, and as the clock of this computer has it. */
  now(): number; clock(): number
  seatOf(n: number): Seat<Body> | null
  /** People who play, the host first. */
  people(): number[]
  /** Runs fn with the dice that belong to it. */
  along(a: number, b: number, fn: () => void): void
  tell(write: (w: Writer) => void, to?: number): void
  hush(on: boolean): void
  report(e: unknown): void
  /** undefined: it could not be read. */
  read(b: Uint8Array): unknown
  /** Bytes one message of mine can have. */
  readonly most: number
}
/** name null: somebody asks for the whole game. k: which one of the same message. */
interface Due { step: number; n: number; k: number; from: number; name: string | null; data: unknown }

export class Steps<Body = any> implements InStep {
  at = 0; waits: boolean
  /** A step or an order runs right now, so what belongs to one screen only must not count. */
  inside = false
  /** What came out at each look, the newest last, and how often it was not the same. */
  readonly sums = new Map<number, number>(); off = 0
  /** When the program last said its clock here. */
  told = -1
  /** What came out on every screen at the last looks, by seat. */
  private said = new Map<number, Map<number, number>>(); private due: Due[] = []; private horizon = 0
  /** Steps this screen plays behind the clock of the match: as many as the clock of the program needs to come here. */
  lag = 6; private peaks = [0, 0]; private peakAt = 0; private skip = false
  private mine: { n: number; step: number; at: number } | null = null; private askAt = -1e9
  /** People who have asked and not got it yet. */
  private lacks = new Set<number>()
  /** People who had something else than most at the last look. They are asked last. */
  private odd = new Set<number>()
  /** When somebody got everything from here, and how often this screen has asked in a row. */
  private gave = new Map<number, number>(); private tries = 0
  private parts: Uint8Array[] = []; private giver = -1

  constructor(private wire: StepWire<Body>, readonly game: StepGame<Body>, late: boolean) {
    this.waits = late && !wire.solo
    if (!wire.solo) for (const p of game.paths ?? []) p.held = true
  }
  /** The match is over: the roads move by themselves again. */
  release() { for (const p of this.game.paths ?? []) p.held = false }

  order(name: string, data: Json = null) {
    if (!Object.hasOwn(this.game.orders, name)) throw new Error(`ctx.room.inStep has no order "${name}"`)
    if (this.wire.solo) return this.game.orders[name]!(data, this.wire.seatOf(this.wire.seat)!)
    if (!this.waits) this.wire.tell((w) => w.u8(SAY.order).word(name).value(data))
  }

  // ---- What comes in ------------------------------------------------------------------

  /** The clock of the program. Every order from before it has come. seen: this window is not hidden. */
  clock(ms: number, seen: boolean) {
    const now = this.wire.clock(), late = now / MS - this.horizon, first = this.told < 0
    this.told = now
    // In a hidden window nobody reads often, and that says nothing about the connection.
    if (!seen) this.skip = true; else if (this.skip || first) this.skip = false; else if (late < 90) this.peaks[1] = Math.max(this.peaks[1]!, late)
    this.horizon = Math.max(this.horizon, Math.ceil(ms / MS))
  }
  /** Said by the room itself: somebody has come or left. */
  put(e: { n: number; at: number }, from: number, name: string | null, data: unknown = null) {
    let step = Math.ceil(e.at / MS) + 1
    const last = this.due.at(-1)
    // It never happens as long as the clock of the program is right.
    if (step <= this.at && !this.waits) { step = this.at + 1; this.off++; this.ask() }
    this.due.push({ step, n: e.n, k: last?.n === e.n ? last.k + 1 : 0, from, name, data })
  }
  hear(r: Reader, e: { n: number; at: number; from: number }) {
    const what = r.u8()
    if (what === SAY.order) { const name = r.word(), data = r.value(); if (!r.bad) this.put(e, e.from, name, data); return }
    if (what === SAY.ask) { if (e.from === this.wire.seat) this.mine = { n: e.n, step: Math.ceil(e.at / MS) + 1, at: this.wire.clock() }; this.lacks.add(e.from); this.put(e, e.from, null); return }
    if (what === SAY.has) { this.lacks.delete(e.from); return }
    if (what === SAY.sum) { const step = r.u32(), sum = r.u32(); if (!r.bad && step % CHECK === 0 && Math.abs(step - this.at) < FAR) { let all = this.said.get(step); if (!all) this.said.set(step, (all = new Map())); all.set(e.from, sum) } return }
    if (what === SAY.piece) { const n = r.u32(), part = r.u8(), parts = r.u8(), body = r.raw(r.u16()); if (!r.bad) this.piece(e.from, n, part, parts, body); return }
    r.bad = true
  }

  // ---- Playing -------------------------------------------------------------------------

  /** Once in update(). */
  run() {
    if (this.wire.solo) { this.at++; this.game.step(DT); return }
    if (this.waits) return this.wait()
    const now = this.wire.now()
    if (now - this.peakAt > 8000) { this.peakAt = now; this.peaks = [this.peaks[1]!, 0] }
    const need = Math.min(MOST, Math.max(3, ...this.peaks) + 1.5)
    this.lag = need > this.lag ? need : Math.max(need, this.lag - 0.01)
    const to = Math.min(Math.floor(now / MS - this.lag), this.horizon), left = to - this.at
    if (left <= 0) return
    if (left > FAR && !this.wire.host && this.wire.people().length > 1) return this.ask()
    // One step for one update looks even. It may stay one behind, more is caught up with.
    if (left < 3) return this.one()
    const begin = performance.now(), hush = left > HUSH
    if (hush) this.wire.hush(true)
    try { while (this.at < to && !this.waits) { this.one(); if (performance.now() - begin > BUDGET) break } } finally { if (hush) this.wire.hush(false) }
  }
  private one() {
    const step = this.at + 1
    this.inside = true
    try {
      while (this.due.length && this.due[0]!.step <= step) { const d = this.due.shift()!; this.wire.along(d.n, d.k + 1, () => this.guard(() => this.do(d))) }
      this.wire.along(step, 0, () => this.guard(() => this.game.step(DT)))
    } finally { this.inside = false }
    this.at = step
    if (step % CHECK === 0) this.check(step); else if (step % CHECK === JUDGE) this.judge(step - JUDGE)
  }
  /** What goes wrong goes wrong on every screen alike, so the others stay the same. */
  private guard(fn: () => void) { try { fn() } catch (e) { this.wire.report(e) } }
  private do(d: Due) {
    if (d.name === null) return this.answer(d)
    const by = this.wire.seatOf(d.from)
    if (by && Object.hasOwn(this.game.orders, d.name)) this.game.orders[d.name]!(d.data, by)
  }

  // ---- Still the same? -------------------------------------------------------------------

  private check(step: number) {
    const sum = sumOf(this.game.save())
    this.sums.set(step, sum); if (this.sums.size > 8) this.sums.delete(this.sums.keys().next().value!)
    this.wire.tell((w) => w.u8(SAY.sum).u32(step).u32(sum))
  }
  /** What most have is right, and the host when it is even. So a changed browser cannot give its game to all others, unless there are only two. */
  private judge(step: number) {
    const own = this.sums.get(step), all = this.said.get(step), count = new Map<number, number>()
    for (const s of [...this.said.keys()]) if (s <= step) this.said.delete(s)
    if (own === undefined || !all) return
    all.set(this.wire.seat, own)
    // The host comes first, so his is the one that stays when others have as many.
    const people = this.wire.people().filter((n) => all.has(n))
    for (const n of people) count.set(all.get(n)!, (count.get(all.get(n)!) ?? 0) + 1)
    let right = own, most = 0
    for (const [sum, n] of count) if (n > most) { right = sum; most = n }
    this.odd = new Set(people.filter((n) => all.get(n) !== right))
    if (own !== right && !this.waits) { this.off++; this.ask() }
  }

  // ---- The whole game, from one to another --------------------------------------------------

  private ask() { this.waits = true; this.askAt = this.wire.clock(); this.mine = null; this.parts = []; this.giver = -1; this.tries++; this.wire.tell((w) => w.u8(SAY.ask)) }
  /** Whoever has it and is asked first. */
  private has() { const all = this.wire.people().filter((n) => !this.lacks.has(n)); return all.find((n) => !this.odd.has(n)) ?? all[0] ?? null }
  /** The same moment on every screen: what is under way arrives, and one of them sends everything. */
  private answer(d: Due) {
    this.game.settle?.()
    if (d.from === this.wire.seat || this.has() !== this.wire.seat) return
    // It is much to send. A changed browser that asks all the time must not keep somebody else busy.
    const now = this.wire.clock(); if (now - (this.gave.get(d.from) ?? -1e9) < AGAIN) return
    this.gave.set(d.from, now)
    const all = new Writer(8192).value(this.game.save()).bytes(), size = this.wire.most - 24, parts = Math.ceil(all.length / size)
    for (let i = 0; i < parts; i++) { const body = all.slice(i * size, (i + 1) * size); this.wire.tell((w) => w.u8(SAY.piece).u32(d.n).u8(i).u8(parts).u16(body.length).raw(body), d.from) }
  }
  private piece(from: number, n: number, part: number, parts: number, body: Uint8Array) {
    if (!this.waits || !this.mine || n !== this.mine.n || (this.giver >= 0 && this.giver !== from) || part !== this.parts.length) return
    // First only from whoever is asked first. When he does not answer, from anybody.
    if (this.tries < 2 && this.giver < 0 && from !== (this.wire.people().filter((p) => p !== this.wire.seat && !this.lacks.has(p) && !this.odd.has(p))[0] ?? from)) return
    this.giver = from; this.askAt = this.wire.clock(); this.parts.push(body)
    if (this.parts.length < parts) return
    const all = new Uint8Array(this.parts.reduce((k, p) => k + p.length, 0)); let at = 0
    for (const p of this.parts) { all.set(p, at); at += p.length }
    const data = this.wire.read(all)
    if (data === undefined) return this.ask()
    this.inside = true
    try { this.game.load(data) } catch (e) { this.wire.report(e); return this.ask() } finally { this.inside = false }
    this.begin()
  }
  /** From here on this screen plays along. */
  private begin() {
    const { n, step } = this.mine!
    this.at = step - 1; this.due = this.due.filter((d) => d.n > n); this.waits = false; this.parts = []; this.mine = null; this.tries = 0; this.sums.clear(); this.odd.delete(this.wire.seat)
    this.wire.tell((w) => w.u8(SAY.has))
  }
  private wait() {
    const now = this.wire.clock()
    if (now - this.askAt > 3000) return this.ask()
    // Everybody who had it is gone, so it begins anew.
    if (this.mine && this.wire.host && now - this.mine.at > 1000 && this.has() === null) this.begin()
  }
}

/** One number out of everything. Different browsers count the last digits of a root or a sine differently, so those do not count. */
export function sumOf(v: unknown, h = 0x811c9dc5): number {
  const add = (x: number) => { h = Math.imul(h ^ x, 0x01000193) >>> 0 }
  if (typeof v === 'number') { const x = Math.round(v * 64); add(x | 0); add(Math.floor(x / 2 ** 32) | 0) } else if (typeof v === 'string') for (let i = 0; i < v.length; i++) add(v.charCodeAt(i))
  else if (Array.isArray(v)) { add(v.length); for (const x of v) h = sumOf(x, h) } else if (v && typeof v === 'object') for (const x of Object.values(v)) h = sumOf(x, h)
  else add(v ? 2 : 1)
  return h
}
