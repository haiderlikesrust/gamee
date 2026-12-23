import { FOES } from './foes.js'

/** The engine carries 300 of one kind. The next wave cannot be called into a crowd of CROWD, and nobody leaves the barrow while FULL are on the road. */
const CROWD = 110, FULL = 240

// Who comes when. One line per wave: groups of [kind, how many, seconds between two, road, seconds after the horn].
// road: 'upper', 'lower' or 'both' (one here, one there). Kites ignore it.
// A sixth number is a share of the usual health: the last wave brings two bosses at once, so each stands less.

const W = [
  [['husk', 6, 1.6, 'lower', 0]],
  [['husk', 9, 1.25, 'upper', 0]],
  [['dasher', 8, 0.95, 'lower', 0], ['husk', 5, 1.4, 'upper', 3]],
  [['husk', 14, 0.95, 'both', 0]],
  [['kite', 6, 1.6, 'both', 0], ['husk', 7, 1.3, 'lower', 4]],
  [['shield', 5, 2.1, 'upper', 0], ['dasher', 8, 0.8, 'lower', 5]],
  [['heap', 4, 3, 'lower', 0], ['husk', 10, 1, 'upper', 2]],
  [['warden', 1, 1, 'lower', 0], ['husk', 12, 1.4, 'both', 4]],
  [['lantern', 2, 5, 'lower', 3], ['husk', 14, 0.9, 'lower', 0], ['dasher', 6, 0.7, 'upper', 7]],
  [['dasher', 24, 0.55, 'both', 0], ['shield', 3, 2, 'upper', 5]],
  [['kite', 13, 1, 'both', 0], ['shield', 5, 2, 'lower', 3]],
  [['heap', 6, 2.4, 'upper', 0], ['shield', 6, 2, 'lower', 3]],
  [['lantern', 3, 3.5, 'upper', 2], ['shield', 7, 1.6, 'upper', 0], ['dasher', 14, 0.6, 'lower', 6]],
  [['kite', 18, 0.7, 'both', 0], ['husk', 16, 0.8, 'both', 3]],
  [['heap', 8, 2, 'both', 0], ['lantern', 4, 3, 'lower', 4]],
  [['bell', 1, 1, 'upper', 0], ['husk', 18, 1, 'both', 5]],
  [['dasher', 36, 0.38, 'both', 0], ['lantern', 2, 4, 'both', 4]],
  [['shield', 15, 1.2, 'both', 0], ['lantern', 4, 3, 'both', 4]],
  [['kite', 26, 0.55, 'both', 0], ['heap', 6, 2.4, 'lower', 3]],
  [['heap', 12, 1.6, 'both', 0], ['dasher', 18, 0.5, 'upper', 8]],
  [['shield', 14, 1.2, 'upper', 0], ['kite', 16, 0.8, 'both', 4], ['lantern', 5, 2.6, 'lower', 2]],
  [['husk', 44, 0.35, 'both', 0], ['lantern', 6, 2.4, 'both', 3]],
  [['heap', 12, 1.6, 'both', 0], ['shield', 14, 1.2, 'both', 4], ['kite', 10, 1, 'both', 9]],
  [['king', 1, 1, 'lower', 0], ['shield', 8, 2.4, 'both', 5], ['kite', 10, 1.4, 'both', 9]],
  [['warden', 1, 1, 'upper', 0, 0.8], ['bell', 1, 1, 'lower', 7, 0.7], ['dasher', 24, 0.5, 'both', 3], ['heap', 8, 2.2, 'both', 10], ['lantern', 5, 3, 'both', 8]],
]

/** Groups of any wave. After the last one they are made up, and a boss comes every eighth wave. */
export function waveOf(n) {
  if (n <= W.length) return W[n - 1]
  const k = n - W.length, pick = [['shield', 1.1], ['heap', 1.6], ['kite', 0.6], ['dasher', 0.35], ['husk', 0.35]], a = pick[n % 5], b = pick[(n + 2) % 5], many = (gap) => Math.round((13 + k * 1.4) / (0.45 + gap))
  const out = [[a[0], many(a[1]), a[1], 'both', 0], [b[0], many(b[1]), b[1], 'both', 5], ['lantern', 4 + (k >> 1), 2.4, 'both', 3]]
  if (n % 8 === 0) out.unshift([['warden', 'bell', 'king'][(n / 8) % 3], 1, 1, 'both', 0])
  return out
}

export class Waves {
  /** on.start(n), on.clear(n, from) and on.fresh(kind, walker) are called when it happens. from is the first wave that ends with n. */
  constructor(ctx, army, on) { Object.assign(this, { ctx, army, on }); this.reset() }
  reset() { Object.assign(this, { n: 0, held: 0, wait: this.ctx.params.firstWave, queue: [], clock: 0, fighting: false, seen: new Set() }) }

  /** Everybody of the current wave has left the barrow. */
  get out() { return this.queue.length === 0 }
  /** What comes next, for the sign at the barrow: { n, foes: [[kind, count]], road }. */
  get next() {
    const n = this.n + 1; if (n === this.asked) return this.told
    const count = new Map(), roads = new Set()
    for (const [kind, many, , road] of waveOf(n)) { count.set(kind, (count.get(kind) ?? 0) + this.many(kind, many)); if (!FOES[kind].air) roads.add(road) }
    this.asked = n
    return (this.told = { n, foes: [...count], road: roads.size === 1 && !roads.has('both') ? [...roads][0] : 'both' })
  }
  many(kind, n) { return FOES[kind].boss ? n : Math.max(1, Math.round(n * this.ctx.params.foeNumber)) }

  /** Supplies for calling the next wave now. */
  get bonus() { const p = this.ctx.params; return Math.round(p.earlyBonus * (this.fighting ? p.wavePause : this.wait)) }
  /** Not while the last wave is on the road, or a run would never be won. */
  get callable() { return this.out && this.wait > 0.5 && this.army.count < CROWD && !(this.fighting && this.n === this.ctx.params.waves) }

  start() {
    this.n++; this.army.wave = this.n; this.clock = 0; this.fighting = true; this.wait = this.ctx.params.wavePause
    this.queue = []
    for (const [kind, n, gap, road, from, weak] of waveOf(this.n)) for (let i = 0, m = this.many(kind, n); i < m; i++) this.queue.push({ at: from + i * gap, kind, weak, lane: road === 'both' ? (i % 2 ? 'upper' : 'lower') : road })
    this.queue.sort((a, b) => a.at - b.at)
    this.on.start(this.n)
  }
  step(dt) {
    if (this.fighting) {
      this.clock += dt
      while (this.queue.length && this.queue[0].at <= this.clock && this.army.count < FULL) { const q = this.queue.shift(), w = this.army.send(q.kind, q.lane, { side: this.ctx.rng.range(-0.75, 0.75), weak: q.weak }); if (!this.seen.has(q.kind)) { this.seen.add(q.kind); this.on.fresh(q.kind, w) } }
      if (this.out && !this.army.count) { const from = this.held + 1; this.fighting = false; this.held = this.n; this.on.clear(this.n, from) }
      return
    }
    if ((this.wait -= dt) <= 0) this.start()
  }
}
