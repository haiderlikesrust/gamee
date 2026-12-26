import { CREW, FOES } from './foes.js'

// Who comes when. Every wave is a list of groups that leave the barrow, and every group says:
//   kind   one of FOES
//   many   how many of them, before the dial for the number of foes and before more people make it more
//   every  seconds between two of them
//   road   'upper', 'lower', or 'both': one here, one there. Those who fly ignore it
//   after  seconds after the horn until the first one comes
//   health a share of the usual health, when a boss is not alone. Left out: all of it

/** The next wave cannot be called while more than this many are on the road. */
const CROWD = 110
/** Nobody leaves the barrow while this many are on the road: the engine carries 300 of one kind. */
const FULL = 240

const WAVES = [
  // 1 to 4: learning to build, one road at a time, then both.
  [{ kind: 'husk', many: 6, every: 1.6, road: 'lower', after: 0 }],
  [{ kind: 'husk', many: 9, every: 1.25, road: 'upper', after: 0 }],
  [
    { kind: 'dasher', many: 8, every: 0.95, road: 'lower', after: 0 },
    { kind: 'husk', many: 5, every: 1.4, road: 'upper', after: 3 },
  ],
  [{ kind: 'husk', many: 14, every: 0.95, road: 'both', after: 0 }],
  // 5 to 8: something in the air, something with a shield, something big, and the first boss.
  [
    { kind: 'kite', many: 6, every: 1.6, road: 'both', after: 0 },
    { kind: 'husk', many: 7, every: 1.3, road: 'lower', after: 4 },
  ],
  [
    { kind: 'shield', many: 5, every: 2.1, road: 'upper', after: 0 },
    { kind: 'dasher', many: 8, every: 0.8, road: 'lower', after: 5 },
  ],
  [
    { kind: 'heap', many: 4, every: 3, road: 'lower', after: 0 },
    { kind: 'husk', many: 10, every: 1, road: 'upper', after: 2 },
  ],
  [
    { kind: 'warden', many: 1, every: 1, road: 'lower', after: 0 },
    { kind: 'husk', many: 12, every: 1.4, road: 'both', after: 4 },
  ],
  // 9 to 16: lanterns heal the others, and everything gets thicker until the bell.
  [
    { kind: 'lantern', many: 2, every: 5, road: 'lower', after: 3 },
    { kind: 'husk', many: 14, every: 0.9, road: 'lower', after: 0 },
    { kind: 'dasher', many: 6, every: 0.7, road: 'upper', after: 7 },
  ],
  [
    { kind: 'dasher', many: 24, every: 0.55, road: 'both', after: 0 },
    { kind: 'shield', many: 3, every: 2, road: 'upper', after: 5 },
  ],
  [
    { kind: 'kite', many: 13, every: 1, road: 'both', after: 0 },
    { kind: 'shield', many: 5, every: 2, road: 'lower', after: 3 },
  ],
  [
    { kind: 'heap', many: 6, every: 2.4, road: 'upper', after: 0 },
    { kind: 'shield', many: 6, every: 2, road: 'lower', after: 3 },
  ],
  [
    { kind: 'lantern', many: 3, every: 3.5, road: 'upper', after: 2 },
    { kind: 'shield', many: 7, every: 1.6, road: 'upper', after: 0 },
    { kind: 'dasher', many: 14, every: 0.6, road: 'lower', after: 6 },
  ],
  [
    { kind: 'kite', many: 18, every: 0.7, road: 'both', after: 0 },
    { kind: 'husk', many: 16, every: 0.8, road: 'both', after: 3 },
  ],
  [
    { kind: 'heap', many: 8, every: 2, road: 'both', after: 0 },
    { kind: 'lantern', many: 4, every: 3, road: 'lower', after: 4 },
  ],
  [
    { kind: 'bell', many: 1, every: 1, road: 'upper', after: 0 },
    { kind: 'husk', many: 18, every: 1, road: 'both', after: 5 },
  ],
  // 17 to 24: one long rush after the other, then the king.
  [
    { kind: 'dasher', many: 36, every: 0.38, road: 'both', after: 0 },
    { kind: 'lantern', many: 2, every: 4, road: 'both', after: 4 },
  ],
  [
    { kind: 'shield', many: 15, every: 1.2, road: 'both', after: 0 },
    { kind: 'lantern', many: 4, every: 3, road: 'both', after: 4 },
  ],
  [
    { kind: 'kite', many: 26, every: 0.55, road: 'both', after: 0 },
    { kind: 'heap', many: 6, every: 2.4, road: 'lower', after: 3 },
  ],
  [
    { kind: 'heap', many: 12, every: 1.6, road: 'both', after: 0 },
    { kind: 'dasher', many: 18, every: 0.5, road: 'upper', after: 8 },
  ],
  [
    { kind: 'shield', many: 14, every: 1.2, road: 'upper', after: 0 },
    { kind: 'kite', many: 16, every: 0.8, road: 'both', after: 4 },
    { kind: 'lantern', many: 5, every: 2.6, road: 'lower', after: 2 },
  ],
  [
    { kind: 'husk', many: 44, every: 0.35, road: 'both', after: 0 },
    { kind: 'lantern', many: 6, every: 2.4, road: 'both', after: 3 },
  ],
  [
    { kind: 'heap', many: 12, every: 1.6, road: 'both', after: 0 },
    { kind: 'shield', many: 14, every: 1.2, road: 'both', after: 4 },
    { kind: 'kite', many: 10, every: 1, road: 'both', after: 9 },
  ],
  [
    { kind: 'king', many: 1, every: 1, road: 'lower', after: 0 },
    { kind: 'shield', many: 8, every: 2.4, road: 'both', after: 5 },
    { kind: 'kite', many: 10, every: 1.4, road: 'both', after: 9 },
  ],
  // 25: two bosses at once, so each stands less.
  [
    { kind: 'warden', many: 1, every: 1, road: 'upper', after: 0, health: 0.8 },
    { kind: 'bell', many: 1, every: 1, road: 'lower', after: 7, health: 0.7 },
    { kind: 'dasher', many: 24, every: 0.5, road: 'both', after: 3 },
    { kind: 'heap', many: 8, every: 2.2, road: 'both', after: 10 },
    { kind: 'lantern', many: 5, every: 3, road: 'both', after: 8 },
  ],
]

/** After the last wave of the list they are made up from these, two at a time. */
const LATER = [
  { kind: 'shield', every: 1.1 },
  { kind: 'heap', every: 1.6 },
  { kind: 'kite', every: 0.6 },
  { kind: 'dasher', every: 0.35 },
  { kind: 'husk', every: 0.35 },
]
const BOSSES = ['warden', 'bell', 'king']

/** A wave nobody has written down. The further it is behind the list, the more come. Every eighth one brings a boss. */
function madeUp(n) {
  const beyond = n - WAVES.length
  const crowd = (every) => Math.round((13 + beyond * 1.4) / (0.45 + every))
  const first = LATER[n % LATER.length]
  const second = LATER[(n + 2) % LATER.length]
  const groups = [
    { kind: first.kind, many: crowd(first.every), every: first.every, road: 'both', after: 0 },
    { kind: second.kind, many: crowd(second.every), every: second.every, road: 'both', after: 5 },
    { kind: 'lantern', many: 4 + Math.floor(beyond / 2), every: 2.4, road: 'both', after: 3 },
  ]
  if (n % 8 === 0) groups.unshift({ kind: BOSSES[(n / 8) % BOSSES.length], many: 1, every: 1, road: 'both', after: 0 })
  return groups
}

/** The groups of any wave. The first one is 1. */
export const waveOf = (n) => WAVES[n - 1] ?? madeUp(n)

export class Waves {
  /**
   * on.start(n), on.clear(n, from) and on.fresh(kind, walker) are called when it happens. from is the first wave that ends with n.
   * on.people(): how many hold the valley. Alone it is left out.
   */
  constructor(ctx, army, on) {
    this.ctx = ctx
    this.army = army
    this.on = on
    this.reset()
  }

  reset() {
    /** The wave that is on the road, or was the last one. */
    this.n = 0
    /** The last wave that was beaten. */
    this.held = 0
    /** Seconds until the next horn. */
    this.wait = this.ctx.params.firstWave
    /** Everybody who still stands in the barrow, the next one first. */
    this.queue = []
    /** Seconds since the horn. */
    this.clock = 0
    this.fighting = false
    /** How many people this wave was made for. */
    this.crew = 1
    /** Kinds that have been here before. */
    this.seen = new Set()
  }

  people() { return this.on.people?.() ?? 1 }

  /** Everybody of the current wave has left the barrow. */
  get out() { return this.queue.length === 0 }

  /** How many of a group really come. A boss stays one, however many people there are. */
  many(kind, n, crew = this.crew) {
    if (FOES[kind].boss) return n
    return Math.max(1, Math.round(n * this.ctx.params.foeNumber * CREW.many[crew - 1]))
  }

  /** What comes next, for the sign at the barrow: { n, foes: [[kind, count]], road }. Worked out once for each wave. */
  get next() {
    const n = this.n + 1
    const crew = this.people()
    if (n === this.asked && crew === this.askedFor) return this.told
    const count = new Map()
    const roads = new Set()
    for (const group of waveOf(n)) {
      count.set(group.kind, (count.get(group.kind) ?? 0) + this.many(group.kind, group.many, crew))
      if (!FOES[group.kind].air) roads.add(group.road)
    }
    const [only] = roads
    this.asked = n
    this.askedFor = crew
    this.told = { n, foes: [...count], road: roads.size === 1 ? only : 'both' }
    return this.told
  }

  /** Supplies for calling the next wave now. */
  get bonus() {
    const { earlyBonus, wavePause } = this.ctx.params
    return Math.round(earlyBonus * (this.fighting ? wavePause : this.wait))
  }

  /** Not while the last wave is on the road, or a run would never be won. */
  get callable() {
    const last = this.fighting && this.n === this.ctx.params.waves
    return this.out && this.wait > 0.5 && this.army.count < CROWD && !last
  }

  start() {
    this.n++
    this.clock = 0
    this.fighting = true
    this.wait = this.ctx.params.wavePause
    this.crew = this.people()
    this.army.wave = this.n
    this.army.crew = this.crew
    this.line()
    this.on.start(this.n)
  }

  /** Everybody of this wave, in the order in which they leave the barrow. */
  line() {
    this.queue = []
    for (const group of waveOf(this.n)) {
      const many = this.many(group.kind, group.many)
      for (let i = 0; i < many; i++) {
        const turn = i % 2 ? 'upper' : 'lower'
        this.queue.push({ at: group.after + i * group.every, kind: group.kind, weak: group.health, lane: group.road === 'both' ? turn : group.road })
      }
    }
    this.queue.sort((a, b) => a.at - b.at)
  }

  /** The next one of the queue steps onto the road. */
  send() {
    const { kind, lane, weak } = this.queue.shift()
    const walker = this.army.send(kind, lane, { side: this.ctx.rng.range(-0.75, 0.75), weak })
    if (this.seen.has(kind)) return
    this.seen.add(kind)
    this.on.fresh(kind, walker)
  }

  step(dt) {
    if (!this.fighting) {
      this.wait -= dt
      if (this.wait <= 0) this.start()
      return
    }
    this.clock += dt
    while (!this.out && this.queue[0].at <= this.clock && this.army.count < FULL) this.send()
    if (!this.out || this.army.count) return
    const from = this.held + 1
    this.fighting = false
    this.held = this.n
    this.on.clear(this.n, from)
  }
}
