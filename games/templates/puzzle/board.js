import { beside, CALM, Grid } from './grid.js'
import { Order } from './order.js'
import { lay, trayAt, valuesFor } from './trays.js'

// A match with others. Everybody gets the same trays, and nobody says how many points he has: his swaps travel, and
// every screen plays them again on a board of its own, without any pictures, and counts. A swap that was not possible
// counts for nothing, and neither does one that came before the stones could lie still.

/** Trays of a match, one of each line after the other. Without keys, because where a key falls is luck. Later ones are harder. */
const BOOK = [[2, 3, 4, 7], [6, 8, 9, 12], [11, 14, 15, 18], [16, 19, 21, 24], [22, 23, 27, 29]]
/** The least a swap takes, in seconds: the swap itself, a wave, a wave of a long chain, the way to the next tray. */
const LEAST = { swap: 0.15, wave: 0.2, late: 0.12, tray: 0.9 }
/** Clocks of two screens differ a little. */
const SLACK = 0.15

/** Dice that are the same on every screen and that nothing else rolls. */
export class Dice {
  constructor(seed) { this.s = seed >>> 0 }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)) }
  pick(list) { return list[this.int(0, list.length - 1)] }
}
const seedOf = (seed, a, b = 0) => { let h = Math.imul(seed ^ Math.imul(a + 0x9e37, 0x85ebca6b), 0xc2b2ae35) ^ Math.imul(b + 1, 0x27d4eb2f); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) >>> 0 }

/** Which tray comes as number n (from 0) of a match. After the book its trays come again, and always other stones. */
export function trayOf(seed, n) {
  if (n < BOOK.length) return new Dice(seedOf(seed, 900 + n)).pick(BOOK[n])
  const all = BOOK.slice(1).flat(), first = new Set(BOOK.map((_, i) => trayOf(seed, i))), rest = all.filter((t) => !first.has(t)), dice = new Dice(seedOf(seed, 990))
  for (let k = rest.length - 1; k > 0; k--) { const j = dice.int(0, k); [rest[k], rest[j]] = [rest[j], rest[k]] }
  return rest[(n - BOOK.length) % rest.length]
}
/** A tray of a match as it is dealt to everybody: { tray, line, grid, order }. */
export function deal(seed, n, params) {
  const tray = trayOf(seed, n), line = trayAt(tray), at = (k) => seedOf(seed, n, k)
  const grid = new Grid({ shapes: line.shapes, plates: lay(line.plates), ice: lay(line.ice), rough: lay(line.rough), keys: 0, rng: new Dice(at(9)), columns: Array.from({ length: 8 }, (_, c) => new Dice(at(c))), values: valuesFor(line, params) })
  return { tray, line, grid, order: new Order(line, grid) }
}
/** The same tray again, as it lies there now and with the same stones to come. */
function twin({ tray, line, grid, order }) {
  const g = Object.assign(Object.create(Grid.prototype), grid, { ice: [...grid.ice], gem: grid.gem.map((p) => (p ? { ...p } : null)), rng: new Dice(grid.rng.s), columns: grid.columns.map((d) => new Dice(d.s)) })
  return { tray, line, grid: g, order: Object.assign(Object.create(Order.prototype), order, { lines: order.lines.map((l) => ({ ...l, flying: 0, lit: 0 })) }) }
}

export class Board {
  constructor(seed, params) {
    this.seed = seed; this.params = params
    /** Swaps so far, filled orders, points of the match and of this tray. */
    this.k = 0; this.n = 0; this.points = 0; this.here = 0
    /** No swap before this second of the match, and when the last one came. */
    this.free = 0; this.last = 0
    /** Who plays it, as a number made from his name, and since when nobody does. */
    this.who = null; this.left = null
    this.now = deal(seed, 0, params)
  }
  get grid() { return this.now.grid }
  get order() { return this.now.order }
  /** What the player himself plays on, with pictures. */
  copy() { return { ...twin(this.now), n: this.n, points: this.here } }
  /** Whether two cells can be swapped at second t. */
  can(a, b, t) { return beside(a, b) && t >= this.free - SLACK && this.grid.legal(a, b) }
  /** Plays a swap to its end, as round.js does it with pictures. Returns { points, waves, opal, filled }, or null when it was not possible. */
  play(a, b, t) {
    if (!this.can(a, b, t)) return null
    const { grid, order, params } = this, out = { points: 0, waves: 0, opal: false, filled: false }, V = Math.max(1, params.pace)
    const pay = (n) => { out.points += n; this.here += n; this.points += n }
    this.k++; this.last = t
    grid.flip(a, b)
    for (let swap = [b, a], step = 1; ; swap = undefined, step = Math.min(step + 1, params.maxStep)) {
      const { events, points } = grid.wave({ swap, step })
      if (!events.length) break
      out.waves++; order.count(events); pay(points); out.opal ||= events.some((e) => e.type === 'blast' && (e.kind === 'opal' || e.kind === 'all'))
      grid.fall(out.waves >= CALM)
    }
    this.free = t + (LEAST.swap + LEAST.wave * Math.min(3, out.waves) + LEAST.late * Math.max(0, out.waves - 3)) / V
    if (order.done(this.here)) {
      out.filled = true; pay(params.orderPoints)
      this.n++; this.here = 0; this.free += LEAST.tray; this.now = deal(this.seed, this.n, params)
    } else if (!grid.moves().length) grid.shuffle()
    return out
  }
}
/** A swap in one small number and back: the stone that was moved, and where to. */
const WAYS = [1, 8, -1, -8]
export const pack = (a, b) => a * 4 + WAYS.indexOf(b - a)
export const unpack = (m) => [m >> 2, (m >> 2) + WAYS[m & 3]]
